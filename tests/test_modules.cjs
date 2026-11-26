const {test} = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {execFileSync} = require("node:child_process");

global.window = {};
require("../frontend/core.js");
const {validateModule, validateProject, compile} = window.RobanCore;
const start = {id: "start", type: "start", x: 0, y: 0, params: {}};
function block(id, type, params) {
  return {id, type, params, x: 200, y: 0};
}
function chain(...blocks) {
  const nodes = [start, ...blocks];
  return {nodes, edges: blocks.map((node, i) => ({from: nodes[i].id, to: node.id}))};
}
const wait = block("w", "wait", {duration_ms: 200});
const call = block("first", "call_module", {module_id: "nod"});
const draft = {id: "nod", name: "点头", description: "等待一下", ...chain(wait)};
const project = {version: 1, modules: [draft], ...chain(call, {...call, id: "again"})};

test("live runner executes repeated module bodies and reports their outer node IDs", () => {
  const compiler = path.join(__dirname, "../backend/compile-run.cjs");
  const result = JSON.parse(execFileSync(process.execPath, [compiler], {input: JSON.stringify(project)}));
  assert.deepEqual(result.nodeIds, ["first", "again"]);
  assert.doesNotMatch(result.code, /from motion/);
  const runner = [
    "import sys, types",
    "ros = types.ModuleType('rospy')",
    "ros.init_node = lambda *args, **kwargs: None",
    "ros.sleep = lambda sec: print('sleep', sec)",
    "sys.modules['rospy'] = ros",
    "exec(sys.stdin.read())",
  ].join("\n");
  const output = execFileSync("python3", ["-c", runner], {input: result.code, encoding: "utf8"});
  assert.deepEqual(output.trim().split("\n"), [
    '@@ROBAN {"event":"node","index":0}', "sleep 0.2",
    '@@ROBAN {"event":"node","index":1}', "sleep 0.2",
  ]);
});

test("moves and actions used only within a module bring in motion support once", () => {
  const action = {id: "head", name: "回正", tracks: {"22": [[[100, 0], [0, 0], [0, 0]]]}};
  const body = {...draft, ...chain(block("a", "call_action", {action_id: "head"}), wait,
    block("move", "move_joint", {joint_id: 21, target_deg: 4, duration_ms: 20}))};
  // Change storage order. Edges alone determine execution order.
  body.nodes.reverse();
  const result = compile({...project, actions: [action], modules: [body]});
  assert.match(result.code, /def module_1\(\):\n    # 点头\n    action_1\(\)  # 回正\n    rospy.sleep\(200 \/ 1000.0\)\n    move_to\(\{21: 4\}, 20\)/);
  assert.equal(result.code.match(/def action_1\(/g).length, 1);
  assert.equal(result.code.match(/def move_to\(/g).length, 1);
  assert.equal(result.code.match(/SetBodyhubTo_setStatus\(2\)/g).length, 1);
  assert.deepEqual(result.ordered.map(n => n.id), ["start", "first", "again"]);
});

test("module validation excludes missing references, cycles, empty or detached bodies", () => {
  assert.throws(() => validateProject({...project, modules: []}), /引用的程序模块不存在/);
  assert.throws(() => validateProject({...project, modules: [draft, draft]}), /模块 ID 重复/);
  assert.throws(() => validateModule({...draft, ...chain(call)}), /不能再调用/);
  assert.throws(() => validateModule({...draft, ...chain(block("a", "call_action", {action_id: "missing"}))}), /引用的动作不存在/);
  assert.throws(() => validateModule({...draft, edges: []}), /未连接/);
  assert.throws(() => validateModule({...draft, ...chain()}), /执行积木/);
  assert.throws(() => validateModule({...draft, edges: [{from:"w", to:"w"}]}), /循环/);
  assert.throws(() => validateModule({...draft, ...chain({...wait, params: {duration_ms: -5}})}), /整数毫秒/);
});

test("v1 graphs work with or without an unused module library", () => {
  const old = {version: 1, ...chain(wait)};
  assert.deepEqual(compile(old), compile({...old, modules: [draft]}));
});
