"""Exercise the real compiler with a simulated model, ROS messages and synthetic frames."""

import io
import json
import subprocess
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from llm import GenerationError, ModelSettings, generate_module
from server import authoring_reference, compile_run, validate_module


def answer(value):
    message = {"content": json.dumps(value)}
    return io.BytesIO(json.dumps({"choices": [{"message": message}]}).encode())


def as_project(plan):
    nodes = [dict(id="s", x=0, y=0, type="start", params={})]
    nodes.extend(dict(id=str(i), x=196 * i, y=0, **step) for i, step in enumerate(plan["steps"], 1))
    edges = [{"from": a["id"], "to": b["id"]} for a, b in zip(nodes, nodes[1:])]
    return {"version": 1, "nodes": nodes, "modules": plan["modules"], "edges": edges}


def run_script(code, frames):
    ros = types.ModuleType("rospy")
    ros.init_node = Mock()
    ros.is_shutdown = lambda: False
    ros.sleep = Mock()
    ros.wait_for_message = Mock(side_effect=frames)
    bridge = types.ModuleType("cv_bridge")
    bridge.CvBridge = lambda: types.SimpleNamespace(imgmsg_to_cv2=lambda image, encoding: image)
    image_types = types.ModuleType("sensor_msgs.msg")
    image_types.Image = object
    image_types.Range = object
    scalar_types = types.ModuleType("std_msgs.msg")
    scalar_types.Bool = scalar_types.Float32 = object
    modules = {"rospy": ros, "cv_bridge": bridge, "sensor_msgs.msg": image_types, "std_msgs.msg": scalar_types}
    with patch.dict(sys.modules, modules):
        scope = {"__name__": "__main__"}
        with patch("sys.stdout", io.StringIO()):
            exec(code, scope)
    return ros


class AgentProgramTests(unittest.TestCase):
    def setUp(self):
        self.request = {"target": "program", "description": "距离低于阈值时等待", "modules": [], "actions": []}
        self.settings = ModelSettings()
        self.settings.update({"baseUrl": "http://localhost:8899/v1", "model": "mock", "apiKey": "placeholder"})
        transport = patch("llm.build_opener")
        self.http = transport.start().return_value.open
        self.addCleanup(transport.stop)

    def generate(self, responses, **fields):
        self.http.side_effect = [answer(r) for r in responses]
        return generate_module({**self.request, **fields}, self.settings, validate_module, authoring_reference)

    def test_repair_reuses_existing_module_and_prior_draft(self):
        prior = {"kind": "program", "name": "初稿", "steps": [{"type": "wait", "params": {"duration_ms": 1}}]}
        sensor = {"kind": "python", "id": "custom", "name": "测距",
                  "source": "import rospy\nfrom sensor_msgs.msg import Range\n\n"
                            "def is_near(robot, limit=0.4):\n"
                            "    msg = rospy.wait_for_message('/range', Range, timeout=3)\n"
                            "    return msg.min_range <= msg.range < limit"}
        plan = {"kind": "program", "name": "接近检测", "modules": [sensor],
                "steps": [{"type": "if_bool", "params": {"condition_id": "custom", "module_id": "known",
                           "args": {"limit": 0.3}, "consecutive": 2, "samples": 5}}]}
        wrong = {**prior, "steps": [{"type": "call_module", "params": {"module_id": "no-such-module"}}]}
        existing = [{"id": "known", "name": "停留", "kind": "steps"}]
        result = self.generate([wrong, plan], modules=existing, currentProgram=prior)
        self.assertEqual(self.http.call_count, 2)
        self.assertEqual(result["modules"][0]["inputs"], [{"name": "limit", "default": 0.4}])
        self.assertTrue(result["modules"][0]["returnsValue"])
        messages = json.loads(self.http.call_args.args[0].data)["messages"]
        self.assertIn("condition_id", messages[0]["content"])
        self.assertEqual(json.loads(messages[1]["content"])["currentProgram"], prior)
        self.assertEqual(json.loads(messages[1]["content"])["modules"], existing)
        self.assertIn("不存在", json.loads(messages[-1]["content"])["validationError"])

    def test_bad_python_gets_one_repair_and_never_runs(self):
        draft = {"kind": "program", "name": "错误示例",
                 "steps": [{"type": "call_module", "params": {"module_id": "bad"}}],
                 "modules": [{"kind": "python", "name": "错误等待", "id": "bad",
                              "source": "def delay(robot):\n    robot.wait_ms(missing)"}]}
        with self.assertRaisesRegex(GenerationError, "missing"):
            self.generate([draft, draft])
        self.assertEqual(self.http.call_count, 2)
        with self.assertRaises(ValueError):
            self.generate([], modules=[{"id": "a", "name": "秘密", "source": "not-for-provider"}])
        self.assertEqual(self.http.call_count, 2)

    def test_sensor_fault_is_not_a_negative_decision(self):
        try:
            import cv2
        except ImportError:
            self.skipTest("OpenCV is required to import the detector")
        code = self.vision_script()
        with self.assertRaisesRegex(RuntimeError, "camera offline"):
            run_script(code, [RuntimeError("camera offline")])

    def flow_script(self, **condition):
        def wait(ms):
            return {"type": "wait", "params": {"duration_ms": ms}}

        decision = {"type": "if_bool", "params": {
            "topic": "/distance", "timeout_ms": 1250, "body": [wait(100), wait(150)],
            "otherwise": [wait(200)], **condition,
        }}
        loop = {"type": "repeat", "params": {"count": 2, "body": [decision, wait(300)]}}
        plan = {"kind": "program", "name": "循环判断", "steps": [loop, wait(400)]}
        return compile_run(as_project(self.generate([plan])))["code"]

    def test_each_iteration_reads_again_and_only_runs_the_selected_branch(self):
        for operator, values in [("<", [0.4, 0.5]), ("<=", [0.5, 0.6]), (">", [0.6, 0.5]), (">=", [0.5, 0.4])]:
            with self.subTest(operator=operator):
                code = self.flow_script(operator=operator, threshold=0.5)
                self.assertNotIn("import Bool", code)
                ros = run_script(code, [types.SimpleNamespace(data=x) for x in values])
                self.assertEqual([c.args[0] for c in ros.sleep.call_args_list], [0.1, 0.15, 0.3, 0.2, 0.3, 0.4])
                self.assertEqual(ros.wait_for_message.call_count, 2)
                ros.wait_for_message.assert_called_with("/distance", object, timeout=1.25)

    def test_expected_false_counts_consecutive_false_samples_before_branching(self):
        code = self.flow_script(expected=False, samples=3, consecutive=2)
        frames = [types.SimpleNamespace(data=x) for x in [False, False, False, True, False]]
        ros = run_script(code, frames)
        self.assertEqual([c.args[0] for c in ros.sleep.call_args_list], [0.1, 0.15, 0.3, 0.2, 0.3, 0.4])
        with self.assertRaisesRegex(TypeError, "True or False"):
            run_script(code, [types.SimpleNamespace(data=0)])

    def test_invalid_reading_does_not_act_like_a_miss(self):
        code = self.flow_script(operator="<", threshold=0.5)
        for value in [float("nan"), float("inf"), -float("inf")]:
            with self.assertRaisesRegex(ValueError, "Invalid Float32"):
                run_script(code, [types.SimpleNamespace(data=value)])
        with self.assertRaisesRegex(RuntimeError, "timeout"):
            run_script(code, [RuntimeError("timeout")])

    def test_nested_loops_count_from_one_and_keep_their_own_counter(self):
        def decision(op, n, yes_ms, no_ms):
            return {"type": "if_bool", "params": {
                "operand": "iteration", "operator": op, "threshold": n,
                "body": [{"type": "wait", "params": {"duration_ms": yes_ms}}],
                "otherwise": [{"type": "wait", "params": {"duration_ms": no_ms}}],
            }}

        def loop(n, *steps):
            return {"type": "repeat", "params": {"count": n, "body": steps}}

        inner = loop(2, decision(">", 1, 200, 100))
        outer = loop(3, inner, decision("==", 1, 300, 400))
        plan = {"kind": "program", "name": "判断轮次", "steps": [outer]}
        code = compile_run(as_project(self.generate([plan])))["code"]
        self.assertNotIn("std_msgs", code)
        ros = run_script(code, [])
        ros.wait_for_message.assert_not_called()
        self.assertEqual([c.args[0] for c in ros.sleep.call_args_list],
                         [0.1, 0.2, 0.3, 0.1, 0.2, 0.4, 0.1, 0.2, 0.4])

    def test_sensor_thresholds_and_ros_bool(self):
        distance = {"name": "测距", "source": """import rospy
from sensor_msgs.msg import Range

def near(robot, limit_m=0.4):
    msg = rospy.wait_for_message('/range', Range, timeout=3)
    return msg.min_range <= msg.range <= msg.max_range and msg.range < limit_m"""}
        interval = {"name": "区间", "source": """import rospy
from std_msgs.msg import Float32

def between(robot, lower=0, upper=1):
    msg = rospy.wait_for_message('/sensor/value', Float32, timeout=3)
    return lower <= msg.data <= upper"""}
        msg = types.SimpleNamespace
        near = msg(range=0.25, min_range=0.1, max_range=2)
        invalid = msg(range=0.03, min_range=0.1, max_range=2)
        self.check_branch(distance, {"limit_m": 0.3}, [invalid, near, near], 100)
        self.check_branch(distance, {"limit_m": 0.2}, [near] * 3, 200)
        self.check_branch(interval, {"lower": -1, "upper": 2}, [msg(data=-1), msg(data=2)], 100)
        self.check_branch(None, {}, [msg(data=True), msg(data=False), msg(data=True)], 200)
        bad = {"id": "bad", "kind": "python", "name": "无效返回类型",
               "source": "def measure(robot, value=10):\n    return value"}
        with self.assertRaisesRegex(TypeError, "True or False"):
            self.check_branch(bad, {}, [], 100)

    def check_branch(self, sensor, args, frames, expected_ms):
        modules = []
        for name, duration in [("hit", 100), ("miss", 200)]:
            modules.append({"kind": "steps", "id": name, "name": name,
                            "steps": [{"type": "wait", "params": {"duration_ms": duration}}]})
        params = dict(samples=3, consecutive=2, module_id="hit", else_module_id="miss")
        if sensor:
            modules.append({"id": "test_sensor", "kind": "python", "name": sensor["name"], "source": sensor["source"]})
            params.update(condition_id="test_sensor", args=args)
        else:
            params.update(topic="/bool", timeout_ms=100)
        plan = {"kind": "program", "name": "分支测试", "modules": modules,
                "steps": [{"type": "if_bool", "params": params}]}
        code = compile_run(as_project(self.generate([plan])))["code"]
        ros = run_script(code, frames)
        self.assertEqual(ros.wait_for_message.call_count, len(frames))
        ros.sleep.assert_called_once_with(expected_ms / 1000)

    def vision_script(self):
        # Use the shipped detector verbatim. Substitute timed markers for motor actions.
        source = subprocess.check_output(["node", "-e", """
            global.window = {};
            for (const name of ['core','program','python-robot','examples','presets']) require('./frontend/' + name);
            const ids = new Map(window.RobanPresets.presets.map(a => [a.id, a.id]));
            process.stdout.write(JSON.stringify(window.RobanProgram.describe(window.RobanExamples.greeting(ids))));
        """], cwd=ROOT)
        plan = json.loads(source)
        plan["steps"] = [plan["steps"][1]]
        for i, module in enumerate(plan["modules"][1:], 1):
            module["steps"] = [{"type": "wait", "params": {"duration_ms": i * 100}}]
        return compile_run(as_project(self.generate([plan])))["code"]

    def test_synthetic_red_disks_reject_squares_and_reset_after_a_miss(self):
        try:
            import cv2
            import numpy as np
        except ImportError:
            self.skipTest("OpenCV and NumPy are needed for the synthetic detector test")
        code = self.vision_script()
        blank = np.zeros((120, 160, 3), dtype=np.uint8)
        red = cv2.circle(blank.copy(), (80, 60), 25, (0, 0, 255), -1)
        small = cv2.circle(blank.copy(), (80, 60), 4, (0, 0, 255), -1)
        blue = cv2.circle(blank.copy(), (80, 60), 25, (255, 0, 0), -1)
        square = cv2.rectangle(blank.copy(), (50, 30), (110, 90), (0, 0, 255), -1)
        for frames, reads, delay in [([red, red], 2, 0.1), ([red, blue, red, red], 4, 0.1),
                                     ([small, small, square, square, blank], 5, 0.2)]:
            with self.subTest(reads=reads):
                ros = run_script(code, frames)
                self.assertEqual(ros.wait_for_message.call_count, reads)
                ros.sleep.assert_called_once_with(delay)


if __name__ == "__main__":
    unittest.main()
