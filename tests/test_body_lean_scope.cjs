const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const path = require("node:path");

global.window = {};
for (const name of ["python-guard", "python-robot", "core"]) require("../frontend/" + name + ".js");
const core = window.RobanCore;
const step = (type, params) => ({type, params});
const wait = duration_ms => step("wait", {duration_ms});
const lean = (...body) => step("body_lean", {body});
const arm = () => step("prepare_grasp", {arm: "right", pitch_deg: -30, roll_deg: -60, duration_ms: 1000});
const claw = () => step("gripper", {hand: "both", right_deg: -25, left_deg: 25, duration_ms: 500});
function project(...steps) {
    const nodes = [step("start", {}), ...steps].map((s, i) => ({...s, id: String(i), x: 196 * i, y: 0}));
    return {version: 2, modules: [], actions: [], nodes,
        edges: nodes.slice(1).map((node, i) => ({from: nodes[i].id, to: node.id}))};
}
function moduleFor(id, ...steps) {
    return {...project(...steps), id, name: id};
}
const action = (id, joints) => ({id, name: id, tracks: Object.fromEntries(joints.map(j =>
    [j, [[[1000, 0], [0, 0], [0, 0]]]]))});
const predicate = (id, source = "def ready(robot):\n    return True") => ({
    id, name: id, kind: "python", source, actionIds: [], uses: [], returnsValue: true, inputs: []
});
function backendCompile(p) {
    return JSON.parse(execFileSync(process.execPath, [path.join(__dirname, "../backend/compile-run.cjs")],
        {input: JSON.stringify(p), encoding: "utf8", timeout: 10000, stdio: ["pipe", "pipe", "pipe"]}));
}

// Execute the generated helpers and real compiler transport selection. Only ROS
// and the Bézier planner are replaced; no physical robot is connected.
function execute(p, mode = "normal", reportProgress = false, initial = {}) {
    const {code} = core.compile(p, {reportProgress});
    const python = process.env.ROBAN_STUDIO_PYTHON || "python3";
    const output = execFileSync(python, ["-I", "-c", [
        "import json, signal, sys, types",
        "mode = " + JSON.stringify(mode),
        "sent, plans, reads, sleeps, stderr, timeline = [], [], [], [], [], []",
        "state = {3: 19.25, 9: -18.75}",
        "state.update((int(k), float(v)) for k, v in json.loads(" + JSON.stringify(JSON.stringify(initial)) + ").items())",
        "shutdown = [False]",
        "rospy = types.ModuleType('rospy')",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: shutdown[0]",
        "rospy.ROSInterruptException = RuntimeError",
        "def sleep(seconds):",
        "    sleeps.append(seconds)",
        "    timeline.append(['sleep', seconds])",
        "    if seconds == 0.25:",
        "        if mode in ('interrupt', 'interrupt_twice'): raise KeyboardInterrupt()",
        "        if mode == 'shutdown': shutdown[0] = True",
        "        if mode not in ('normal', 'return_stop'): raise RuntimeError('arm sequence failed')",
        "rospy.sleep = sleep",
        "sys.modules['rospy'] = rospy",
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
        "def read(ids):",
        "    reads.append(list(ids))",
        "    if mode == 'invalid_none': return None",
        "    values = [float('nan') if mode == 'invalid' and i == 3 else float('inf') if mode == 'invalid_inf' and i == 9 else state.get(i, 0.0) for i in ids]",
        "    return values[:-1] if mode == 'invalid_missing' else values",
        "def send(owner, ids, positions):",
        "    if mode == 'return_fail' and sent and ids == [3, 9]: raise RuntimeError('return transport failed')",
        "    if mode in ('return_stop', 'interrupt_twice') and sent and ids == [3, 9]:",
        "        signal.getsignal(signal.SIGINT)(signal.SIGINT, None)",
        "    sent.append({'ids': list(ids), 'positions': list(positions)})",
        "    timeline.append(['send', list(ids)])",
        "    state.update(zip(ids, positions))",
        "bezier.BezierPlan = LastPointPlan",
        "bezier.toKeyFrames = lambda frames: frames",
        "control.GetJointAngle = read",
        "control.SetBodyhubTo_setStatus = lambda owner: True",
        "def reset():",
        "    timeline.append(['reset'])",
        "    if mode == 'reset_fail': raise RuntimeError('reset transport failed')",
        "    return True",
        "control.ResetBodyhub = reset",
        "control.WaitTrajectoryExecute = lambda *args: None",
        "control.SendJointCommand = send",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "scope = {'__name__': 'body_lean_scope_test'}",
        "exec(sys.stdin.read(), scope)",
        "class ErrorLog(object):",
        "    def write(self, text): stderr.append(text)",
        "    def flush(self): pass",
        "sys.stderr = ErrorLog()",
        "error = None",
        "try: scope['main']()",
        "except BaseException as exc: error = {'type': type(exc).__name__, 'message': str(exc)}",
        "print(json.dumps({'sent': sent, 'plans': plans, 'reads': reads, 'sleeps': sleeps, 'state': state, 'error': error, 'stderr': ''.join(stderr), 'timeline': timeline}, sort_keys=True))"
    ].join("\n")], {input: code, encoding: "utf8", timeout: 5000});
    return {result: JSON.parse(output.trim().split(/\r?\n/).at(-1)), output, code};
}

test("body lean is a version-2 flow and exposes its arm/hand branch", () => {
    const p = project(step("repeat", {count: 2, body: [lean(arm())]}));
    p.version = 1;
    assert.equal(core.projectVersion(p), 2);
    assert.deepEqual(core.branchKeys("body_lean"), ["body"]);
    assert.equal(core.branchName("body_lean", "body"), "前倾后");
    assert.deepEqual(Array.from(core.walkSteps(p.nodes)).map(s => s.type),
        ["start", "repeat", "body_lean", "prepare_grasp"]);
    assert.throws(() => core.compile(project(step("body_lean", {body: [], duration_ms: 200}))), /只接受/);
});

test("relative lean offsets both live hips and zero offset preserves the entry pose in both compile modes", () => {
    const initial = {3: 17.5, 9: -16.25};
    for (const reportProgress of [false, true]) {
        for (const offset of [0, 0.5, 1, 30]) {
            const p = project(step("body_lean", {offset_deg: offset, body: [arm(), wait(700), claw()]}));
            const {result, code, output} = execute(p, "normal", reportProgress, initial);
            assert.equal(result.error, null);
            assert.match(code, new RegExp("with body_lean_pose\\(" + String(offset).replace(".", "\\.") + "\\):"));
            assert.deepEqual(result.sent[0], {ids: [3, 9], positions: [17.5 + offset, -16.25 - offset]});
            assert.deepEqual(result.sent.at(-1), {ids: [3, 9], positions: [17.5, -16.25]});
            assert.deepEqual(result.sleeps, [0.7, 2]);
            assert.equal(result.state[13], -30);
            assert.equal(result.state[19], -25);
            assert.match(output, /BODY_LEAN mode=relative offset_deg=/);
        }
    }
});

test("legacy lean without an offset retains fixed absolute targets from nonzero entry hips", () => {
    const p = project(lean(wait(100)));
    const saved = JSON.stringify(p);
    const {result, code, output} = execute(JSON.parse(saved), "normal", true, {3: 16.5, 9: -17.5});
    assert.equal(JSON.stringify(p), saved, "compilation must not retrofit the new default into saved projects");
    assert.equal(result.error, null);
    assert.match(code, /with body_lean_pose\(\):/);
    assert.deepEqual(result.sent[0], {ids: [3, 9], positions: [23, -23]});
    assert.deepEqual(result.sent.at(-1), {ids: [3, 9], positions: [16.5, -17.5]});
    assert.match(output, /BODY_LEAN mode=legacy offset_deg=None/);
});

test("invalid offsets are rejected by core and real backend compilation before execution", () => {
    for (const offset_deg of [-0.01, 30.01, NaN, Infinity, -Infinity, "1", null, true, {}, []]) {
        const p = project(step("body_lean", {offset_deg, body: []}));
        assert.throws(() => core.compile(p), /前倾增量/);
        assert.throws(() => backendCompile(p), /前倾增量/);
    }
});

test("a valid offset that exceeds either current hip limit aborts before any joint command", () => {
    for (const initial of [{3: 69.5, 9: -20}, {3: 20, 9: -69.5}]) {
        const {result} = execute(project(step("body_lean", {offset_deg: 1, body: [arm()]})), "normal", false, initial);
        assert.deepEqual(result.error, {type: "ValueError", message: "Cannot lean: target angle outside limits for joint " +
            (initial[3] > 60 ? "3" : "9")});
        assert.deepEqual(result.sent, []);
        assert.deepEqual(result.plans, []);
        assert.deepEqual(result.sleeps, []);
    }
});

test("relative lean around a knee restores the live lean posture before the outer hold and return", () => {
    for (const reportProgress of [false, true]) {
        const p = project(step("body_lean", {offset_deg: 1, body: [step("knee_bend", {body: [arm(), wait(700), claw()]})]}));
        const {result} = execute(p, "normal", reportProgress, {3: 17.5, 9: -16.25});
        assert.equal(result.error, null);
        assert.deepEqual(result.sent.map(command => command.ids), [[3, 9], [3, 4, 5, 9, 10, 11],
            [13, 14], [19, 20], [3, 4, 5, 9, 10, 11], [3, 9]]);
        assert.deepEqual(result.sent[0].positions, [18.5, -17.25]);
        assert.deepEqual(result.sent.at(-2).positions, [18.5, 0, 0, -17.25, 0, 0]);
        assert.deepEqual(result.sent.at(-1).positions, [17.5, -16.25]);
        assert.deepEqual(result.sleeps, [0.7, 2]);
        assert.deepEqual(result.timeline.slice(-4), [["send", [3, 4, 5, 9, 10, 11]], ["sleep", 2],
            ["send", [3, 9]], ["reset"]]);
        assert.equal(result.state[19], -25);
        assert.equal(result.state[20], 25);
    }
});

test("lean executes selected arms and claws, waits exactly two seconds, then restores only live hips", () => {
    const {result, code} = execute(project(lean(arm(), claw())));
    assert.equal(result.error, null);
    assert.deepEqual(result.sent, [
        {ids: [3, 9], positions: [23, -23]},
        {ids: [13, 14], positions: [-30, -60]},
        {ids: [19, 20], positions: [-25, 25]},
        {ids: [3, 9], positions: [19.25, -18.75]}
    ]);
    assert.deepEqual(result.sleeps, [2]);
    assert.equal(result.state[13], -30);
    assert.equal(result.state[19], -25);
    assert.equal(result.plans[0].at(-1)[0][0], 1500);
    assert.equal(result.plans.at(-1).at(-1)[0][0], 810);
    assert.doesNotMatch(code, /RobotStand|16\.5/);
    assert.match(code, /disable_signals = True/);
    assert.deepEqual(result.timeline.slice(-3), [["sleep", 2], ["send", [3, 9]], ["reset"]]);
});

test("an empty lean still holds, and a subsequent lean captures a fresh return pose", () => {
    const {result} = execute(project(lean(), lean()));
    assert.equal(result.error, null);
    assert.deepEqual(result.sleeps, [2, 2]);
    assert.deepEqual(result.sent.map(s => s.ids), [[3, 9], [3, 9], [3, 9], [3, 9]]);
    assert.deepEqual(result.sent.at(-1).positions, [19.25, -18.75]);
});

test("failure and interrupt restore the hips without a success hold or swallowing the original error", () => {
    for (const mode of ["failure", "interrupt"]) {
        const {result} = execute(project(lean(arm(), wait(250))), mode);
        assert.equal(result.error.type, mode === "interrupt" ? "SystemExit" : "RuntimeError");
        if (mode === "interrupt") assert.equal(result.error.message, "130");
        assert.deepEqual(result.sent.at(-1), {ids: [3, 9], positions: [19.25, -18.75]});
        assert.deepEqual(result.sleeps, [0.25]);
    }
});

test("cooperative Stop and repeated Stop finish hip return before BodyHub reset in both compile modes", () => {
    for (const reportProgress of [false, true]) {
        for (const mode of ["interrupt", "interrupt_twice", "return_stop"]) {
            const {result} = execute(project(lean(arm(), wait(250))), mode, reportProgress);
            assert.deepEqual(result.error, {type: "SystemExit", message: "130"});
            assert.deepEqual(result.sent.at(-1), {ids: [3, 9], positions: [19.25, -18.75]});
            assert.deepEqual(result.timeline.slice(-2), [["send", [3, 9]], ["reset"]]);
        }
    }
});

test("a reset failure explains cleanup failure without masking the original arm error", () => {
    const {result} = execute(project(lean(arm(), wait(250))), "reset_fail", true);
    assert.deepEqual(result.error, {type: "RuntimeError", message: "arm sequence failed"});
    assert.match(result.stderr, /BodyHub reset failed; original task error preserved: reset transport failed/);
    assert.deepEqual(result.sent.at(-1), {ids: [3, 9], positions: [19.25, -18.75]});
});

test("failed return and ROS shutdown preserve the arm error and explain that the return failed", () => {
    for (const mode of ["return_fail", "shutdown"]) {
        const {result} = execute(project(lean(arm(), wait(250))), mode);
        assert.deepEqual(result.error, {type: "RuntimeError", message: "arm sequence failed"});
        assert.match(result.stderr, /Body lean return failed; original task error preserved/);
        assert.match(result.stderr, mode === "shutdown" ? /ROS shutdown; hip pose was not restored/ : /return transport failed/);
        assert.deepEqual(result.sleeps, [0.25]);
    }
    const {result} = execute(project(lean(arm())), "return_fail");
    assert.deepEqual(result.error, {type: "RuntimeError", message: "return transport failed"});
});

test("invalid live hip states abort before any joint command in relative and legacy modes", () => {
    for (const mode of ["invalid", "invalid_inf", "invalid_none", "invalid_missing"]) {
        for (const params of [{body: [arm()]}, {offset_deg: 1, body: [arm()]}]) {
            const {result} = execute(project(step("body_lean", params)), mode);
            assert.equal(result.error.type, mode === "invalid" || mode === "invalid_inf" ? "ValueError" : "RuntimeError");
            assert.deepEqual(result.sent, []);
            assert.deepEqual(result.plans, []);
        }
    }
});

test("progress records nested body locations and conditional/repeat execution stays in the scope", () => {
    const p = project(lean(step("repeat", {count: 2, body: [step("if_bool", {
        operand: "iteration", operator: "==", threshold: 1,
        body: [arm()], otherwise: [claw()]
    })]})));
    const {result, output, code} = execute(p, "normal", true);
    assert.equal(result.error, null);
    assert.match(code, /with body_lean_pose\(\):/);
    assert.match(output, /"path": \["body", "0", "body", "0", "body", "0"\]/);
    assert.deepEqual(result.sent.map(s => s.ids), [[3, 9], [13, 14], [19, 20], [3, 9]]);
});

test("safe step modules and arm-only saved actions are inspected recursively", () => {
    const p = project(lean(step("call_module", {module_id: "arms"}), step("call_action", {action_id: "hand"})));
    p.modules = [moduleFor("arms", arm(), step("call_module", {module_id: "claws"})), moduleFor("claws", claw())];
    p.actions = [action("hand", [19, 20])];
    assert.doesNotThrow(() => core.compile(p));
    p.modules[1].nodes[1] = {...step("head_pitch", {target_deg: 0, duration_ms: 500}), id: "1", x: 196, y: 0};
    assert.throws(() => core.compile(p), /13 至 20/);
});

test("arm and claw selection covers both sides and direct arm-only pose commands", () => {
    const {result} = execute(project(lean(
        step("prepare_grasp", {arm: "left", pitch_deg: 30, roll_deg: 60, duration_ms: 1000}),
        step("gripper", {hand: "left", right_deg: -12, left_deg: 25, duration_ms: 500}),
        step("gripper", {hand: "right", right_deg: -25, left_deg: 12, duration_ms: 500}),
        step("move_joint", {joint_id: 15, target_deg: -30, duration_ms: 500}),
        step("pose", {targets: [{joint_id: 18, target_deg: 30}, {joint_id: 19, target_deg: -20}], duration_ms: 500})
    )));
    assert.equal(result.error, null);
    assert.deepEqual(result.sent.map(command => command.ids), [[3, 9], [16, 17], [20], [19], [15], [18, 19], [3, 9]]);
});

test("legacy branch module references are checked and their read-only predicates pass the real backend guard", () => {
    const p = project(lean(step("repeat", {count: 1, module_id: "branch"})));
    p.modules = [moduleFor("branch", step("if_bool", {
        condition_id: "ready", module_id: "safe", else_module_id: "other"
    })), predicate("ready"), moduleFor("safe", arm()), moduleFor("other", claw())];
    const original = JSON.stringify(p);
    const roundTrip = JSON.parse(original);
    roundTrip.version = core.projectVersion(roundTrip);
    const {code} = backendCompile(roundTrip);
    assert.match(code, /body_lean_pose/);
    assert.match(code, /run_robot_module/);
    assert.equal(JSON.stringify(p), original, "validation and compile must not mutate imported graphs");
    const {result, output} = execute(roundTrip, "normal", true);
    assert.equal(result.error, null);
    assert.deepEqual(result.sent.map(command => command.ids), [[3, 9], [13, 14], [3, 9]]);
    assert.match(output, /"event": "condition_start"/);
    p.modules.find(module => module.id === "other").nodes[1] = {
        ...step("move_joint", {joint_id: 22, target_deg: 0, duration_ms: 500}), id: "1", x: 196, y: 0
    };
    assert.throws(() => core.compile(p), /13 至 20/);
});

test("a forged read-only Python predicate cannot hide a motor call from the backend verifier", () => {
    const p = project(lean(step("if_bool", {condition_id: "ready", body: [arm()], otherwise: []})));
    p.modules = [predicate("ready", "def ready(robot):\n    robot.move_joint(3, 23, 1000)\n    return True")];
    assert.throws(() => backendCompile(p), /依赖与 Python 源码不一致/);
    p.modules[0].uses = ["move_joint"];
    assert.throws(() => core.compile(p), /只返回判断结果/);
});

test("an available but uncalled lean module does not acquire BodyHub or emit return helpers", () => {
    const p = project(wait(200));
    p.modules = [moduleFor("unused", lean(arm()))];
    const {code, usedModules} = core.compile(p);
    assert.deepEqual(usedModules, []);
    assert.doesNotMatch(code, /motion_control|body_lean_pose|SetBodyhubTo_setStatus|GetJointAngle/);
});

test("head, leg, walking, nested lean and source paths cannot bypass the arm-only scope", () => {
    const forbidden = [step("move_joint", {joint_id: 3, target_deg: 23, duration_ms: 1000}),
        step("pose", {targets: [{joint_id: 21, target_deg: 0}], duration_ms: 1000}),
        step("head_pitch", {target_deg: 0, duration_ms: 500}), step("head_yaw", {target_deg: 0, duration_ms: 500}),
        step("walk_distance", {distance_cm: 5, step_cm: 5}), step("turn_left", {angle_deg: 10}), lean()];
    for (const invalid of forbidden) {
        assert.throws(() => core.compile(project(lean(invalid))), /13 至 20|再次嵌套/);
        assert.throws(() => core.compile(project(lean(step("repeat", {count: 2, body: [invalid]})))), /13 至 20|再次嵌套/);
        assert.throws(() => core.compile(project(lean(step("if_bool", {
            topic: "/ready", timeout_ms: 100, body: [arm()], otherwise: [invalid]
        })))), /13 至 20|再次嵌套/);
    }
    const p = project(lean(step("call_action", {action_id: "head"})));
    p.actions = [action("head", [21])];
    assert.throws(() => core.compile(p), /所有轨迹须属于 13 至 20/);
    const source = project(lean(step("call_module", {module_id: "python"})));
    source.modules = [{id: "python", name: "python", kind: "python", source: "def run(robot):\n    return True", uses: [], actionIds: []}];
    assert.throws(() => core.compile(source), /Python 模块无法静态证明/);
    const course = project(lean(step("call_module", {module_id: "course"})));
    course.modules = [moduleFor("course", step("source_module", {ref: "walk_backward"}))];
    assert.throws(() => core.compile(course), /未验证源码动作/);
});
