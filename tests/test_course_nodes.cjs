const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');

global.window = {};
require('../frontend/core.js');
const {compile, validateModule, validateProject} = window.RobanCore;

function chain(steps) {
  const nodes = [{id: 'start', type: 'start', params: {}, x: 0, y: 0},
    ...steps.map(([type, params], i) => ({id: String(i), type, params, x: i + 1, y: 0}))];
  return {nodes, edges: nodes.slice(1).map((node, i) => ({from: nodes[i].id, to: node.id}))};
}
function group(steps) {
  return {id: 'course', name: '课程动作', ...chain(steps)};
}
function project(steps, repeats = 1) {
  const call = ['call_module', {module_id: 'course'}];
  return {version: 1, modules: [group(steps)], ...chain(Array(repeats).fill(call))};
}
function pose(head, duration, hold) {
  const angles = Array(22).fill(0);
  angles[21] = head;
  return ['sdk_pose', {angles, duration_ms: duration, hold_ms: hold}];
}
const wait = ['wait', {duration_ms: 0}];
const key = (time_ms, points) => ['track_keyframe', {time_ms, points}];
const cue = (file, delay_ms) => ['course_music', {file, delay_ms}];
const neutral = [0, [0, 0], [0, 0]];

// Run the actual exported Python with just the ROS/robot import points stubbed.
const harness = `
import json, os, sys, types

def stub(name, **attributes):
    module = types.ModuleType(name)
    module.__dict__.update(attributes)
    sys.modules[name] = module
    return module

events = []
rospy = stub('rospy', init_node=lambda *a, **k: events.append('init'),
             sleep=lambda s: events.append(['wait', s]), is_shutdown=lambda: False)
stub('motion')
stub('motion.bezierPlan', BezierPlan=None, toKeyFrames=None)
stub('motion.motionControl', GetJointAngle=None, SendJointCommand=None, WaitTrajectoryExecute=None,
     SetBodyhubTo_setStatus=lambda owner: events.append(['acquire', owner]) or True,
     ResetBodyhub=lambda: events.append('reset') or True)
class RosPack:
    def get_path(self, package):
        assert package == 'ros_actions_node' and 'init' in events
        return '/tests/ros_actions_node'
stub('rospkg', RosPack=RosPack, get_ros_paths=lambda: [])
def action(frames):
    assert '/tests/ros_actions_node/scripts' in sys.path
    events.append(['poses', list(frames)])
    frames.insert(0, 'SDK live starting position')
client = stub('lejufunc.client_action', action=action)
stub('lejufunc', client_action=client)
scope = {'__name__': 'compiled_course'}
exec(sys.stdin.read(), scope)
scope['play_tracks'] = lambda tracks: events.append(['tracks', tracks])
`;
function run(code, body) {
  const result = execFileSync('python3', ['-c', harness + body], {input: code, encoding: 'utf8', timeout: 10000});
  return JSON.parse(result.trim().split('\n').at(-1));
}

test('export preserves SDK lookahead, holds and sparse control points on repeated invocation', () => {
  const poses = [pose(4, 0, 3), pose(-2, 205, 0)];
  const sparse = [key(0, {21: [0, [0, 0], [7, 2]], 22: neutral}),
    key(100, {21: [5, [-3, 1], [10, 1]]}), key(200, {22: [2, [-4, 2], [0, 0]]})];
  const expected = [['poses', poses.map(([, p]) => [p.angles, p.duration_ms, p.hold_ms])],
    ['wait', 0], ['tracks', {21: [[[0, 0], [0, 0], [7, 2]], [[100, 5], [-3, 1], [10, 1]]],
      22: [[[0, 0], [0, 0], [0, 0]], [[200, 2], [-4, 2], [0, 0]]]}]];
  for (const reportProgress of [false, true]) {
    const {code} = compile(project([...poses, wait, ...sparse], 2), {reportProgress});
    assert.doesNotMatch(code, /course_audio|subprocess/);
    const events = run(code, "scope['main']()\nprint(json.dumps(events))\n");
    assert.deepEqual(events, ['init', ['acquire', 2], ...expected, ...expected, 'reset']);
  }
});

test('explicit waits split trajectories and do not change their start times', () => {
  const steps = [key(80, {21: neutral}), wait, key(0, {22: neutral})];
  const {code} = compile(project(steps));
  const events = run(code, "scope['main']()\nprint(json.dumps(events))\n");
  assert.deepEqual(events.slice(2, -1), [
    ['tracks', {21: [[[80, 0], [0, 0], [0, 0]]]}], ['wait', 0],
    ['tracks', {22: [[[0, 0], [0, 0], [0, 0]]]}],
  ]);
});

test('module edits reject ill-formed poses, curves, cue boundaries and filenames', () => {
  const validPose = pose(2, 20, 0);
  const cases = [
    [[pose(100, 20, 0)], /目标角/], [[pose(2, -1, 0)], /到达时间/], [[pose(2, 20, -1)], /停留时间/],
    [[['sdk_pose', {angles: [1], duration_ms: 20, hold_ms: 0}]], /22 个关节角/],
    [[key(0, {23: neutral})], /舵机编号/], [[key(0, {21: [0, [0], [0, 0]]})], /左右控制点/],
    [[key(10, {21: neutral}), key(10, {22: neutral})], /严格递增/],
    [[key(0, {21: [2, [0, 0], [-1, 0]]}), key(100, {21: neutral})], /时间轴倒退/],
    [[cue('song.wav', 1)], /同步配乐后/], [[cue('song.wav', 1), wait, validPose], /同步配乐后/],
    [[cue('sound/song.wav', 1), validPose], /音频文件名/], [[cue('x;\n.wav', 1), validPose], /音频文件名/],
    [[cue('song.wav', -1), validPose], /播放后间隔/],
  ];
  for (const [steps, error] of cases) assert.throws(() => validateModule(group(steps)), error);
  for (const step of [validPose, key(0, {22: neutral}), cue('song.wav', 0)]) {
    assert.throws(() => validateProject({version: 1, ...chain([step])}), /动作组内部/);
  }
});

const audioHarness = `
import pathlib, tempfile, threading
from unittest import mock
root = tempfile.TemporaryDirectory()
os.environ['HOME'] = root.name
folder = pathlib.Path(root.name) / 'Music' / 'actmusic'
folder.mkdir(parents=True)
for name in ['一.wav', 'two.ogg']:
    (folder / name).touch()
`;

test('soundtrack cues and fractional delays survive export for both trajectory formats', () => {
  const cues = [cue('一.wav', 0.25), cue('two.ogg', 0)];
  for (const motion of [pose(4, 100, 1), key(0, {22: neutral})]) {
    const {code} = compile(project([...cues, motion]));
    assert.match(code, /with course_audio\(\[\(u"\\u4e00.wav", 0.25\), \(u"two.ogg", 0\)\]\):/);
    const result = run(code, audioHarness + `
played = []
class Player:
    returncode = 0
    def __init__(self, args, **kwargs):
        assert args[:2] == ['play', '-q'] and kwargs == {'close_fds': True}
        played.append(pathlib.Path(args[2]).name)
    def poll(self): return self.returncode
with mock.patch('subprocess.Popen', Player):
    scope['main']()
print(json.dumps([played, events[-1]]))
`);
    assert.deepEqual(result, [['一.wav', 'two.ogg'], 'reset']);
  }
});

test('interrupt during motion reaps the active player and confirms BodyHub reset', () => {
  const {code} = compile(project([cue('一.wav', 0), pose(1, 100, 0)]), {reportProgress: true});
  const result = run(code, audioHarness + `
ready = threading.Event()
audio = []
class Player:
    returncode = None
    def __init__(self, args, **kwargs):
        audio.append('start')
        ready.set()
    def poll(self): return self.returncode
    def terminate(self):
        self.returncode = -15
        audio.append('terminate')
    def wait(self): audio.append('reap')
def interrupt(frames):
    assert ready.wait(2)
    raise KeyboardInterrupt
client.action = interrupt
with mock.patch('subprocess.Popen', Player):
    try:
        scope['main']()
    except SystemExit as exc:
        print(json.dumps([exc.code, audio, events]))
`);
  assert.deepEqual(result, [130, ['start', 'terminate', 'reap'], ['init', ['acquire', 2], 'reset']]);
});
