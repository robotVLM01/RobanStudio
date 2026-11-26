"""Local service contract: origin, graph-only runs and stale-task protection."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from server import Conflict, Handler, Studio


class ServiceTests(unittest.TestCase):
    def test_origin_and_host_must_match_local_server(self):
        handler = Mock()
        handler.server.server_port = 8765
        for host, origin, accepted in [
            ("localhost:8765", "http://localhost:8765", True),
            ("localhost:8765", "null", False),
            ("unrelated.example:8765", "http://unrelated.example:8765", False),
        ]:
            with self.subTest(host=host, origin=origin):
                handler.headers = {"Host": host, "Origin": origin}
                self.assertEqual(Handler.local_request(handler, writing=True), accepted)

    def test_only_valid_graph_can_reach_robot(self):
        robot = Mock()
        robot.status.return_value = {"connected": True, "state": "idle", "jobId": None}
        studio = Studio(("roban.local", "robot", 22), robot_factory=lambda *args: robot)
        with self.assertRaises(ValueError):
            studio.command("run", {"code": "pass"})
        project = {
            "version": 1,
            "nodes": [{"id": "s", "type": "start", "params": {}, "x": 0, "y": 0},
                      {"id": "wait", "type": "wait", "params": {"duration_ms": 7}, "x": 1, "y": 0}],
            "edges": [{"from": "s", "to": "wait"}],
        }
        bad = json.loads(json.dumps(project))
        bad["nodes"][1]["params"]["duration_ms"] = -1
        with self.assertRaises(ValueError):
            studio.command("run", {"project": bad})
        robot.run.assert_not_called()
        studio.command("run", {"project": project})
        code, ids, digest = robot.run.call_args.args
        self.assertEqual(ids, ["wait"])
        self.assertIn("report_node(0)", code)
        self.assertIn("rospy.sleep(7 / 1000.0)", code)
        self.assertEqual(len(digest), 64)
        robot.status.return_value.update(state="running", jobId="new-task")
        with self.assertRaises(Conflict):
            studio.command("stop", {"runId": "previous-task"})
        robot.stop.assert_not_called()
        studio.command("stop", {"runId": "new-task"})
        robot.stop.assert_called_once_with("new-task")


if __name__ == "__main__":
    unittest.main()
