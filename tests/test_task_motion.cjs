const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["core", "program"]) require("../frontend/" + name + ".js");
const {RobanCore: core, RobanProgram: program} = window;
const clone = value => structuredClone(value);
const step = (type, params) => ({type, params});
const motion = (type, overrides = {}) => step(type, {...core.taskMotionDefaults(type), ...overrides});

function chain(steps) {
    const nodes = [step("start", {}), ...steps].map((node, i) =>
        ({...clone(node), id: "node_" + i, x: i * 196, y: 0}));
    return {nodes, edges: nodes.slice(1).map((n, i) => ({from: nodes[i].id, to: n.id}))};
}

function project(steps, modules = []) {
    return {version: 1, name: "取放任务动作测试", actions: [], modules, ...chain(steps)};
}

// Execute the generated, unmodified move_to/play_tracks runtime. Only the ROS
// transports and Bézier planner are replaced, so the observed servo selection
// and live starting angles come from the actual compiler/runtime code.
function execute(p, reportProgress = false) {
    const {code} = core.compile(p, {reportProgress});
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", [
        "import json, sys, types",
        "sent, plans, reads, turns = [], [], [], []",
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
        "def read(ids):",
        "    reads.append(list(ids))",
        "    return [({19: -5.25, 20: 6.75, 21: 7.25, 22: -4.5}.get(i, 0.0)) for i in ids]",
        "bezier.BezierPlan = LastPointPlan",
        "bezier.toKeyFrames = lambda frames: frames",
        "control.GetJointAngle = read",
        "control.SetBodyhubTo_setStatus = lambda owner: True",
        "control.ResetBodyhub = lambda: True",
        "control.WaitTrajectoryExecute = lambda *args: None",
        "control.SendJointCommand = lambda owner, ids, positions: sent.append({'owner': owner, 'ids': list(ids), 'positions': list(positions)})",
        "bodyhub = types.ModuleType('motion.bodyhub_client')",
        "class FakeBody(object):",
        "    def __init__(self, owner): self.owner = owner",
        "    def walk(self): return True",
        "    def walking(self, x, y, a): turns.append([x, y, a]); return 0",
        "    def wait_walking_done(self): pass",
        "bodyhub.BodyhubClient = FakeBody",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "sys.modules['motion.bodyhub_client'] = bodyhub",
        "scope = {'__name__': 'task_motion_test'}",
        "exec(sys.stdin.read(), scope)",
        "scope['main']()",
        "print(json.dumps({'sent': sent, 'plans': plans, 'reads': reads, 'turns': turns}, sort_keys=True))"
    ].join("\n")], {input: code, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "pipe"]});
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

test("task-motion templates return independent values and fixed servo mappings", () => {
    assert.deepEqual(core.taskMotionTypes, ["head_yaw", "head_pitch", "gripper"]);
    assert.ok(Object.isFrozen(core.taskMotionTypes));
    for (const type of core.taskMotionTypes) {
        const first = core.taskMotionDefaults(type), second = core.taskMotionDefaults(type);
        assert.notEqual(first, second);
        first.duration_ms = 5000;
        assert.equal(second.duration_ms, type === "gripper" ? 1500 : 1000);
        assert.doesNotThrow(() => core.validateProject(project([motion(type)])));
    }
    assert.deepEqual(core.taskMotionTargets("head_yaw", {target_deg: 12.25}), [{joint_id: 21, target_deg: 12.25}]);
    assert.deepEqual(core.taskMotionTargets("head_pitch", {target_deg: -8.5}), [{joint_id: 22, target_deg: -8.5}]);
    assert.throws(() => core.taskMotionDefaults("move_joint"));
    assert.throws(() => core.taskMotionTargets("head_roll", {}));
    assert.throws(() => core.taskMotionTargets("gripper", {hand: "invalid"}));
});

test("head actions start at actual current angles and send only their fixed servo", () => {
    for (const [type, id, target, origin] of [
        ["head_yaw", 21, 23.75, 7.25], ["head_pitch", 22, -12.25, -4.5]
    ]) {
        for (const reportProgress of [false, true]) {
            const result = execute(project([motion(type, {target_deg: target, duration_ms: 2370})]), reportProgress);
            assert.deepEqual(result.sent, [{owner: 2, ids: [id], positions: [target]}]);
            assert.deepEqual(result.reads, [Array.from({length: 22}, (_, i) => i + 1)]);
            assert.deepEqual(result.plans, [[[[0, origin], [0, 0], [0, 0]], [[2370, target], [0, 0], [0, 0]]]]);
        }
    }
});

test("right, left and both grippers command only selected hands without shoulder or head changes", () => {
    for (const [hand, ids, positions, origins] of [
        ["right", [19], [-25.5], [-5.25]],
        ["left", [20], [24.25], [6.75]],
        ["both", [19, 20], [-25.5, 24.25], [-5.25, 6.75]]
    ]) {
        for (const reportProgress of [false, true]) {
            const p = project([motion("gripper", {hand, right_deg: -25.5, left_deg: 24.25, duration_ms: 1870})]);
            const result = execute(p, reportProgress);
            assert.deepEqual(result.sent, [{owner: 2, ids, positions}]);
            assert.deepEqual(result.plans.map(frames => [frames[0][0][1], frames.at(-1)[0]]),
                origins.map((origin, i) => [origin, [1870, positions[i]]]));
            const {code} = core.compile(p, {reportProgress});
            assert.doesNotMatch(code, /def play_course_poses|from lejufunc import client_action/);
        }
    }
});

test("left turn validates 0-90 degrees and uses at most 10-degree walking steps", () => {
    for (const angle_deg of [0, 10, 25.5, 90]) {
        assert.doesNotThrow(() => core.validateProject(project([step("turn_left", {angle_deg})])));
    }
    for (const angle_deg of [-0.1, 90.1, NaN, Infinity, -Infinity, "30", true, null]) {
        assert.throws(() => core.validateProject(project([step("turn_left", {angle_deg})])), `angle ${angle_deg}`);
    }
    assert.throws(() => core.validateProject(project([step("turn_left", {})])));
    assert.throws(() => core.validateProject(project([step("turn_left", {angle_deg: 10, duration_ms: 1000})])));
    for (const [angle_deg, stepDeg] of [[0, 0], [10, 10], [25.5, 8.5], [90, 10]]) {
        const expected = angle_deg === 0 ? [] :
            Array.from({length: Math.ceil(angle_deg / 10)}, () => [0.0, 0.0, stepDeg]);
        for (const reportProgress of [false, true]) {
            const result = execute(project([step("turn_left", {angle_deg})]), reportProgress);
            assert.deepEqual(result.turns, expected);
            assert.deepEqual(result.sent, []);
        }
    }
    const draft = {kind: "program", name: "左转测试", modules: [], steps: [step("turn_left", {angle_deg: 45})]};
    assert.doesNotThrow(() => program.prepare(clone(draft), [], []));
});

test("joint limits, finite numbers, complete fields and motion tick durations are enforced", () => {
    for (const [type, field, values] of [
        ["head_yaw", "target_deg", [-85.01, 85.01, NaN, Infinity, -Infinity, "0", true]],
        ["head_pitch", "target_deg", [-20.01, 30.01, NaN, Infinity, -Infinity, "0", true]],
        ["gripper", "right_deg", [-35.01, 0.01, NaN, Infinity, -Infinity, "-25", true]],
        ["gripper", "left_deg", [-0.01, 35.01, NaN, Infinity, -Infinity, "25", false]]
    ]) {
        for (const value of values) {
            // The invalid gripper field is deliberately inactive in this test.
            const hand = field === "right_deg" ? "left" : "right";
            const overrides = type === "gripper" ? {hand, [field]: value} : {[field]: value};
            assert.throws(() => core.validateProject(project([motion(type, overrides)])), `${type}.${field}: ${value}`);
        }
    }
    for (const type of core.taskMotionTypes) {
        for (const duration_ms of [0, -10, 1001, 1000.5, "1000", true, NaN, Infinity]) {
            assert.throws(() => core.validateProject(project([motion(type, {duration_ms})])));
        }
        for (const key of Object.keys(core.taskMotionDefaults(type))) {
            const node = motion(type);
            delete node.params[key];
            assert.throws(() => core.validateProject(project([node])), `missing ${type}.${key}`);
        }
    }
    for (const [type, target_deg] of [["head_yaw", -85], ["head_yaw", 85], ["head_pitch", -20], ["head_pitch", 30]]) {
        assert.doesNotThrow(() => core.validateProject(project([motion(type, {target_deg})])));
    }
    for (const [right_deg, left_deg] of [[-35, 0], [0, 35]]) {
        assert.doesNotThrow(() => core.validateProject(project([motion("gripper", {hand: "both", right_deg, left_deg})])));
    }
});

test("concealed servo targets and invalid hand values are rejected rather than changing motion scope", () => {
    for (const type of core.taskMotionTypes) {
        for (const extra of [
            {joint_id: 1}, {targets: [{joint_id: 1, target_deg: 5}]},
            {arm: "left"}, {hold_ms: 1000}, {return_pose: true}
        ]) {
            assert.throws(() => core.validateProject(project([motion(type, extra)])));
        }
    }
    for (const hand of ["RIGHT", "Left", "all", "", null, 19, true]) {
        assert.throws(() => core.validateProject(project([motion("gripper", {hand})])));
    }
});

test("nested modules, repeat and branches keep each task action's selected servo scope", () => {
    const modules = [
        {id: "look", name: "对准视线", ...chain([
            motion("head_yaw", {target_deg: -18.75}), motion("head_pitch", {target_deg: 11.25})
        ])},
        {id: "grip", name: "闭合右手", ...chain([motion("gripper", {right_deg: -25})])}
    ];
    const p = project([step("repeat", {count: 2, body: [step("if_bool", {
        operand: "iteration", operator: "==", threshold: 1,
        body: [step("call_module", {module_id: "look"})],
        otherwise: [step("call_module", {module_id: "grip"})]
    })]})], modules);
    for (const reportProgress of [false, true]) {
        assert.deepEqual(execute(p, reportProgress).sent, [
            {owner: 2, ids: [21], positions: [-18.75]},
            {owner: 2, ids: [22], positions: [11.25]},
            {owner: 2, ids: [19], positions: [-25]}
        ]);
    }
});

test("JSON project round trips preserve task values, independent instances and no implicit return", () => {
    const p = project([
        motion("head_yaw", {target_deg: -25, duration_ms: 2130}),
        motion("head_yaw", {target_deg: 12, duration_ms: 1240}),
        motion("head_pitch", {target_deg: -10}),
        motion("gripper", {hand: "left", right_deg: -30, left_deg: 24.5})
    ]);
    const restored = JSON.parse(JSON.stringify(p));
    assert.deepEqual(restored, p);
    assert.equal(core.compile(restored).code, core.compile(p).code);
    restored.nodes[1].params.target_deg = -26;
    assert.equal(restored.nodes[2].params.target_deg, 12);
    assert.equal(p.nodes[1].params.target_deg, -25);
    assert.deepEqual(execute(restored).sent, [
        {owner: 2, ids: [21], positions: [-26]},
        {owner: 2, ids: [21], positions: [12]},
        {owner: 2, ids: [22], positions: [-10]},
        {owner: 2, ids: [20], positions: [24.5]}
    ]);
});

test("Program prepare, instantiate and fromCanvas round trip new motion fields and reject injection", () => {
    const draft = {kind: "program", name: "取放可调动作", modules: [], steps: [
        motion("head_yaw", {target_deg: 14}),
        step("repeat", {count: 2, body: [motion("head_pitch", {target_deg: -12}),
            motion("gripper", {hand: "both", right_deg: -25, left_deg: 21})]})
    ]};
    const plan = program.prepare(clone(draft), [], []);
    const instantiated = program.instantiate(plan, () => { throw Error("no new resource IDs needed"); });
    const {ordered} = core.compile(project(instantiated.steps, instantiated.modules));
    const canvas = program.fromCanvas(ordered);
    assert.deepEqual(canvas.steps, draft.steps);
    assert.deepEqual(program.prepare(canvas, [], []).steps, draft.steps);
    assert.deepEqual(Object.keys(canvas.steps[0].params).sort(), ["duration_ms", "target_deg"]);
    for (const type of core.taskMotionTypes) {
        const invalid = {kind: "program", name: "无效参数", modules: [], steps: [motion(type, {joint_id: 1})]};
        assert.throws(() => program.prepare(invalid, [], []));
    }
    const invalid = clone(draft);
    invalid.steps[1].params.body[1].params.left_deg = 36;
    assert.throws(() => program.prepare(invalid, [], []));

    const modular = {kind: "program", name: "动作封装", modules: [{
        id: "pick", name: "取物", kind: "steps", steps: draft.steps
    }], steps: [step("call_module", {module_id: "pick"})]};
    const result = program.instantiate(program.prepare(modular, [], []), () => "task_module_1");
    assert.equal(result.steps[0].params.module_id, "task_module_1");
    assert.deepEqual(result.modules[0].nodes.slice(1).map(({type, params}) => ({type, params})), draft.steps);
    assert.doesNotThrow(() => core.validateProject(project(result.steps, result.modules)));
});
