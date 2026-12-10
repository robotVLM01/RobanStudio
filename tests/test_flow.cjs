const {test} = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const path = require("node:path");

global.window = {};
require("../frontend/core.js");
const {compile} = window.RobanCore;

function chain(...steps) {
  const nodes = [["start", {}], ...steps].map(([type, params], index) =>
    ({id: String(index), x: index * 180, y: 0, type, params}));
  return {nodes, edges: nodes.slice(1).map((node, index) => ({from: nodes[index].id, to: node.id}))};
}

const project = {
  version: 1,
  modules: [
    {id: "pause", name: "等待", ...chain(["wait", {duration_ms: 20}])},
    {id: "move", name: "运动", ...chain(["move_joint", {joint_id: 22, target_deg: 2, duration_ms: 100}])},
  ],
  ...chain(["repeat", {count: 3, module_id: "pause"}],
    ["if_bool", {topic: "/sensor/ready", timeout_ms: 400, module_id: "pause", else_module_id: "move"}]),
};

test("export and SSH share control flow and collect motion inside conditional modules", () => {
  const exported = compile(project);
  const runner = path.join(__dirname, "../backend/compile-run.cjs");
  const live = JSON.parse(execFileSync(process.execPath, [runner], {input: JSON.stringify(project)}));
  assert.deepEqual(live.nodeIds, ["1", "2"]);
  for (const code of [exported.code, live.code]) {
    assert.match(code, /from std_msgs.msg import Bool/);
    assert.match(code, /def move_to\(/);
    assert.match(code, /for _ in range\(3\):\n {12}if rospy.is_shutdown\(\):\n {16}raise[^\n]+\n {12}module_1\(\)/);
    assert.match(code, /if rospy\.wait_for_message\(u"\/sensor\/ready", Bool, timeout=400 \/ 1000\.0\)\.data:\n {12}module_1\(\)\n {8}else:\n {12}module_2\(\)/);
  }
});

test("blank branches compile and malformed flow parameters or references are rejected", () => {
  const draft = structuredClone(project);
  draft.nodes[1].params.module_id = null;
  draft.nodes[2].params.module_id = null;
  draft.nodes[2].params.else_module_id = null;
  assert.match(compile(draft).code, /\.data:\n {8}pass/);
  draft.nodes[1].params.count = 10001;
  assert.throws(() => compile(draft), /重复次数/);
  draft.nodes[1].params.count = 1;
  draft.nodes[2].params.topic = "bad topic";
  assert.throws(() => compile(draft), /话题/);
  draft.nodes[2].params.topic = "/ready";
  draft.nodes[2].params.else_module_id = "missing";
  assert.throws(() => compile(draft), /程序模块不存在/);
  draft.nodes[2].params.else_module_id = null;
  draft.nodes[2].params.timeout_ms = 0;
  assert.throws(() => compile(draft), /感知超时/);
});
