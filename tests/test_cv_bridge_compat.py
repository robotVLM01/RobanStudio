"""Check cv_bridge's native-text boundary through the shipped Python guard.

ROS and cv_bridge are replaced with strict fakes; these checks send no robot
commands. The optional Python 2 check exercises real unicode literals when that
interpreter is installed, without fetching or installing a runtime.
"""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[1]


class UnicodeText(str):
    """Exercise native-str normalization even on a Python 3 test host."""


class CvBridgeCompatibilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        node = shutil.which("node")
        if not node:
            bundled = (Path.home() / ".cache/codex-runtimes/codex-primary-runtime"
                       / "dependencies/node/bin/node")
            node = str(bundled) if bundled.is_file() else None
        if not node:
            raise unittest.SkipTest("Node.js is required to load the actual Python guard")
        cls.guard_source = subprocess.check_output([
            node, "-e", "process.stdout.write(require('./frontend/python-guard.js').guard)"
        ], cwd=ROOT, text=True, timeout=20)
        scope = {}
        exec(compile(cls.guard_source, "<actual Python guard>", "exec"), scope)
        cls.run_module = staticmethod(scope["run_robot_module"])

    def setUp(self):
        self.image = types.SimpleNamespace(encoding=UnicodeText("rgb8"), data=object())
        self.converted = object()
        self.calls = []
        self.bridge_error = type("CvBridgeError", (Exception,), {})
        self.ros_error = type("ROSException", (Exception,), {})
        test = self

        class NativeBridge:
            def imgmsg_to_cv2(self, img_msg, desired_encoding="passthrough"):
                test.calls.append((img_msg, desired_encoding))
                if type(desired_encoding) is not str:
                    raise TypeError("legacy cv_bridge requires the native str type")
                return test.converted

        self.native_bridge = NativeBridge
        self.bridge_package = types.ModuleType("cv_bridge")
        self.bridge_package.CvBridge = Mock(side_effect=NativeBridge)
        self.bridge_package.CvBridgeError = self.bridge_error
        self.ros = types.ModuleType("rospy")
        self.ros.is_shutdown = lambda: False
        self.ros.ROSException = self.ros_error
        self.ros.wait_for_message = Mock(return_value=self.image)
        self.messages = types.ModuleType("sensor_msgs.msg")
        self.messages.Image = object
        self.modules = {"cv_bridge": self.bridge_package, "rospy": self.ros,
                        "sensor_msgs.msg": self.messages}

    def execute(self, source, **arguments):
        with patch.dict(sys.modules, self.modules):
            return self.run_module(source, object(), [], [], arguments)

    def conversion_source(self, imported="from cv_bridge import CvBridge",
                          constructor="CvBridge", call="bridge.imgmsg_to_cv2(image, encoding)"):
        return (imported + "\n\ndef convert(robot, image=0, encoding='bgr8'):\n"
                "    bridge = " + constructor + "()\n    return " + call + "\n")

    def test_each_supported_import_and_encoding_argument_form_uses_native_str(self):
        for imported, constructor in [
            ("from cv_bridge import CvBridge", "CvBridge"),
            ("from cv_bridge import CvBridge as Bridge", "Bridge"),
            ("import cv_bridge", "cv_bridge.CvBridge"),
            ("import cv_bridge as bridge_api", "bridge_api.CvBridge"),
        ]:
            for call, expected in [
                ("bridge.imgmsg_to_cv2(image)", "passthrough"),
                ("bridge.imgmsg_to_cv2(image, encoding)", "bgr8"),
                ("bridge.imgmsg_to_cv2(image, desired_encoding=encoding)", "bgr8"),
                ("bridge.imgmsg_to_cv2(img_msg=image, desired_encoding=encoding)", "bgr8"),
            ]:
                with self.subTest(imported=imported, call=call):
                    self.calls[:] = []
                    result = self.execute(self.conversion_source(imported, constructor, call),
                                          image=self.image, encoding=UnicodeText("bgr8"))
                    self.assertIs(result, self.converted)
                    self.assertEqual(len(self.calls), 1)
                    image, encoding = self.calls[0]
                    self.assertIs(image, self.image)
                    self.assertIs(type(encoding), str)
                    self.assertEqual(encoding, expected)

    def test_literal_and_default_parameter_encodings_are_supported(self):
        for call in ("bridge.imgmsg_to_cv2(image, 'bgr8')",
                     "bridge.imgmsg_to_cv2(image, encoding)"):
            with self.subTest(call=call):
                self.calls[:] = []
                self.assertIs(self.execute(self.conversion_source(call=call), image=self.image),
                              self.converted)
                self.assertIs(type(self.calls[0][1]), str)
                self.assertEqual(self.calls[0][1], "bgr8")

    def test_message_and_native_bridge_class_are_not_modified(self):
        factory = self.bridge_package.CvBridge
        encoding, data = self.image.encoding, self.image.data
        self.execute(self.conversion_source(), image=self.image, encoding=UnicodeText("bgr8"))
        self.assertIs(self.image.encoding, encoding)
        self.assertIs(self.image.data, data)
        self.assertIs(self.bridge_package.CvBridge, factory)
        factory.assert_called_once_with()
        # The global native bridge is unchanged for callers outside guarded modules.
        with self.assertRaisesRegex(TypeError, "native str"):
            self.native_bridge().imgmsg_to_cv2(self.image, UnicodeText("bgr8"))

    def test_invalid_nontext_encoding_is_forwarded_without_stringification(self):
        for invalid in (None, 7, b"bgr8"):
            with self.subTest(encoding=invalid):
                self.calls[:] = []
                with self.assertRaisesRegex(TypeError, "native str"):
                    self.execute(self.conversion_source(), image=self.image, encoding=invalid)
                self.assertEqual(len(self.calls), 1)
                self.assertIs(self.calls[0][1], invalid)

    def test_bridge_exception_is_propagated_unchanged(self):
        error = self.bridge_error("bad image encoding")
        native = types.SimpleNamespace(imgmsg_to_cv2=Mock(side_effect=error))
        self.bridge_package.CvBridge = Mock(return_value=native)
        with self.assertRaises(self.bridge_error) as caught:
            self.execute(self.conversion_source(), image=self.image, encoding=UnicodeText("bgr8"))
        self.assertIs(caught.exception, error)
        native.imgmsg_to_cv2.assert_called_once_with(self.image, "bgr8")

    def test_published_bridge_error_remains_catchable(self):
        error = self.bridge_error("bad image")
        native = types.SimpleNamespace(imgmsg_to_cv2=Mock(side_effect=error))
        self.bridge_package.CvBridge = Mock(return_value=native)
        source = """from cv_bridge import CvBridge, CvBridgeError

def convert(robot, image=0):
    try:
        frame = CvBridge().imgmsg_to_cv2(image, 'bgr8')
    except CvBridgeError:
        return False
    return True
"""
        self.assertIs(self.execute(source, image=self.image), False)

    def test_camera_timeout_is_not_converted_into_a_negative_detection(self):
        error = self.ros_error("camera wait timed out")
        self.ros.wait_for_message.side_effect = error
        source = """import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge

def convert(robot):
    image = rospy.wait_for_message('/camera/color/image_raw', Image, timeout=3)
    frame = CvBridge().imgmsg_to_cv2(image, 'bgr8')
    return True
"""
        with self.assertRaises(self.ros_error) as caught:
            self.execute(source)
        self.assertIs(caught.exception, error)
        self.ros.wait_for_message.assert_called_once_with(
            "/camera/color/image_raw", object, timeout=3)
        self.bridge_package.CvBridge.assert_not_called()

    def test_real_python2_unicode_literals_when_interpreter_is_available(self):
        python2 = os.environ.get("ROBAN_PYTHON2") or shutil.which("python2.7") or shutil.which("python2")
        if not python2:
            self.skipTest("Python 2 is not installed; native unicode execution was not verified")
        script = r'''
import io
import sys
import types

scope = {}
with io.open(sys.argv[1], encoding='utf-8') as handle:
    eval(compile(handle.read(), '<actual Python guard>', 'exec'), scope)
ros = types.ModuleType('rospy')
ros.is_shutdown = lambda: False
sys.modules['rospy'] = ros
calls = []
image = object()
converted = object()
class NativeBridge(object):
    def imgmsg_to_cv2(self, img_msg, desired_encoding='passthrough'):
        assert img_msg is image
        assert type(desired_encoding) is str, repr(type(desired_encoding))
        calls.append(desired_encoding)
        return converted
bridge = types.ModuleType('cv_bridge')
bridge.CvBridge = NativeBridge
sys.modules['cv_bridge'] = bridge
for imported, constructor in [
        ('from cv_bridge import CvBridge', 'CvBridge'),
        ('from cv_bridge import CvBridge as Bridge', 'Bridge'),
        ('import cv_bridge', 'cv_bridge.CvBridge')]:
    for call in ['bridge.imgmsg_to_cv2(image)',
                 "bridge.imgmsg_to_cv2(image, 'bgr8')",
                 'bridge.imgmsg_to_cv2(image, desired_encoding=encoding)']:
        source = (imported + "\n\ndef convert(robot, image=0, encoding='bgr8'):\n"
                  '    bridge = ' + constructor + '()\n    return ' + call + '\n')
        result = scope['run_robot_module'](source, object(), [], [],
                                          {'image': image, 'encoding': u'bgr8'})
        assert result is converted
assert len(calls) == 9
print('Python 2 native-str checks passed')
'''
        with tempfile.TemporaryDirectory(prefix="roban-cvbridge-test-") as directory:
            guard_path = Path(directory) / "guard.py"
            guard_path.write_text(self.guard_source, encoding="utf-8")
            result = subprocess.run([python2, "-c", script, str(guard_path)],
                                    text=True, capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Python 2 native-str checks passed", result.stdout)


if __name__ == "__main__":
    unittest.main()
