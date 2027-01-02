const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");

global.window = {};
for (const name of ["python-guard", "python-robot", "core"]) require("../frontend/" + name + ".js");
const {RobanCore: core} = window;

const INIT_POSE = [0, -1.81067, 19.2848, -34.5006, -15.2158, -1.81067, 0, 1.81067,
    -19.2848, 34.5006, 15.2158, 1.81067, 0, -70, -15, 0, 70, 15, 0, 0, 0, 0];

function turnProject(angleDeg) {
    return {
        version: 1, name: "左转恢复测试", actions: [], modules: [],
        nodes: [{type: "start", params: {}, id: "0", x: 0, y: 0},
            {type: "turn_left", params: {angle_deg: angleDeg}, id: "1", x: 196, y: 0}],
        edges: [{from: "0", to: "1"}]
    };
}

// Run a generated program with a fake BodyHub that behaves like the classic
// node: entering or leaving walking mode sends all joints back to the startup
// pose. The mock records any joint commands sent by play_tracks.
function runProject(project, initial) {
    const {code} = core.compile(project);
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const script = [
        "import json, sys, types",
        "sent, plans, turns = [], [], []",
        "init_pose = " + JSON.stringify(INIT_POSE),
        "initial = " + JSON.stringify(initial),
        "state = list(init_pose)",
        "for jid, value in initial.items(): state[int(jid) - 1] = value",
        "walking = [False]",
        "def reset_state():",
        "    for i, value in enumerate(init_pose): state[i] = value",
        "def read(ids):",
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
        "scope = {'__name__': 'turn_restore_test'}",
        "exec(sys.stdin.read(), scope)",
        "scope['main']()",
        "print(json.dumps({'sent': sent, 'plans': plans, 'turns': turns}, sort_keys=True))"
    ].join("\n");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", script],
        {input: code, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "pipe"]});
    return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}

function execute(angleDeg, initial) {
    return runProject(turnProject(angleDeg), initial);
}

test("left turn restores the pre-turn joint pose after BodyHub resets walking mode", () => {
    const result = execute(20, {3: 23.0, 9: -23.0, 19: -20.0, 21: -15.0});
    assert.deepEqual(result.turns, [[0.0, 0.0, 10.0], [0.0, 0.0, 10.0]]);
    assert.equal(result.sent.length, 1);
    assert.deepEqual(result.sent[0], {
        owner: 2, ids: [3, 9, 19, 21], positions: [23.0, -23.0, -20.0, -15.0]
    });
    // The restore trajectory is a normal delayed-key play_tracks call, so the
    // Bezier planner starts from the live angles after the reset.
    assert.equal(result.plans.length, 4);
    assert.equal(result.plans[0][0][0][0], 0);
    assert.deepEqual(result.plans[0][1][0], [1500, 23.0]);
});

test("left turn does not send a restore when the robot was already at the startup pose", () => {
    const result = execute(10, {});
    assert.deepEqual(result.turns, [[0.0, 0.0, 10.0]]);
    assert.deepEqual(result.sent, []);
    assert.deepEqual(result.plans, []);
});

test("zero-degree left turn does nothing and does not touch walking mode", () => {
    const result = execute(0, {19: -20.0});
    assert.deepEqual(result.turns, []);
    assert.deepEqual(result.sent, []);
});

test("projects saved with the old source-based turn_left also use the restoring helper", () => {
    window.RobanSources = {
        get: id => id === "turn_left" ? {
            id: "turn_left", name: "左转（固定 10°，旧版）", entry: "turn_left",
            origin: "ros_actions_node/scripts/turn_left.py",
            source: "def turn_left(angle_deg=10.0):\n    walk_turn_left(angle_deg)\n"
        } : undefined
    };
    try {
        const module = {id: "old_turn", name: "旧版左转",
            nodes: [{type: "start", params: {}, id: "m0", x: 0, y: 0},
                {type: "source_module", params: {ref: "turn_left"}, id: "m1", x: 196, y: 0}],
            edges: [{from: "m0", to: "m1"}]};
        const project = {version: 1, name: "旧版左转", actions: [], modules: [module],
            nodes: [{type: "start", params: {}, id: "0", x: 0, y: 0},
                {type: "call_module", params: {module_id: "old_turn"}, id: "1", x: 196, y: 0}],
            edges: [{from: "0", to: "1"}]};
        const {code} = core.compile(project);
        assert.match(code, /def walk_turn_left\(angle_deg\):/);
        assert.match(code, /walk_turn_left\(10\.0\)/);
        assert.doesNotMatch(code, /course_\d+_turn_left\(\)/);
    } finally {
        delete window.RobanSources;
    }
});

function walkProject(ref) {
    const module = {id: "walk", name: "行走",
        nodes: [{type: "start", params: {}, id: "m0", x: 0, y: 0},
            {type: "source_module", params: {ref}, id: "m1", x: 196, y: 0}],
        edges: [{from: "m0", to: "m1"}]};
    return {version: 1, name: "行走恢复测试", actions: [], modules: [module],
        nodes: [{type: "start", params: {}, id: "0", x: 0, y: 0},
            {type: "call_module", params: {module_id: "walk"}, id: "1", x: 196, y: 0}],
        edges: [{from: "0", to: "1"}]};
}

function walkSource(id) {
    return [
        "def " + id + "():",
        "    import rospkg, sys, rospy",
        "    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))",
        "    import motion.bodyhub_client as bodycli",
        "    from motion.motionControl import SetBodyhubTo_setStatus",
        "    body = bodycli.BodyhubClient(2)",
        "    if body.walk() != True:",
        "        raise RuntimeError('walk')",
        "    try:",
        "        if body.walking(0.1, 0.0, 0.0) != 0:",
        "            raise RuntimeError('walking')",
        "        body.wait_walking_done()",
        "    finally:",
        "        if SetBodyhubTo_setStatus(2) != True:",
        "            raise RuntimeError('ready')",
        ""
    ].join("\n");
}

test("fixed walking groups restore the pre-walk pose through the wrapper", () => {
    for (const ref of ["walk_distance", "walk_backward"]) {
        window.RobanSources = {
            get: id => id === ref ? {id, name: ref, entry: ref, origin: ref + ".py", source: walkSource(ref)} : undefined
        };
        try {
            const result = runProject(walkProject(ref), {3: 23.0, 9: -23.0, 19: -20.0});
            assert.deepEqual(result.turns, [[0.1, 0.0, 0.0]]);
            assert.equal(result.sent.length, 1);
            assert.deepEqual(result.sent[0], {
                owner: 2, ids: [3, 9, 19], positions: [23.0, -23.0, -20.0]
            });
        } finally {
            delete window.RobanSources;
        }
    }
});
