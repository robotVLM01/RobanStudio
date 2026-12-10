"""Exercise the generated Python using a mock ROS camera and real synthetic BGR images."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import types
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None


def compile_module(source, actions=(), uses=(), live=False):
    nodes = [dict(id="s", type="start", params={}, x=0, y=0),
             dict(id="c", type="call_module", params={"module_id": "m"}, x=100, y=0)]
    module = dict(id="m", name="视觉函数", kind="python", source=source,
                  uses=list(uses), actionIds=[action["id"] for action in actions])
    project = dict(version=1, nodes=nodes, edges=[{"from": "s", "to": "c"}],
                   modules=[module], actions=list(actions))
    if live:
        data = subprocess.check_output(["node", "backend/compile-run.cjs"], cwd=ROOT, input=json.dumps(project).encode())
        return json.loads(data)["code"]
    script = """
global.window = {};
for (const name of ["python-robot", "python-guard", "core"]) require("./frontend/" + name + ".js");
const project = JSON.parse(require("fs").readFileSync(0, "utf8"));
process.stdout.write(window.RobanCore.compile(project).code);
"""
    return subprocess.check_output(["node", "-e", script], cwd=ROOT, input=json.dumps(project).encode()).decode()


class PythonRobotTests(unittest.TestCase):
    def setUp(self):
        self.ros = types.ModuleType("rospy")
        self.ros.init_node = Mock()
        self.ros.is_shutdown = lambda: False
        self.ros.sleep = Mock()
        self.ros.ROSInterruptException = RuntimeError
        self.ctx = patch.dict(sys.modules, {"rospy": self.ros})
        self.ctx.start()
        self.addCleanup(self.ctx.stop)

    def test_pure_module_is_independent_of_camera_and_motion(self):
        source = ("def run(robot):\n"
                  "    total = 0\n"
                  "    for n in range(2):\n"
                  "        total += 15\n"
                  "    while total > 0:\n"
                  "        if total == 30:\n"
                  "            robot.wait_ms(total)\n"
                  "        else:\n"
                  "            robot.wait_ms(10)\n"
                  "        total -= 15\n")
        for live in (False, True):
            with self.subTest(live=live):
                program = compile_module(source, uses=["wait_ms"], live=live)
                self.assertNotIn("from motion.", program)
                self.assertNotIn("import cv2", program)
                ns = {"__name__": "program"}
                exec(program, ns)
                ns["main"]()
        self.assertEqual([call.args[0] for call in self.ros.sleep.call_args_list], [0.03, 0.01] * 2)

    def test_declared_capabilities_must_match_source_before_running(self):
        program = compile_module("def run(robot):\n    robot.wait_ms(20)\n", uses=[])
        with self.assertRaises((ValueError, RuntimeError)):
            exec(program, {"__name__": "__main__"})
        self.ros.init_node.assert_not_called()

    def test_named_entrypoint_executes_in_export_and_live_compiler(self):
        source = ("def _pause(robot):\n    robot.wait_ms(25)\n"
                  "def pause_briefly(robot):\n    _pause(robot)\n")
        for live in (False, True):
            with self.subTest(live=live):
                program = compile_module(source, uses=["wait_ms"], live=live)
                ns = {"__name__": "program"}
                exec(program, ns)
                self.ros.sleep.reset_mock()
                ns["main"]()
                self.ros.sleep.assert_called_once_with(0.025)

    @unittest.skipUnless(cv2, "OpenCV and NumPy needed to exercise vision")
    def test_camera_frames_gate_the_saved_action(self):
        source = "def run(robot):\n    robot.wait_for_ball('red')\n    robot.play_action('bodyhub_hands_up')\n"
        preset = ("global.window={}; require('./frontend/presets.js'); "
                  "process.stdout.write(JSON.stringify(window.RobanPresets.presets.find(a=>a.id==='bodyhub_hands_up')))")
        action = json.loads(subprocess.check_output(["node", "-e", preset], cwd=ROOT))
        program = compile_module(source, actions=[action], uses=["wait_for_ball", "play_action"], live=True)
        sdk = os.environ.get("ROBAN_SDK_SRC")
        if not sdk:
            self.skipTest("Set ROBAN_SDK_SRC to exercise the course motion planner")
        sys.path.insert(0, sdk)
        self.addCleanup(sys.path.remove, sdk)
        body = types.ModuleType("motion.motionControl")
        body.GetJointAngle = Mock(return_value=[0] * 22)
        body.ResetBodyhub = Mock(return_value=True)
        body.SendJointCommand = Mock()
        body.SetBodyhubTo_setStatus = Mock(return_value=True)
        body.WaitTrajectoryExecute = Mock()
        done = threading.Event()
        sub = Mock()
        sub.unregister = done.set
        frame_queue = []
        for shape, color in (("square", (0, 0, 255)), ("circle", (255, 0, 0)), ("circle", (0, 0, 255))):
            frame = np.zeros((140, 180, 3), dtype=np.uint8)
            if shape == "square":
                cv2.rectangle(frame, (45, 30), (105, 90), color, -1)
            else:
                cv2.circle(frame, (70, 65), 32, color, -1)
            frame_queue.append(frame)

        def subscribe(topic, msg_type, callback, **kwargs):
            def publish():
                # Publish sequentially until the module releases this subscription.
                for frame in frame_queue[:2]:
                    if done.wait(0.02):
                        return
                    callback(frame)
                while not done.wait(0.02):
                    callback(frame_queue[-1])
            worker = threading.Thread(target=publish)
            worker.daemon = True
            worker.start()
            return sub

        bridge = types.ModuleType("cv_bridge")
        bridge.CvBridge = lambda: types.SimpleNamespace(imgmsg_to_cv2=lambda frame, encoding: frame)
        images = types.ModuleType("sensor_msgs.msg")
        images.Image = object
        self.ros.get_param = Mock(return_value="/chin_camera/image")
        self.ros.Subscriber = Mock(side_effect=subscribe)
        self.addCleanup(done.set)
        self.addCleanup(signal.signal, signal.SIGINT, signal.getsignal(signal.SIGINT))
        ns = {"__name__": "program"}
        with patch.dict(sys.modules, {"motion.motionControl": body, "sensor_msgs.msg": images, "cv_bridge": bridge}):
            exec(program, ns)
            self.assertFalse(ns["ball_in_frame"](frame_queue[0], "red"))
            self.assertFalse(ns["ball_in_frame"](frame_queue[1], "red"))
            self.assertTrue(ns["ball_in_frame"](frame_queue[2], "red"))
            ns["main"]()
        self.assertEqual(self.ros.Subscriber.call_args.args[0], "/chin_camera/image")
        self.assertTrue(done.is_set())
        self.assertEqual(body.SendJointCommand.call_args.args[1], list(range(1, 23)))
        body.ResetBodyhub.assert_called_once()

        # Camera shutdown or unusable frames must never fall through to the action.
        body.SendJointCommand.reset_mock()
        self.ros.is_shutdown = lambda: True
        with patch.dict(sys.modules, {"sensor_msgs.msg": images, "cv_bridge": bridge}):
            with self.assertRaisesRegex(RuntimeError, "ROS shutdown"):
                ns["main"]()
        body.SendJointCommand.assert_not_called()
        self.assertEqual(body.ResetBodyhub.call_count, 2)


if __name__ == "__main__":
    unittest.main()
