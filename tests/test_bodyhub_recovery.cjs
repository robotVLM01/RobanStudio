const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["python-guard", "python-robot", "core"]) require("../frontend/" + name + ".js");
const {RobanCore: core} = window;

const INIT_POSE = [0, -1.81067, 19.2848, -34.5006, -15.2158, -1.81067, 0, 1.81067,
    -19.2848, 34.5006, 15.2158, 1.81067, 0, -70, -15, 0, 70, 15, 0, 0, 0, 0];

function project(steps, modules = []) {
    const nodes = [{type: "start", params: {}}, ...steps].map((node, i) =>
        ({...structuredClone(node), id: "node_" + i, x: i * 196, y: 0}));
    return {version: 1, name: "BodyHub 恢复测试", actions: [], modules,
        nodes, edges: nodes.slice(1).map((n, i) => ({from: nodes[i].id, to: n.id}))};
}

const headTurn = (target_deg = 5, duration_ms = 1000) =>
    ({type: "head_yaw", params: {target_deg, duration_ms}});
const walk = (distance_cm = 22, step_cm = 5.5) =>
    ({type: "walk_distance", params: {distance_cm, step_cm}});
const turn = (angle_deg = 20) => ({type: "turn_left", params: {angle_deg}});

// Run generated code against a fake BodyHub. `mode` selects one failure case.
// The output keeps error, timeline and call counts for the assertions.
function execute(p, mode = "normal", timeout = "0.25", managed = false) {
    const {code} = core.compile(p, {reportProgress: managed});
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const script = [
        "import json, signal, sys, time, types",
        "mode = " + JSON.stringify(mode),
        "timeline, sent, plans, turns = [], [], [], []",
        "ready_calls = [0]",
        "owner = [0]",
        "init_pose = " + JSON.stringify(INIT_POSE),
        "state = list(init_pose)",
        "walking = [False]",
        "class ServiceException(Exception): pass",
        "def reset_state():",
        "    for i, value in enumerate(init_pose): state[i] = value",
        "def read(ids):",
        "    return [state[i - 1] for i in ids]",
        "def set_status(control_id):",
        "    ready_calls[0] += 1",
        "    timeline.append(['ready', ready_calls[0]])",
        "    if mode == 'takeover_blocks': time.sleep(2.0)",
        "    if mode == 'takeover_swallows_timeout':",
        "        try: time.sleep(2.0)",
        "        except BaseException: time.sleep(2.0)",
        "    if mode == 'takeover_partial_stop':",
        "        owner[0] = 2",
        "        signal.raise_signal(signal.SIGINT)",
        "        return False",
        "    if mode == 'takeover_partial_failure':",
        "        owner[0] = 2",
        "        raise ValueError('takeover failed after granting control')",
        "    if mode == 'takeover_busy_first_two' and ready_calls[0] <= 2:",
        "        raise ServiceException('service cannot process request: service handler returned False')",
        "    if mode == 'walking_command_timeout' and ready_calls[0] in (2, 3):",
        "        raise ServiceException('service cannot process request: service handler returned False')",
        "    if mode == 'takeover_busy_forever':",
        "        raise ServiceException('service cannot process request: service handler returned False')",
        "    if walking[0]:",
        "        walking[0] = False",
        "        reset_state()",
        "    owner[0] = 2",
        "    return True",
        "def reset():",
        "    timeline.append(['reset'])",
        "    if mode == 'cleanup_blocks': time.sleep(2.0)",
        "    if mode in ('cleanup_busy_forever', 'send_fails_reset_busy'):",
        "        raise ServiceException('service cannot process request: service handler returned False')",
        "    owner[0] = 0",
        "    return True",
        "def send(owner, ids, positions):",
        "    timeline.append(['send', list(ids)])",
        "    if mode in ('send_fails', 'send_fails_reset_busy', 'failure_then_retry'): raise RuntimeError('joint send failed')",
        "    sent.append({'owner': owner, 'ids': list(ids), 'positions': list(positions)})",
        "    for i, jid in enumerate(ids): state[jid - 1] = positions[i]",
        "rospy = types.ModuleType('rospy')",
        "rospy.ServiceException = ServiceException",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: False",
        "rospy.sleep = lambda seconds: None",
        "rospy.ROSInterruptException = RuntimeError",
        "rospy.Rate = lambda hz: types.SimpleNamespace(sleep=lambda: None)",
        "rospy.wait_for_service = lambda *args, **kwargs: None",
        "rospy.ServiceProxy = lambda *args, **kwargs: lambda request: types.SimpleNamespace(data=owner[0])",
        "sys.modules['rospy'] = rospy",
        "srv = types.ModuleType('bodyhub.srv')",
        "srv.SrvTLSstring = object",
        "sys.modules['bodyhub'] = types.ModuleType('bodyhub')",
        "sys.modules['bodyhub.srv'] = srv",
        "rospkg = types.ModuleType('rospkg')",
        "rospkg.RosPack = lambda: types.SimpleNamespace(get_path=lambda name: '/tmp')",
        "sys.modules['rospkg'] = rospkg",
        "motion = types.ModuleType('motion')",
        "bezier = types.ModuleType('motion.bezierPlan')",
        "control = types.ModuleType('motion.motionControl')",
        "class LastPointPlan(object):",
        "    def __init__(self, interval, frames, **kwargs):",
        "        plans.append(frames)",
        "        self.end = frames[-1][0][1]",
        "    def planing(self): return False",
        "    def getTrajLen(self): return 1",
        "    def getTrajectory(self, count): return [types.SimpleNamespace(y=self.end)]",
        "bezier.BezierPlan = LastPointPlan",
        "bezier.toKeyFrames = lambda frames: frames",
        "control.GetJointAngle = read",
        "control.GetBodyhubStatus = lambda: types.SimpleNamespace(data='walking')",
        "control.SetBodyhubTo_setStatus = set_status",
        "control.ResetBodyhub = reset",
        "control.WaitTrajectoryExecute = lambda *args: None",
        "control.SendJointCommand = send",
        "bodyhub = types.ModuleType('motion.bodyhub_client')",
        "class FakeBody(object):",
        "    def __init__(self, owner): self.owner = owner",
        "    def walk(self):",
        "        walking[0] = True",
        "        reset_state()",
        "        return True",
        "    def walking(self, x, y, a):",
        "        turns.append([x, y, a])",
        "        return 1 if mode == 'walking_command_timeout' else 0",
        "    def wait_walking_done(self):",
        "        if mode == 'walk_never_finishes': time.sleep(2.0)",
        "        else: pass",
        "bodyhub.BodyhubClient = FakeBody",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "sys.modules['motion.bodyhub_client'] = bodyhub",
        "scope = {'__name__': 'bodyhub_recovery_test'}",
        "exec(sys.stdin.read(), scope)",
        "class ErrorLog(object):",
        "    def write(self, text): stderr.append(text)",
        "    def flush(self): pass",
        "stderr = []",
        "sys.stderr = ErrorLog()",
        "started = time.time()",
        "error = None",
        "try: scope['main']()",
        "except BaseException as exc: error = {'type': type(exc).__name__, 'message': str(exc)}",
        "second_error = None",
        "if mode == 'failure_then_retry':",
        "    mode = 'normal'",
        "    try: scope['main']()",
        "    except BaseException as exc: second_error = {'type': type(exc).__name__, 'message': str(exc)}",
        "elapsed = time.time() - started",
        "print(json.dumps({'error': error, 'elapsed': elapsed, 'timeline': timeline, 'sent': sent,",
        "                  'plans': plans, 'turns': turns, 'ready_calls': ready_calls[0],",
        "                  'owner': owner[0], 'second_error': second_error, 'stderr': ''.join(stderr)}, sort_keys=True))"
    ].join("\n");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", script], {
        input: code, encoding: "utf8", timeout: 8000, stdio: ["pipe", "pipe", "pipe"],
        env: {...process.env, ROBAN_STUDIO_BODYHUB_TIMEOUT: timeout}
    });
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

test("a transient FSM-busy rejection while taking control is retried instead of failing the task", () => {
    const result = execute(project([headTurn(12.5, 1230)]), "takeover_busy_first_two", "3");
    assert.equal(result.error, null);
    assert.equal(result.ready_calls, 3, "两次忙后应继续重试并成功");
    assert.deepEqual(result.sent, [{owner: 2, ids: [21], positions: [12.5]}]);
    assert.ok(result.elapsed < 3, "重试应在短时间内成功：" + result.elapsed);
});

test("a task that fails during walking keeps its own error after a transient cleanup retry", () => {
    const result = execute(project([turn(20)]), "walking_command_timeout", "2");
    assert.equal(result.error.type, "RuntimeError");
    assert.equal(result.error.message, "Walking command timeout");
    assert.equal(result.ready_calls, 4, "启动 1 次，行走结束重试 2 次后成功");
    assert.ok(result.timeline.some(item => item[0] === "reset"), "外层仍应执行 BodyHub reset");
    assert.ok(result.elapsed < 3, "清理重试应在短时间内完成：" + result.elapsed);
});

test("persistent FSM-busy at startup gives up with an actionable BodyHub state message", () => {
    const result = execute(project([headTurn()]), "takeover_busy_forever", "0.8");
    assert.equal(result.error.type, "RuntimeError");
    assert.match(result.error.message, /BodyHub is not ready for control ID 2/);
    assert.match(result.error.message, /state=walking/);
    assert.match(result.error.message, /restart BodyHub/);
    assert.ok(result.ready_calls >= 2, "应在超时前多次尝试");
    assert.ok(result.elapsed >= 0.7 && result.elapsed < 3, "应有界等待：" + result.elapsed);
});

test("a missing walking-done status times out instead of hanging the task forever", () => {
    const result = execute(project([walk(22, 5.5)]), "walk_never_finishes", "0.25");
    assert.equal(result.error.type, "RuntimeError");
    assert.match(result.error.message, /Walking did not finish in time/);
    assert.deepEqual(result.sent, [], "未确认行走完成时不应发送恢复轨迹");
    assert.ok(result.elapsed >= 0.2 && result.elapsed < 3, "应按时超时并清理：" + result.elapsed);
    assert.ok(result.ready_calls >= 2, "清理时仍应返回 ready");
});

test("a persistent reset failure is bounded and preserves the original task error", () => {
    const result = execute(project([headTurn()]), "send_fails_reset_busy", "0.25");
    assert.equal(result.error.type, "RuntimeError");
    assert.equal(result.error.message, "joint send failed");
    assert.match(result.stderr, /BodyHub reset failed; original task error preserved/);
    assert.ok(result.elapsed >= 0.2 && result.elapsed < 3, "复位重试应有界：" + result.elapsed);
});

test("a single hung ROS takeover call is interrupted, rather than bypassing the retry deadline", () => {
    const result = execute(project([headTurn()]), "takeover_blocks", "0.15", true);
    assert.equal(result.error.type, "_BodyhubCallTimeout");
    assert.match(result.error.message, /did not return before its deadline/);
    assert.ok(result.elapsed < 1, "a two-second blocked call must be interrupted: " + result.elapsed);
    assert.deepEqual(result.sent, []);
});

test("legacy bare except cannot swallow the only timeout and hang the next service call", () => {
    const result = execute(project([headTurn()]), "takeover_swallows_timeout", "0.15", true);
    assert.equal(result.error.type, "_BodyhubCallTimeout");
    assert.ok(result.elapsed < 1);
    assert.deepEqual(result.sent, []);
});

test("a hung reset call exits on time and cannot report successful cleanup", () => {
    const result = execute(project([headTurn()]), "cleanup_blocks", "0.15", true);
    assert.equal(result.error.type, "_BodyhubCallTimeout");
    assert.match(result.error.message, /ResetBodyhub/);
    assert.ok(result.elapsed < 1);
    assert.equal(result.owner, 2, "a timeout must not pretend the robot released control");
});

test("Stop during a partial acquisition releases confirmed ID 2 before confirming stopped", () => {
    const result = execute(project([headTurn()]), "takeover_partial_stop", "0.15", true);
    assert.deepEqual(result.error, {type: "SystemExit", message: "130"});
    assert.equal(result.owner, 0);
    assert.equal(result.timeline.filter(item => item[0] === "reset").length, 1);
    assert.deepEqual(result.sent, []);
});

test("an acquisition failure after ownership was granted still releases control", () => {
    const result = execute(project([headTurn()]), "takeover_partial_failure", "0.15", true);
    assert.deepEqual(result.error, {type: "ValueError", message: "takeover failed after granting control"});
    assert.equal(result.owner, 0);
    assert.equal(result.timeline.filter(item => item[0] === "reset").length, 1);
});

test("after a failed task has cleaned up, a second task in the same process can run", () => {
    const result = execute(project([headTurn()]), "failure_then_retry", "0.15", true);
    assert.deepEqual(result.error, {type: "RuntimeError", message: "joint send failed"});
    assert.equal(result.second_error, null);
    assert.equal(result.sent.length, 1);
    assert.equal(result.owner, 0);
    assert.equal(result.timeline.filter(item => item[0] === "reset").length, 2);
});
