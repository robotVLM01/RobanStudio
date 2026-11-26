"""Read literal BodyHub motion tracks from a course Python file without running it."""
import ast
import math

MAX_SCRIPT_BYTES = 256 * 1024


def extract_action(source):
    if not isinstance(source, str) or len(source.encode("utf-8")) > MAX_SCRIPT_BYTES:
        raise ValueError("动作脚本必须是 256 KiB 以内的 UTF-8 文本")
    try:
        tree = ast.parse(source.lstrip("\ufeff"))
    except (SyntaxError, ValueError, RecursionError) as error:
        raise ValueError("无法解析 Python 动作脚本，请导入含静态轨迹的课程脚本") from error

    parents = {child: parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
    calls = [node for node in parents if isinstance(node, ast.Call)
             and isinstance(node.func, ast.Attribute) and node.func.attr == "custom_action"]
    if len(calls) != 1:
        raise ValueError("需要且只支持一次 client_action.custom_action 调用")
    call = calls[0]
    if (not isinstance(call.func.value, ast.Name) or call.func.value.id != "client_action"
            or len(call.args) != 2 or call.keywords or not isinstance(parents[call], ast.Expr)):
        raise ValueError("需要 client_action.custom_action(音乐列表, 关键帧字典)")

    # A referenced constant must be assigned on the path to the call, only
    # once and never modified (including through aliases or subscript writes).
    prior = set()
    statement = parents[call]
    for parent in iter_ancestors(statement, parents):
        body = getattr(parent, "body", None)
        if isinstance(body, list) and statement in body:
            prior.update(body[:body.index(statement)])
        statement = parent

    def literal_argument(arg):
        if not isinstance(arg, ast.Name):
            return arg
        uses = [node for node in parents if isinstance(node, ast.Name) and node.id == arg.id]
        assignments = [stmt for stmt in prior if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1
                       and isinstance(stmt.targets[0], ast.Name) and stmt.targets[0].id == arg.id]
        if len(assignments) != 1 or len(uses) != 2:
            raise ValueError("参数「%s」需要在调用前赋为单一静态字面量，且未被修改" % arg.id)
        return assignments[0].value

    music = literal_argument(call.args[0])
    tracks = literal_argument(call.args[1])
    if not isinstance(music, (ast.List, ast.Tuple)) or music.elts:
        raise ValueError("带配乐的动作请先导出纯轨迹 JSON")
    if not isinstance(tracks, ast.Dict) or not 1 <= len(tracks.keys) <= 22:
        raise ValueError("关键帧必须是含 1 至 22 条舵机轨迹的字典字面量")

    result = {}
    for key, data in zip(tracks.keys, tracks.values):
        if not isinstance(key, ast.Constant) or type(key.value) not in (int, str):
            raise ValueError("轨迹键必须是舵机编号")
        servo = str(key.value)
        if servo not in SERVO_IDS or servo in result:
            raise ValueError("舵机编号必须在 1 至 22 之间且互不重复")
        try:
            frames = ast.literal_eval(data)
        except (TypeError, ValueError, RecursionError) as error:
            raise ValueError("轨迹必须由数值字面量组成") from error
        if not isinstance(frames, (list, tuple)) or not frames:
            raise ValueError("每条轨迹至少需要一个关键帧")
        for frame in frames:
            if (not isinstance(frame, (list, tuple)) or len(frame) != 3
                    or not all(isinstance(pair, (list, tuple)) and len(pair) == 2
                               and all(finite_number(n) for n in pair) for pair in frame)):
                raise ValueError("关键帧需要目标和左右控制点三对有限数值")
        result[servo] = frames
    return result


SERVO_IDS = frozenset(str(i) for i in range(1, 23))


def finite_number(n):
    if type(n) not in (int, float):
        return False
    try:
        return math.isfinite(n)
    except OverflowError:
        return False


def iter_ancestors(node, parents):
    while node in parents:
        node = parents[node]
        yield node
