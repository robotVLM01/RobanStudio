"""Execute compiler-produced run scripts against deterministic, simulated ROS reads."""

import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import types
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[1]


def step(kind, **params):
    return {"type": kind, "params": params}


def wait(ms):
    return step("wait", duration_ms=ms)


def chain(*steps):
    nodes = [step("start"), *steps]
    nodes = [{**node, "id": str(i), "x": i * 196, "y": 0} for i, node in enumerate(nodes)]
    return {"nodes": nodes, "edges": [{"from": a["id"], "to": b["id"]}
                                      for a, b in zip(nodes, nodes[1:])]}


def project(*steps, modules=()):
    return {"version": 2, "name": "trace test", **chain(*steps), "modules": list(modules)}


def compile_project(value, run=True):
    if run:
        command = ["node", "backend/compile-run.cjs"]
    else:
        command = ["node", "-e", """
global.window = {};
require('./frontend/core.js');
const fs = require('node:fs');
const project = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(window.RobanCore.compile(project)));
"""]
    result = subprocess.run(command, input=json.dumps(value), text=True,
                            capture_output=True, cwd=ROOT, check=True, timeout=20)
    return json.loads(result.stdout)["code"]


def detector():
    return {"id": "detector", "name": "判断函数", "kind": "python", "actionIds": [], "uses": [],
            "returnsValue": True, "entrypoint": "detect",
            "inputs": [{"name": "topic", "default": "/default"}, {"name": "limit", "default": 0.4}],
            "source": "import rospy\nfrom std_msgs.msg import Float32\n\n"
                      "def detect(robot, topic='/default', limit=0.4):\n"
                      "    msg = rospy.wait_for_message(topic, Float32, timeout=3)\n"
                      "    return msg.data < limit"}


def execute(code, readings):
    ros = types.ModuleType("rospy")
    ros.init_node = Mock()
    ros.is_shutdown = lambda: False
    ros.sleep = Mock()
    ros.wait_for_message = Mock(side_effect=[value if isinstance(value, BaseException)
                                            else types.SimpleNamespace(data=value) for value in readings])
    ros.ROSInterruptException = type("ROSInterruptException", (RuntimeError,), {})
    messages = types.ModuleType("std_msgs.msg")
    messages.Bool = messages.Float32 = object
    output = io.StringIO()
    error = None
    with patch.dict(sys.modules, {"rospy": ros, "std_msgs.msg": messages}), contextlib.redirect_stdout(output):
        # Call main directly so this test also proves tracing does not install handlers.
        with patch("signal.signal") as signal_handler:
            try:
                scope = {"__name__": "trace_test"}
                exec(code, scope)
                scope["main"]()
            except BaseException as exc:
                error = exc
            signal_handler.assert_not_called()
    events = [json.loads(line[len("@@ROBAN "):]) for line in output.getvalue().splitlines()
              if line.startswith("@@ROBAN ")]
    return ros, events, error


class ExecutionTraceTests(unittest.TestCase):
    def decision(self, **params):
        return step("if_bool", topic="/ready", timeout_ms=3000, samples=5, consecutive=2,
                    body=[wait(100)], otherwise=[wait(300)], **params)

    def samples(self, events):
        return [event for event in events if event["event"] == "sample"]

    def events(self, events, kind):
        return [event for event in events if event["event"] == kind]

    def test_hits_reset_and_stop_reading_on_early_success(self):
        code = compile_project(project(self.decision(), wait(500)))
        ros, events, error = execute(code, [True, False, True, True, False])
        self.assertIsNone(error)
        self.assertEqual(ros.wait_for_message.call_count, 4)
        self.assertEqual([event["value"] for event in self.samples(events)], [True, False, True, True])
        self.assertEqual([event["hits"] for event in self.samples(events)], [1, 0, 1, 2])
        branch, = self.events(events, "branch")
        self.assertEqual((branch["branch"], branch["matched"], branch["sample"], branch["hits"]),
                         ("body", True, 4, 2))
        self.assertEqual([call.args[0] for call in ros.sleep.call_args_list], [0.1, 0.5])
        self.assertEqual([event["seq"] for event in events], list(range(1, len(events) + 1)))
        self.assertTrue(all(isinstance(event["time"], (int, float)) for event in events))
        self.assertEqual(branch["parameters"], {"topic": "/ready", "timeout_ms": 3000})
        self.assertEqual((branch["nodeId"], branch["path"], branch["iterations"], branch["source"]),
                         ("1", [], [], "ros_bool"))
        selected, = [event for event in self.events(events, "step") if event["path"]]
        self.assertEqual(selected["path"], ["body", "0"])

    def test_all_false_exhausts_sample_budget_and_runs_otherwise(self):
        ros, events, error = execute(compile_project(project(self.decision())), [False] * 5)
        self.assertIsNone(error)
        self.assertEqual(ros.wait_for_message.call_count, 5)
        self.assertEqual([event["hits"] for event in self.samples(events)], [0] * 5)
        branch, = self.events(events, "branch")
        self.assertEqual((branch["branch"], branch["matched"], branch["sample"]), ("otherwise", False, 5))
        ros.sleep.assert_called_once_with(0.3)
        self.assertEqual(self.events(events, "step")[-1]["path"], ["otherwise", "0"])

    def test_expected_false_records_raw_values(self):
        ros, events, error = execute(compile_project(project(self.decision(expected=False))),
                                     [False, True, False, False, True])
        self.assertIsNone(error)
        self.assertEqual([event["value"] for event in self.samples(events)], [False, True, False, False])
        self.assertEqual([event["hits"] for event in self.samples(events)], [1, 0, 1, 2])
        self.assertTrue(all(event["expected"] is False for event in self.samples(events)))
        self.assertEqual(ros.wait_for_message.call_count, 4)

    def test_first_and_middle_timeout_never_branch_or_continue(self):
        code = compile_project(project(self.decision(), wait(500)))
        for readings, count, hits in [([RuntimeError("camera timeout /missing")], 1, 0),
                                      ([True, RuntimeError("camera timeout /missing")], 2, 1)]:
            with self.subTest(count=count):
                ros, events, error = execute(code, readings)
                self.assertIs(readings[-1], error)
                self.assertEqual(ros.wait_for_message.call_count, count)
                ros.sleep.assert_not_called()
                self.assertFalse(self.events(events, "branch"))
                failure, = self.events(events, "condition_error")
                self.assertEqual((failure["errorType"], failure["error"], failure["sample"], failure["hits"]),
                                 ("RuntimeError", "camera timeout /missing", count, hits))
                self.assertEqual(len(self.samples(events)), count - 1)

    def test_invalid_bool_is_an_error_instead_of_a_miss(self):
        ros, events, error = execute(compile_project(project(self.decision())), [0])
        self.assertIsInstance(error, TypeError)
        self.assertEqual(self.events(events, "condition_error")[0]["errorType"], "TypeError")
        self.assertFalse(self.events(events, "branch"))
        ros.sleep.assert_not_called()

    def test_function_parameters_merge_defaults_and_overrides(self):
        decision = step("if_bool", condition_id="detector", args={"topic": "/actual"},
                        samples=5, consecutive=2, body=[wait(100)], otherwise=[wait(300)])
        code = compile_project(project(decision, modules=[detector()]))
        ros, events, error = execute(code, [0.1, 0.5, 0.2, 0.3, 0.9])
        self.assertIsNone(error)
        self.assertEqual([event["hits"] for event in self.samples(events)], [1, 0, 1, 2])
        start, = self.events(events, "condition_start")
        self.assertEqual((start["conditionId"], start["source"], start["parameters"]),
                         ("detector", "python", {"topic": "/actual", "limit": 0.4}))
        self.assertEqual(ros.wait_for_message.call_count, 4)
        ros.wait_for_message.assert_called_with("/actual", object, timeout=3)

    def test_float32_records_comparison_and_invalid_number_fails(self):
        decision = step("if_bool", topic="/distance", timeout_ms=1250, operator="<", threshold=0.5,
                        samples=3, consecutive=2, body=[wait(100)], otherwise=[wait(300)])
        code = compile_project(project(decision))
        ros, events, error = execute(code, [0.8, 0.2, 0.3])
        self.assertIsNone(error)
        self.assertEqual([event["value"] for event in self.samples(events)], [False, True, True])
        self.assertEqual(self.events(events, "condition_start")[0]["parameters"],
                         {"topic": "/distance", "timeout_ms": 1250, "operator": "<", "threshold": 0.5})
        self.assertEqual(self.events(events, "condition_start")[0]["source"], "ros_float32")
        self.assertEqual(ros.wait_for_message.call_count, 3)
        for value in [float("nan"), float("inf")]:
            ros, events, error = execute(code, [value])
            self.assertIsInstance(error, ValueError)
            self.assertFalse(self.events(events, "branch"))
            self.assertEqual(self.events(events, "condition_error")[0]["errorType"], "ValueError")

    def test_nested_loops_and_reused_module_have_distinct_paths_and_invocations(self):
        turn = step("if_bool", operand="iteration", operator="==", threshold=1,
                    body=[wait(100)], otherwise=[wait(300)])
        module = {"id": "shared", "name": "复用判断", **chain(step("repeat", count=2, body=[turn]))}
        call = step("call_module", module_id="shared")
        program = project(step("repeat", count=2, body=[call, call]), modules=[module])
        ros, events, error = execute(compile_project(program), [])
        self.assertIsNone(error)
        ros.wait_for_message.assert_not_called()
        starts = self.events(events, "condition_start")
        self.assertEqual([event["invocation"] for event in starts], list(range(1, 9)))
        self.assertEqual([event["iterations"] for event in starts],
                         [[1, 1], [1, 2], [1, 1], [1, 2], [2, 1], [2, 2], [2, 1], [2, 2]])
        self.assertEqual(starts[0]["path"], ["body", "0", "module", "shared", "1", "body", "0"])
        self.assertEqual(starts[2]["path"], ["body", "1", "module", "shared", "1", "body", "0"])
        self.assertTrue(all(event["nodeId"] == "1" and event["source"] == "iteration" for event in starts))
        self.assertEqual([event["branch"] for event in self.events(events, "branch")],
                         ["body", "otherwise"] * 4)
        self.assertEqual(len(self.events(events, "loop")), 10)
        self.assertEqual([call.args[0] for call in ros.sleep.call_args_list], [0.1, 0.3] * 4)

    def test_non_run_export_preserves_the_small_program_text(self):
        program = project(step("if_bool", topic="/ready", timeout_ms=1000,
                               body=[wait(100)], otherwise=[wait(300)]))
        self.assertEqual(compile_project(program, run=False), """#!/usr/bin/env python
# -*- coding: utf-8 -*-
# RobanStudio · 经典 Roban / ROS 1 BodyHub
# 工程：trace test

import rospy
from std_msgs.msg import Bool


def main():
    rospy.init_node('roban_studio' , anonymous = True)
    if rospy.wait_for_message(u"/ready" , Bool , timeout = 1000 / 1000.0).data:
        rospy.sleep(100 / 1000.0)
    else:
        rospy.sleep(300 / 1000.0)


if __name__ == '__main__':
    main()
""")


if __name__ == "__main__":
    unittest.main()
