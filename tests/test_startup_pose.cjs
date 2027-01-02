const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
for (const name of ["core", "presets", "course-data", "course-examples", "course-sources", "course-groups"]) {
    require("../frontend/" + name + ".js");
}
const {RobanCore: core, RobanCourseGroups: groups} = window;
const expected = [0, -1.81067, 19.2848, -34.5006, -15.2158, -1.81067,
    0, 1.81067, -19.2848, 34.5006, 15.2158, 1.81067,
    0, -70, -15, 0, 70, 15, 0, 0, 0, 0];
function project() {
    return {version: 1, name: "回位测试", actions: [], modules: [],
        nodes: [{id: "start", type: "start", params: {}, x: 0, y: 0}], edges: []};
}
function insertReturn(p) {
    const id = groups.include(p.modules, groups.startupPose, () => "startup");
    p.nodes.push({id: "return", type: "call_module", params: {module_id: id}, x: 196, y: 0});
    p.edges.push({from: "start", to: "return"});
    return p;
}

test("startup pose preserves the robot's configured servo IDs, signs and precision", () => {
    const p = insertReturn(project());
    const pose = core.validateModule(p.modules[0], [], p.modules).ordered[1];
    assert.equal(pose.type, "pose");
    assert.equal(pose.params.duration_ms, 5000);
    assert.deepEqual(pose.params.targets, expected.map((target_deg, i) => ({joint_id: i + 1, target_deg})));
    assert.ok(groups.catalogue([]).some(section => section.entries.includes(groups.startupPose)));
    assert.doesNotThrow(() => core.validateProject(p));
});

test("explicit return compiles all 22 targets through the current-angle motion path", () => {
    const p = insertReturn(project());
    const command = "move_to({" + expected.map((angle, i) => (i + 1) + ": " + angle).join(" , ") + "} , 5000)";
    for (const reportProgress of [false, true]) {
        const {code} = core.compile(p, {reportProgress});
        assert.ok(code.includes(command));
        assert.match(code, /GetJointAngle\(list\(range\(1 , 23\)\)\)/);
        assert.match(code, /angles\[servo - 1\]/);
        assert.doesNotMatch(code, /play_course_poses/);
        assert.equal(code.split(command).length - 1, 1);
        const main = code.split("\ndef main():\n")[1].split("\n\n")[0];
        assert.equal((main.match(/^\s+module_1\(/gm) || []).length, 1);
        const cleanup = (reportProgress
            ? code.split("def motion_control():\n")[1].split("\n\n")[0]
            : main).split("    finally:\n")[1];
        assert.match(cleanup, /bodyhub_to_reset\(\)|ResetBodyhub\(\)/);
        assert.doesNotMatch(cleanup, /module_1\(|move_to\(/);
    }
});

test("editing and project round trips retain the return pose without replacing the template", () => {
    const p = insertReturn(project());
    p.modules[0].nodes[1].params.targets[18].target_deg = -12;
    p.modules[0].nodes[1].params.duration_ms = 7000;
    const restored = JSON.parse(JSON.stringify(p));
    const id = groups.include(restored.modules, groups.startupPose, () => { throw new Error("unexpected copy"); });
    assert.equal(id, "startup");
    assert.equal(restored.modules.length, 1);
    assert.equal(restored.modules[0].nodes[1].params.targets[18].target_deg, -12);
    assert.equal(groups.startupPose.steps[0].params.targets[18].target_deg, 0);
    assert.match(core.compile(restored).code, /19: -12/);
    assert.match(core.compile(restored).code, /, 7000\)/);
});

test("an available return definition never adds movement to another program", () => {
    const p = project();
    groups.include(p.modules, groups.startupPose, () => "startup");
    p.nodes.push({id: "wait", type: "wait", params: {duration_ms: 100}, x: 196, y: 0});
    p.edges.push({from: "start", to: "wait"});
    for (const reportProgress of [false, true]) {
        const compiled = core.compile(p, {reportProgress});
        assert.equal(compiled.usedModules.length, 0);
        assert.doesNotMatch(compiled.code, /move_to|SetBodyhubTo_setStatus|ResetBodyhub/);
    }
});
