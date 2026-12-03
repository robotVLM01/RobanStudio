"""Run independently written MyBlocks through both compilers with local ROS data."""
import sys
import json
import subprocess
import types
import unittest
from unittest.mock import Mock, patch

from test_python_robot import ROOT, compile_module
try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None


DETECT = """import cv2
import numpy as np
import math
import rospy
from cv_bridge import CvBridge
from sensor_msgs.msg import Image

MIN_AREA = 100
def round_red(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    low = cv2.inRange(hsv, np.array([0, 100, 70], dtype=np.uint8), np.array([10, 255, 255], dtype=np.uint8))
    high = cv2.inRange(hsv, (170, 100, 70), (179, 255, 255))
    contours = cv2.findContours(cv2.bitwise_or(low, high), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[-2]
    for contour in contours:
        area = cv2.contourArea(contour)
        perimeter = cv2.arcLength(contour, True)
        if area >= MIN_AREA and perimeter and 4 * math.pi * area / (perimeter * perimeter) > 0.83:
            return True
    return False

def run(robot):
    bridge = CvBridge()
    topic = rospy.get_param('~camera_topic', '/camera/color/image_raw')
    hits = 0
    while not rospy.is_shutdown():
        msg = rospy.wait_for_message(topic, Image, timeout=5)
        frame = bridge.imgmsg_to_cv2(msg, 'bgr8')
        hits = hits + 1 if round_red(frame) else 0
        if hits == 2:
            robot.wait_ms(100)
            return
"""


class AuthoredModuleTests(unittest.TestCase):
    def setUp(self):
        self.ros = types.ModuleType("rospy")
        self.ros.init_node = Mock()
        self.ros.is_shutdown = lambda: False
        self.ros.sleep = Mock()
        self.ros.ROSInterruptException = RuntimeError
        self.images = types.ModuleType("sensor_msgs.msg")
        self.images.Image = type("Image", (), {})
        self.bridge = types.ModuleType("cv_bridge")
        self.bridge.CvBridge = lambda: types.SimpleNamespace(imgmsg_to_cv2=lambda msg, encoding: msg)
        self.std = types.ModuleType("std_msgs.msg")
        self.std.Float32 = type("Float32", (), {})
        self.modules = {"rospy": self.ros, "sensor_msgs.msg": self.images,
                        "cv_bridge": self.bridge, "std_msgs.msg": self.std}

    def run_module(self, source, live=False):
        exported = compile_module(source, uses=["wait_ms"], live=live)
        with patch.dict(sys.modules, self.modules):
            exec(exported, {"__name__":"__main__"})

    @unittest.skipUnless(cv2, "OpenCV and NumPy required for native image processing")
    def test_native_ball_algorithm_uses_fresh_frames(self):
        square = np.zeros((160, 180, 3), dtype=np.uint8)
        cv2.rectangle(square, (40, 30), (110, 100), (0, 0, 255), -1)
        red = np.zeros_like(square)
        cv2.circle(red, (80, 70), 36, (0, 0, 255), -1)
        blue = np.zeros_like(square)
        cv2.circle(blue, (80, 70), 36, (255, 0, 0), -1)
        self.ros.get_param = Mock(return_value="/chin_camera/image")
        frames = [square, square, blue, blue, red, blue, red, red]
        for live in (False, True):
            self.ros.wait_for_message = Mock(side_effect=frames)
            self.run_module(DETECT, live=live)
            self.assertEqual(self.ros.wait_for_message.call_count, len(frames))
            self.ros.wait_for_message.assert_called_with("/chin_camera/image", self.images.Image, timeout=5)
            self.ros.sleep.assert_called_once_with(0.1)
            self.ros.sleep.reset_mock()

    @unittest.skipUnless(cv2, "OpenCV and NumPy required for generated vision module")
    def test_native_detector_dispatches_course_hand_action(self):
        source = DETECT.replace("robot.wait_ms(100)", "robot.play_action('bodyhub_hands_up')")
        lookup = ("global.window={};require('./frontend/presets.js');"
                  "console.log(JSON.stringify(window.RobanPresets.presets.find(a=>a.id==='bodyhub_hands_up')))")
        action = json.loads(subprocess.check_output(["node", "-e", lookup], cwd=ROOT))
        program = compile_module(source, actions=[action], uses=["play_action"], live=True)
        frame = np.zeros((140, 180, 3), dtype=np.uint8)
        cv2.circle(frame, (70, 65), 32, (0, 0, 255), -1)
        self.ros.wait_for_message = Mock(side_effect=[np.zeros_like(frame), frame, frame])
        self.ros.get_param = Mock(return_value="/camera/color/image_raw")
        with patch.dict(sys.modules, {**self.modules, "motion.motionControl":Mock(), "motion.bezierPlan":Mock()}):
            scope = {"__name__":"module_test"}
            exec(program, scope)
            track_calls = []
            scope["play_tracks"] = lambda tracks: track_calls.append((self.ros.wait_for_message.call_count, tracks))
            scope["module_1"]()
        self.assertEqual(track_calls, [(3, {int(k):v for k, v in action["tracks"].items()})])

    @unittest.skipUnless(cv2, "OpenCV and NumPy required for image statistics")
    def test_image_roi_and_independent_sensor_input(self):
        source = """import numpy as np
import cv2
import rospy
from sensor_msgs.msg import Image
from std_msgs.msg import Float32
from cv_bridge import CvBridge

def roi_brightness(frame):
    h, w = frame.shape[:2]
    center = frame[h//4:3*h//4, w//4:3*w//4]
    return np.mean(cv2.cvtColor(center, cv2.COLOR_BGR2GRAY))

def run(robot):
    sensor = rospy.wait_for_message('/sensor/value', Float32)
    image = rospy.wait_for_message('/camera/color/image_raw', Image, timeout=2)
    level = roi_brightness(CvBridge().imgmsg_to_cv2(image, 'bgr8'))
    if level > sensor.data:
        robot.wait_ms(20)
"""
        data = np.zeros((40, 20, 3), dtype=np.uint8)
        data[10:30, 5:15] = 200
        sensor = types.SimpleNamespace(data=180)
        for threshold, count in [(180, 1), (210, 0)]:
            sensor.data = threshold
            self.ros.wait_for_message = Mock(side_effect=[sensor, data])
            self.run_module(source, live=True)
            self.assertEqual(self.ros.sleep.call_count, count)
            self.ros.sleep.reset_mock()

    def test_camera_error_does_not_advance_the_module(self):
        self.ros.get_param = Mock(return_value="/camera/color/image_raw")
        self.ros.wait_for_message = Mock(side_effect=RuntimeError("No camera data"))
        if cv2 is None:
            self.skipTest("OpenCV and NumPy required for module imports")
        with self.assertRaisesRegex(RuntimeError, "No camera data"):
            self.run_module(DETECT)
        self.ros.sleep.assert_not_called()

    def test_camera_timeout_handling_preserves_stop(self):
        source = """import rospy
from sensor_msgs.msg import Image

def run(robot):
    try:
        rospy.wait_for_message('/camera', Image, timeout=2)
    except rospy.ROSException:
        robot.wait_ms(30)
"""
        class RosError(Exception):
            pass

        class Interrupted(RosError, KeyboardInterrupt):
            pass

        self.ros.ROSException = RosError
        self.ros.wait_for_message = Mock(side_effect=RosError("no frame"))
        self.run_module(source)
        self.ros.sleep.assert_called_once_with(0.03)
        self.ros.sleep.reset_mock()
        self.ros.wait_for_message.side_effect = Interrupted("stop")
        with self.assertRaises(Interrupted):
            self.run_module(source)
        self.ros.sleep.assert_not_called()

    def test_static_checks_do_not_load_vision_packages(self):
        program = compile_module(DETECT, uses=["wait_ms"], live=True)
        self.ros.init_node = Mock()
        with patch.dict(sys.modules, {**self.modules, "cv2":None, "numpy":None}):
            exec(program, {"__name__":"inspection"})
        self.ros.init_node.assert_not_called()


if __name__ == "__main__":
    unittest.main()
