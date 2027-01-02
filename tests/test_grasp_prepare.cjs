const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["core", "program"]) require("../frontend/" + name + ".js");
const {RobanCore: core, RobanProgram: program} = window;
const clone = value => structuredClone(value);
const step = (type, params) => ({type, params});
const prepare = overrides => step("prepare_grasp", {...core.graspPreparation, ...overrides});

function chain(steps) {
    const nodes = [step("start", {}), ...steps].map((node, i) =>
        ({...clone(node), id: "node_" + i, x: i * 196, y: 0}));
    return {nodes, edges: nodes.slice(1).map((n, i) => ({from: nodes[i].id, to: n.id}))};
}

function project(steps, modules = []) {
    return {version: 1, name: "肩部取物准备测试", actions: [], modules, ...chain(steps)};
}

// Execute the generated program with isolated ROS/motion substitutes. The real
// move_to/play_tracks path remains intact, so we inspect emitted servo IDs rather
// than merely looking for shoulder numbers somewhere in the Python source.
function commands(p, reportProgress = false) {
    const {code} = core.compile(p, {reportProgress});
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", [
        "import json, sys, types",
        "sent = []",
        "rospy = types.ModuleType('rospy')",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: False",
        "rospy.sleep = lambda seconds: None",
        "rospy.ROSInterruptException = RuntimeError",
        "sys.modules['rospy'] = rospy",
        "motion = types.ModuleType('motion')",
        "bezier = types.ModuleType('motion.bezierPlan')",
        "control = types.ModuleType('motion.motionControl')",
        "class LastPointPlan(object):",
        "    def __init__(self, interval, frames, **kwargs):",
        "        self.end = frames[-1][0][1]",
        "    def planing(self):",
        "        return False",
        "    def getTrajLen(self):",
        "        return 1",
        "    def getTrajectory(self, count):",
        "        return [types.SimpleNamespace(y=self.end)]",
        "bezier.BezierPlan = LastPointPlan",
        "bezier.toKeyFrames = lambda frames: frames",
        "control.GetJointAngle = lambda ids: [0.0 for unused in ids]",
        "control.SetBodyhubTo_setStatus = lambda owner: True",
        "control.ResetBodyhub = lambda: True",
        "control.WaitTrajectoryExecute = lambda *args: None",
        "control.SendJointCommand = lambda owner, ids, positions: sent.append({'owner': owner, 'ids': list(ids), 'positions': list(positions)})",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "scope = {'__name__': 'grasp_prepare_test'}",
        "exec(sys.stdin.read(), scope)",
        "scope['main']()",
        "print(json.dumps(sent, sort_keys=True))"
    ].join("\n")], {input: code, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "pipe"]});
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

test("grasp preparation defaults describe a small right-shoulder movement", () => {
    assert.deepEqual(core.graspPreparation,
        {arm: "right", pitch_deg: -3.2, roll_deg: -60.558838, duration_ms: 3000});
    assert.ok(Object.isFrozen(core.graspPreparation));
    const p = project([prepare()]);
    assert.doesNotThrow(() => core.validateProject(p));
    assert.deepEqual(core.shoulderTargets(p.nodes[1].params), [
        {joint_id: 13, target_deg: -3.2}, {joint_id: 14, target_deg: -60.558838}
    ]);
});

test("generated movement commands contain only the selected shoulder pair", () => {
    for (const [arm, pitch_deg, roll_deg, ids] of [
        ["right", -12.5, -57.6, [13, 14]],
        ["left", 12.5, 57.6, [16, 17]]
    ]) {
        const p = project([prepare({arm, pitch_deg, roll_deg})]);
        for (const reportProgress of [false, true]) {
            const sent = commands(p, reportProgress);
            assert.deepEqual(sent, [{owner: 2, ids, positions: [pitch_deg, roll_deg]}]);
            assert.ok(sent.every(command => command.ids.every(id => ids.includes(id))),
                "must not send elbow, gripper, head, leg or opposite-arm targets");
            const {code} = core.compile(p, {reportProgress});
            assert.doesNotMatch(code, /def play_course_poses|from lejufunc import client_action/);
        }
    }
});

test("switching arms mirrors shoulder angles once and preserves duration", () => {
    const params = {...core.graspPreparation, pitch_deg: -24.75, roll_deg: -48.5, duration_ms: 4210};
    const original = clone(params);
    assert.equal(core.switchGraspArm(params, "right"), params);
    assert.deepEqual(params, original);
    assert.equal(core.switchGraspArm(params, "left"), params);
    assert.deepEqual(params, {arm: "left", pitch_deg: 24.75, roll_deg: 48.5, duration_ms: 4210});
    assert.deepEqual(core.shoulderTargets(params), [
        {joint_id: 16, target_deg: 24.75}, {joint_id: 17, target_deg: 48.5}
    ]);
    core.switchGraspArm(params, "left");
    assert.equal(params.pitch_deg, 24.75);
    core.switchGraspArm(params, "right");
    assert.deepEqual(params, original);
    assert.throws(() => core.switchGraspArm(params, "both"));
    assert.throws(() => core.shoulderTargets({...params, arm: "both"}));
});

test("shoulder limits remain valid after mirroring between robot sides", () => {
    for (const [pitch_deg, roll_deg] of [[-160, -85], [90, 28]]) {
        const params = {...core.graspPreparation, pitch_deg, roll_deg};
        assert.doesNotThrow(() => core.validateProject(project([prepare(params)])));
        core.switchGraspArm(params, "left");
        assert.doesNotThrow(() => core.validateProject(project([prepare(params)])));
    }
});

test("invalid arms, angles, durations and concealed motion fields are rejected", () => {
    const invalid = [
        {arm: "both"}, {arm: "RIGHT"}, {arm: null}, {arm: 13},
        {pitch_deg: -160.01}, {pitch_deg: 90.01}, {roll_deg: -85.01}, {roll_deg: 28.01},
        {arm: "left", pitch_deg: -90.01}, {arm: "left", pitch_deg: 160.01},
        {arm: "left", pitch_deg: 3.2, roll_deg: -28.01},
        {arm: "left", pitch_deg: 3.2, roll_deg: 85.01},
        {pitch_deg: NaN}, {pitch_deg: Infinity}, {roll_deg: -Infinity},
        {pitch_deg: "-3.2"}, {roll_deg: true},
        {duration_ms: 0}, {duration_ms: -10}, {duration_ms: 3001},
        {duration_ms: 3000.5}, {duration_ms: "3000"}, {duration_ms: true}, {duration_ms: Infinity},
        {targets: [{joint_id: 15, target_deg: -20}]}, {joint_id: 19},
        {hold_ms: 1000}, {return_pose: true}
    ];
    for (const overrides of invalid) {
        assert.throws(() => core.validateProject(project([prepare(overrides)])),
            "unexpectedly accepted " + JSON.stringify(overrides));
    }
    for (const missing of ["arm", "pitch_deg", "roll_deg", "duration_ms"]) {
        const node = prepare();
        delete node.params[missing];
        assert.throws(() => core.validateProject(project([node])), "missing " + missing);
    }
});

test("nested branch and module calls preserve shoulder-only commands", () => {
    const modules = [
        {id: "pick_right", name: "右肩准备", ...chain([prepare()])},
        {id: "pick_left", name: "左肩准备", ...chain([
            prepare({arm: "left", pitch_deg: 3.4, roll_deg: 60.558838})
        ])}
    ];
    const p = project([step("repeat", {count: 2, body: [step("if_bool", {
        operand: "iteration", operator: "==", threshold: 1,
        body: [step("call_module", {module_id: "pick_right"})],
        otherwise: [step("call_module", {module_id: "pick_left"})]
    })]})], modules);
    for (const reportProgress of [false, true]) {
        assert.deepEqual(commands(p, reportProgress), [
            {owner: 2, ids: [13, 14], positions: [-3.2, -60.558838]},
            {owner: 2, ids: [16, 17], positions: [3.4, 60.558838]}
        ]);
    }
});

test("project round trips retain independently editable preparation values", () => {
    const p = project([
        prepare({pitch_deg: -16.1, roll_deg: -52.25, duration_ms: 3700}),
        prepare({arm: "left", pitch_deg: 21.2, roll_deg: 42.5, duration_ms: 4500})
    ]);
    const restored = JSON.parse(JSON.stringify(p));
    assert.deepEqual(restored, p);
    assert.equal(core.compile(restored).code, core.compile(p).code);
    restored.nodes[1].params.pitch_deg = -18;
    assert.equal(restored.nodes[2].params.pitch_deg, 21.2);
    assert.equal(p.nodes[1].params.pitch_deg, -16.1);
    assert.equal(core.graspPreparation.pitch_deg, -3.2);
});

test("program prepare and fromCanvas expose exactly the editable shoulder arguments", () => {
    const draft = {kind: "program", name: "可调肩部", modules: [], steps: [
        prepare(),
        step("repeat", {count: 2, body: [prepare({arm: "left", pitch_deg: 3.2, roll_deg: 60.558838})]})
    ]};
    const plan = program.prepare(clone(draft), [], []);
    const instantiated = program.instantiate(plan, () => { throw Error("no new resource IDs needed"); });
    const p = project(instantiated.steps, instantiated.modules);
    const {ordered} = core.compile(p);
    const canvas = program.fromCanvas(ordered);
    assert.deepEqual(canvas.steps, draft.steps);
    assert.deepEqual(program.prepare(canvas, [], []).steps, draft.steps);
    assert.deepEqual(Object.keys(canvas.steps[0].params).sort(),
        ["arm", "pitch_deg", "roll_deg", "duration_ms"].sort());
    const hidden = clone(draft);
    hidden.steps[0].params.targets = [{joint_id: 19, target_deg: -25}];
    assert.throws(() => program.prepare(hidden, [], []));
    const invalid = clone(draft);
    invalid.steps[0].params.arm = "both";
    assert.throws(() => program.prepare(invalid, [], []));
});
