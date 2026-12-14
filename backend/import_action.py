"""Read literal BodyHub tracks or SDK pose sequences without executing course code."""
import ast
import math
import re
import textwrap

MAX_SCRIPT_BYTES = 256 * 1024


def motion_arguments(tree):
    """Collect SDK calls in source order or read a standalone data-returning function."""
    methods = []
    for node in ast.walk(tree):
        if not isinstance(node , ast.Call) or not isinstance(node.func , ast.Attribute):
            continue
        name = node.func.attr
        course_api = isinstance(node.func.value , ast.Name) and node.func.value.id == "client_action"
        if name == "custom_action" or course_api and name in {"action" , "music_action"}:
            methods.append(node)
    if methods:
        for call in methods:
            count = 1 if call.func.attr == "action" else 2
            if (not isinstance(call.func.value , ast.Name) or call.func.value.id != "client_action"
                    or len(call.args) != count or call.keywords):
                raise ValueError("课程动作需要使用 client_action.%s 的 %d 个位置参数" % (call.func.attr , count))
        return [(call , call.args) for call in sorted(methods , key = lambda c: (c.lineno , c.col_offset))]

    # action/kickball_frame.py is a data file: its sole function returns
    # (music, tracks) without calling the robot. Never invoke the function.
    body = tree.body
    if len(body) == 1 and isinstance(body[0] , ast.FunctionDef):
        fn = body[0]
        end = fn.body[-1]
        if (not fn.decorator_list and isinstance(end , ast.Return)
                and isinstance(end.value , (ast.Tuple , ast.List)) and len(end.value.elts) == 2
                and all(isinstance(stmt , ast.Assign) for stmt in fn.body[:-1])):
            return [(end , end.value.elts)]
    raise ValueError("该脚本没有可独立导入的静态关节轨迹；传感器、步态和其他 ROS 节点需使用原节点接口")


def extract_course_action(source):
    if not isinstance(source , str) or len(source.encode("utf-8")) > MAX_SCRIPT_BYTES:
        raise ValueError("动作脚本必须是 256 KiB 以内的 UTF-8 文本")
    try:
        tree = ast.parse(source.lstrip("\ufeff"))
    except (SyntaxError , ValueError , RecursionError) as error:
        raise ValueError("无法解析 Python 动作脚本，请导入含静态轨迹的课程脚本") from error

    parents = {child: parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
    calls = motion_arguments(tree)
    # A module represents consecutive calls. A callback, branch or another
    # robot operation would change the original order or when the motion runs.
    sites = set()
    for owner , _ in calls:
        if isinstance(owner , ast.Return):
            continue
        statement = parents[owner]
        sites.add(parents[statement])
        for parent in iter_ancestors(statement , parents):
            if isinstance(parent , ast.If) and ast.dump(parent.test) == MAIN_GUARD and statement in parent.body:
                statement = parent
                continue
            if isinstance(parent , (ast.If , ast.For , ast.AsyncFor , ast.While , ast.With , ast.ExceptHandler , ast.ClassDef)):
                raise ValueError("该 ROS 节点包含条件、循环或回调，请导入独立的静态动作")
            if isinstance(parent , ast.Try) and statement not in parent.body:
                raise ValueError("异常或清理分支中的动作无法作为顺序动作组导入")
            statement = parent
    if len(sites) > 1:
        raise ValueError("多段动作分布在不同程序块中，无法确定执行顺序")
    segments = [extract_segment(owner , args , parents) for owner , args in calls]
    if len(segments) == 1 and "music" not in segments[0] and "tracks" in segments[0]:
        return segments[0]
    motion_calls = {owner for owner , _ in calls}
    for n in parents:
        if isinstance(n , ast.Call) and n not in motion_calls:
            if isinstance(n.func , ast.Name) and n.func.id in {"node_initial" , "main" , "serror" , "finishsend"}:
                continue
            if (isinstance(n.func , ast.Attribute) and isinstance(n.func.value , ast.Name)
                    and n.func.value.id == "rospy" and n.func.attr in {"signal_shutdown" , "spin"}):
                continue
            raise ValueError("课程动作还调用了其他程序逻辑，无法单独封装；请使用原 ROS 节点")
    if len(segments) == 1 and "music" not in segments[0]:
        return segments[0]
    return {"segments": segments}


def extract_segment(owner , args , parents):
    if isinstance(owner , ast.Call) and not isinstance(parents[owner] , ast.Expr):
        raise ValueError("需要单独的课程动作调用语句")

    # A referenced constant must be assigned on the path to the call, only
    # once and never modified (including through aliases or subscript writes).
    prior = set()
    statement = parents[owner] if isinstance(owner , ast.Call) else owner
    crossed_scope = False
    for parent in iter_ancestors(statement , parents):
        # Class attributes are not lexical bindings for methods.
        body = getattr(parent , "body" , None)
        visible = not isinstance(parent , ast.ClassDef) or not crossed_scope
        if visible and isinstance(body , list) and statement in body:
            prior.update(body[:body.index(statement)])
        if isinstance(parent , (ast.FunctionDef , ast.AsyncFunctionDef , ast.ClassDef)):
            crossed_scope = True
        statement = parent

    def literal_argument(arg , label):
        if not isinstance(arg , ast.Name):
            return arg
        uses = [node for node in parents if isinstance(node , ast.Name) and node.id == arg.id]
        assignments = [stmt for stmt in prior if isinstance(stmt , ast.Assign) and len(stmt.targets) == 1
                       and isinstance(stmt.targets[0] , ast.Name) and stmt.targets[0].id == arg.id]
        if len(assignments) != 1 or len(uses) != 2:
            raise ValueError("%s参数「%s」需要在调用前赋为单一静态字面量，且未被修改" % (label , arg.id))
        return assignments[0].value

    kind = owner.func.attr if isinstance(owner , ast.Call) else "custom_action"
    if kind == "action":
        return {"steps": pose_steps(literal_argument(args[0] , "整组姿态"))}

    music = music_queue(literal_argument(args[0] , "配乐"))
    frames = literal_argument(args[1] , "动作")
    segment = {"steps": pose_steps(frames)} if kind == "music_action" else {"tracks": read_tracks(frames)}
    if music:
        segment["music"] = music
    return segment


def music_queue(node):
    try:
        entries = ast.literal_eval(node)
    except (TypeError , ValueError , RecursionError) as error:
        raise ValueError("配乐必须是静态列表") from error
    if not isinstance(entries , (tuple , list)):
        raise ValueError("配乐必须是包含音频文件名和播放后间隔的列表")
    for entry in entries:
        if (not isinstance(entry , (list , tuple)) or len(entry) != 2
                or not isinstance(entry[0] , str) or len(entry[0]) > 255
                or not re.fullmatch(r"[^./\\\x00-\x1f\x7f][^/\\\x00-\x1f\x7f]*\.(wav|mp3|ogg)" , entry[0] , re.I)
                or not finite_number(entry[1]) or not 0 <= entry[1] <= 2 ** 53 - 1):
            raise ValueError("配乐条目需要音频文件名和非负的播放后间隔（ms）")
    return entries


def read_tracks(tracks):
    if not isinstance(tracks , ast.Dict) or not 1 <= len(tracks.keys) <= 22:
        raise ValueError("关键帧必须是含 1 至 22 条舵机轨迹的字典字面量")

    result = {}
    for key , data in zip(tracks.keys , tracks.values):
        if not isinstance(key , ast.Constant) or type(key.value) not in (int , str):
            raise ValueError("轨迹键必须是舵机编号")
        servo = str(key.value)
        if servo not in SERVO_IDS or servo in result:
            raise ValueError("舵机编号必须在 1 至 22 之间且互不重复")
        try:
            frames = ast.literal_eval(data)
        except (TypeError , ValueError , RecursionError) as error:
            raise ValueError("轨迹必须由数值字面量组成") from error
        if not isinstance(frames , (list , tuple)) or not frames:
            raise ValueError("每条轨迹至少需要一个关键帧")
        for frame in frames:
            if (not isinstance(frame , (list , tuple)) or len(frame) != 3
                    or not all(isinstance(pair , (list , tuple)) and len(pair) == 2
                               and all(finite_number(n) for n in pair) for pair in frame)):
                raise ValueError("关键帧需要目标和左右控制点三对有限数值")
        result[servo] = frames
    return result


def extract_action(source):
    """Keep the original track-only interface for callers comparing raw coordinates."""
    action = extract_course_action(source)
    if "tracks" not in action:
        raise ValueError("此文件含整组姿态、配乐或多段动作，请作为课程动作组导入")
    return action["tracks"]


def pose_steps(node):
    try:
        frames = ast.literal_eval(node)
    except (ValueError , TypeError , RecursionError) as error:
        raise ValueError("整组姿态需要静态的 22 轴角度、到达时间和停留时间") from error
    if not isinstance(frames , (list , tuple)) or not frames:
        raise ValueError("整组姿态至少需要一个步骤")
    steps = []
    for index , frame in enumerate(frames , 1):
        if not isinstance(frame , (list , tuple)) or len(frame) != 3:
            raise ValueError("第 %d 个姿态需要角度、到达时间和停留时间" % index)
        angles , duration , hold = frame
        if not isinstance(angles , (list , tuple)) or len(angles) != 22 or not all(finite_number(a) for a in angles):
            raise ValueError("第 %d 个姿态需要 22 个有限关节角" % index)
        if type(duration) is not int or not 0 <= duration <= 2 ** 53 - 1:
            raise ValueError("第 %d 个姿态的到达时间须为非负整数毫秒" % index)
        if type(hold) is not int or not 0 <= hold <= 2 ** 53 - 1:
            raise ValueError("第 %d 个姿态的停留时间须为非负整数毫秒" % index)
        steps.append({"type": "sdk_pose" , "params": {"angles": list(angles) , "duration_ms": duration , "hold_ms": hold}})
    return steps


SERVO_IDS = frozenset(str(i) for i in range(1 , 23))
MAIN_GUARD = ast.dump(ast.parse("__name__ == '__main__'" , mode = "eval").body)


def finite_number(n):
    if type(n) not in (int , float):
        return False
    try:
        return math.isfinite(n)
    except OverflowError:
        return False


def iter_ancestors(node , parents):
    while node in parents:
        node = parents[node]
        yield node


def _call_name(node):
    if isinstance(node , ast.Call):
        if isinstance(node.func , ast.Name):
            return node.func.id
        if isinstance(node.func , ast.Attribute) and isinstance(node.func.value , ast.Name):
            return node.func.value.id + "." + node.func.attr
    return ""


def _is_call(stmt , name , count = 0):
    return (isinstance(stmt , ast.Expr) and _call_name(stmt.value) == name
            and len(stmt.value.args) == count and not stmt.value.keywords)


def _is_docstring(stmt):
    return isinstance(stmt , ast.Expr) and isinstance(stmt.value , ast.Constant) and isinstance(stmt.value.value , str)


def _literal_assignment(stmt):
    if not (isinstance(stmt , ast.Assign) and len(stmt.targets) == 1 and isinstance(stmt.targets[0] , ast.Name)):
        return False
    try:
        ast.literal_eval(stmt.value)
        return True
    except (ValueError , TypeError , RecursionError):
        return False


_CLEANUP = ast.dump(ast.parse("for name in clear_function:\n    clear_function.get(name)()").body[0])
_ROS_NAMES = {"client_action" , "rospy" , "node_initial" , "finishsend" , "serror" , "__name__" , "Exception"}
_LIFECYCLE = {"node_initial" , "finishsend" , "rospy.init_node" , "rospy.signal_shutdown" , "rospy.spin" ,
              "rospy.on_shutdown" , "rospy.Subscriber" , "rospy.Service" , "rospy.Timer" ,
              "sys.exit" , "os._exit" , "exit" , "quit"}


def _simple_import(stmt):
    # Ordinary course boilerplate. Other imports can register handlers or bind
    # SDK names to another object, so keep their importing scope intact.
    if isinstance(stmt , ast.Import):
        return all(a.name in {"rospy" , "math" , "time" , "sys" , "json"} and not a.asname for a in stmt.names)
    if not isinstance(stmt , ast.ImportFrom) or stmt.level or any(a.asname for a in stmt.names):
        return False
    if stmt.module == "__future__":
        return True
    if stmt.module == "lejulib":
        return all(a.name in {"*" , "client_action" , "rospy" , "node_initial" , "serror" , "finishsend"} for a in stmt.names)
    return stmt.module == "lejufunc" and all(a.name == "client_action" for a in stmt.names)


def _simple_definition(stmt):
    if not isinstance(stmt , ast.FunctionDef) or stmt.decorator_list or stmt.returns or getattr(stmt , "type_params" , []):
        return False
    args = stmt.args
    # Defaults, annotations and decorators can execute during module loading.
    return not (args.defaults or any(args.kw_defaults) or any(a.annotation for a in ast.walk(args) if isinstance(a , ast.arg)))


def _standard_try(stmt , tree):
    if not isinstance(stmt , ast.Try) or stmt.orelse or len(stmt.handlers) > 1:
        return False
    for handler in stmt.handlers:
        if not (isinstance(handler.type , ast.Name) and handler.type.id == "Exception" and handler.name
                and len(handler.body) == 1 and _is_call(handler.body[0] , "serror" , 1)
                and isinstance(handler.body[0].value.args[0] , ast.Name)
                and handler.body[0].value.args[0].id == handler.name):
            return False
    cleanup = list(stmt.finalbody)
    if cleanup and _is_call(cleanup[-1] , "finishsend"):
        cleanup.pop()
    if not cleanup:
        return True
    if len(cleanup) != 1 or ast.dump(cleanup[0]) != _CLEANUP:
        return False
    # Generated nodes iterate an empty cleanup map. Any other use means the
    # loop might release resources or invoke callbacks.
    names = [n for n in ast.walk(tree) if isinstance(n , ast.Name) and n.id == "clear_function"]
    return (len(names) == 3 and any(_literal_assignment(n) and n.targets[0].id == "clear_function"
                                    and isinstance(n.value , ast.Dict) and not n.value.keys for n in tree.body))


def describe_course_group(source , filename):
    """Describe a single straight-line entry or keep its full, inspectable ROS source."""
    if (not isinstance(source , str) or "\x00" in source or len(source.encode("utf-8")) > MAX_SCRIPT_BYTES
            or not source.lstrip("\ufeff").strip()):
        raise ValueError("请选择 256 KiB 以内的 UTF-8 Python 文件")
    if not isinstance(filename , str) or not re.fullmatch(r"[^/\\\x00-\x1f\x7f]{1,252}\.py" , filename , re.I):
        raise ValueError("课程源码需要 .py 文件名")
    source = source.lstrip("\ufeff")
    name = filename[:-3]

    def block(text , title , entry = None , line = None):
        params = {"name": title , "source": text , "origin": filename if line is None else "%s:%d" % (filename , line)}
        if entry:
            params["entry"] = entry
        return {"steps": [{"type": "source_module" , "params": params}]}

    try:
        tree = ast.parse(source)
    except (SyntaxError , RecursionError):
        # ROS Kinetic scripts may use Python 2 syntax; their source is still viewable.
        return block(source , name)
    functions = {n.name: n for n in tree.body if isinstance(n , ast.FunctionDef)}
    main = functions.get("main")
    entry = "main" if main else next(iter(functions)) if len(functions) == 1 else None

    def whole():
        return block(source , name , entry)

    body = [n for n in tree.body if not _is_docstring(n)]
    if not body:
        return whole()
    # A lone function can be an explicitly supported data factory. A callback
    # containing an SDK call is only a definition and must not trigger motion.
    if len(body) == 1 and isinstance(body[0] , ast.FunctionDef):
        fn = body[0]
        if (_simple_definition(fn) and not any(isinstance(n , ast.arg) for n in ast.walk(fn.args))
                and isinstance(fn.body[-1] , ast.Return)
                and all(_literal_assignment(n) for n in fn.body[:-1])
                and not any(isinstance(n , ast.Call) for n in ast.walk(fn))):
            try:
                return extract_course_action(source)
            except ValueError:
                pass
        return whole()

    if any(isinstance(n , (ast.FunctionDef , ast.AsyncFunctionDef , ast.ClassDef)) and n.name in _ROS_NAMES
            or isinstance(n , ast.Name) and isinstance(n.ctx , (ast.Store , ast.Del)) and n.id in _ROS_NAMES
            or isinstance(n , ast.Attribute) and isinstance(n.ctx , (ast.Store , ast.Del))
            and isinstance(n.value , ast.Name) and n.value.id in _ROS_NAMES for n in ast.walk(tree)):
        return whole()

    prefix = []
    last = body[-1]
    guard = isinstance(last , ast.If) and ast.dump(last.test) == MAIN_GUARD and not last.orelse
    guarded = last.body if guard else [last]
    if main:
        if not (len(guarded) == 1 and _is_call(guarded[0] , "main") and _simple_definition(main)
                and not any(isinstance(n , ast.arg) for n in ast.walk(main.args))):
            return whole()
        declarations = body[:-1]
        if (len(functions) != sum(isinstance(n , ast.FunctionDef) for n in declarations)
                or any(not (_simple_import(n) or _literal_assignment(n) or _simple_definition(n))
                       for n in declarations)
                or any(_literal_assignment(n) and n.targets[0].id in functions for n in declarations)):
            return whole()
        prefix = [n for n in declarations if _literal_assignment(n)]
        statements = list(main.body)
    elif guard:
        statements = body[:-1] + guarded
    else:
        statements = body

    executable = []
    for stmt in statements:
        if _is_docstring(stmt):
            continue
        if _simple_import(stmt) or (main is None and stmt in tree.body and _simple_definition(stmt)):
            # An import or function defined after its first use can change which
            # object a previous call resolves to, including a local unbound name.
            if executable:
                return whole()
        else:
            executable.append(stmt)
    statements = executable
    if statements and _is_call(statements[0] , "node_initial"):
        statements.pop(0)
    if statements and _standard_try(statements[-1] , tree):
        statements = statements[:-1] + statements[-1].body
    if (len(statements) >= 2 and _is_call(statements[-2] , "rospy.signal_shutdown" , 1)
            and isinstance(statements[-2].value.args[0] , ast.Constant)
            and isinstance(statements[-2].value.args[0].value , str) and _is_call(statements[-1] , "rospy.spin")):
        statements = statements[:-2]

    # A flow-changing statement or callback can determine if a subsequent
    # motion ever executes. Preserve these scopes and their startup/teardown.
    for stmt in statements:
        if not isinstance(stmt , (ast.Assign , ast.Expr)) or any(
            _call_name(n) in _LIFECYCLE or isinstance(n , (ast.Await , ast.Yield , ast.YieldFrom ,
                                                           ast.Lambda , ast.NamedExpr , ast.IfExp))
            for n in ast.walk(stmt)):
            return whole()

    # Local helpers can stop ROS, register background callbacks or terminate
    # before the next basic block. Follow their calls without executing Python.
    def helpers_for(nodes):
        referenced = {}
        queue = list(nodes)
        while queue:
            node = queue.pop()
            for n in ast.walk(node):
                target = _call_name(n)
                if target in functions and target not in referenced:
                    referenced[target] = functions[target]
                    queue.append(functions[target])
        return list(referenced.values())

    helpers = helpers_for(statements)
    if any(_call_name(n) in _LIFECYCLE or isinstance(n , (ast.Raise , ast.While , ast.Yield , ast.YieldFrom))
            for helper in helpers for n in ast.walk(helper)):
        return whole()

    parents = {child: parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
    sdk = {"client_action.action": 1 , "client_action.music_action": 2 , "client_action.custom_action": 2}
    used = set()
    parsed = {}
    for stmt in statements:
        call = stmt.value
        method = _call_name(call)
        if not isinstance(stmt , ast.Expr) or method not in sdk or len(call.args) != sdk[method] or call.keywords:
            continue
        try:
            parsed[stmt] = extract_segment(call , call.args , parents)
        except ValueError:
            continue
        used.update(n.id for n in call.args if isinstance(n , ast.Name))
    for stmt in statements:
        if not _is_call(stmt , "rospy.sleep" , 1):
            continue
        value = stmt.value.args[0]
        if isinstance(value , ast.Constant) and finite_number(value.value) and 0 <= value.value <= (2 ** 53 - 1) / 1000:
            ms = value.value * 1000
            if ms == int(ms):
                parsed[stmt] = {"steps": [{"type": "wait" , "params": {"duration_ms": int(ms)}}]}
    if not parsed:
        return whole()

    parts = []
    pending = []
    residuals = []
    def flush():
        if not pending:
            return
        first , last = pending[0] , pending[-1]
        span = ast.Expr(value = ast.Constant(value = None) , lineno = first.lineno , col_offset = first.col_offset ,
                        end_lineno = last.end_lineno , end_col_offset = last.end_col_offset)
        text = textwrap.dedent(ast.get_source_segment(source , span , padded = True))
        helper_name = _call_name(first.value) if len(pending) == 1 and isinstance(first , ast.Expr) else ""
        local_helpers = sorted(helpers_for(pending) , key = lambda fn: fn.lineno)
        if local_helpers:
            definitions = [ast.get_source_segment(source , fn) for fn in local_helpers]
            text = "\n\n".join(definitions + [text])
        parts.append(block(text , helper_name or "%s · 第 %d 行" % (name , first.lineno) , helper_name , first.lineno))
        residuals.append(pending[:])
        pending.clear()

    for stmt in statements:
        if stmt in parsed:
            flush()
            parts.append(parsed[stmt])
        elif _literal_assignment(stmt) and stmt.targets[0].id in used:
            continue
        else:
            pending.append(stmt)
    flush()

    # Bindings crossing separate Python fragments have no corresponding value
    # ports in a Studio group. Keep the original scope as a single placeholder.
    writes = {n.id for n in parents if isinstance(n , ast.Name) and isinstance(n.ctx , (ast.Store , ast.Del))}
    previous_names = set()
    for chunk in residuals:
        names = {n.id for stmt in chunk + helpers_for(chunk) for n in ast.walk(stmt) if isinstance(n , ast.Name)}
        if previous_names & writes & names:
            return whole()
        previous_names.update(names)
    if any(n.targets[0].id in previous_names for n in prefix):
        return whole()
    if len(parts) == 1 and not residuals and "music" not in parts[0]:
        return parts[0]
    return {"segments": parts , "keepOriginal": bool(residuals)}
