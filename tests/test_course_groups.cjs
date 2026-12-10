const {test} = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
for (const script of ["core", "presets", "course-data", "course-examples", "course-sources", "course-groups"]) {
  require("../frontend/" + script + ".js");
}
const {sections, include} = window.RobanCourseGroups;
const groups = sections.flatMap(s => s.entries);

function projectFor(template) {
  const modules = [];
  const id = include(modules, template, () => "group");
  const nodes = [
    {id:"start", type:"start", params:{}, x:0, y:0},
    {id:"call", type:"call_module", params:{module_id:id}, x:150, y:0}
  ];
  return {version:1, nodes, edges:[{from:"start", to:"call"}], modules, actions:[]};
}

test("every course group survives a project round trip and compiles from its own steps", () => {
  assert.equal(new Set(groups.map(g => g.courseId)).size, groups.length);
  for (const g of groups) {
    assert.match(g.source, /^ros_actions_node\/scripts\//);
    const project = JSON.parse(JSON.stringify(projectFor(g)));
    assert.ok(project.modules[0].nodes.length > 1);
    assert.ok(project.modules[0].nodes.every(n => ["start", "sdk_pose", "course_music", "track_keyframe", "source_module", "wait"].includes(n.type)));
    const compiled = window.RobanCore.compile(project, {allowUnresolved:true});
    assert.match(compiled.code, /def module_1\(\):/);
    assert.equal(compiled.ordered[1].type, "call_module");
  }
});

test("grouping all recorded joint tracks by time preserves sparse frames and control points", () => {
  const {validateModule} = window.RobanCore;
  for (const action of window.RobanPresets.presets.filter(a => a.sourceVariable)) {
    const g = groups.find(g => g.courseId === "track_" + action.id);
    const module = projectFor(g).modules[0];
    const compiled = validateModule(module).steps;
    assert.equal(compiled.length, 1);
    assert.deepEqual({...compiled[0].params.tracks}, action.tracks);
    assert.deepEqual(compiled[0].params.music, (action.sourceMusic || []).map(([file,delay_ms]) => ({file,delay_ms})));
  }
});

test("two calls share local edits while another project keeps the original course recording", () => {
  const shake = groups.find(g => g.courseId === "pose_shake_head");
  const project = projectFor(shake);
  const module = project.modules[0];
  assert.deepEqual(module.nodes.slice(1).map(s => [s.params.duration_ms, s.params.hold_ms]),
    [[1000,0], [400,200], [600,300], [600,300], [500,0]]);
  module.name = "慢摇头";
  module.nodes[2].params.hold_ms = 400;
  const reopened = JSON.parse(JSON.stringify(project));
  assert.equal(include(reopened.modules, shake, assert.fail), module.id);
  assert.equal(reopened.modules.length, 1);
  assert.equal(reopened.modules[0].nodes[2].params.hold_ms, 400);
  assert.equal(projectFor(shake).modules[0].nodes[2].params.hold_ms, 200);
});

test("the full lecture queues its audio for the second trajectory", () => {
  const g = groups.find(g => g.courseId === "course_lecture");
  const segments = window.RobanCore.validateModule(projectFor(g).modules[0]).steps;
  assert.equal(segments.length, 2);
  assert.deepEqual(segments[0].params.music, []);
  assert.deepEqual(segments[1].params.music, [{file:"Vocational_lecture.mp3", delay_ms:44.604}]);
});

test("only independent presets appear in the trajectory toolbox, and existing files keep their track IDs", () => {
  const presets = window.RobanPresets;
  const basic = presets.groups([], {showCourse:false}).flatMap(g=>g.entries);
  assert.equal(basic.length, 2);
  assert.equal(basic.some(e => e.action.sourceVariable), false);
  const nod = presets.presets.find(p => p.id === "bodyhub_nod");
  const saved = {id:"prior_nod", name:nod.name, tracks:structuredClone(nod.tracks)};
  const result = presets.groups([saved],{showCourse:false}).flatMap(g=>g.entries);
  assert.equal(result.length, 3);
  assert.equal(result.find(e=>e.actionId === "prior_nod").action,saved);
  assert.ok(presets.groups([]).flatMap(g=>g.entries).some(e=>e.action===nod));
});

test("importing the same course recording reuses its definition while a changed draft can be kept separately", () => {
  const api = window.RobanCourseGroups;
  const preset = window.RobanPresets.presets.find(p=>p.id==="bodyhub_nod");
  const imported = {...api.fromAction({...preset,id:"new"}),source:"点头.py"};
  assert.equal(api.matchImport(imported,[],[]).courseId,"track_bodyhub_nod");
  const edited = structuredClone(imported);
  edited.steps[0].params.points["22"][0] += 1;
  assert.equal(api.matchImport(edited,[],[]),edited);
  const project = projectFor(edited);
  assert.equal(api.matchImport({...edited,courseId:"again"},project.modules,[]).courseId,edited.courseId);
});
