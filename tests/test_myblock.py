"""MyBlock editor route, syntax checking and action lookups with the real shared validator."""
import io
import json
from email.message import Message
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from llm import ModelSettings
from server import Handler


class MyBlockTests(unittest.TestCase):
    def request(self, method, path, body=None, settings=None):
        handler = Mock()
        if settings is not None:
            handler.server.studio.model_settings = settings
        handler.path = path
        handler.local_request.return_value = True
        headers = Message()
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
            headers["Content-Length"] = str(len(data))
            handler.rfile = io.BytesIO(data)
        handler.headers = headers
        getattr(Handler, "do_" + method)(handler)
        handler.json_reply.assert_called_once()
        handler.server.studio.command.assert_not_called()
        return handler.json_reply.call_args.args

    def validate(self, source, actions=()):
        return self.request("POST", "/api/modules/validate", {"source": source, "actions": list(actions)})

    def test_function_is_parsed_without_executing_its_body(self):
        source = ("def run(robot):\n    x = 1 / 0\n    robot.wait_for_ball('red')\n"
                  "    robot.play_action('raise')\n    robot.play_action('raise')\n")
        status, data = self.validate(source, [{"id": "raise", "name": "举手"}])
        self.assertEqual((status, data), (200, {"entrypoint": "run", "actionIds": ["raise"], "uses": ["play_action", "wait_for_ball"]}))

    def test_named_entrypoint_and_legacy_run_priority(self):
        source = ("def _prepare(robot):\n    pass\n"
                  "def wave_hand(\n    robot\n):\n    _prepare(robot)\n")
        for code, expected in ((source, "wave_hand"),
                               (source + "def run(robot):\n    wave_hand(robot)\n", "run")):
            with self.subTest(expected=expected):
                status, data = self.validate(code)
                self.assertEqual((status, data.get("entrypoint")), (200, expected))

    def test_invalid_or_ambiguous_entrypoint(self):
        for code, reason in (("def wave(robot):\n    pass\ndef stand(robot):\n    pass", "多个"),
                             ("def wave(robot=None):\n    pass", "入口"),
                             ("def _wave(robot):\n    pass", "入口"),
                             ("def run():\n    pass\ndef wave(robot):\n    pass", "run(robot)")):
            with self.subTest(code=code):
                status, data = self.validate(code)
                self.assertEqual(status, 400)
                self.assertIn(reason, data["error"])

    def test_reports_line_for_invalid_source(self):
        for code in ("def run(robot):\n    robot.wait_ms(", "def run(robot):\n    robot.missing()"):
            with self.subTest(code=code):
                status, data = self.validate(code)
                self.assertEqual(status, 400)
                self.assertRegex(data["error"], r"第\s*2\s*行")

    def test_unknown_action_is_identified(self):
        status, data = self.validate("def run(robot):\n    robot.play_action('not_here')")
        self.assertEqual(status, 400)
        self.assertIn("not_here", data["error"])
        self.assertIn("动作", data["error"])

    def test_validates_request_shape(self):
        for body in ({}, {"source": "", "actions": []}, {"source": "pass", "actions": "invalid"},
                     {"source": "pass", "actions": [{"name": "举手"}]},
                     {"source": "x" * 16001, "actions": []}):
            with self.subTest(body=list(body)):
                self.assertEqual(self.request("POST", "/api/modules/validate", body)[0], 400)

    def test_page_model_routes_use_one_settings_instance(self):
        settings = ModelSettings()
        body = {"baseUrl": "https://example.org/v1", "model": "fixture", "apiKey": "fixture-token"}
        status, summary = self.request("POST", "/api/model-settings", body, settings)
        self.assertEqual((status, summary["model"], summary["hasKey"]), (200, "fixture", True))
        self.assertEqual(self.request("GET", "/api/model-settings", settings=settings), (200, summary))
        self.assertNotIn("fixture-token", str(summary))
        self.assertEqual(self.request("POST", "/api/modules/generate", {})[0], 400)


if __name__ == "__main__":
    unittest.main()
