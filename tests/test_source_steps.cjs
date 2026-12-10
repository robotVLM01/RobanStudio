const {test} = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync, execFileSync} = require("node:child_process");
const path = require("node:path");

global.window = {};
window.RobanPython = require("../frontend/python-guard.js");
require("../frontend/python-robot.js");
require("../frontend/core.js");
const {compile, validateProject} = window.RobanCore;

function chain(nodes) {
  const ordered = [["start", {}], ...nodes].map(([type, params], i) =>
    ({id:"n" + i, x:i, y:0, type, params}));
  return {nodes:ordered, edges:ordered.slice(1).map((n,i) => ({from:ordered[i].id, to:n.id}))};
}
const sourceStep = params => ["source_module", params];
const call = id => ["call_module", {module_id:id}];
const group = (id, steps) => ({id, name:id, ...chain(steps)});
const graph = (modules, nodes) => ({version:1, modules, ...chain(nodes)});
const unbound = {name:"识别", origin:"example.py", entry:"main", source:"def main():\n    pass"};
const myBlock = {id:"usr", kind:"python", name:"暂停", source:"def run(robot):\n    robot.wait_ms(250)", uses:["wait_ms"], actionIds:[]};

function run(program) {
  const script = `import json, sys, types
events = []
ros = types.ModuleType('rospy')
ros.init_node = lambda *a, **k: None
ros.sleep = lambda seconds: events.append(seconds)
ros.is_shutdown = lambda: False
sys.modules['rospy'] = ros
recorder = types.ModuleType('test_recorder')
recorder.events = events
sys.modules['test_recorder'] = recorder
scope = {'__name__': 'test_program'}
exec(sys.stdin.read(), scope)
scope['main']()
print(json.dumps(events))
`;
  return JSON.parse(execFileSync("python3", ["-c",script], {input:program, encoding:"utf8"}).trim().split("\n").at(-1));
}

test("course functions stay callable, preserve scope and ordering, and are emitted once per definition", () => {
  function fixture(id, tag) {
    return {id, name:tag, origin:id + ".py", entry:"main", source:`def main(recurse=False):
    global last
    from test_recorder import events
    if recurse:
        return None
    events.append('${tag}' + str(globals().get('last', 0)))
    last = 1
    main(True)`};
  }
  const defs = new Map([["one",fixture("one","A")], ["two",fixture("two","B")]]);
  window.RobanSources = {get:id => defs.get(id)};
  const main = group("combo", [
    sourceStep({ref:"one"}), ["wait",{duration_ms:100}], sourceStep({ref:"two"}),
    sourceStep({ref:"one"}), sourceStep({module_id:"usr"})
  ]);
  for (const modules of [[main,myBlock],[myBlock,main]]) {
    const project = graph(modules,[call("combo"),call("combo")]);
    for (const reportProgress of [false,true]) {
      const result = compile(project,{reportProgress});
      assert.deepEqual(result.unresolved,[]);
      assert.equal((result.code.match(/def course_1_main\(/g) || []).length,1);
      assert.doesNotMatch(result.code,/SetBodyhubTo_setStatus/);
      assert.deepEqual(run(result.code), ["A0",0.1,"B0","A1",0.25,"A1",0.1,"B1","A1",0.25]);
    }
  }
});

test("only reachable source placeholders stop export, preview, and SSH consistently", () => {
  const module = group("pending",[sourceStep(unbound)]);
  const repeat = ["repeat",{count:2,module_id:"pending"}];
  const branch = ["if_bool",{topic:"/ready",timeout_ms:50,module_id:null,else_module_id:"pending"}];
  for (const step of [repeat,branch,call("pending")]) {
    const project = graph([module],[step]);
    validateProject(project);
    assert.throws(() => compile(project), /未选择执行函数.*识别/);
    const preview = compile(project,{allowUnresolved:true});
    assert.deepEqual(preview.unresolved,["识别"]);
    assert.match(preview.code,/raise RuntimeError\(.+\)\n\nimport rospy/);
    assert.doesNotMatch(preview.code,/def main\(\):\n    pass/);
    project.edges = [];
    assert.deepEqual(compile(project).unresolved,[]);
  }
  const unresolvedReference = graph([group("missing",[sourceStep({ref:"unknown-course-function"})])],[call("missing")]);
  assert.throws(() => compile(unresolvedReference), /未选择执行函数.*unknown-course-function/);
});

test("source step binding is exclusive, and only project Python MyBlocks can be targeted", () => {
  for (const params of [{...unbound,ref:"one"},{...unbound,module_id:"usr"},{ref:"one",module_id:"usr"},
      {ref:"one",source:"pass"},{name:"空",source:""},{...unbound,source:"x".repeat(262145)}]) {
    assert.throws(() => validateProject(graph([group("group",[sourceStep(params)]),myBlock],[])));
  }
  const body = group("group",[sourceStep({module_id:"group"})]);
  assert.throws(() => validateProject(graph([body],[])),/Python MyBlock/);
  assert.throws(() => validateProject(graph([body],[call("group")])),/Python MyBlock/);
  assert.throws(() => validateProject(graph([myBlock],[sourceStep({module_id:"usr"})])),/动作组内部/);
});

test("SSH loads the course registry, includes guarded MyBlock dependencies, and fails closed on placeholders", () => {
  const script = path.join(__dirname,"../backend/compile-run.cjs");
  function ssh(project) {
    return spawnSync(process.execPath,[script],{input:JSON.stringify(project),encoding:"utf8"});
  }
  const motion = {id:"act",name:"抬头",tracks:{"22":[[[100,3],[0,0],[0,0]]]}};
  const player = {...myBlock,source:"def run(robot):\n    robot.play_action('act')",uses:["play_action"],actionIds:["act"]};
  const course = group("combo",[sourceStep({ref:"detect_and_speak_digits"}),sourceStep({module_id:"usr"})]);
  const project = {...graph([course,player],[call("combo")]),actions:[motion]};
  const result = ssh(project);
  assert.equal(result.status,0,result.stderr);
  const exported = JSON.parse(result.stdout);
  assert.deepEqual(exported.nodeIds,["n1"]);
  assert.match(exported.code,/def course_1_detect_and_speak_digits\(/);
  assert.match(exported.code,/with motion_control\(\):/);
  assert.match(exported.code,/def action_1\(\):/);
  execFileSync("python3",["-c","import sys; compile(sys.stdin.read(), '<source group>', 'exec')"],{input:exported.code});

  const pending = graph([group("ungrounded",[sourceStep(unbound)])],[call("ungrounded")]);
  const refused = ssh(pending);
  assert.equal(refused.status,1);
  assert.match(refused.stderr,/未选择执行函数.*识别/);
});
