const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const path = require("node:path");

global.window = {};
for (const name of ["python-guard", "python-robot", "core", "course-data", "course-sources"])
    require("../frontend/" + name + ".js");
const core = window.RobanCore;
const legs = [3, 4, 5, 9, 10, 11];
const sourceSquat = window.RobanCourseData.poseSequences.find(item => item.id === "squat");
const sourceSnapshot = JSON.stringify(sourceSquat);
const step = (type, params) => ({type, params});
const wait = duration_ms => step("wait", {duration_ms});
const knee = (...body) => step("knee_bend", {body});
const lean = (...body) => step("body_lean", {body});
const rightArm = () => step("prepare_grasp", {arm: "right", pitch_deg: -30, roll_deg: -60, duration_ms: 1000});
const leftArm = () => step("prepare_grasp", {arm: "left", pitch_deg: 30, roll_deg: 60, duration_ms: 1000});
const claws = () => step("gripper", {hand: "both", right_deg: -25, left_deg: 25, duration_ms: 500});
const repeat = (...body) => step("repeat", {count: 2, body});
const condition = (body, otherwise = []) => step("if_bool", {
    operand: "iteration", operator: "==", threshold: 1, body, otherwise
});
function project(...steps) {
    const nodes = [step("start", {}), ...steps].map((node, index) => ({
        ...node, id: String(index), x: 196 * index, y: 0
    }));
    return {version: 2, name: "屈膝容器验收", actions: [], modules: [], nodes,
        edges: nodes.slice(1).map((node, index) => ({from: nodes[index].id, to: node.id}))};
}
const moduleFor = (id, ...steps) => ({...project(...steps), id, name: id});
const call = id => step("call_module", {module_id: id});
const predicate = (source = "def ready(robot):\n    return True") => ({
    id: "ready", name: "ready", kind: "python", source, actionIds: [], uses: [],
    returnsValue: true, inputs: []
});
const action = (id, ids) => ({id, name: id, tracks: Object.fromEntries(ids.map(id =>
    [id, [[[1000, 0], [0, 0], [0, 0]]]]))});
function backendCompile(p) {
    return JSON.parse(execFileSync(process.execPath, [path.join(__dirname, "../backend/compile-run.cjs")], {
        input: JSON.stringify(p), encoding: "utf8", timeout: 15000, stdio: ["pipe", "pipe", "pipe"]
    }));
}
function near(actual, expected, label = "angle") {
    assert.ok(Math.abs(actual - expected) < 1e-7, label + ": " + actual + " != " + expected);
}
function assertPose(actual, expected) {
    assert.deepEqual(actual.ids, Object.keys(expected).map(Number).sort((a, b) => a - b));
    actual.ids.forEach((id, index) => near(actual.positions[index], expected[id], "joint " + id));
}

// Run the real generated helpers. Only ROS transports and the final-point
// Bézier planner are substituted. Reads reflect prior writes, so an inner
// scope must restore the actual outer posture rather than a fixed stand pose.
function execute(p, {mode = "normal", reportProgress = false, initial = {}, invalid = null,
    invalidAfterLean = false} = {}) {
    const {code} = core.compile(p, {reportProgress});
    const python = process.env.ROBAN_STUDIO_PYTHON || "python3";
    const script = [
        "import json, signal, sys, types",
        "mode = " + JSON.stringify(mode),
        "invalid = " + (invalid === null ? "None" : JSON.stringify(invalid)),
        "invalid_after_lean = " + (invalidAfterLean ? "True" : "False"),
        "initial = json.loads(" + JSON.stringify(JSON.stringify(initial)) + ")",
        "sent, attempted, plans, reads, sleeps, stderr, timeline = [], [], [], [], [], [], []",
        "state = dict((i, 0.0) for i in range(1, 23))",
        "state.update({13: -5.0, 14: -60.0, 15: -19.0, 16: 6.0, 17: 60.0, 18: 19.0, 19: -4.0, 20: 4.0, 21: 8.0, 22: 9.0})",
        "state.update((int(k), float(v)) for k, v in initial.items())",
        "shutdown, invalid_delivered, duration, knee_sends = [False], [False], [None], [0]",
        "rospy = types.ModuleType('rospy')",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: shutdown[0]",
        "rospy.ROSInterruptException = RuntimeError",
        "def sleep(seconds):",
        "    sleeps.append(seconds)",
        "    timeline.append(['sleep', seconds])",
        "    if seconds == 0.25:",
        "        if mode in ('interrupt', 'repeat_interrupt'): raise KeyboardInterrupt()",
        "        if mode == 'shutdown': shutdown[0] = True",
        "        if mode in ('arm_failure', 'arm_restore_fail', 'shutdown', 'reset_fail'): raise RuntimeError('arm sequence failed')",
        "rospy.sleep = sleep",
        "sys.modules['rospy'] = rospy",
        "motion = types.ModuleType('motion')",
        "bezier = types.ModuleType('motion.bezierPlan')",
        "control = types.ModuleType('motion.motionControl')",
        "class LastPointPlan(object):",
        "    def __init__(self, interval, frames, **kwargs):",
        "        plans.append(frames)",
        "        duration[0] = frames[-1][0][0]",
        "        self.end = frames[-1][0][1]",
        "    def planing(self): return False",
        "    def getTrajLen(self): return 1",
        "    def getTrajectory(self, count): return [types.SimpleNamespace(y=self.end)]",
        "def read(ids):",
        "    reads.append(list(ids))",
        "    values = [state[i] for i in ids]",
        "    after_lean = any(command['ids'] == [3, 9] for command in sent)",
        "    if invalid is not None and not invalid_delivered[0] and (not invalid_after_lean or after_lean):",
        "        invalid_delivered[0] = True",
        "        if invalid == 'missing': return values[:-1]",
        "        if invalid == 'none': return None",
        "        values[3] = float(invalid) if invalid in ('nan', 'inf', '-inf') else -101.0",
        "    return values",
        "def send(owner, ids, positions):",
        "    command = {'ids': list(ids), 'positions': list(positions), 'duration_ms': duration[0]}",
        "    attempted.append(command)",
        "    if ids == [3, 4, 5, 9, 10, 11]:",
        "        knee_sends[0] += 1",
        "        if knee_sends[0] == 1 and mode == 'down_fail': raise RuntimeError('knee descent transport failed')",
        "        if knee_sends[0] == 2:",
        "            if mode in ('restore_fail', 'arm_restore_fail'): raise RuntimeError('knee return transport failed')",
        "            if mode in ('return_stop', 'repeat_interrupt'):",
        "                signal.getsignal(signal.SIGINT)(signal.SIGINT, None)",
        "                signal.getsignal(signal.SIGINT)(signal.SIGINT, None)",
        "    sent.append(command)",
        "    timeline.append(['send', list(ids), duration[0]])",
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
        "scope = {'__name__': 'knee_bend_scope_test'}",
        "exec(sys.stdin.read(), scope)",
        "class ErrorLog(object):",
        "    def write(self, text): stderr.append(text)",
        "    def flush(self): pass",
        "sys.stderr = ErrorLog()",
        "error = None",
        "try: scope['main']()",
        "except BaseException as exc: error = {'type': type(exc).__name__, 'message': str(exc)}",
        "print(json.dumps({'sent': sent, 'attempted': attempted, 'plans': plans, 'reads': reads, 'sleeps': sleeps, 'state': state, 'error': error, 'stderr': ''.join(stderr), 'timeline': timeline}, sort_keys=True))"
    ].join("\n");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", script], {
        input: code, encoding: "utf8", timeout: 7000, stdio: ["pipe", "pipe", "pipe"]
    });
    return {result: JSON.parse(output.trim().split(/\r?\n/).at(-1)), output, code};
}

test("knee bend exposes a version-2 body region with fixed motion parameters", () => {
    const p = project(repeat(knee(wait(200))));
    p.version = 1;
    assert.equal(core.projectVersion(p), 2);
    assert.deepEqual(core.branchKeys("knee_bend"), ["body"]);
    assert.equal(core.branchName("knee_bend", "body"), "屈膝后");
    assert.deepEqual(Array.from(core.walkSteps(p.nodes)).map(node => node.type), ["start", "repeat", "knee_bend", "wait"]);
    for (const params of [{body: [], duration_ms: 1000}, {body: [], depth: 0.5}, {}])
        assert.throws(() => core.compile(project(step("knee_bend", params))));
});

test("standalone knee bend uses the existing squat legs, waits inside, and restores live legs only", () => {
    const {result, code} = execute(project(knee(rightArm(), leftArm(), claws(), wait(750))));
    assert.equal(result.error, null);
    assertPose(result.sent[0], {3: 58, 4: -98, 5: -40, 9: -58, 10: 98, 11: 40});
    assert.equal(result.sent[0].duration_ms, 800);
    assertPose(result.sent.at(-1), {3: 0, 4: 0, 5: 0, 9: 0, 10: 0, 11: 0});
    assert.equal(result.sent.at(-1).duration_ms, 1000);
    assert.deepEqual(result.sent.map(command => command.ids), [legs, [13, 14], [16, 17], [19, 20], legs]);
    assert.deepEqual(result.sleeps, [0.75], "only the editable inner wait should hold the squat");
    assert.equal(result.state[13], -30);
    assert.equal(result.state[16], 30);
    assert.equal(result.state[19], -25);
    assert.equal(result.state[20], 25);
    assert.equal(result.state[21], 8);
    assert.equal(result.state[22], 9);
    assert.match(code, /with knee_bend_pose\(\):/);
    assert.match(code, /disable_signals = True/);
    assert.equal(JSON.stringify(sourceSquat), sourceSnapshot, "the existing squat action must remain untouched");
    assert.deepEqual(sourceSquat.poses[1][0].filter((_, index) => legs.includes(index + 1)), [58, -98, -40, -58, 98, 40]);
});

test("lean containing knee bend scales six legs together and restores inner then outer live poses", () => {
    for (const reportProgress of [false, true]) {
        const {result, output} = execute(project(lean(knee(rightArm(), leftArm(), claws(), wait(750)))), {
            reportProgress, initial: {3: 6.25, 9: -7.75}
        });
        assert.equal(result.error, null);
        const d = 47 / 58;
        assert.deepEqual(result.sent.map(command => command.ids), [[3, 9], legs, [13, 14], [16, 17], [19, 20], legs, [3, 9]]);
        assertPose(result.sent[1], {3: 70, 4: -98 * d, 5: -40 * d, 9: -70, 10: 98 * d, 11: 40 * d});
        assertPose(result.sent.at(-2), {3: 23, 4: 0, 5: 0, 9: -23, 10: 0, 11: 0});
        assertPose(result.sent.at(-1), {3: 6.25, 9: -7.75});
        assert.deepEqual(result.sleeps, [0.75, 2]);
        assert.deepEqual(result.timeline.slice(-5), [["sleep", 0.75], ["send", legs, 1000], ["sleep", 2], ["send", [3, 9], 810], ["reset"]]);
        assert.equal(result.state[19], -25);
        assert.equal(result.state[20], 25);
        for (const command of result.sent) command.ids.forEach((id, index) => {
            const [low, high] = core.limits[id];
            assert.ok(command.positions[index] >= low && command.positions[index] <= high, "all commanded angles are inside limits");
        });
        if (reportProgress) assert.match(output, /"path": \["body", "0", "body", "0"\]/);
    }
});

test("asymmetric existing pitch offsets constrain one shared depth and preserve both final tilt sums", () => {
    const initial = {3: 20, 4: -10, 5: -5, 9: -26, 10: 7, 11: 3};
    const {result} = execute(project(knee(wait(100))), {initial});
    assert.equal(result.error, null);
    const d = 48 / 58;
    assertPose(result.sent[0], {3: 15 + 58 * d, 4: -98 * d, 5: -40 * d,
        9: -22 - 58 * d, 10: 98 * d, 11: 40 * d});
    const values = Object.fromEntries(result.sent[0].ids.map((id, index) => [id, result.sent[0].positions[index]]));
    near(values[3] + values[4] - values[5], 15, "right final pitch offset");
    near(values[9] + values[10] - values[11], -22, "left final pitch offset");
    assertPose(result.sent.at(-1), initial);
});

test("empty and repeated knee scopes have no automatic hold and each captures a fresh return pose", () => {
    const {result} = execute(project(knee(), knee()), {initial: {3: 4.25, 9: -5.5}});
    assert.equal(result.error, null);
    assert.deepEqual(result.sleeps, []);
    assert.deepEqual(result.sent.map(command => command.ids), [legs, legs, legs, legs]);
    for (const index of [1, 3]) assertPose(result.sent[index], {3: 4.25, 4: 0, 5: 0, 9: -5.5, 10: 0, 11: 0});
});

test("invalid captures and impossible positive depths abort before any knee command", () => {
    for (const reportProgress of [false, true]) {
        for (const invalid of ["nan", "inf", "-inf", "missing", "none", "out_of_range"]) {
            const {result} = execute(project(knee(rightArm())), {reportProgress, invalid});
            assert.ok(result.error, invalid);
            assert.deepEqual(result.sent, [], invalid + " should fail before descent or inner arms");
        }
        for (const initial of [{3: 70}, {3: 70, 5: -43}]) {
            const {result} = execute(project(knee(rightArm())), {reportProgress, initial});
            assert.ok(result.error, "zero or negative feasible depth must be rejected");
            assert.deepEqual(result.sent, []);
        }
    }
});

test("invalid inner capture unwinds the outer lean without sending a knee pose or holding two seconds", () => {
    for (const reportProgress of [false, true]) {
        const {result} = execute(project(lean(knee(rightArm()))), {
            reportProgress, invalid: "nan", invalidAfterLean: true, initial: {3: 4.5, 9: -6.5}
        });
        assert.ok(result.error);
        assert.deepEqual(result.sent.map(command => command.ids), [[3, 9], [3, 9]]);
        assertPose(result.sent.at(-1), {3: 4.5, 9: -6.5});
        assert.deepEqual(result.sleeps, []);
    }
});

test("inner errors and cooperative repeated Stop unwind six legs before the enclosing hips in both compile modes", () => {
    for (const reportProgress of [false, true]) {
        for (const mode of ["arm_failure", "interrupt", "repeat_interrupt", "return_stop"]) {
            const {result} = execute(project(lean(knee(rightArm(), claws(), wait(250)))), {
                mode, reportProgress, initial: {3: 3.5, 9: -4.5}
            });
            assert.deepEqual(result.error, mode === "arm_failure"
                ? {type: "RuntimeError", message: "arm sequence failed"}
                : {type: "SystemExit", message: "130"});
            assertPose(result.sent.at(-2), {3: 23, 4: 0, 5: 0, 9: -23, 10: 0, 11: 0});
            assertPose(result.sent.at(-1), {3: 3.5, 9: -4.5});
            assert.deepEqual(result.sleeps, [0.25]);
            assert.deepEqual(result.timeline.slice(-3), [["send", legs, 1000], ["send", [3, 9], 810], ["reset"]]);
            assert.equal(result.state[19], -25);
        }
    }
});

test("return transport failures preserve an existing inner error and still unwind the outer lean", () => {
    for (const reportProgress of [false, true]) {
        for (const mode of ["restore_fail", "arm_restore_fail"]) {
            const {result} = execute(project(lean(knee(rightArm(), wait(250)))), {mode, reportProgress});
            assert.deepEqual(result.error, {type: "RuntimeError", message: mode === "restore_fail"
                ? "knee return transport failed" : "arm sequence failed"});
            assert.deepEqual(result.attempted.slice(-2).map(command => command.ids), [legs, [3, 9]]);
            assertPose(result.sent.at(-1), {3: 0, 9: 0});
            assert.deepEqual(result.sleeps, [0.25]);
            if (mode === "arm_restore_fail") assert.match(result.stderr, /return failed; original task error preserved: knee return transport failed/);
        }
    }
});

test("failed descent still attempts the captured leg return, and ROS shutdown reports cleanup failure", () => {
    for (const reportProgress of [false, true]) {
        const descent = execute(project(knee()), {mode: "down_fail", reportProgress}).result;
        assert.deepEqual(descent.error, {type: "RuntimeError", message: "knee descent transport failed"});
        assert.deepEqual(descent.attempted.map(command => command.ids), [legs, legs]);
        assertPose(descent.sent.at(-1), {3: 0, 4: 0, 5: 0, 9: 0, 10: 0, 11: 0});
        const stopped = execute(project(lean(knee(wait(250)))), {mode: "shutdown", reportProgress}).result;
        assert.deepEqual(stopped.error, {type: "RuntimeError", message: "arm sequence failed"});
        assert.match(stopped.stderr, /ROS shutdown/);
        assert.match(stopped.stderr, /original task error preserved/);
        assert.deepEqual(stopped.sleeps, [0.25]);
    }
});

test("safe arm step modules and saved tracks are allowed within a nested knee scope", () => {
    const p = project(lean(call("knees")));
    p.modules = [moduleFor("knees", knee(call("arms"), step("call_action", {action_id: "hands"}))),
        moduleFor("arms", repeat(condition([rightArm()], [leftArm()])), claws(), wait(300))];
    p.actions = [action("hands", [19, 20])];
    const snapshot = JSON.stringify(p);
    const result = execute(p, {reportProgress: true}).result;
    assert.equal(result.error, null);
    assert.deepEqual(result.sleeps, [0.3, 2]);
    assert.ok(result.sent.some(command => JSON.stringify(command.ids) === "[13,14]"));
    assert.ok(result.sent.some(command => JSON.stringify(command.ids) === "[16,17]"));
    assert.equal(JSON.stringify(p), snapshot, "compilation must not rewrite imported module definitions");
});

test("forbidden head, legs, walking and posture commands are rejected through conditions, loops and modules", () => {
    const forbidden = [
        step("move_joint", {joint_id: 3, target_deg: 20, duration_ms: 500}),
        step("pose", {targets: [{joint_id: 22, target_deg: 0}], duration_ms: 500}),
        step("head_yaw", {target_deg: 0, duration_ms: 500}),
        step("head_pitch", {target_deg: 0, duration_ms: 500}),
        step("walk_distance", {distance_cm: 5, step_cm: 5}),
        step("turn_left", {angle_deg: 10}), knee(), lean()
    ];
    for (const bad of forbidden) {
        for (const wrapper of [child => child, child => repeat(child),
            child => repeat(condition([rightArm()], [child]))]) {
            assert.throws(() => core.compile(project(knee(wrapper(bad)))), /13 至 20|嵌套|屈膝|前倾/);
            assert.throws(() => core.compile(project(lean(knee(wrapper(bad))))), /13 至 20|嵌套|屈膝|前倾/);
        }
        const p = project(lean(knee(call("hidden"))));
        p.modules = [moduleFor("hidden", repeat(condition([rightArm()], [call("deeper")]))), moduleFor("deeper", bad)];
        assert.throws(() => core.compile(p), /13 至 20|嵌套|屈膝|前倾/);
    }
    const repeatedKnee = project(lean(call("outer")));
    repeatedKnee.modules = [moduleFor("outer", knee(call("inner"))), moduleFor("inner", repeat(knee()))];
    assert.throws(() => core.compile(repeatedKnee), /嵌套|屈膝/);
});

test("unverifiable Python, source actions and non-arm saved trajectories cannot bypass a knee scope", () => {
    const python = project(knee(call("unverified")));
    python.modules = [{...predicate(), id: "unverified", name: "unverified", returnsValue: false}];
    assert.throws(() => core.compile(python), /Python|13 至 20|静态/);
    const source = project(knee(step("source_module", {ref: "walk_backward"})));
    assert.throws(() => core.compile(source), /13 至 20|源码/);
    const saved = project(knee(step("call_action", {action_id: "bad"})));
    saved.actions = [action("bad", [19, 3])];
    assert.throws(() => core.compile(saved), /13 至 20|所有轨迹/);
});

test("real backend guard accepts read-only knee predicates and rejects forged motor declarations", () => {
    const p = project(lean(knee(step("if_bool", {condition_id: "ready", body: [rightArm()], otherwise: [claws()]}))));
    p.modules = [predicate()];
    const {code} = backendCompile(p);
    assert.match(code, /with knee_bend_pose\(\):/);
    assert.match(code, /with body_lean_pose\(\):/);
    assert.equal(execute(p, {reportProgress: true}).result.error, null);
    p.modules[0] = predicate("def ready(robot):\n    robot.move_joint(3, 23, 1000)\n    return True");
    assert.throws(() => backendCompile(p), /依赖与 Python 源码不一致/);
    p.modules[0].uses = ["move_joint"];
    assert.throws(() => core.compile(p), /只返回判断结果|不调用运动/);
});

test("unused knee modules emit no motion helper or BodyHub ownership transition", () => {
    const p = project(wait(100));
    p.modules = [moduleFor("unused", knee(rightArm()))];
    const {code, usedModules} = core.compile(p);
    assert.deepEqual(usedModules, []);
    assert.doesNotMatch(code, /knee_bend_pose|motion_control|SetBodyhubTo_setStatus|GetJointAngle/);
});
