const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

global.window = {};
const inspect = require("../backend/check-python.cjs");
for (const name of ["python-guard", "python-robot", "core", "flow", "program", "presets", "examples",
    "course-data", "course-examples", "course-sources", "course-groups"]) {
    require("../frontend/" + name + ".js");
}
const {RobanCore: core, RobanProgram: program} = window;
const actions = window.RobanPresets.presets;
const presets = new Map(actions.map(a => [a.id, a.id]));
const greeting = () => window.RobanExamples.greeting(presets);
const library = window.RobanExamples.library(window.RobanCourseGroups);
const step = (type, params) => ({type, params});
const call = id => step("call_module", {module_id: id});
const wait = duration_ms => step("wait", {duration_ms});
const group = (id, ...steps) => ({id, name: id, kind: "steps", steps});
const draft = (steps, modules = []) => ({kind: "program", name: "流程测试", steps, modules});

function project(plan) {
    let index = 0;
    const {modules, steps, actionIds} = program.instantiate(plan, () => "test_" + ++index);
    const nodes = [step("start", {}), ...steps].map((node, i) => ({...node, id: String(i), x: i * 196, y: 0}));
    const edges = nodes.slice(1).map((n, i) => ({from: String(i), to: n.id}));
    return {version: 1, actions: actions.filter(a => actionIds.has(a.id)), nodes, edges, modules};
}

function runner(p) {
    const script = path.join(__dirname, "../backend/compile-run.cjs");
    return JSON.parse(execFileSync(process.execPath, [script], {input: JSON.stringify(p), stdio: ["pipe", "pipe", "pipe"]}));
}

test("both supplied projects still compile to their documented Python scripts", () => {
    for (const name of ["student-flow", "imported-nod"]) {
        const stem = path.join(__dirname, "../examples", name);
        const p = JSON.parse(fs.readFileSync(stem + ".roban.json", "utf8"));
        const compiled = core.compile(p);
        assert.equal(compiled.code, fs.readFileSync(stem + ".py", "utf8").replaceAll("\r\n", "\n"));
        assert.deepEqual(runner(p).nodeIds, compiled.ordered.slice(1).map(node => node.id));
    }
});

test("the loop example reuses matching versions without changing edited course movements", () => {
    const p = project({steps: [step("repeat", {})], modules: []});
    let serial = 0;
    const insert = () => window.RobanExamples.firstTurn(p, () => "course_" + ++serial);
    const original = insert();
    assert.deepEqual(insert(), original);
    assert.deepEqual(p.modules.map(m => m.name), ["举手", "点头"]);
    const edited = p.modules[0];
    const firstKey = edited.nodes[1].params;
    Object.values(firstKey.points)[0][0] += 0.1;
    const saved = structuredClone(edited);
    p.nodes[1].params = insert();
    assert.equal(p.modules.length, 3);
    assert.deepEqual(edited, saved);
    const {code, usedModules} = core.compile(p);
    assert.deepEqual(usedModules.map(m => m.id), ["course_2", "course_3"]);
    assert.match(code, /if turn_1 == 1:\n +module_2\(\)  # 举手\n +else:\n +module_1\(\)  # 点头/);
});

test("the Agent exposes course groups but only imports references of accepted steps", () => {
    const available = library.available([]);
    const nod = "course.track_bodyhub_nod";
    const plan = program.prepare(draft([call("greet")], [group("greet", call(nod))]), [], available);
    const p = project(plan);
    const steps = p.modules[0].nodes;
    library.include(p, steps);
    library.include(p, steps);
    assert.equal(p.modules.length, 2);
    assert.equal(p.modules[1].id, nod);
    assert.equal(library.available(p.modules).length, available.length + 1);
    assert.deepEqual(runner(p).nodeIds, ["1"]);
    p.modules[1].name = "自定义点头";
    assert.equal(library.available([]).find(m => m.id === nod).name, "点头");

    const {modules} = project(greeting());
    const choices = library.available(modules);
    assert.equal(choices.find(m => m.id === modules[1].id).name, "举手 · 组合");
    assert.equal(choices.find(m => m.id === nod).name, "点头 · 动作组");
    assert.equal(modules[1].name, "举手");
    assert.equal(modules[2].name, "点头");
});

test("the offline example matches real Python metadata, round-trips and compiles in both modes", () => {
    const plan = greeting();
    assert.deepEqual(program.prepare(program.describe(plan), actions, [], inspect), plan);
    const p = project(plan);
    assert.deepEqual(p.actions.map(a => a.id).sort(), ["bodyhub_hands_up", "bodyhub_nod", "center_head"]);
    assert.equal(p.nodes[2].params.condition_id, p.modules[0].id);
    assert.equal(p.nodes[2].params.else_module_id, p.modules[2].id);
    assert.equal(plan.steps[1].params.condition_id, "red_ball");
    const restored = JSON.parse(JSON.stringify(p));
    for (const {code} of [core.compile(restored), runner(restored)]) {
        assert.match(code, /confirmed\(lambda: module_1\(\), 2, 5\)/);
        assert.doesNotMatch(code, /from std_msgs.msg import Bool/);
        assert.match(code, /def action_3\(\):/);
    }
    p.modules[0].inputs[0].default = 9999;
    assert.throws(() => runner(p), /输入输出/);
});

test("nested condition, repeat and parameterized calls execute with the intended args", () => {
    const check = {kind: "python", id: "sense", name: "判断",
        source: "def near(robot, threshold=0.3, active=False):\n    return active and threshold > 0.4"};
    const pause = {kind: "python", id: "pause", name: "停留",
        source: "def pause(robot, ms=50, caption=''):\n    robot.wait_ms(ms)"};
    const yes = group("yes", step("repeat", {module_id: "pause", count: 2, args: {ms: 250, caption: "'\n中文"}}));
    const branch = group("branch", step("if_bool", {condition_id: "sense", args: {threshold: 0.5, active: true},
        consecutive: 2, samples: 3, module_id: "yes", else_module_id: "no"}));
    const plan = program.prepare(draft([call("branch"), call("pause")],
        [branch, yes, check, group("no", wait(900)), pause]), [], [], inspect);
    const p = project(plan);
    const programText = core.compile(p).code;
    const python = process.env.ROBAN_STUDIO_PYTHON || (process.platform === "win32" ? "python" : "python3");
    const output = execFileSync(python, ["-I", "-X", "utf8", "-c", [
        "import sys, types",
        "ros=types.ModuleType('rospy')",
        "ros.is_shutdown=lambda:False",
        "ros.init_node=lambda *a,**k:None",
        "ros.sleep=print",
        "sys.modules['rospy']=ros",
        "exec(sys.stdin.read())"
    ].join("\n")], {input: programText, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]});
    assert.deepEqual(output.trim().split(/\s+/), ["0.25", "0.25", "0.05"]);
    assert.deepEqual(runner(p).nodeIds, ["1", "2"]);
});

test("rejects cycles, unknown IDs, malformed inputs, hidden script fields and invalid sampling", () => {
    const prepare = value => program.prepare(value, [], [], inspect);
    assert.throws(() => prepare(draft([call("a")], [group("a", call("b")), group("b", call("a"))])), /循环调用/);
    assert.throws(() => prepare(draft([call("missing")])), /不存在/);
    assert.throws(() => prepare(draft([{...wait(1), extra: "unexpected"}])), /类型无效/);
    assert.throws(() => prepare(draft([step("source_module", {source: "pass"})])), /类型无效/);
    assert.throws(() => prepare(draft([wait(1)], [group("unused", wait(0))])), /没有被流程引用/);
    for (const params of [{args: {min_area: "no"}}, {args: {missing: true}}, {samples: 1}, {samples: 1001},
        {consecutive: 0}, {topic: "/second"}, {condition_id: "test_2"}]) {
        const p = project(greeting());
        Object.assign(p.nodes[2].params, params);
        assert.throws(() => core.compile(p));
    }
});

test("revising a connected program sends only public inputs and preserves detached work", () => {
    const p = project(greeting());
    const loose = {...wait(650), id: "loose", x: 1, y: 2};
    p.nodes.push(loose);
    const {ordered} = core.compile(p);
    const initial = program.fromCanvas(ordered);
    assert.equal(initial.steps.length, 3);
    assert.doesNotMatch(JSON.stringify(initial), /loose|source|red_ball|actionIds|tracks|"x":/);
    const replacement = initial.steps.map((step, i) => ({...structuredClone(step), id: "new_" + i}));
    replacement[1].params.consecutive = 3;
    program.replaceRange(p, ordered, ordered.slice(1), replacement);
    const updated = core.compile(p);
    assert.deepEqual(updated.detached, [loose]);
    assert.equal(updated.ordered[2].params.consecutive, 3);
    assert.equal(updated.ordered[2].x, ordered[2].x);
    assert.throws(() => program.replaceRange(p, updated.ordered, ordered.slice(1), replacement), /已更改/);
    program.replaceRange(p, updated.ordered, updated.ordered.slice(1, 3), [{...wait(120), id: "combined"}]);
    assert.deepEqual(core.compile(p).ordered.map(s => s.id), ["0", "combined", "new_2"]);
});

test("revision identity ignores layout but detects reordered, changed and removed steps", () => {
    const before = [wait(100), wait(500), wait(100)].map((s, i) => ({...s, id: String(i), x: i * 196}));
    const current = structuredClone(before);
    current[1].x += 50;
    assert.ok(program.sameChain(before, current));
    current[1].params.duration_ms = 1200;
    assert.equal(program.sameChain(before, current), false);
    assert.equal(program.firstChange(before, current), 1);
    assert.equal(program.sameChain(before, [...before].reverse()), false);
    assert.equal(program.sameChain(before, before.slice(0, 2)), false);
    assert.equal(program.firstChange(before, before.slice(0, 2)), 1);
    assert.equal(program.firstChange(before, [...before, wait(50)]), 3);
});

test("reimport checks the edited course definition and preserves both versions", () => {
    const groups = window.RobanCourseGroups;
    const template = groups.sections.flatMap(s => s.entries).find(g => g.name === "抱箱子");
    const p = {modules: [], actions: []};
    const nextId = () => "m" + p.modules.length;
    groups.include(p.modules, template, nextId);
    const imported = {...template, courseId: "track_file", source: "抱箱子.tact"};
    assert.deepEqual(groups.importGroup(p, imported, nextId), {id: "m0", added: false});
    p.modules[0].nodes[2].params.points["22"][0] = 8.5;
    assert.deepEqual(groups.importGroup(p, imported, nextId), {id: "m1", added: true});
    assert.deepEqual(groups.importGroup(p, imported, nextId), {id: "m1", added: false});
    assert.equal(groups.include(p.modules, template, nextId), "m0");
    assert.deepEqual(p.modules.map(m => m.nodes[2].params.points["22"][0]), [8.5, 0]);
});

test("a bound step keeps editable source outside the executable parameters", () => {
    const saved = {name: "log_arrival", source: "# user annotation\ndef log_arrival():\n    pass\n", origin: "lesson.py"};
    const ref = window.RobanSources.entries.find(item => item.name.includes("oh yeah")).id;
    const p = project(draft([call("lesson")]));
    window.RobanCourseGroups.include(p.modules, {name: "课堂", courseId: "lesson", steps: [
        step("source_module", {ref})
    ]}, () => "lesson");
    const original = core.compile(p).code;
    const node = p.modules[0].nodes[1];
    node.sourceDraft = saved;
    assert.equal(core.compile(JSON.parse(JSON.stringify(p))).code, original);
    assert.doesNotMatch(runner(p).code, /user annotation|log_arrival/);
    node.params.source = saved.source;
    assert.throws(() => core.compile(p), /只能指定/);
    delete node.params.source;
    node.sourceDraft = {ref};
    assert.throws(() => core.compile(p), /源码占位/);
    node.params = saved;
    delete node.sourceDraft;
    assert.deepEqual(core.compile(p, {allowUnresolved: true}).unresolved, ["log_arrival"]);
    assert.throws(() => core.compile(p), /未选择执行函数/);
});

test("a keyframe conflict reports the pair's position including earlier music and waits", () => {
    const p = project(draft([call("dance")]));
    const frame = time_ms => step("track_keyframe", {time_ms, points: {22: [0, [0, 0], [0, 0]]}});
    const steps = [wait(20), step("course_music", {file: "intro.wav", delay_ms: 500}),
        frame(44440), frame(46100), frame(46070)];
    window.RobanCourseGroups.include(p.modules, {courseId: "dance", name: "舞蹈", steps}, () => "dance");
    assert.throws(() => core.compile(p), error => error.frameIndex === 4 && /4、5/.test(error.message));
    p.modules[0].nodes[4].params.time_ms = 45500;
    assert.doesNotThrow(() => core.compile(p));
});

test("the inspector rejects undefined variables and invalid literal durations before deployment", () => {
    for (const line of ["robot.wait_ms(-100)", "robot.wait_ms(unknown)", "robot.move_joint(22, 0, 15)",
        "robot.pose({22: 0}, 0)"]) {
        assert.throws(() => inspect(["def example(robot):\n    " + line]), /第 2 行/);
    }
});

test("a predicate belongs in a condition and a known non-boolean result cannot drive a branch", () => {
    const source = value => ({id: "check", name: "返回值测试", kind: "python",
        source: "def sense(robot):\n    return " + value});
    const branch = step("if_bool", {condition_id: "check", module_id: "pause"});
    assert.throws(() => program.prepare(draft([call("check")], [source("True")]), [], [], inspect), /condition_id/);
    for (const text of ["1", "None", "'yes'"]) {
        assert.throws(() => program.prepare(draft([branch], [source(text), group("pause", wait(1))]), [], [], inspect), /判断/);
    }
});
