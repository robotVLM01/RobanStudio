const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
for (const name of ["core", "flow", "program", "controls", "modules"]) require("../frontend/" + name + ".js");
const {RobanCore: core, RobanFlow: flow, RobanProgram: program} = window;
const step = (type, params) => ({type, params});
const wait = duration_ms => step("wait", {duration_ms});
const call = module_id => step("call_module", {module_id});
const loop = (...body) => step("repeat", {count: 3, body});
const lean = (...body) => step("body_lean", {body});
const knee = (...body) => step("knee_bend", {body});
const check = params => step("if_bool", {topic: "/ready", timeout_ms: 500, body: [wait(30)], otherwise: [], ...params});
const turn = (operator = "==", threshold = 1) => step("if_bool",
    {operand: "iteration", operator, threshold, body: [wait(50)], otherwise: [wait(60)]});
function project(...steps) {
    const nodes = [step("start", {}), ...steps].map((s, i) => ({...s, id: String(i), x: 196 * i, y: 40}));
    return {version: 1, nodes, edges: nodes.slice(1).map((node, i) => ({from: nodes[i].id, to: node.id})), modules: []};
}
const location = (...path) => ({id: "1", path});
const destination = (key, ...path) => ({...location(...path), key});

test("body lean starts with its own arm-action branch and keeps nested drag locations", () => {
    assert.deepEqual(flow.defaults("body_lean"), {offset_deg: 1, body: []});
    const p = project(wait(100), lean(loop()));
    const moved = flow.move(p, location(), {id: "2", path: ["body", 0], key: "body"});
    assert.deepEqual(moved, {id: "2", path: ["body", 0, "body", 0]});
    assert.deepEqual(flow.step(p, moved), wait(100));
    assert.equal(flow.enclosingCount(p, moved), 3);
    assert.deepEqual(core.compile(p).ordered.map(n => n.id), ["0", "2"]);
    const before = structuredClone(p);
    assert.throws(() => flow.move(p, {id: "2", path: []}, {id: "2", path: ["body", 0], key: "body"}), /自己/);
    assert.deepEqual(p, before);
});

test("knee starts with an editable branch and nests within the leaning flow", () => {
    assert.deepEqual(flow.defaults("knee_bend"), {body: []});
    const p = project(lean(knee()), wait(350));
    const target = flow.move(p, {id: "2", path: []}, destination("body", "body", 0));
    assert.deepEqual(target, location("body", 0, "body", 0));
    assert.deepEqual(flow.step(p, target), wait(350));
    assert.equal(core.projectVersion(p), 2);
    assert.doesNotThrow(() => core.compile(p));
    const before = structuredClone(p);
    assert.throws(() => flow.move(p, location("body", 0), destination("body", "body", 0)), /自己/);
    assert.deepEqual(p, before);
});

test("simple and legacy projects stay on v1, extended flows cannot be misread by old clients", () => {
    assert.equal(core.projectVersion(project(wait(1))), 1);
    assert.equal(core.projectVersion(project(step("repeat", {count: 3, module_id: null}))), 1);
    const extended = project(loop(turn()));
    assert.equal(core.projectVersion(extended), 2);
    assert.doesNotThrow(() => core.compile({...extended, version: 2}));
    assert.throws(() => core.compile({...extended, version: 3}), /版本/);
    const p = project(wait(1));
    p.modules.push({...extended, id: "combo", name: "组合"});
    assert.equal(core.projectVersion(p), 2);
});

test("old module references remain intact on read, then become calls only in the edited branch", () => {
    const p = project(step("repeat", {module_id: "greet", count: 2, args: {ms: 200}}),
        step("if_bool", {condition_id: "test", args: {n: 5}, module_id: "a", else_module_id: "b"}));
    const saved = structuredClone(p);
    assert.equal(flow.step(p, location("body", 0)).params.args.ms, 200);
    assert.deepEqual(p, saved);
    const target = flow.insert(p, destination("body"), wait(120));
    assert.deepEqual(flow.step(p, target), wait(120));
    assert.deepEqual(p.nodes[1].params, {count: 2, body: [
        step("call_module", {module_id: "greet", args: {ms: 200}}), wait(120)
    ]});
    flow.insert(p, {id: "2", path: [], key: "otherwise"}, wait(50));
    assert.deepEqual(p.nodes[2].params, {condition_id: "test", args: {n: 5}, module_id: "a",
        otherwise: [call("b"), wait(50)]});
});

test("moving a connected block into a loop preserves the chain, manual positions and the original operation", () => {
    const p = project(wait(100), loop(), wait(300), wait(400));
    p.nodes.at(-1).x = -100;
    const to = flow.move(p, location(), {id: "2", path: [], key: "body"});
    assert.deepEqual(flow.step(p, to), wait(100));
    assert.deepEqual(core.compile(p).ordered.map(n => n.id), ["0", "2", "3", "4"]);
    assert.deepEqual(p.nodes.map(n => n.x), [0, 196, 392, -100]);
    assert.throws(() => flow.move(p, {id: "0", path: []}, {id: "2", path: [], key: "body"}), /开始/);
});

test("moving siblings and moving into a later branch keep the correct destination after removal", () => {
    const p = project(loop(wait(10), wait(20), check({})));
    const first = location("body", 0);
    const to = flow.move(p, first, {...destination("body"), index: 2});
    assert.deepEqual(to, location("body", 1));
    assert.deepEqual(flow.step(p, to), wait(10));
    const child = flow.move(p, first, destination("otherwise", "body", 2));
    assert.deepEqual(child, location("body", 1, "otherwise", 0));
    assert.deepEqual(flow.step(p, child), wait(20));
    assert.equal(flow.enclosingCount(p, child), 3);
    const before = structuredClone(p);
    assert.throws(() => flow.move(p, location("body", 1), destination("body", "body", 1)), /自己/);
    assert.deepEqual(p, before);
    assert.match(core.compile(p).code, /else:\n +rospy.sleep\(20/);
});

test("a numbered turn is scoped to its nearest loop and all displayed ranges partition the loop", () => {
    const tests = {"==": (a,b) => a === b, "!=": (a,b) => a !== b, "<": (a,b) => a < b, "<=": (a,b) => a <= b,
        ">": (a,b) => a > b, ">=": (a,b) => a >= b};
    for (const [operator, matches] of Object.entries(tests)) {
        for (const threshold of [1, 2, 3, 4, 10000]) {
            const item = turn(operator, threshold);
            const labels = flow.turnLabels(item.params, 3);
            for (const key of ["body", "otherwise"]) {
                const actual = Array.from(labels[key].matchAll(/(\d+)(?:–(\d+))?/g), ([, a, b = a]) =>
                    Array.from({length: Number(b) - Number(a) + 1}, (_, i) => Number(a) + i)).flat();
                assert.deepEqual(actual, [1, 2, 3].filter(n => matches(n, threshold) === (key === "body")));
            }
            const p = project(loop(check({otherwise: [item]})));
            assert.ok(core.compile(p).code.includes("if turn_1 " + operator + " " + threshold + ":"));
        }
    }
    assert.throws(() => core.compile(project(turn())), /只能在循环内/);
    const inner = loop(turn());
    inner.params.count = 8;
    assert.equal(flow.enclosingCount(project(loop(inner)), location("body", 0, "body", 0)), 8);
});

test("switching sources clears incompatible settings and keeps the chosen actions and custom topics", () => {
    const p = check({topic: "/lab/sense", expected: false, samples: 5, consecutive: 2}).params;
    flow.setSource(p, "number");
    assert.equal(p.topic, "/lab/sense");
    assert.equal(p.expected, undefined);
    assert.equal(p.samples, 5);
    flow.setSource(p, "python", "predict");
    assert.equal(p.topic, undefined);
    p.args = {limit: 1};
    flow.setSource(p, "iteration");
    assert.deepEqual(p, {operand: "iteration", operator: "==", threshold: 1, body: [wait(30)], otherwise: []});
    flow.setSource(p, "bool");
    assert.deepEqual(p, {topic: "/sensor_ready", timeout_ms: 1000, body: [wait(30)], otherwise: []});
});

test("the execution summary and Python preview point to the same nested decisions", () => {
    const inner = turn("!=", 2);
    const outer = check({body: [loop(inner)], otherwise: [turn()]});
    const p = project(wait(1), loop(outer));
    const summary = window.RobanModules.basicStepText(p.nodes[2], [], []);
    assert.match(summary, /3 次 .*\/ready 为真 .*当前轮次 不等于 2 .*否则 .*当前轮次 等于 1/);
    for (const reportProgress of [false, true]) {
        const {code, flowLines} = core.compile(p, {reportProgress});
        const lines = code.split("\n"), main = lines.lastIndexOf("def main():");
        const statement = node => lines[main + flowLines.get(node)].trim();
        assert.equal(statement(p.nodes[2]), "for turn_1 in range(1, 3 + 1):");
        assert.match(statement(outer), reportProgress ? /^if trace_condition\(/ : /^if rospy\.wait_for_message/);
        assert.equal(statement(inner), "if turn_2 != 2:");
        assert.equal(statement(outer.params.otherwise[0]), "if turn_1 == 1:");
    }
});

test("the shared compiler checks every nested step and permits only defined comparisons", () => {
    const compile = step => core.compile(project(loop(step)));
    for (const values of [{expected: 0}, {operator: "<"}, {threshold: 1}, {operator: "<", threshold: "1"},
        {operator: "<", threshold: 1, expected: false}, {operator: "constructor", threshold: 0},
        {operator: "> 0 or True #", threshold: 0}, {operator: ">=", threshold: Infinity},
        {body: "not steps"}, {otherwise: [wait(-1)]}, {body: [step("start", {})]}, {body: [null]},
        {body: [step("source_module", {})]}, {module_id: "x"}]) assert.throws(() => compile(check(values)));
    for (const entry of [turn("==", 0), turn("==", 1.5), turn("in"), turn("==", 10001)]) assert.throws(() => compile(entry));
    const mixed = turn();
    mixed.params.samples = 2;
    assert.throws(() => compile(mixed), /采样/);
    const deep = Array.from({length: core.maxFlowDepth}).reduce(n => loop(n), wait(1));
    assert.doesNotThrow(() => core.compile(project(deep)));
    assert.throws(() => compile(deep), /内嵌/);
});

test("AI drafts preserve nested public inputs, resolve dependencies and reject hidden fields and cycles", () => {
    const draft = {kind: "program", name: "轮次练习", modules: [{kind: "steps", id: "pause", name: "等待", steps: [wait(20)]}],
        steps: [loop(check({body: [call("pause")], otherwise: [step("call_action", {action_id: "a"})]}), turn())]};
    const action = {id: "a", name: "动作", tracks: {22: [[[0, 0], [0, 0], [0, 0]]]}};
    const prepare = () => program.prepare(draft, [action], []);
    const plan = prepare();
    const {steps, modules, actionIds} = program.instantiate(plan, () => "saved");
    assert.deepEqual([...actionIds], ["a"]);
    const p = {...project(...steps), modules, actions: [action]};
    const {code, ordered, usedModules} = core.compile(p);
    assert.match(code, /def action_1/);
    assert.deepEqual(usedModules.map(m => m.id), ["saved"]);
    assert.deepEqual(core.moduleReferences(steps[0]), ["saved"]);
    steps[0].params.body[0].params.body[0].params.private = "omitted";
    assert.doesNotMatch(JSON.stringify(program.fromCanvas(ordered)), /omitted/);
    draft.modules[0].steps = [loop(call("pause"))];
    assert.throws(prepare, /循环调用/);
    draft.modules[0].steps = [wait(5)];
    draft.steps[0].params.body[0].params.body[0].extra = 1;
    assert.throws(prepare, /类型无效/);
});

test("action references cover nested canvas steps, module steps and Python action dependencies", () => {
    const action = id => ({id, name: id, tracks: {"22": [[[1000, 0], [0, 0], [0, 0]]]}});
    const p = {
        ...project(loop(step("call_action", {action_id: "used"})), step("wait", {duration_ms: 10})),
        actions: [action("used"), action("unused")],
        modules: [
            {id: "combo", name: "组合", kind: "steps",
                nodes: [{...step("start", {}), id: "m0", x: 0, y: 0},
                    {...step("call_action", {action_id: "used"}), id: "m1", x: 196, y: 0}],
                edges: [{from: "m0", to: "m1"}]},
            {id: "py", name: "Python 模块", kind: "python",
                source: "def run(robot):\n    pass\n", actionIds: ["used"], uses: []},
        ],
    };
    const refs = core.actionReferences(p, "used");
    assert.equal(refs.calls.length, 1);
    assert.equal(refs.moduleCalls.length, 1);
    assert.deepEqual(refs.pythonModules.map(m => m.id), ["py"]);
    const unused = core.actionReferences(p, "unused");
    assert.deepEqual([unused.calls.length, unused.moduleCalls.length, unused.pythonModules.length], [0, 0, 0]);
    assert.doesNotThrow(() => core.compile({...p, actions: p.actions.filter(a => a.id !== "unused")}));
    assert.throws(() => core.compile({...p, actions: p.actions.filter(a => a.id !== "used")}), /引用的动作不存在/);
});
