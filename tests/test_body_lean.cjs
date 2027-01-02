const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["python-guard", "python-robot", "core", "flow", "program", "presets", "examples",
    "course-data", "course-examples", "course-sources", "course-groups"]) {
    require("../frontend/" + name + ".js");
}
const {RobanCore: core} = window;
const groups = window.RobanCourseGroups;

function projectFor(template) {
    const p = {modules: [], actions: []};
    const moduleId = groups.include(p.modules, template, () => "lean_module");
    const nodes = [{type: "start", params: {}, id: "0", x: 0, y: 0},
        {type: "call_module", params: {module_id: moduleId}, id: "1", x: 196, y: 0}];
    return {version: 1, name: "身体前倾", actions: [], modules: p.modules,
        nodes, edges: [{from: "0", to: "1"}]};
}

// Run the generated program against the same play_tracks runtime, replacing only
// the ROS transports and Bézier planner. The live starting angles and the servo
// selection therefore come from the real compiler.
function execute(project) {
    const {code} = core.compile(project);
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", [
        "import json, sys, types",
        "sent, plans, reads, sleeps = [], [], [], []",
        "rospy = types.ModuleType('rospy')",
        "rospy.init_node = lambda *args, **kwargs: None",
        "rospy.is_shutdown = lambda: False",
        "rospy.sleep = lambda seconds: sleeps.append(seconds)",
        "rospy.ROSInterruptException = RuntimeError",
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
        "    current = {3: 19.25, 9: -19.25}",
        "    return [current.get(i, 0.0) for i in ids]",
        "bezier.BezierPlan = LastPointPlan",
        "bezier.toKeyFrames = lambda frames: frames",
        "control.GetJointAngle = read",
        "control.SetBodyhubTo_setStatus = lambda owner: True",
        "control.ResetBodyhub = lambda: True",
        "control.WaitTrajectoryExecute = lambda *args: None",
        "control.SendJointCommand = lambda owner, ids, positions: sent.append({'owner': owner, 'ids': list(ids), 'positions': list(positions)})",
        "sys.modules['motion'] = motion",
        "sys.modules['motion.bezierPlan'] = bezier",
        "sys.modules['motion.motionControl'] = control",
        "scope = {'__name__': 'body_lean_test'}",
        "exec(sys.stdin.read(), scope)",
        "scope['main']()",
        "print(json.dumps({'sent': sent, 'plans': plans, 'reads': reads, 'sleeps': sleeps}, sort_keys=True))"
    ].join("\n")], {input: code, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "pipe"]});
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

test("the body-lean template inserts a one-degree relative scope with a fixed hold and live hip return", () => {
    const template = groups.sections.flatMap(section => section.entries)
        .find(entry => entry.name === "身体前倾");
    assert.ok(template, "缺少身体前倾动作组");
    assert.equal(template.courseId, "task_body_lean");
    assert.ok(groups.sections.find(section => section.label === "取放任务").entries.includes(template));
    assert.equal(template.nativeType, "body_lean");
    assert.deepEqual(template.steps, [{type: "body_lean", params: {offset_deg: 1, body: []}}]);

    const project = projectFor(template);
    const {code} = core.compile(project);
    assert.match(code, /with body_lean_pose\(1\):/);
    assert.doesNotMatch(code, /16\.5/);

    const result = execute(project);
    assert.deepEqual(result.sent, [
        {owner: 2, ids: [3, 9], positions: [20.25, -20.25]},
        {owner: 2, ids: [3, 9], positions: [19.25, -19.25]}
    ]);
    assert.deepEqual(result.sleeps, [2]);
    assert.equal(result.plans.length, 4);
    assert.deepEqual(result.plans[0][0], [[0, 19.25], [0, 0], [0, 0]]);
    assert.deepEqual(result.plans[0][1], [[1500, 20.25], [0, 0], [0, 0]]);
    assert.deepEqual(result.plans[1][0], [[0, -19.25], [0, 0], [0, 0]]);
    assert.deepEqual(result.plans[1][1], [[1500, -20.25], [0, 0], [0, 0]]);
    assert.deepEqual(result.plans[2].at(-1), [[810, 19.25], [0, 0], [0, 0]]);
});

test("existing saved hip-track groups are preserved rather than silently converted to the new scope", () => {
    const template = groups.sections.flatMap(section => section.entries)
        .find(entry => entry.courseId === "task_body_lean");
    const legacy = {...template, nativeType: undefined, steps: [
        {type: "track_keyframe", params: {time_ms: 1500, points: {
            "3": [23, [-450, 0], [297, 0]], "9": [-23, [-450, 0], [297, 0]]}}},
        {type: "track_keyframe", params: {time_ms: 2490, points: {
            "3": [23, [-297, 0], [243, 0]], "9": [-23, [-297, 0], [243, 0]]}}},
        {type: "track_keyframe", params: {time_ms: 3300, points: {
            "3": [16.5, [-243, 0], [0, 0]], "9": [-16.5, [-243, 0], [0, 0]]}}}
    ]};
    const p = projectFor(legacy);
    const saved = JSON.parse(JSON.stringify(p));
    assert.equal(groups.include(p.modules, template, () => { throw new Error("unexpected replacement"); }), "lean_module");
    assert.deepEqual(JSON.parse(JSON.stringify(p)), saved);
    const listed = groups.catalogue(p.modules).find(section => section.label === "取放任务").entries;
    assert.ok(listed.includes(template));
    assert.ok(listed.includes(p.modules[0]));
    const {code} = core.compile(p);
    assert.doesNotMatch(code, /body_lean_pose/);
    const result = execute(p);
    assert.deepEqual(result.sent, [{owner: 2, ids: [3, 9], positions: [16.5, -16.5]}]);
    assert.deepEqual(result.sleeps, []);
    assert.deepEqual(result.plans[0][0], [[0, 19.25], [0, 0], [0, 0]]);
    assert.deepEqual(result.plans[0].at(-1), [[3300, 16.5], [-243, 0], [0, 0]]);
});
