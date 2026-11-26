"""Offline regression tests. Set ROBAN_SDK_SRC to leju_lib_pkg/src, then run this file."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import types
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[1]


def export_action(tracks, extra_nodes=(), live=False):
    nodes = [dict(id="s", type="start", params={}, x=0, y=0),
             dict(id="a", type="call_action", params={"action_id": "demo"}, x=200, y=0)]
    nodes.extend(extra_nodes)
    project = dict(version=1, nodes=nodes,
                   edges=[{"from": a["id"], "to": b["id"]} for a, b in zip(nodes, nodes[1:])],
                   actions=[dict(id="demo", name="动作", tracks=tracks)])
    if live:
        result = subprocess.check_output(["node", "backend/compile-run.cjs"], cwd=ROOT,
                                         input=json.dumps(project).encode("utf-8"))
        return json.loads(result)["code"]
    return subprocess.check_output(
        ["node", "-e", "global.window = {}; require('./frontend/core.js');"
         "const p = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
         "process.stdout.write(window.RobanCore.compile(p).code);"],
        cwd=ROOT, input=json.dumps(project).encode("utf-8")).decode("utf-8")


def key(time, angle):
    return [[time, angle], [0, 0], [0, 0]]


class ExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sdk = os.environ.get("ROBAN_SDK_SRC")
        if not sdk:
            raise RuntimeError("Set ROBAN_SDK_SRC to the local leju_lib_pkg/src directory")
        sys.path.insert(0, sdk)
        from motion import bezierPlan
        cls.planner = bezierPlan

    def setUp(self):
        self.ros = types.ModuleType("rospy")
        self.ros.init_node = Mock()
        self.ros.is_shutdown = lambda: False
        self.ros.sleep = Mock()
        self.body = types.ModuleType("motion.motionControl")
        self.body.SetBodyhubTo_setStatus = Mock(return_value=True)
        self.body.ResetBodyhub = Mock()
        self.body.GetJointAngle = Mock(return_value=[0] * 20 + [-6, 3])
        self.body.SendJointCommand = Mock()
        self.body.WaitTrajectoryExecute = Mock()

    def execute(self, tracks, extra_nodes=(), live=False):
        namespace = {"__name__": "__main__"}
        if live:
            self.addCleanup(signal.signal, signal.SIGINT, signal.getsignal(signal.SIGINT))
        with patch.dict(sys.modules, {"rospy": self.ros, "motion.motionControl": self.body}):
            exec(export_action(tracks, extra_nodes, live), namespace)

    def test_stop_during_control_acquisition(self):
        def acquire(_control_id):
            os.kill(os.getpid(), signal.SIGINT)
            return True
        self.body.SetBodyhubTo_setStatus.side_effect = acquire
        self.body.ResetBodyhub.return_value = True
        with self.assertRaises(SystemExit) as stopped:
            self.execute({22: [key(20, 7)]}, live=True)
        self.assertEqual(stopped.exception.code, 130)
        self.body.SendJointCommand.assert_not_called()
        self.body.ResetBodyhub.assert_called_once_with()

    def test_live_stop_reports_failed_reset(self):
        self.body.WaitTrajectoryExecute.side_effect = KeyboardInterrupt
        self.body.ResetBodyhub.return_value = -1
        with self.assertRaisesRegex(RuntimeError, "confirm BodyHub reset"):
            self.execute({22: [key(20, 7)]}, live=True)

    def test_short_motion(self):
        self.execute({22: [key(20, 7)]})
        commands = [args[0] for args in self.body.SendJointCommand.call_args_list]
        self.assertEqual(commands, [(2, [22], [3]), (2, [22], [5]), (2, [22], [7])])
        self.body.GetJointAngle.assert_called_once_with(list(range(1, 23)))
        self.body.WaitTrajectoryExecute.assert_called_with(True)
        self.body.ResetBodyhub.assert_called_once_with()

    def test_synchronized_sparse_tracks(self):
        tracks = {1: [key(0, 0), key(10, 100)], 21: [key(1500, 12)],
                  22: [[[1200, -4], [-150, 2], [200, 1]], key(2630, 16)]}
        wait = dict(id="w", type="wait", params={"duration_ms": 75}, x=400, y=0)
        self.execute(tracks, [wait])
        commands = [args[0] for args in self.body.SendJointCommand.call_args_list]
        self.assertEqual(len(commands), 264)
        # Compare each column against its independently planned, unpadded SDK track.
        for col, (servo, limits, start) in enumerate([(1, (-160, 160), 0),
                                                     (21, (-85, 85), -6), (22, (-20, 30), 3)]):
            frames = tracks[servo]
            if frames[0][0][0] > 0:
                frames = [key(0, start)] + frames
            plan = self.planner.BezierPlan(10.0, self.planner.toKeyFrames(frames),
                                          minData=limits[0], maxData=limits[1])
            while plan.planing():
                pass
            samples = [p.y for p in plan.getTrajectory(plan.getTrajLen())]
            expected = samples + [samples[-1]] * (len(commands) - len(samples))
            self.assertEqual([pos[col] for _, _, pos in commands], expected)
        self.assertTrue(all(ctl == 2 and ids == [1, 21, 22] for ctl, ids, _ in commands))
        self.ros.sleep.assert_called_once_with(0.075)


if __name__ == "__main__":
    unittest.main()
