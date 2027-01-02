"""Exercise the built-in project GET handler without sockets or robot access."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
import server


class Request:
    def __init__(self, path="/api/builtin-projects/pickup"):
        self.path = path
        self.result = None

    def local_request(self):
        return True

    def json_reply(self, status, body):
        self.result = (status, body)


class BuiltinProjectRouteTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(prefix="roban-builtin-project-")
        self.addCleanup(directory.cleanup)
        self.project = Path(directory.name) / "完整取物示范.roban.json"
        self.mapping = patch.object(server, "PICKUP_PROJECT", self.project)
        self.mapping.start()
        self.addCleanup(self.mapping.stop)

    def get(self, path="/api/builtin-projects/pickup"):
        request = Request(path)
        server.Handler.do_GET(request)
        return request.result

    def test_reads_the_current_single_source_without_caching_or_robot_state(self):
        project = {"version": 2, "name": "完整取物示范", "nodes": [{"id": "start"}], "modules": []}
        self.project.write_text(json.dumps(project, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(self.get(), (200, project))
        project["name"] = "修改后的取物示范"
        self.project.write_text(json.dumps(project, ensure_ascii=False), encoding="utf-8")
        self.assertEqual(self.get(), (200, project))

    def test_missing_file_explains_which_folder_to_restore(self):
        status, body = self.get()
        self.assertEqual(status, 404)
        self.assertIn("examples/pick-place/取物", body["error"])

    def test_invalid_json_and_non_object_are_rejected(self):
        for source in (b"not json", b"[]", b"\xff"):
            self.project.write_bytes(source)
            status, body = self.get()
            self.assertEqual(status, 422)
            self.assertIn("读取失败", body["error"])

    def test_size_limit_is_enforced_before_json_parsing(self):
        self.project.write_bytes(b" " * (server.MAX_PROJECT_BYTES + 1))
        status, body = self.get()
        self.assertEqual(status, 422)
        self.assertIn("4 MiB", body["error"])

    def test_route_does_not_open_arbitrary_paths(self):
        for path in ("/api/builtin-projects/../server.py", "/api/builtin-projects/other", "/examples/pick-place/取物/完整取物示范.roban.json"):
            self.assertEqual(self.get(path)[0], 404)


if __name__ == "__main__":
    unittest.main()
