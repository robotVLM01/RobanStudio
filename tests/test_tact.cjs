const {test} = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
require("../frontend/actions.js");
const {tactTracks} = window.RobanActions;

test("course .tact frames retain sparse joint IDs, 10 ms timing and full-precision handles", () => {
  const file = {
    version: "1.1.2", first: 0, finish: 950, musics: [],
    frames: [
      {keyframe: 700, servos: [null, null, 25.3], attribute: {
        "3": {CP: [[-30, 5.124], [45, -7.686]], CPType: ["AUTO", "AUTO"]},
      }},
      {keyframe: 1000, servos: [0, null, 19.3], attribute: {
        "1": {CP: [[-15, 0], [0, 0]]}, "3": {CP: [[-15, -1.2], [0, 0]]},
      }},
    ],
  };
  assert.deepEqual(tactTracks(file), {
    "1": [[[10000, 0], [-150, 0], [0, 0]]],
    "3": [[[7000, 25.3], [-300, 5.124], [450, -7.686]], [[10000, 19.3], [-150, -1.2], [0, 0]]],
  });
});

test("course .tact rejects invalid motion data before opening the editor", () => {
  const frame = {keyframe: 100, servos: [0], attribute: {"1": {CP: [[0, 0], [0, 0]]}}};
  for (const file of [
    {frames: [frame], musics: [{file: "demo.wav"}]},
    {frames: [frame, frame]},
    {frames: [{...frame, keyframe: -1}]},
    {frames: [{...frame, attribute: {}}]},
    {frames: [{...frame, servos: Array(23).fill(0)}]},
    {frames: [{...frame, servos: [null]}]},
  ]) assert.throws(() => tactTracks(file));
});
