const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

global.window = {};
require("../frontend/core.js");
require("../frontend/presets.js");

const { include, presets, groups } = window.RobanPresets;

test("downloaded Roban gestures retain the original course coordinates and source names", () => {
  const course = groups([])[0].entries.map(entry => entry.action);
  for (const name of ["举手", "伸展手臂", "点头", "鞠躬"]) {
    const preset = course.find(action => action.name === name);
    const filename = path.join(__dirname, "fixtures", "course-actions", name + ".json");
    assert.deepEqual(preset.tracks, JSON.parse(fs.readFileSync(filename, "utf8")));
    assert.equal(preset.source, "ros_actions_node/scripts/" + name + ".py");
    assert.ok(preset.sourceVariable.endsWith("_frames"));
  }
  assert.equal(new Set(presets.map(preset => preset.id)).size, presets.length);
});

test("each bundled preset compiles in a self-contained project", () => {
  for (const preset of presets) {
    const actions = [];
    const id = include(actions, preset, assert.fail);
    const project = {
      version: 1, actions,
      nodes: [
        {id: "s", type: "start", x: 0, y: 0, params: {}},
        {id: "a", type: "call_action", x: 200, y: 0, params: {action_id: id}}
      ],
      edges: [{from: "s", to: "a"}]
    };
    const reopened = JSON.parse(JSON.stringify(project));
    assert.deepEqual(reopened.actions[0].tracks, preset.tracks);
    assert.equal(window.RobanCore.compile(reopened).ordered.length, 2);
  }
});

test("reusing and editing a preset preserves existing action IDs and factory values", () => {
  const preset = presets.find(p => p.id === "bodyhub_bow_head");
  const userAction = {id: preset.id, name: "原有动作", tracks: {"22": [[[800, 0], [0, 0], [0, 0]]]}};
  const actions = [userAction];
  const id = include(actions, preset, () => "copy-1");
  assert.equal(id, "copy-1");
  assert.equal(include(actions, preset, assert.fail), id);
  assert.equal(actions.length, 2);
  assert.equal(actions[0], userAction);
  actions[1].tracks["22"][0][0][1] = 8;
  assert.equal(preset.tracks["22"][0][0][1], 12.9);
  assert.equal(include(actions, preset, () => "copy-2"), "copy-2");
  assert.equal(actions[1].tracks["22"][0][0][1], 8);
});

test("the combined library shows unused presets and reuses saved copies under their original IDs", () => {
  const bow = presets[0];
  const modified = {id: bow.id, name: bow.name, tracks: {"22": [[[1000, 1], [0, 0], [0, 0]]]}};
  const saved = {id: "old-project-id", name: bow.name, tracks: structuredClone(bow.tracks)};
  const actions = [modified, saved];
  const [course, builtins, custom] = groups(actions);
  assert.equal(course.entries.length + builtins.entries.length, presets.length);
  assert.equal(course.entries.every(entry => entry.action.source.startsWith("ros_actions_node/")), true);
  assert.equal(builtins.entries[0].actionId, saved.id);
  assert.equal(builtins.entries[1].actionId, undefined);
  assert.deepEqual(custom.entries.map(choice => choice.actionId), [modified.id]);
  assert.equal(include(actions, bow, assert.fail), saved.id);
  assert.deepEqual(actions, [modified, saved]);
});
