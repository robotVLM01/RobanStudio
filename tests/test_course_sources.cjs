const {test} = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");

global.window = {};
require("../frontend/course-sources.js");
const registry = window.RobanSources;

test("course functions and full source placeholders keep separate identities", () => {
  assert.equal(new Set(registry.groups.map(g => g.courseId)).size, registry.groups.length);
  assert.equal(new Set(registry.entries.map(e => e.id)).size, registry.entries.length);
  for (const group of registry.groups) {
    for (const step of group.steps) {
      if (step.type === "wait") continue;
      assert.equal(step.type, "source_module");
      if (step.params.ref) {
        const entry = registry.get(step.params.ref);
        assert.ok(entry);
        assert.equal(entry.origin, group.source);
        assert.ok(entry.source.startsWith("def " + entry.entry + "():"));
      } else {
        const p = step.params;
        assert.equal(p.origin, group.source);
        const digest = createHash("sha256").update(p.source, "utf8").digest("hex");
        assert.equal(registry.fromDigest(digest), group);
      }
    }
  }
  const digits = registry.groups.find(g => g.courseId === "ros_detect_digits");
  assert.deepEqual(digits.steps.map(s => s.type), ["wait", "source_module"]);
  assert.equal(digits.steps[0].params.duration_ms, 2000);
  assert.equal(registry.get("unknown"), undefined);
  assert.equal(registry.fromDigest("unknown"), undefined);
});

test("embedded Python functions retain course service calls, messages, hardware reads and cleanup", () => {
  const program = String.raw`
import ast, json, sys, types
from unittest.mock import patch

entries = json.load(sys.stdin)
fns = {}
for entry in entries:
    source = entry['source']
    tree = ast.parse(source)
    assert len(tree.body) == 1
    fn = tree.body[0]
    assert isinstance(fn, ast.FunctionDef) and fn.name == entry['entry'] and not fn.args.args
    scope = {}
    exec(compile(source, entry['origin'], 'exec'), scope)
    fns[entry['id']] = scope[entry['entry']]

def fake(name, **args):
    module = types.ModuleType(name)
    module.__dict__.update(args)
    sys.modules[name] = module
    if '.' in name:
        parent, _, sub = name.rpartition('.')
        setattr(sys.modules[parent], sub, module)
    return module

log = []
targets = {}
def proxy(name, typ):
    def request(*args):
        log.append((name, args))
        return targets[name]
    return request

def subscriber(topic, typ, callback, queue_size):
    log.append(('subscribe', topic))
    callback(types.SimpleNamespace(voltage=12.4603))
    return types.SimpleNamespace(unregister=lambda: log.append(('unregister', topic)))

fake('rospy', ServiceProxy=proxy, wait_for_service=lambda *a, **kw: None, is_shutdown=lambda: False,
     loginfo=lambda *a: None, logerr=lambda *a: None, logwarn=lambda *a: None, Subscriber=subscriber)
for name, payload in {
    'ros_vision_node.srv': {'HeadCamDigitalDetectSrv': object, 'FaceDetectService': object},
    'ros_AIUI_node.srv': {'textToSpeak': object},
    'ros_speech_node.srv': {'TextService': object},
    'sensor_msgs.msg': {'BatteryState': object},
    'bodyhub.srv': {'SrvServoScan': object}
}.items():
    fake(name.split('.')[0])
    fake(name, **payload)
tts = '/aiui/text_to_speak'
cam = '/ros_vision_node/head_cam_digital_detection'
face = '/ros_vision_node/face_detect'
targets[tts] = types.SimpleNamespace(is_success=True)
def detect(items):
    targets[cam] = types.SimpleNamespace(detect_result=json.dumps({'map_item': items}))
    fns['detect_and_speak_digits']()
    return log[-1]

# Label 0 maps to 4, label 1 to 3. Keep the highest-confidence box
# per digit, use its center for ordering, and ignore low scores and unknowns.
assert detect([[0,.6,0,0,10,10], [1,.7,10,0,20,10], [0,.9,20,0,30,10],
               [2,.3,0,0,3,3], [7,1,1,1,5,5]]) == (tts, ('我从左到右检测到的数字是3，4',))
assert detect([]) == (tts, ('我没有检测到数字，请把数字放到我的正前方',))
targets[face] = types.SimpleNamespace(result=json.dumps([{'gender':'Male','emotion':'Happy','age':'20-30','location':{'width':5,'height':5}}]))
assert fns['analyse_and_speak_face']() is True
assert log[-1] == (tts, ('我检测到一张人脸，性别可能是男性，年龄大约是20到30岁，当前表情是开心',))

speech = '/ros_speech_node/text_to_speech_service'
targets[speech] = types.SimpleNamespace(errorMsg='', filepath='/tmp/course.wav')
with patch('subprocess.check_output') as player:
    for name, lang, text in [('speak_look_happy','CN','你看起来很开心'),('speak_no_apple','CN','机器人不需要吃苹果'),('speak_oh_yeah','EN','oh yeah!')]:
        fns[name]()
        assert log[-1] == (speech, (lang, 'male', text))
        player.assert_called_with(['play', '/tmp/course.wav'])

class Player:
    def play_complete_voice(self, path, name):
        assert path == '/course/keyboards/voice/'
        log.append(('voice', name))
    play_single_voice = play_complete_voice
fake('play_tts_file', Player=Player)
fake('rospkg', RosPack=lambda: types.SimpleNamespace(get_path=lambda pkg: '/course/' + pkg))
orig_path = sys.path[:]
with patch('time.sleep'):
    fns['announce_battery_level']()
assert ('voice','100') in log
assert log[-1] == ('unregister','/MediumSize/SensorHub/BatteryState')
scan = '/MediumSize/BodyHub/ScanServo'
targets[scan] = types.SimpleNamespace(getData=list(range(1,23)) + [111,112,200])
fns['scan_and_report_servos']()
assert (scan, ('all',)) in log and log[-1] == ('voice', 'pass_scan')
fake('psutil')
with patch('os.popen', return_value=types.SimpleNamespace(readlines=lambda: ['0\n'])):
    fns['announce_network_status']()
assert log[-1] == ('voice','unconnected_wifi')
assert sys.path == orig_path
`;
  execFileSync("python3", ["-c", program], {input: JSON.stringify(registry.entries), encoding: "utf8"});
});
