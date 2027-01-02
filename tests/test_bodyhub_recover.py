"""Exercise tools/robot/bodyhub_recover.py with a local fake BodyHub state machine."""
import contextlib
import importlib.util
import io
import sys
import time
import types
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "robot" / "bodyhub_recover.py"


class FakeServiceException(Exception):
    pass


class FakeBodyHub(object):
    def __init__(self, state="walking", master=2, busy=0, never_free=False):
        self.state = state
        self.master = master
        self.busy = busy
        self.never_free = never_free
        self.calls = []

    def get_status(self, _request):
        return types.SimpleNamespace(data=self.state)

    def get_master(self, _request):
        return types.SimpleNamespace(data=self.master)

    def jump(self, master, request):
        self.calls.append((master, request))
        if self.never_free or self.busy > 0:
            if self.busy > 0:
                self.busy -= 1
            raise FakeServiceException("service cannot process request: service handler returned False")
        if request == "stop":
            if self.state in ("running", "pause", "walking"):
                self.state = "ready"
        elif request == "reset":
            if self.state != "stoping":
                self.state = "preReady"
                self.master = 0
        elif request == "external_control":
            if self.state != "preReady":
                if self.state == "ready":
                    self.state = "preReady"
                elif self.state in ("running", "pause", "walking"):
                    self.state = "ready"
            self.state = "external_control"
        return types.SimpleNamespace(stateRes=0)


class BodyHubRecoverTests(unittest.TestCase):
    def setUp(self):
        self.saved_modules = {name: sys.modules.get(name) for name in ("rospy", "bodyhub", "bodyhub.srv")}

    def tearDown(self):
        for name, module in self.saved_modules.items():
            if module is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = module

    def load(self, body):
        rospy = types.ModuleType("rospy")
        rospy.ServiceException = FakeServiceException
        rospy.init_node = lambda *args, **kwargs: None
        rospy.wait_for_service = lambda *args, **kwargs: None
        rospy.sleep = lambda seconds: None
        rospy.is_shutdown = lambda: False
        rospy.ServiceProxy = lambda name, srv_type: {
            "MediumSize/BodyHub/GetStatus": body.get_status,
            "MediumSize/BodyHub/GetMasterID": body.get_master,
            "MediumSize/BodyHub/StateJump": body.jump,
        }[name]
        sys.modules["rospy"] = rospy

        bodyhub = types.ModuleType("bodyhub")
        srv = types.ModuleType("bodyhub.srv")
        srv.SrvString = srv.SrvTLSstring = srv.SrvState = object
        bodyhub.srv = srv
        sys.modules["bodyhub"] = bodyhub
        sys.modules["bodyhub.srv"] = srv

        spec = importlib.util.spec_from_file_location("bodyhub_recover_under_test", str(SCRIPT))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        # Keep tests fast: the script's retry pauses are irrelevant here.
        module.time = types.SimpleNamespace(time=time.time,
                                           sleep=lambda seconds: time.sleep(min(seconds, 0.005)))
        return module

    def run_main(self, module, args):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = module.main(args)
        return code, output.getvalue()

    def test_walking_bodyhub_is_stopped_and_reset(self):
        body = FakeBodyHub(state="walking", master=2)
        code, output = self.run_main(self.load(body), ["--timeout", "2"])
        self.assertEqual(code, 0)
        self.assertEqual(body.state, "preReady")
        self.assertEqual(body.calls, [(2, "stop"), (2, "reset")])
        self.assertIn("INITIAL state=walking masterID=2", output)
        self.assertIn("OK: BodyHub 已恢复到 preReady", output)

    def test_transient_fsm_busy_is_retried(self):
        body = FakeBodyHub(state="walking", master=2, busy=2)
        code, output = self.run_main(self.load(body), ["--timeout", "3"])
        self.assertEqual(code, 0)
        self.assertEqual(body.state, "preReady")
        self.assertIn("暂时拒绝状态请求", output)

    def test_stuck_fsm_busy_exits_with_restart_guidance(self):
        body = FakeBodyHub(state="walking", master=2, never_free=True)
        code, output = self.run_main(self.load(body), ["--timeout", "0.2"])
        self.assertEqual(code, 2)
        self.assertIn("FSM service busy", output)
        self.assertIn("原启动命令", output)
        self.assertIn("cd ~/ && ./start.sh", output)

    def test_stoping_state_uses_external_control_fallback(self):
        body = FakeBodyHub(state="stoping", master=2)
        code, output = self.run_main(self.load(body), ["--timeout", "2"])
        self.assertEqual(code, 0)
        self.assertEqual(body.state, "preReady")
        self.assertIn((2, "external_control"), body.calls)
        self.assertIn((2, "reset"), body.calls)

    def test_check_only_reads_without_changing_state(self):
        body = FakeBodyHub(state="walking", master=2)
        code, output = self.run_main(self.load(body), ["--check-only"])
        self.assertEqual(code, 0)
        self.assertEqual(body.calls, [])
        self.assertEqual(body.state, "walking")
        self.assertIn("CHECK-ONLY", output)

    def test_does_not_stop_another_controller(self):
        body = FakeBodyHub(state="walking", master=7)
        code, output = self.run_main(self.load(body), ["--timeout", "0.2"])
        self.assertEqual(code, 3)
        self.assertEqual(body.calls, [])
        self.assertIn("REFUSED", output)

    def test_hung_service_call_is_interrupted_by_total_timeout(self):
        body = FakeBodyHub(state="walking", master=2)
        body.jump = lambda *args: time.sleep(2)
        started = time.monotonic()
        code, output = self.run_main(self.load(body), ["--timeout", "0.1"])
        self.assertEqual(code, 2)
        self.assertLess(time.monotonic() - started, 1)
        self.assertIn("TIMEOUT", output)
        self.assertNotIn("OK:", output)

    def test_hung_initial_status_is_bounded(self):
        body = FakeBodyHub()
        body.get_status = lambda *args: time.sleep(2)
        started = time.monotonic()
        code, output = self.run_main(self.load(body), ["--timeout", "0.1", "--check-only"])
        self.assertEqual(code, 1)
        self.assertLess(time.monotonic() - started, 1)
        self.assertIn("GetStatus", output)
        self.assertEqual(body.calls, [])

    def test_nonfinite_timeout_is_rejected_before_ros_access(self):
        module = self.load(FakeBodyHub())
        for value in ("nan", "inf", "-inf"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                module.parse_args(["--timeout=" + value])


if __name__ == "__main__":
    unittest.main()
