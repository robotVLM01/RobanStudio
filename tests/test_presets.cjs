const assert = require("node:assert/strict");
const test = require("node:test");

global.window = {};
require("../frontend/core.js");
require("../frontend/presets.js");

const { include, presets, groups } = window.RobanPresets;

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
  const [builtins, custom] = groups(actions);
  assert.equal(groups([])[0].entries.length, presets.length);
  assert.equal(builtins.entries.length, presets.length);
  assert.equal(builtins.entries[0].actionId, saved.id);
  assert.equal(builtins.entries[1].actionId, undefined);
  assert.deepEqual(custom.entries.map(choice => choice.actionId), [modified.id]);
  assert.equal(include(actions, bow, assert.fail), saved.id);
  assert.deepEqual(actions, [modified, saved]);
});
