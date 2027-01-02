"""Check the shipped shape blocks through the real guard/compiler and fake camera.

These are deterministic image/branch checks, not a physical camera acceptance test.
The program under test contains waits only; no robot connection or motor substitute
is provided, so an accidental motion dependency cannot silently pass.
"""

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
sys.path.insert(0, str(ROOT / "backend"))
from server import compile_run, validate_module


def as_project(plan):
    nodes = [{"id": "start", "x": 0, "y": 0, "type": "start", "params": {}}]
    nodes.extend({**step, "id": "node_" + str(index), "x": 196 * index, "y": 0}
                 for index, step in enumerate(plan["steps"], 1))
    return {"version": 2, "name": plan["name"], "modules": plan["modules"], "actions": [],
            "nodes": nodes, "edges": [{"from": left["id"], "to": right["id"]}
                                        for left, right in zip(nodes, nodes[1:])]}


def execute(code, frames):
    """Preserve real generated branch logging while replacing only camera/ROS I/O."""
    ros = types.ModuleType("rospy")
    ros.init_node = Mock()
    ros.is_shutdown = lambda: False
    ros.sleep = Mock()
    ros.wait_for_message = Mock(side_effect=frames)
    ros.ROSInterruptException = type("ROSInterruptException", (RuntimeError,), {})
    bridge = types.ModuleType("cv_bridge")
    bridge.CvBridge = lambda: types.SimpleNamespace(
        imgmsg_to_cv2=lambda image, encoding: image)
    messages = types.ModuleType("sensor_msgs.msg")
    messages.Image = object
    output = io.StringIO()
    error = None
    with patch.dict(sys.modules, {"rospy": ros, "cv_bridge": bridge,
                                  "sensor_msgs.msg": messages}), contextlib.redirect_stdout(output):
        with patch("signal.signal") as signal_handler:
            try:
                scope = {"__name__": "red_shape_test"}
                exec(code, scope)
                scope["main"]()
            except BaseException as exc:
                error = exc
            signal_handler.assert_not_called()
    events = [json.loads(line[len("@@ROBAN "):]) for line in output.getvalue().splitlines()
              if line.startswith("@@ROBAN ")]
    return ros, events, error


class RedShapeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import cv2
            import numpy as np
        except ImportError as exc:
            raise unittest.SkipTest("OpenCV and NumPy are required for synthetic images") from exc
        cls.cv2, cls.np = cv2, np
        result = subprocess.run(["node", "-e", """
global.window = {};
for (const name of ['core', 'program', 'python-robot', 'presets', 'examples']) {
    require('./frontend/' + name + '.js');
}
const presets = new Map(window.RobanPresets.presets.map(action => [action.id, action.id]));
process.stdout.write(JSON.stringify({
    shapes: window.RobanExamples.redShapeTest(),
    ball: window.RobanExamples.greeting(presets).modules.find(module => module.id === 'red_ball')
}));
"""], capture_output=True, text=True, cwd=ROOT, check=True, timeout=20)
        supplied = json.loads(result.stdout)
        cls.plan = supplied["shapes"]
        cls.original_ball = supplied["ball"]
        cls.modules = {module["id"]: module for module in cls.plan["modules"]}
        cls.modules["red_ball"] = cls.original_ball
        cls.predicate_codes = {}
        cls.code = compile_run(as_project(cls.plan))["code"]

    def scene(self, objects=(), width=320, height=240):
        """Draw complete silhouettes; side selection must not crop crossing shapes."""
        frame = self.np.zeros((height, width, 3), dtype=self.np.uint8)
        size = 35 * width // 320
        red = (0, 0, 255)
        for shape, cx in objects:
            cy = height // 2
            if shape == "ball":
                self.cv2.circle(frame, (cx, cy), size, red, -1)
            elif shape == "square":
                self.cv2.rectangle(frame, (cx - size, cy - size),
                                   (cx + size, cy + size), red, -1)
            else:
                raise AssertionError("Unknown synthetic shape: " + shape)
        return frame

    def predicate(self, module_id, frame, expected, **arguments):
        """Compile a single real guarded detector and assert its boolean branch."""
        key = module_id, json.dumps(arguments, sort_keys=True)
        if key not in self.predicate_codes:
            plan = {"name": "side predicate test", "modules": [self.modules[module_id]],
                    "steps": [{"type": "if_bool", "params": {
                        "condition_id": module_id, "args": arguments,
                        "samples": 1, "consecutive": 1,
                        "body": [{"type": "wait", "params": {"duration_ms": 100}}],
                        "otherwise": [{"type": "wait", "params": {"duration_ms": 200}}]
                    }}]}
            self.predicate_codes[key] = compile_run(as_project(plan))["code"]
        ros, events, error = execute(self.predicate_codes[key], [frame])
        self.assertIsNone(error)
        samples = [event for event in events if event["event"] == "sample"]
        self.assertEqual(len(samples), 1)
        self.assertIs(samples[0]["value"], expected)
        branches = [event for event in events if event["event"] == "branch"]
        self.assertEqual([(event["conditionId"], event["branch"]) for event in branches],
                         [(module_id, "body" if expected else "otherwise")])
        ros.sleep.assert_called_once_with(0.1 if expected else 0.2)
        self.assertLessEqual(ros.wait_for_message.call_count, 1)
        return events

    def frames(self):
        cv2, np = self.cv2, self.np
        blank = np.zeros((240, 320, 3), dtype=np.uint8)
        red = (0, 0, 255)
        square = cv2.rectangle(blank.copy(), (125, 85), (195, 155), red, -1)
        rotated = cv2.fillConvexPoly(blank.copy(), np.array(
            [[160, 70], [210, 120], [160, 170], [110, 120]], dtype=np.int32), red)
        circle = cv2.circle(blank.copy(), (160, 120), 35, red, -1)
        triangle = cv2.fillConvexPoly(blank.copy(), np.array(
            [[160, 65], [105, 165], [215, 165]], dtype=np.int32), red)
        rectangle = cv2.rectangle(blank.copy(), (95, 105), (225, 135), red, -1)
        blue = cv2.rectangle(blank.copy(), (125, 85), (195, 155), (255, 0, 0), -1)
        small = cv2.rectangle(blank.copy(), (156, 116), (164, 124), red, -1)
        clipped = cv2.rectangle(blank.copy(), (-10, 85), (60, 155), red, -1)
        clipped_circle = cv2.circle(blank.copy(), (5, 120), 35, red, -1)
        pair = cv2.rectangle(blank.copy(), (45, 85), (115, 155), red, -1)
        cv2.circle(pair, (235, 120), 35, red, -1)
        two_squares = cv2.rectangle(blank.copy(), (45, 85), (115, 155), red, -1)
        cv2.rectangle(two_squares, (205, 85), (275, 155), red, -1)
        return dict(blank=blank, square=square, rotated=rotated, circle=circle,
                    triangle=triangle, rectangle=rectangle, blue=blue, small=small,
                    clipped=clipped, clipped_circle=clipped_circle, pair=pair,
                    two_squares=two_squares)

    def check_result(self, frames, expected_delay, expected_branches):
        ros, events, error = execute(self.code, frames)
        self.assertIsNone(error)
        self.assertEqual([call.args[0] for call in ros.sleep.call_args_list],
                         [0.5, expected_delay])
        branches = [event for event in events if event["event"] == "branch"]
        self.assertEqual([(event["conditionId"], event["branch"]) for event in branches],
                         expected_branches)
        samples = [event for event in events if event["event"] == "sample"]
        self.assertTrue(samples, "The real run compiler must preserve decision evidence")
        self.assertTrue(all(type(event["value"]) is bool for event in samples))
        self.assertEqual([event["seq"] for event in events], list(range(1, len(events) + 1)))
        ros.wait_for_message.assert_called_with("/camera/color/image_raw", object, timeout=3)
        return ros, events

    def test_metadata_passes_real_guard_and_contains_no_action_dependencies(self):
        self.assertEqual(self.plan["name"], "红球与红方块视觉验收")
        modules = {module["id"]: module for module in self.plan["modules"]}
        self.assertEqual(set(modules), {"red_square", "red_ball_single"})
        expected_inputs = [{"name": "min_area", "default": 180},
                           {"name": "topic", "default": "/camera/color/image_raw"},
                           {"name": "min_saturation", "default": 95},
                           {"name": "min_value", "default": 60},
                           {"name": "side", "default": "any"},
                           {"name": "split_ratio", "default": 0.5}]
        for identifier, entrypoint in [("red_square", "red_square"),
                                       ("red_ball_single", "red_ball")]:
            with self.subTest(module=identifier):
                module = modules[identifier]
                self.assertEqual(module["name"], "识别红方块" if identifier == "red_square"
                                 else "识别红球（单目标）")
                metadata = validate_module({"source": module["source"], "actions": []})
                self.assertEqual(metadata["entrypoint"], entrypoint)
                self.assertEqual(metadata["inputs"], expected_inputs)
                self.assertTrue(metadata["returnsValue"])
                self.assertEqual(metadata["actionIds"], [])
                self.assertEqual(metadata["uses"], [])
                for field in ["entrypoint", "inputs", "returnsValue", "actionIds", "uses"]:
                    self.assertEqual(module[field], metadata[field])

    def test_single_shape_requires_both_matching_shape_and_selected_side(self):
        for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
            wrong_shape = "ball" if shape == "square" else "square"
            for side, other_side, cx in [("left", "right", 80), ("right", "left", 240)]:
                with self.subTest(module=module_id, side=side):
                    frame = self.scene([(shape, cx)])
                    self.predicate(module_id, frame, True, side=side)
                    self.predicate(module_id, frame, False, side=other_side)
                    self.predicate(module_id, self.scene([(wrong_shape, cx)]), False, side=side)
                    self.predicate(module_id, self.scene([(wrong_shape, cx)]), False,
                                   side=other_side)

    def test_ball_square_pair_can_be_recognized_independently_after_swapping_sides(self):
        for left_shape, right_shape in [("square", "ball"), ("ball", "square")]:
            frame = self.scene([(left_shape, 80), (right_shape, 240)])
            for module_id, wanted in [("red_square", "square"), ("red_ball_single", "ball")]:
                with self.subTest(left=left_shape, right=right_shape, module=module_id):
                    self.predicate(module_id, frame, left_shape == wanted, side="left")
                    self.predicate(module_id, frame, right_shape == wanted, side="right")
                    self.predicate(module_id, frame, False, side="any")

    def test_multiple_significant_targets_on_same_side_remain_ambiguous(self):
        for shapes in [("square", "square"), ("ball", "ball"), ("square", "ball")]:
            # At width 640 the centers 90 and 240 both lie left of the split at 320.
            # Their 70-pixel radii leave a gap so contour merging cannot explain refusal.
            frame = self.scene([(shapes[0], 90), (shapes[1], 240)], width=640, height=480)
            for module_id in ["red_square", "red_ball_single"]:
                with self.subTest(shapes=shapes, module=module_id):
                    for side in ["left", "right", "any"]:
                        self.predicate(module_id, frame, False, side=side)

    def test_center_on_split_belongs_to_right_without_cropping_the_shape(self):
        for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
            with self.subTest(module=module_id):
                # Each full silhouette crosses the line. Cropping would destroy its shape.
                frame = self.scene([(shape, 160)])
                self.predicate(module_id, frame, False, side="left")
                self.predicate(module_id, frame, True, side="right")
                self.predicate(module_id, frame, True, side="any")

    def test_adjustable_split_ratio_changes_side_at_same_pixel_coordinate(self):
        for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
            with self.subTest(module=module_id):
                frame = self.scene([(shape, 192)])
                for ratio, expected_left in [(0.5, False), (0.75, True), (0.6, False)]:
                    self.predicate(module_id, frame, expected_left,
                                   side="left", split_ratio=ratio)
                    self.predicate(module_id, frame, not expected_left,
                                   side="right", split_ratio=ratio)

    def test_side_uses_frame_width_instead_of_fixed_320_pixel_threshold(self):
        for width, height in [(320, 240), (640, 480), (960, 720)]:
            for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
                for side, cx in [("left", width // 4), ("right", width * 3 // 4)]:
                    with self.subTest(width=width, module=module_id, side=side):
                        frame = self.scene([(shape, cx)], width=width, height=height)
                        self.predicate(module_id, frame, True, side=side)
                        self.predicate(module_id, frame, False,
                                       side="right" if side == "left" else "left")

    def test_empty_view_and_invalid_side_or_ratio_never_select_a_target(self):
        for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
            with self.subTest(module=module_id):
                for side in ["left", "right", "any"]:
                    self.predicate(module_id, self.scene(), False, side=side)
                target = self.scene([(shape, 80)])
                for side in ["", "middle", "LEFT"]:
                    self.predicate(module_id, target, False, side=side)
                for ratio in [-0.1, 0, 1, 1.1]:
                    for side in ["any", "left", "right"]:
                        self.predicate(module_id, target, False, side=side, split_ratio=ratio)

    def test_side_and_split_are_preserved_in_real_condition_log(self):
        for module_id, shape in [("red_square", "square"), ("red_ball_single", "ball")]:
            for side in ["left", "right"]:
                with self.subTest(module=module_id, side=side):
                    events = self.predicate(module_id, self.scene([(shape, 80)]),
                                            side == "left", side=side, split_ratio=0.6)
                    decisions = [event for event in events if event["event"] in
                                 ["condition_start", "sample", "branch"]]
                    self.assertEqual([event["event"] for event in decisions],
                                     ["condition_start", "sample", "branch"])
                    for event in decisions:
                        self.assertEqual(event["parameters"], {
                            "min_area": 180, "topic": "/camera/color/image_raw",
                            "min_saturation": 95, "min_value": 60,
                            "side": side, "split_ratio": 0.6})
            defaults = self.predicate(module_id, self.scene([(shape, 80)]), True)
            for event in defaults:
                if "parameters" in event:
                    self.assertEqual(event["parameters"]["side"], "any")
                    self.assertEqual(event["parameters"]["split_ratio"], 0.5)

    def test_existing_ball_interaction_keeps_identity_and_supports_side(self):
        module = self.original_ball
        self.assertEqual((module["id"], module["name"], module["entrypoint"]),
                         ("red_ball", "识别红球", "red_ball"))
        metadata = validate_module({"source": module["source"], "actions": []})
        self.assertEqual(metadata["inputs"], [
            {"name": "min_area", "default": 180},
            {"name": "topic", "default": "/camera/color/image_raw"},
            {"name": "side", "default": "any"},
            {"name": "split_ratio", "default": 0.5}])
        for side, other_side, cx in [("left", "right", 80), ("right", "left", 240)]:
            with self.subTest(side=side):
                frame = self.scene([("ball", cx)])
                self.predicate("red_ball", frame, True, side=side)
                self.predicate("red_ball", frame, False, side=other_side)
        # Existing interaction is an existence detector, unlike the single-target pair.
        pair = self.scene([("square", 80), ("ball", 240)])
        self.predicate("red_ball", pair, True)
        self.predicate("red_ball", pair, False, side="left")
        self.predicate("red_ball", pair, True, side="right")

    def test_axis_aligned_and_rotated_squares_choose_square_only(self):
        images = self.frames()
        for shape in ["square", "rotated"]:
            with self.subTest(shape=shape):
                ros, events = self.check_result([images[shape]] * 2, 1.0,
                                               [("red_square", "body")])
                self.assertEqual(ros.wait_for_message.call_count, 2)
                self.assertFalse(any(event.get("conditionId") == "red_ball_single"
                                     for event in events))

    def test_circle_is_not_square_and_then_chooses_ball(self):
        ros, events = self.check_result([self.frames()["circle"]] * 7, 2.0,
                                       [("red_square", "otherwise"),
                                        ("red_ball_single", "body")])
        self.assertEqual(ros.wait_for_message.call_count, 7)
        samples = [event for event in events if event["event"] == "sample"]
        self.assertEqual([event["value"] for event in samples], [False] * 5 + [True, True])

    def test_unknown_color_shape_size_and_ambiguity_never_become_ball_by_default(self):
        images = self.frames()
        for shape in ["blank", "blue", "small", "triangle", "rectangle", "pair",
                      "two_squares", "clipped", "clipped_circle"]:
            with self.subTest(shape=shape):
                ros, events = self.check_result([images[shape]] * 10, 3.0,
                                               [("red_square", "otherwise"),
                                                ("red_ball_single", "otherwise")])
                self.assertEqual(ros.wait_for_message.call_count, 10)
                samples = [event for event in events if event["event"] == "sample"]
                self.assertTrue(all(event["value"] is False for event in samples))

    def test_square_confirmation_resets_after_one_miss(self):
        images = self.frames()
        ros, events = self.check_result([images[name] for name in
                                        ["square", "blank", "square", "square"]],
                                       1.0, [("red_square", "body")])
        self.assertEqual(ros.wait_for_message.call_count, 4)
        samples = [event for event in events if event["event"] == "sample"]
        self.assertEqual([event["value"] for event in samples], [True, False, True, True])
        self.assertEqual([event["hits"] for event in samples], [1, 0, 1, 2])
        self.assertEqual(events[-2]["event"], "branch")

    def test_ball_confirmation_resets_independently_of_square_branch(self):
        images = self.frames()
        frames = [images["circle"]] * 5 + [images[name] for name in
                                          ["circle", "blank", "circle", "circle"]]
        ros, events = self.check_result(frames, 2.0,
                                       [("red_square", "otherwise"),
                                        ("red_ball_single", "body")])
        self.assertEqual(ros.wait_for_message.call_count, 9)
        samples = [event for event in events if event["event"] == "sample"
                   and event["conditionId"] == "red_ball_single"]
        self.assertEqual([event["value"] for event in samples], [True, False, True, True])
        self.assertEqual([event["hits"] for event in samples], [1, 0, 1, 2])

    def test_camera_fault_never_becomes_unknown_or_executes_a_result_branch(self):
        images = self.frames()
        for initial in [[], [images["square"]]]:
            with self.subTest(prior_frames=len(initial)):
                failure = RuntimeError("camera offline")
                ros, events, error = execute(self.code, initial + [failure])
                self.assertIs(error, failure)
                self.assertEqual(ros.wait_for_message.call_count, len(initial) + 1)
                self.assertEqual([call.args[0] for call in ros.sleep.call_args_list], [0.5])
                self.assertFalse(any(event["event"] == "branch" for event in events))
                faults = [event for event in events if event["event"] == "condition_error"]
                self.assertEqual(len(faults), 1)
                self.assertEqual((faults[0]["conditionId"], faults[0]["errorType"],
                                  faults[0]["error"], faults[0]["sample"], faults[0]["hits"]),
                                 ("red_square", "RuntimeError", "camera offline",
                                  len(initial) + 1, len(initial)))


if __name__ == "__main__":
    unittest.main()
