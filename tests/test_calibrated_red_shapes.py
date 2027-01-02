"""Exercise the calibrated visual modules shipped with the pickup examples.

The supplied HSV points, synthetic silhouettes, and one user screenshot verify
the shipped modules and real guarded compiler. A resized desktop screenshot does
not establish performance on fresh physical camera frames.
Camera/ROS I/O is replaced; no robot connection or motion API is provided.
"""

import json
import unittest

from test_red_shapes import ROOT, as_project, compile_run, execute, validate_module


PROJECT = (ROOT / "examples" / "pick-place" / "取物" /
           "红球与红方块左右判断.roban.json")
CAMERA_SCREENSHOT = ROOT / "tests" / "fixtures" / "red_cube_ball_camera_screenshot.png"
BALL_A = [(1, 238, 132), (1, 228, 113), (1, 234, 131), (1, 236, 148),
          (0, 230, 166), (1, 232, 156), (1, 239, 128), (179, 225, 102),
          (0, 220, 115), (0, 233, 154)]
BALL_B = [(1, 239, 160), (0, 235, 191), (0, 236, 183), (1, 245, 148),
          (1, 235, 165), (0, 237, 130), (1, 241, 127), (0, 237, 125),
          (0, 234, 121), (1, 240, 149)]
SQUARE_A = [(175, 133, 203), (174, 138, 172), (170, 123, 162), (163, 91, 157),
            (169, 110, 160), (166, 119, 167), (175, 110, 246), (176, 108, 251),
            (171, 110, 162), (173, 132, 176)]
SQUARE_B = [(177, 176, 170), (179, 141, 229), (0, 144, 244), (179, 148, 243),
            (177, 133, 194), (176, 141, 201), (178, 127, 200), (177, 151, 164),
            (179, 159, 172), (0, 142, 242)]


def visual_probe_project(saved):
    """Keep the real calibrated predicates, without speech or motion steps."""
    modules = {module["id"]: module for module in saved["modules"]}
    branches = [("red_square", "left", 1000), ("red_square", "right", 2000),
                ("red_ball_single", "left", 3000), ("red_ball_single", "right", 4000)]
    result = [{"type": "wait", "params": {"duration_ms": 5000}}]
    for identifier, side, delay in reversed(branches):
        result = [{"type": "if_bool", "params": {
            "condition_id": identifier, "args": {"side": side},
            "samples": 5, "consecutive": 2,
            "body": [{"type": "wait", "params": {"duration_ms": delay}}],
            "otherwise": result}}]
    return as_project({
        "name": "取物视觉模块离线检查",
        "modules": [modules["red_square"], modules["red_ball_single"]],
        "steps": [{"type": "wait", "params": {"duration_ms": 500}}] + result})


class CalibratedRedShapeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import cv2
            import numpy as np
        except ImportError as exc:
            raise unittest.SkipTest("OpenCV and NumPy are required") from exc
        cls.cv2, cls.np = cv2, np
        saved = json.loads(PROJECT.read_text(encoding="utf-8"))
        cls.project = visual_probe_project(saved)
        cls.modules = {module["id"]: module for module in cls.project["modules"]}
        cls.code = compile_run(cls.project)["code"]
        cls.predicate_codes = {}

    def color(self, hsv):
        pixel = self.np.array([[hsv]], dtype=self.np.uint8)
        return tuple(int(channel) for channel in
                     self.cv2.cvtColor(pixel, self.cv2.COLOR_HSV2BGR)[0, 0])

    def scene(self, objects=(), width=320, height=240):
        """Each object is (silhouette, center x, HSV); color never implies shape."""
        frame = self.np.zeros((height, width, 3), dtype=self.np.uint8)
        cv2, size, cy = self.cv2, 35, height // 2
        for shape, cx, hsv in objects:
            color = self.color(hsv)
            if shape in ("ball", "half_ball"):
                cv2.circle(frame, (cx, cy), size, color, -1)
                if shape == "half_ball":
                    cv2.rectangle(frame, (cx, cy - size),
                                  (cx + size + 1, cy + size), (0, 0, 0), -1)
            elif shape in ("square", "ring"):
                cv2.rectangle(frame, (cx - size, cy - size),
                              (cx + size, cy + size), color, -1)
                if shape == "ring":
                    cv2.rectangle(frame, (cx - 25, cy - 25),
                                  (cx + 25, cy + 25), (0, 0, 0), -1)
            elif shape == "rotated":
                cv2.fillConvexPoly(frame, self.np.array(
                    [[cx, cy - 45], [cx + 45, cy], [cx, cy + 45], [cx - 45, cy]],
                    dtype=self.np.int32), color)
            elif shape == "triangle":
                cv2.fillConvexPoly(frame, self.np.array(
                    [[cx, cy - 45], [cx + 45, cy + 35], [cx - 45, cy + 35]],
                    dtype=self.np.int32), color)
            elif shape == "rectangle":
                cv2.rectangle(frame, (cx - 50, cy - 15), (cx + 50, cy + 15), color, -1)
            elif shape == "cube_projection":
                # A constrained, front-facing cube silhouette with long straight
                # sides and two pronounced corners, like the user's test setup.
                # This is not a claim about arbitrary cube views/perspectives.
                cv2.fillConvexPoly(frame, self.np.array(
                    [[cx - 35, cy - 20], [cx - 20, cy - 35], [cx + 25, cy - 35],
                     [cx + 35, cy + 16], [cx + 22, cy + 35], [cx - 29, cy + 35]],
                    dtype=self.np.int32), color)
            elif shape == "cube_projection_five":
                cv2.fillConvexPoly(frame, self.np.array(
                    [[cx - 35, cy - 20], [cx - 20, cy - 35], [cx + 35, cy - 35],
                     [cx + 35, cy + 35], [cx - 35, cy + 35]],
                    dtype=self.np.int32), color)
            elif shape == "round_hexagon":
                # A six-point approximation alone must not turn round objects
                # into cubes. A regular hexagon lacks square-like corners.
                cv2.fillConvexPoly(frame, self.np.array(
                    [[cx - 35, cy], [cx - 18, cy - 30], [cx + 18, cy - 30],
                     [cx + 35, cy], [cx + 18, cy + 30], [cx - 18, cy + 30]],
                    dtype=self.np.int32), color)
            elif shape == "ellipse":
                cv2.ellipse(frame, (cx, cy), (35, 30), 0, 0, 360, color, -1)
            elif shape == "shaved_ball":
                cv2.circle(frame, (cx, cy), size, color, -1)
                cv2.rectangle(frame, (cx + 24, cy - size - 1),
                              (cx + size + 1, cy + size + 1), (0, 0, 0), -1)
            elif shape == "small":
                cv2.rectangle(frame, (cx - 4, cy - 4), (cx + 4, cy + 4), color, -1)
            else:
                raise AssertionError("Unknown synthetic silhouette: " + shape)
        return frame

    def predicate(self, module_id, frame, expected, **arguments):
        key = module_id, json.dumps(arguments, sort_keys=True)
        if key not in self.predicate_codes:
            plan = {"name": "calibrated predicate", "modules": [self.modules[module_id]],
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
        ros.sleep.assert_called_once_with(0.1 if expected else 0.2)
        ros.wait_for_message.assert_called_once_with("/camera/color/image_raw", object, timeout=3)
        return events

    def run_project(self, frames, delay, expected_branches):
        ros, events, error = execute(self.code, frames)
        self.assertIsNone(error)
        self.assertEqual([call.args[0] for call in ros.sleep.call_args_list], [0.5, delay])
        branches = [event for event in events if event["event"] == "branch"]
        self.assertEqual([(event["conditionId"], event["parameters"]["side"],
                           event["branch"]) for event in branches], expected_branches)
        self.assertEqual([event["seq"] for event in events], list(range(1, len(events) + 1)))
        return ros, events

    def test_saved_metadata_matches_real_guard_and_has_no_action_dependencies(self):
        self.assertEqual(self.project["actions"], [])
        self.assertEqual(set(self.modules), {"red_square", "red_ball_single"})
        for identifier, name, entry, low_s, low_v, high_s, high_h in [
            ("red_square", "识别红方块", "red_square", 70, 100, 205, 158),
            ("red_ball_single", "识别红球（单目标）", "red_ball", 190, 70, 255, 170)
        ]:
            with self.subTest(module=identifier):
                module = self.modules[identifier]
                self.assertEqual((module["name"], module["entrypoint"]), (name, entry))
                metadata = validate_module({"source": module["source"], "actions": []})
                self.assertEqual(metadata["inputs"], [
                    {"name": "min_area", "default": 180},
                    {"name": "topic", "default": "/camera/color/image_raw"},
                    {"name": "min_saturation", "default": low_s},
                    {"name": "min_value", "default": low_v},
                    {"name": "side", "default": "any"},
                    {"name": "split_ratio", "default": 0.5},
                    {"name": "max_saturation", "default": high_s},
                    {"name": "hue_low_max", "default": 10},
                    {"name": "hue_high_min", "default": high_h}])
                self.assertEqual(metadata["actionIds"], [])
                self.assertEqual(metadata["uses"], [])
                self.assertTrue(metadata["returnsValue"])
                for field in ("entrypoint", "inputs", "actionIds", "uses", "returnsValue"):
                    self.assertEqual(module[field], metadata[field])

    def test_all_40_supplied_hsv_samples_pass_their_mask_and_fail_the_other_mask(self):
        for identifier, samples in [("red_square", SQUARE_A + SQUARE_B),
                                    ("red_ball_single", BALL_A + BALL_B)]:
            hsv = self.np.array([samples], dtype=self.np.uint8)
            for tested_id, module in self.modules.items():
                with self.subTest(samples=identifier, tested=tested_id):
                    p = {item["name"]: item["default"] for item in module["inputs"]}
                    low = self.cv2.inRange(hsv, (0, p["min_saturation"], p["min_value"]),
                                           (p["hue_low_max"], p["max_saturation"], 255))
                    high = self.cv2.inRange(hsv,
                                            (p["hue_high_min"], p["min_saturation"], p["min_value"]),
                                            (179, p["max_saturation"], 255))
                    count = self.cv2.countNonZero(self.cv2.bitwise_or(low, high))
                    self.assertEqual(count, 20 if identifier == tested_id else 0)

    def test_full_detectors_accept_shapes_painted_with_every_supplied_sample(self):
        for module_id, shape, samples in [("red_square", "square", SQUARE_A + SQUARE_B),
                                           ("red_ball_single", "ball", BALL_A + BALL_B)]:
            for hsv in samples:
                with self.subTest(module=module_id, hsv=hsv):
                    frame = self.scene([(shape, 80, hsv)])
                    self.predicate(module_id, frame, True, side="left")

    def test_matching_color_without_matching_shape_is_rejected(self):
        for module_id, wrong_shape, hsv in [("red_square", "ball", SQUARE_A[3]),
                                             ("red_ball_single", "square", BALL_A[0])]:
            with self.subTest(module=module_id):
                self.predicate(module_id, self.scene([(wrong_shape, 80, hsv)]), False)

    def test_matching_shape_without_matching_color_is_rejected(self):
        for module_id, shape, hsv in [("red_square", "square", BALL_A[0]),
                                       ("red_ball_single", "ball", SQUARE_A[3])]:
            with self.subTest(module=module_id):
                self.predicate(module_id, self.scene([(shape, 80, hsv)]), False)

    def test_user_camera_screenshot_recognizes_cube_and_ball_after_flip_and_resize(self):
        frame = self.cv2.imread(str(CAMERA_SCREENSHOT))
        self.assertIsNotNone(frame, "The checked-in camera screenshot fixture is required")
        self.assertEqual(frame.shape, (290, 388, 3))
        for flip in (False, True):
            original = self.cv2.flip(frame, 1) if flip else frame
            for scale in (0.75, 1.0, 1.5):
                resized = self.cv2.resize(original, None, fx=scale, fy=scale,
                                          interpolation=self.cv2.INTER_LINEAR)
                for module_id, side in [("red_square", "right" if flip else "left"),
                                         ("red_ball_single", "left" if flip else "right")]:
                    with self.subTest(flip=flip, scale=scale, module=module_id):
                        self.predicate(module_id, resized, True, side=side)
                        self.predicate(module_id, resized, False,
                                       side="left" if side == "right" else "right")

    def test_user_camera_screenshot_uses_square_branch_before_ball_branch(self):
        frame = self.cv2.imread(str(CAMERA_SCREENSHOT))
        self.assertIsNotNone(frame)
        for flip in (False, True):
            with self.subTest(flip=flip):
                view = self.cv2.flip(frame, 1) if flip else frame
                expected = [("red_square", "left", "otherwise")] if flip else []
                expected.append(("red_square", "right" if flip else "left", "body"))
                _, events = self.run_project([view] * (7 if flip else 2),
                                             2.0 if flip else 1.0, expected)
                self.assertFalse(any(event.get("conditionId") == "red_ball_single"
                                     for event in events))

    def test_constrained_cube_projection_retains_color_and_side_requirements(self):
        for shape in ("cube_projection", "cube_projection_five"):
            for cx, side in [(80, "left"), (240, "right")]:
                with self.subTest(shape=shape, side=side):
                    frame = self.scene([(shape, cx, SQUARE_A[3])])
                    self.predicate("red_square", frame, True, side=side)
                    self.predicate("red_square", frame, False,
                                   side="left" if side == "right" else "right")
                    self.predicate("red_ball_single", frame, False, side=side)
                    self.predicate("red_square", self.scene(
                        [(shape, cx, BALL_A[0])]), False, side=side)

    def test_cube_compatibility_does_not_accept_near_round_or_incomplete_shapes(self):
        # Use cube-range colors for all these shapes: color alone cannot explain
        # rejection of a round hexagon, ellipse, or partly shaved circular shape.
        for shape in ("round_hexagon", "ellipse", "shaved_ball", "ball", "half_ball",
                      "triangle", "rectangle", "ring"):
            with self.subTest(shape=shape):
                frame = self.scene([(shape, 80, SQUARE_A[3])])
                self.predicate("red_square", frame, False, side="left")
        self.predicate("red_square", self.scene([
            ("cube_projection", 5, SQUARE_A[3])]), False, side="left")
        self.predicate("red_square", self.scene([
            ("cube_projection", 80, SQUARE_A[3]),
            ("cube_projection", 240, SQUARE_A[3])], width=640, height=480),
            False, side="left")

    def test_both_objects_can_be_classified_after_swapping_sides(self):
        for square_x, ball_x in [(80, 240), (240, 80)]:
            frame = self.scene([("square", square_x, SQUARE_A[3]),
                                ("ball", ball_x, BALL_A[0])])
            for module_id, cx in [("red_square", square_x), ("red_ball_single", ball_x)]:
                with self.subTest(module=module_id, x=cx):
                    self.predicate(module_id, frame, True)
                    self.predicate(module_id, frame, cx < 160, side="left")
                    self.predicate(module_id, frame, cx >= 160, side="right")

    def test_two_targets_of_one_color_on_selected_side_remain_ambiguous(self):
        for module_id, shape, hsv in [("red_square", "square", SQUARE_A[3]),
                                       ("red_ball_single", "ball", BALL_A[0])]:
            frame = self.scene([(shape, 90, hsv), (shape, 240, hsv)], width=640, height=480)
            for side in ("left", "right", "any"):
                with self.subTest(module=module_id, side=side):
                    self.predicate(module_id, frame, False, side=side)

    def test_full_silhouette_center_at_middle_belongs_to_right(self):
        for width, height in [(320, 240), (640, 480)]:
            for module_id, shape, hsv in [("red_square", "square", SQUARE_A[3]),
                                           ("red_ball_single", "ball", BALL_A[0])]:
                with self.subTest(module=module_id, width=width):
                    frame = self.scene([(shape, width // 2, hsv)], width=width, height=height)
                    self.predicate(module_id, frame, False, side="left")
                    self.predicate(module_id, frame, True, side="right")

    def test_rotated_square_survives_and_incomplete_or_wrong_shapes_stay_unknown(self):
        self.predicate("red_square", self.scene([("rotated", 160, SQUARE_A[3])]), True)
        for module_id, hsv in [("red_square", SQUARE_A[3]), ("red_ball_single", BALL_A[0])]:
            for shape in ("triangle", "rectangle", "small", "ring", "half_ball"):
                with self.subTest(module=module_id, shape=shape):
                    self.predicate(module_id, self.scene([(shape, 160, hsv)]), False)
            for shape in ("square", "ball"):
                with self.subTest(module=module_id, clipped=shape):
                    self.predicate(module_id, self.scene([(shape, 5, hsv)]), False)

    def test_invalid_color_and_side_parameters_do_not_select_a_target(self):
        for module_id, shape, hsv in [("red_square", "square", SQUARE_A[3]),
                                       ("red_ball_single", "ball", BALL_A[0])]:
            frame = self.scene([(shape, 80, hsv)])
            for arguments in ({"side": "middle"}, {"split_ratio": 0}, {"split_ratio": 1},
                              {"min_saturation": 210, "max_saturation": 200},
                              {"max_saturation": 256}, {"hue_low_max": 175, "hue_high_min": 170},
                              {"hue_high_min": 180}, {"min_value": 0}, {"min_area": 0}):
                with self.subTest(module=module_id, arguments=arguments):
                    self.predicate(module_id, frame, False, **arguments)

    def test_four_result_branches_and_unknown_use_expected_waits(self):
        branches = [("red_square", "left"), ("red_square", "right"),
                    ("red_ball_single", "left"), ("red_ball_single", "right")]
        for index, (module_id, side) in enumerate(branches):
            with self.subTest(module=module_id, side=side):
                shape = "square" if module_id == "red_square" else "ball"
                hsv = SQUARE_A[3] if shape == "square" else BALL_A[0]
                frame = self.scene([(shape, 80 if side == "left" else 240, hsv)])
                expected = [(identifier, tested_side, "otherwise")
                            for identifier, tested_side in branches[:index]]
                expected.append((module_id, side, "body"))
                ros, _ = self.run_project([frame] * (index * 5 + 2), float(index + 1), expected)
                self.assertEqual(ros.wait_for_message.call_count, index * 5 + 2)
        ros, events = self.run_project([self.scene()] * 20, 5.0,
                                       [(identifier, side, "otherwise") for identifier, side in branches])
        self.assertEqual(ros.wait_for_message.call_count, 20)
        self.assertTrue(all(event["value"] is False for event in events if event["event"] == "sample"))

    def test_square_wins_when_both_objects_are_visible(self):
        for square_x, ball_x, delay in [(80, 240, 1.0), (240, 80, 2.0)]:
            with self.subTest(square_x=square_x):
                frame = self.scene([("square", square_x, SQUARE_A[3]), ("ball", ball_x, BALL_A[0])])
                expected = [] if square_x == 80 else [("red_square", "left", "otherwise")]
                expected.append(("red_square", "left" if square_x == 80 else "right", "body"))
                _, events = self.run_project([frame] * (2 if square_x == 80 else 7), delay, expected)
                self.assertFalse(any(event.get("conditionId") == "red_ball_single" for event in events))

    def test_confirmation_requires_consecutive_hits_and_logs_calibration(self):
        frame = self.scene([("square", 80, SQUARE_A[3])])
        ros, events = self.run_project([frame, self.scene(), frame, frame], 1.0,
                                       [("red_square", "left", "body")])
        self.assertEqual(ros.wait_for_message.call_count, 4)
        samples = [event for event in events if event["event"] == "sample"]
        self.assertEqual([event["hits"] for event in samples], [1, 0, 1, 2])
        for event in samples:
            self.assertEqual(event["parameters"]["side"], "left")
            self.assertEqual(event["parameters"]["max_saturation"], 205)
            self.assertEqual(event["parameters"]["hue_high_min"], 158)

    def test_camera_fault_stops_without_turning_into_unknown_or_result_branch(self):
        frame = self.scene([("square", 80, SQUARE_A[3])])
        for prior in ([], [frame]):
            with self.subTest(prior_frames=len(prior)):
                failure = RuntimeError("camera offline")
                ros, events, error = execute(self.code, prior + [failure])
                self.assertIs(error, failure)
                self.assertEqual([call.args[0] for call in ros.sleep.call_args_list], [0.5])
                self.assertFalse(any(event["event"] == "branch" for event in events))
                faults = [event for event in events if event["event"] == "condition_error"]
                self.assertEqual(len(faults), 1)
                self.assertEqual((faults[0]["conditionId"], faults[0]["error"]),
                                 ("red_square", "camera offline"))


if __name__ == "__main__":
    unittest.main()
