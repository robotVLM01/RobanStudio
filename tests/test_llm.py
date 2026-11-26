"""Draft generation through a mock provider and the real editor validator; no robot required."""
import io
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from llm import GenerationError, ModelSettings, generate_module


CATALOG = [{"id": "bow", "name": "低头"}]
REQUEST = {"description": "低头并等待半秒", "actions": CATALOG}
STEPS = [
    {"type": "call_action", "params": {"action_id": "bow"}},
    {"type": "wait", "params": {"duration_ms": 500}},
    {"type": "move_joint", "params": {"joint_id": 22, "target_deg": 2, "duration_ms": 300}},
    {"type": "pose", "params": {"targets": [{"joint_id": 21, "target_deg": 0}], "duration_ms": 100}},
]


class GenerationTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"ROBAN_LLM_API_KEY": "test-key", "ROBAN_LLM_MODEL": "test-model",
                                      "ROBAN_LLM_BASE_URL": "http://127.0.0.1:8091/v1"}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        transport = patch("llm.build_opener")
        self.http = transport.start().return_value.open
        self.addCleanup(transport.stop)

    def provider(self, draft):
        wire = {"choices": [{"message": {"content": json.dumps(draft)}}]}
        self.http.return_value = io.BytesIO(json.dumps(wire).encode())

    def test_generates_only_editable_steps(self):
        self.provider({"name": "  致意 ", "steps": STEPS})
        self.assertEqual(generate_module(REQUEST), {"name": "致意", "steps": STEPS})
        req = self.http.call_args[0][0]
        self.assertEqual(req.full_url, "http://127.0.0.1:8091/v1/chat/completions")
        self.assertEqual(req.get_header("Authorization"), "Bearer test-key")
        data = json.loads(req.data)
        self.assertEqual(data["model"], "test-model")
        context = json.loads(data["messages"][-1]["content"])
        self.assertEqual(context["actions"], CATALOG)
        self.assertEqual(context["joint_degree_ranges"]["22"], [-20, 30])

    def test_page_settings_use_one_local_service_and_never_echo_keys(self):
        settings = ModelSettings()
        original = settings.status()
        self.assertEqual(original, {"source": "environment", "hasKey": True,
                                    "baseUrl": "http://127.0.0.1:8091/v1", "model": "test-model"})
        fields = {"baseUrl": "https://example.org/v1", "model": "page-model", "apiKey": "page-test-key"}
        saved = settings.update(fields)
        self.assertEqual(saved, {"baseUrl": fields["baseUrl"], "model": "page-model",
                                 "source": "page", "hasKey": True})
        self.assertEqual(ModelSettings().status(), original)
        settings.update({**fields, "baseUrl": fields["baseUrl"] + "/", "apiKey": "", "model": "next-model"})
        self.provider({"name": "致意", "steps": STEPS})
        generate_module(REQUEST, settings)
        req = self.http.call_args[0][0]
        self.assertEqual((req.full_url, req.get_header("Authorization")),
                         ("https://example.org/v1/chat/completions", "Bearer page-test-key"))
        self.assertEqual(json.loads(req.data)["model"], "next-model")
        self.assertEqual(settings.update({"reset": True}), original)
        self.assertEqual(settings.configuration()[1], "test-key")

    def test_saves_cannot_move_an_existing_key_to_another_base(self):
        settings = ModelSettings()
        for old_base, new_base in [(settings.status()["baseUrl"], "https://example.org/v1"),
                                   ("https://example.org/v1", "https://example.org/other")]:
            if old_base != settings.status()["baseUrl"]:
                settings.update({"baseUrl": old_base, "apiKey": "other-test-key", "model": "x"})
            previous = settings.configuration()
            with self.assertRaisesRegex(ValueError, "API Key"):
                settings.update({"baseUrl": new_base, "model": "x", "apiKey": ""})
            self.assertEqual(settings.configuration(), previous)

    def test_incomplete_environment_and_invalid_fields(self):
        with patch.dict(os.environ, {"ROBAN_LLM_MODEL": ""}):
            settings = ModelSettings()
            # A model can be supplied on the page while retaining a key for the same provider.
            settings.update({"baseUrl": settings.status()["baseUrl"], "model": "page-model", "apiKey": ""})
            self.assertEqual(settings.configuration()[1:], ("test-key", "page-model"))
        with patch.dict(os.environ, {"ROBAN_LLM_BASE_URL": "https://user:dummy@localhost/v1?token=hidden"}):
            settings = ModelSettings()
            self.assertEqual(settings.status()["baseUrl"], "")
            self.assertFalse(settings.status()["hasKey"])
            with self.assertRaises(ValueError):
                settings.update({"baseUrl": "https://api.openai.com/v1", "model": "x", "apiKey": ""})
        with patch.dict(os.environ, {}, clear=True):
            settings = ModelSettings()
            self.assertEqual((settings.status()["source"], settings.status()["hasKey"]), ("none", False))
            expected = settings.status()
            fields = {"baseUrl": expected["baseUrl"], "model": "x", "apiKey": "test-key"}
            for bad in ({"reset": 1}, {"model": "alone"}, {**fields, "baseUrl": "http://untrusted.example"},
                        {**fields, "apiKey": "key\ncontinuation"}, {**fields, "model": ""}):
                with self.subTest(bad=bad), self.assertRaises(ValueError):
                    settings.update(bad)
                self.assertEqual(settings.status(), expected)

    def test_invalid_inputs_never_call_provider(self):
        for body in ({"description": "", "actions": []}, {**REQUEST, "project": {}},
                     {**REQUEST, "actions": CATALOG * 2}, {**REQUEST, "actions": [{"name": "x"}]}):
            with self.subTest(body=body), self.assertRaises(ValueError):
                generate_module(body)
        self.http.assert_not_called()

    def test_invalid_steps_are_rejected(self):
        bad_steps = [
            [{"type": "call_action", "params": {"action_id": "invented"}}],
            [{"type": "python", "params": {"text": "example"}}],
            [{"type": "move_joint", "params": {"joint_id": 22, "target_deg": 31, "duration_ms": 200}}],
            [{"type": "move_joint", "params": {"joint_id": 22, "target_deg": 5, "duration_ms": 125}}],
            [{"type": "pose", "params": {"targets": [{"joint_id": 1, "target_deg": 0}] * 2,
                                         "duration_ms": 100}}],
            [{"type": "wait", "params": {"duration_ms": True}}],
            [{"type": "wait", "params": {"duration_ms": 0, "extra": ""}}],
            [], [STEPS[0]] * 65,
        ]
        for steps in bad_steps:
            with self.subTest(steps=steps):
                self.provider({"name": "草稿", "steps": steps})
                with self.assertRaises(GenerationError) as caught:
                    generate_module(REQUEST)
                self.assertEqual(caught.exception.status, 422)

    def test_capability_error(self):
        self.provider({"unsupported": True})
        with self.assertRaisesRegex(GenerationError, "无法表达"):
            generate_module(REQUEST)

    def test_fenced_json_and_truncated_output(self):
        draft = {"name": "致意", "steps": STEPS}
        content = "```json\n" + json.dumps(draft) + "\n```"
        for reason in ("stop", "length"):
            wire = {"choices": [{"message": {"content": content}, "finish_reason": reason}]}
            self.http.return_value = io.BytesIO(json.dumps(wire).encode())
            if reason == "stop":
                self.assertEqual(generate_module(REQUEST), draft)
            else:
                with self.assertRaisesRegex(GenerationError, "完整"):
                    generate_module(REQUEST)

    def test_configuration_and_remote_http(self):
        for config in ({"ROBAN_LLM_MODEL": ""}, {"ROBAN_LLM_API_KEY": ""},
                       {"ROBAN_LLM_BASE_URL": "http://nonlocal.example/v1"}):
            with self.subTest(config=config), patch.dict(os.environ, config):
                with self.assertRaises(GenerationError) as caught:
                    generate_module(REQUEST)
                self.assertEqual(caught.exception.status, 503)
        self.http.assert_not_called()

    def test_provider_errors_do_not_echo_keys_or_responses(self):
        for error in [HTTPError("unused", 401, "test-key", {}, io.BytesIO(b"test-key")),
                      URLError("test-key"), TimeoutError("test-key")]:
            with self.subTest(error=error):
                self.http.side_effect = error
                with self.assertRaises(GenerationError) as caught:
                    generate_module(REQUEST)
                self.assertEqual(caught.exception.status, 502)
                self.assertNotIn("test-key", str(caught.exception))
        self.http.side_effect = None
        self.http.return_value = io.BytesIO(b"bad upstream test-key")
        with self.assertRaisesRegex(GenerationError, "JSON"):
            generate_module(REQUEST)


if __name__ == "__main__":
    unittest.main()
