"""A simulated provider, the application's real source inspector and no robot."""
import io
import json
import os
from pathlib import Path
import socket
import ssl
import sys
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from llm import GenerationError, ModelSettings, generate_module, provider_tls_context
from server import Handler, validate_module, authoring_reference


VISION_SOURCE = """import cv2
import numpy as np
import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge

def detect(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    low = cv2.inRange(hsv, np.array([0, 90, 60], dtype=np.uint8), np.array([10, 255, 255], dtype=np.uint8))
    high = cv2.inRange(hsv, (170, 90, 60), (179, 255, 255))
    contours = cv2.findContours(cv2.bitwise_or(low, high), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[-2]
    for contour in contours:
        area = cv2.contourArea(contour)
        perimeter = cv2.arcLength(contour, True)
        if area >= 75 and perimeter > 0 and 12.5664 * area / (perimeter * perimeter) >= 0.80:
            return True
    return False

def raise_hand_on_red_ball(robot):
    topic = rospy.get_param('~camera_topic', '/camera/color/image_raw')
    bridge = CvBridge()
    while not rospy.is_shutdown():
        message = rospy.wait_for_message(topic, Image, timeout=5)
        frame = bridge.imgmsg_to_cv2(message, 'bgr8')
        if detect(frame):
            robot.play_action('course-hand-2')
            return
"""
OLD = "def run(robot):\n    robot.wait_for_ball('red')\n    robot.play_action('course-hand-2')"
REQUEST = {"description": "识别到红球后举手", "actions": [{"id":"course-hand-2", "name":"举手"}]}
DRAFT = {"kind":"python", "source":VISION_SOURCE}


def reply(draft):
    text = json.dumps(draft) if not isinstance(draft, str) else draft
    return io.BytesIO(json.dumps({"choices": [{"message": {"content": text}}]}).encode())


class ProviderTrustTests(unittest.TestCase):
    def test_system_bundle_only_fills_an_unconfigured_macos_trust_store(self):
        cases = [
            ("darwin", 0, None, {}, True),
            ("darwin", 1, None, {}, False),
            ("darwin", 0, "/lazy/openssl/certs", {}, False),
            ("darwin", 0, None, {"SSL_CERT_FILE": "/configured/bundle.pem"}, False),
            ("darwin", 0, None, {"SSL_CERT_DIR": "/configured/certs"}, False),
            ("linux", 0, None, {}, False),
        ]
        for platform, roots, capath, env, should_load in cases:
            with self.subTest(platform=platform, roots=roots, capath=capath, env=env), \
                    patch("llm.sys.platform", platform), patch.dict(os.environ, env, clear=True), \
                    patch("llm.ssl.create_default_context") as create, \
                    patch("llm.ssl.get_default_verify_paths") as paths, \
                    patch("llm.MACOS_CA_BUNDLE", Path(__file__)):
                context = create.return_value
                context.cert_store_stats.return_value = {"x509_ca": roots}
                paths.return_value.capath = capath
                self.assertIs(provider_tls_context(), context)
                if should_load:
                    context.load_verify_locations.assert_called_once_with(cafile=__file__)
                else:
                    context.load_verify_locations.assert_not_called()


class AuthorTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"ROBAN_LLM_API_KEY": "test-key", "ROBAN_LLM_MODEL": "test-model",
                                      "ROBAN_LLM_BASE_URL": "http://127.0.0.1:8091/v1"}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        self.settings = ModelSettings()
        transport = patch("llm.build_opener")
        self.http = transport.start().return_value.open
        self.addCleanup(transport.stop)

    def generate(self, request=None):
        return generate_module(REQUEST if request is None else request, self.settings, validate_module, authoring_reference)

    def test_real_source_and_capabilities_are_sent_and_validated(self):
        self.http.return_value = reply(DRAFT)
        result = self.generate({**REQUEST, "currentSource": OLD})
        self.assertEqual(result, {**DRAFT, "name": "raise_hand_on_red_ball", "entrypoint": "raise_hand_on_red_ball",
                                  "actionIds": ["course-hand-2"], "uses": ["play_action"]})
        request = self.http.call_args.args[0]
        self.assertEqual(request.full_url, "http://127.0.0.1:8091/v1/chat/completions")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")
        messages = json.loads(request.data)["messages"]
        context = json.loads(messages[1]["content"])
        self.assertEqual((context["currentSource"], context["actions"]), (OLD, REQUEST["actions"]))
        self.assertEqual(context["joint_degree_ranges"]["22"], [-20, 30])
        self.assertIn("findContours", context["libraries"]["cv2"])

    def test_shortcut_repaired_from_validation_feedback(self):
        self.http.side_effect = [reply({**DRAFT, "source": OLD}), reply(DRAFT)]
        self.assertEqual(self.generate()["source"], VISION_SOURCE)
        self.assertEqual(self.http.call_count, 2)
        payload = json.loads(self.http.call_args.args[0].data)
        messages = payload["messages"]
        self.assertEqual(json.loads(messages[-2]["content"])["source"], OLD)
        self.assertIn("OpenCV", json.loads(messages[-1]["content"])["validationError"])

    def test_malformed_model_json_can_be_repaired(self):
        self.http.side_effect = [reply("not json"), reply(DRAFT)]
        self.assertEqual(self.generate()["name"], "raise_hand_on_red_ball")
        self.assertEqual(self.http.call_count, 2)

    def stream(self, request):
        handler = Mock()
        handler.server.studio.model_settings = self.settings
        handler.wfile = io.BytesIO()
        Handler.stream_module(handler, request)
        handler.send_header.assert_any_call("Content-Type", "application/x-ndjson; charset=utf-8")
        return [json.loads(line) for line in handler.wfile.getvalue().splitlines()]

    def test_stream_traces_failed_check_and_repair_in_execution_order(self):
        self.http.side_effect = [reply("not json"), reply(DRAFT)]
        history = [{"request": "取相机图像"}]
        events = self.stream({**REQUEST, "history": history, "currentSource": OLD})
        self.assertEqual([(e["phase"], e["state"], e.get("attempt")) for e in events[:-1]], [
            ("context", "running", None), ("context", "done", None),
            ("generate", "running", 1), ("generate", "done", 1),
            ("validate", "running", 1), ("validate", "error", 1),
            ("repair", "running", 2), ("repair", "done", 2),
            ("validate", "running", 2), ("validate", "done", 2),
        ])
        self.assertEqual(events[-1]["type"], "result")
        self.assertEqual(events[-1]["draft"]["entrypoint"], "raise_hand_on_red_ball")
        user_message = json.loads(self.http.call_args.args[0].data)["messages"][1]
        self.assertEqual(json.loads(user_message["content"])["history"], history)

    def test_stream_provider_failure_emits_one_terminal_error(self):
        self.http.side_effect = TimeoutError("test-key")
        events = self.stream(REQUEST)
        self.assertEqual(events[-1]["type"], "error")
        self.assertNotIn("test-key", str(events))
        self.assertNotIn("validate", [e.get("phase") for e in events])
        self.http.assert_called_once()

    def test_stream_rejects_invalid_history_before_calling_provider(self):
        for history in (None, ["earlier task"], [{"request": "x" * 1001}], [{"request": "x"}] * 5):
            with self.subTest(history=history):
                self.assertEqual(self.stream({**REQUEST, "history": history})[-1]["type"], "error")
        self.http.assert_not_called()

    def test_new_module_gets_a_descriptive_entrypoint_even_with_a_separate_model_title(self):
        generic = {"kind": "python", "name": "等待", "source": "def run(robot):\n    robot.wait_ms(20)"}
        named = {**generic, "source": generic["source"].replace("def run(", "def pause_briefly(")}
        self.http.side_effect = [reply(generic), reply(named)]
        result = self.generate()
        self.assertEqual((result["name"], result["entrypoint"]), ("pause_briefly", "pause_briefly"))
        self.assertEqual(result["source"], named["source"])
        self.assertEqual(self.http.call_count, 2)

    def test_editing_existing_run_entrypoint_is_supported(self):
        source = "def run(robot):\n    robot.wait_ms(20)"
        self.http.return_value = reply({"kind": "python", "name": "等待", "source": source})
        result = self.generate({**REQUEST, "currentSource": source})
        self.assertEqual((result["name"], result["entrypoint"]), ("run", "run"))
        self.assertEqual(self.http.call_count, 1)

    def test_repair_is_bounded_and_does_not_accept_unknown_actions(self):
        bad = {**DRAFT, "source": "def run(robot):\n    robot.play_action('missing')"}
        self.http.side_effect = [reply(bad), reply(bad)]
        with self.assertRaisesRegex(GenerationError, "missing") as caught:
            self.generate()
        self.assertEqual(caught.exception.status, 422)
        self.assertEqual(self.http.call_count, 2)

    def test_invalid_request_skips_provider(self):
        for request in ({}, {**REQUEST, "currentSource": "x" * 16001},
                        {**REQUEST, "actions": REQUEST["actions"] * 2}):
            with self.subTest(request=list(request)), self.assertRaises(ValueError):
                self.generate(request)
        self.http.assert_not_called()

    def test_provider_errors_are_not_retried_and_do_not_echo_credentials(self):
        for error, code in [(HTTPError("unused", 401, "test-key", {}, io.BytesIO(b"test-key")), 502),
                            (URLError(ssl.SSLCertVerificationError("test-key")), 502),
                            (URLError(socket.gaierror("test-key")), 502), (TimeoutError("test-key"), 504)]:
            self.http.reset_mock()
            self.http.side_effect = error
            with self.subTest(error=error), self.assertRaises(GenerationError) as caught:
                self.generate()
            self.assertEqual(caught.exception.status, code)
            self.assertNotIn("test-key", str(caught.exception))
            self.assertEqual(self.http.call_count, 1)

    def test_key_is_bound_to_provider_and_never_echoed(self):
        self.settings.update({"baseUrl":"https://example.org/v1", "model":"model", "apiKey":"page-key"})
        with self.assertRaises(ValueError):
            self.settings.update({"baseUrl":"https://example.net/v1", "model":"model", "apiKey":""})
        info = self.settings.update({"baseUrl":"https://example.org/v1", "model":"other", "apiKey":""})
        self.assertEqual(info, {"baseUrl":"https://example.org/v1", "model":"other", "source":"page", "hasKey":True})
        self.assertEqual(self.settings.configuration()[1], "page-key")
        self.assertEqual(self.settings.update({"reset":True})["source"], "environment")
        self.assertEqual(self.settings.configuration()[1], "test-key")


if __name__ == "__main__":
    unittest.main()
