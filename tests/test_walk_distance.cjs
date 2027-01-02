const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["core", "program"]) require("../frontend/" + name + ".js");
const {RobanCore: core, RobanProgram: program} = window;
const clone = value => structuredClone(value);
const step = (type, params) => ({type, params});
const walk = (overrides = {}) => step("walk_distance", {...core.walkDistanceDefaults, ...overrides});

const INIT_POSE = [0, -1.81067, 19.2848, -34.5006, -15.2158, -1.81067, 0, 1.81067,
    -19.2848, 34.5006, 15.2158, 1.81067, 0, -70, -15, 0, 70, 15, 0, 0, 0, 0];

function project(steps, modules = []) {
    const nodes = [step("start", {}), ...steps].map((node, i) =>
        ({...clone(node), id: "node_" + i, x: i * 196, y: 0}));
    return {version: 1, name: "可变距离行走测试", actions: [], modules,
        nodes, edges: nodes.slice(1).map((n, i) => ({from: nodes[i].id, to: n.id}))};
}

// Run the generated walk_forward/restore code with a fake classic BodyHub that
// resets all 22 joints to the startup pose whenever it enters or leaves walking
// mode, and records both the walking commands and any pose-restore commands.
function execute(p, initial) {
    const {code} = core.compile(p);
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const script = [
        "import json, sys, types",
        "sent, plans, turns, reads = [], [], [], []",
        "init_pose = " + JSON.stringify(INIT_POSE),
        "initial = " + JSON.stringify(initial || {}),
        "state = list(init_pose)",
        "for jid, value in initial.items(): state[int(jid) - 1] = value",
        "walking = [False]",
        "def reset_state():",
        "    for i, value in enumerate(init_pose): state[i] = value",
        "def read(ids):",
        "    reads.append(list(ids))",
        "    return [state[i - 1] for i in ids]",
        "def set_status(owner):",
        "    if walking[0]:",
        "        walking[0] = False",
        "        reset_state()",
        "    return True",
        "def send(owner, ids, positions):",
        "    sent.append({'owner': owner, 'ids': list(ids), 'positions': list(positions)})",
        "    for i, jid in enumerate(ids): state[jid - 1] = positions[i]",
        "rospy = types.ModuleType('rospy')",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: False",
        "rospy.sleep = lambda seconds: None",
        "rospy.ROSInterruptException = RuntimeError",
        "sys.modules['rospy'] = rospy",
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
        "control.SetBodyhubTo_setStatus = set_status",
        "control.ResetBodyhub = lambda: True",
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
        "        return 0",
        "    def wait_walking_done(self): pass",
        "bodyhub.BodyhubClient = FakeBody",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "sys.modules['motion.bodyhub_client'] = bodyhub",
        "scope = {'__name__': 'walk_distance_test'}",
        "exec(sys.stdin.read(), scope)",
        "scope['main']()",
        "print(json.dumps({'sent': sent, 'plans': plans, 'turns': turns, 'reads': reads}, sort_keys=True))"
    ].join("\n");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", script],
        {input: code, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "pipe"]});
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

test("variable-distance walking validates distance, step and integer-multiple rule", () => {
    assert.deepEqual({...core.walkDistanceDefaults}, {distance_cm: 22, step_cm: 5.5});
    for (const [distance_cm, step_cm] of [
        [22, 5.5], [30, 5], [0, 5.5], [0.3, 0.1], [7, 7], [0.7, 0.1]
    ]) {
        assert.doesNotThrow(() => core.validateProject(project([walk({distance_cm, step_cm})])),
            `${distance_cm} / ${step_cm} 应合法`);
    }
    assert.throws(() => core.validateProject(project([walk({distance_cm: 22, step_cm: 5})])), /整除/);
    assert.throws(() => core.validateProject(project([walk({distance_cm: 30, step_cm: 5.5})])), /整除/);
    assert.throws(() => core.validateProject(project([walk({distance_cm: 10, step_cm: 3})])), /整除/);
    assert.throws(() => core.validateProject(project([walk({distance_cm: 22, step_cm: 0})])), /步幅/);
    assert.throws(() => core.validateProject(project([walk({distance_cm: 22, step_cm: 7.1})])), /步幅/);
    assert.throws(() => core.validateProject(project([walk({distance_cm: 22, step_cm: 0.05})])), /步幅/);
    for (const bad of [-5.5, NaN, Infinity, -Infinity, "22", true, null, undefined]) {
        assert.throws(() => core.validateProject(project([walk({distance_cm: bad})])), `distance ${bad}`);
    }
    for (const bad of [NaN, Infinity, "5.5", true, null, undefined]) {
        assert.throws(() => core.validateProject(project([walk({step_cm: bad})])), `step ${bad}`);
    }
    assert.throws(() => core.validateProject(project([step("walk_distance", {})])));
    assert.throws(() => core.validateProject(project([step("walk_distance", {distance_cm: 22})])));
    assert.throws(() => core.validateProject(project([step("walk_distance", {step_cm: 5.5})])));
    assert.throws(() => core.validateProject(project([walk({duration_ms: 1000})])), /只能设置距离和步幅/);
    assert.throws(() => core.validateProject(project([walk({speed: 1})])), /只能设置距离和步幅/);
});

test("variable-distance walking sends one step command per step and restores the pre-walk pose", () => {
    const initial = {3: 23.0, 9: -23.0, 19: -20.0, 21: -15.0};
    for (const [distance_cm, step_cm, step_m, count] of [[22, 5.5, 0.055, 4], [30, 5, 0.05, 6], [0.3, 0.1, 0.001, 3]]) {
        const result = execute(project([walk({distance_cm, step_cm})]), initial);
        assert.deepEqual(result.turns, Array.from({length: count}, () => [step_m, 0.0, 0.0]),
            `${distance_cm}/${step_cm} 的步数或步长不正确`);
        // Save reads all 22 joints before walking; restore compares them after,
        // and play_tracks reads the live angles again to start the restore path.
        const allJoints = Array.from({length: 22}, (_, i) => i + 1);
        assert.deepEqual(result.reads, [allJoints, allJoints, allJoints]);
        assert.equal(result.sent.length, 1, "应只恢复与行走前不同的关节");
        assert.deepEqual(result.sent[0], {owner: 2, ids: [3, 9, 19, 21], positions: [23.0, -23.0, -20.0, -15.0]});
        assert.equal(result.plans.length, 4);
        assert.equal(result.plans[0][0][0][0], 0);
        assert.deepEqual(result.plans[0][1][0], [1500, 23.0]);
    }
});

test("variable-distance walking sends no command when distance is zero", () => {
    const result = execute(project([walk({distance_cm: 0, step_cm: 5.5})]), {19: -20.0});
    assert.deepEqual(result.turns, []);
    assert.deepEqual(result.sent, []);
    assert.deepEqual(result.plans, []);
    assert.deepEqual(result.reads, []);
});

test("variable-distance walking compiles only its forward helper and is accepted by program preparation", () => {
    const {code} = core.compile(project([walk({distance_cm: 30, step_cm: 5})]));
    assert.match(code, /def walk_forward\(distance_cm, step_cm\):/);
    assert.match(code, /walk_forward\(30, 5\)/);
    assert.doesNotMatch(code, /def walk_turn_left/);
    const repeated = {version: 1, name: "循环行走", actions: [], modules: [],
        nodes: [{type: "start", params: {}, id: "0", x: 0, y: 0},
            {type: "repeat", params: {count: 2, body: [walk({distance_cm: 30, step_cm: 5})]}, id: "1", x: 196, y: 0}],
        edges: [{from: "0", to: "1"}]};
    const nested = core.compile(repeated).code;
    assert.match(nested, /def walk_forward\(distance_cm, step_cm\):/);
    assert.match(nested, /walk_forward\(30, 5\)/);
    for (const params of [{distance_cm: 22, step_cm: 5.5}, {distance_cm: 30, step_cm: 5},
        {distance_cm: 0, step_cm: 5.5}]) {
        const draft = {kind: "program", name: "可变距离行走", modules: [], steps: [step("walk_distance", params)]};
        assert.doesNotThrow(() => program.prepare(clone(draft), [], []), JSON.stringify(params));
    }
    for (const params of [{distance_cm: 22, step_cm: 5}, {distance_cm: 22, step_cm: 7.1},
        {distance_cm: 22, step_cm: 5.5, duration_ms: 1000}]) {
        const draft = {kind: "program", name: "非法行走", modules: [], steps: [step("walk_distance", params)]};
        assert.throws(() => program.prepare(clone(draft), [], []), JSON.stringify(params));
    }
});
