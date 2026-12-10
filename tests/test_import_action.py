"""Course-script import regression tests. Run with python3 -m unittest discover -s tests."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from import_action import MAX_SCRIPT_BYTES, extract_action, extract_course_action


class ImportActionTest(unittest.TestCase):
    def test_named_constants_inside_course_wrapper(self):
        source = """
raise RuntimeError("top-level code would fail if executed")
def main():
    node_initial()
    try:
        motion = {22: [[[1000, 12.9], [0, 0], [0, 0]]]}
        music = []
        client_action.custom_action(music, motion)
    except Exception as err:
        serror(err)
"""
        self.assertEqual(extract_action(source), {"22": [[[1000, 12.9], [0, 0], [0, 0]]]})

    def test_literal_argument(self):
        self.assertEqual(extract_action('client_action.custom_action([], {"3":[[[0,1], [0,0], [0,0]]]})'),
                         {"3": [[[0, 1], [0, 0], [0, 0]]]})

    def test_standalone_course_frame_factory(self):
        source = """
def gesture():
    motion = {"21": [[[1000, -24], [0, 0], [237, 0]]]}
    music = []
    return music, motion
"""
        self.assertEqual(extract_action(source), {"21": [[[1000, -24], [0, 0], [237, 0]]]})
        with self.assertRaises(ValueError):
            extract_action(source.replace("return music, motion", "return music, get_motion()"))

    def test_source_formats_have_distinct_diagnostics(self):
        for source, message in [
            ("client_action.action(shake_head_frames)", "整组姿态"),
            ("client_action.music_action(sounds, frames)", "配乐"),
            ("def a():\n client_action.action(poses)\ndef b():\n client_action.custom_action([], tracks)", "多段动作"),
            ("rospy.subscribe('/camera/color/image_raw', Image, callback)", "ROS 节点"),
        ]:
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, message):
                extract_action(source)

    def test_sdk_poses_preserve_all_angles_and_both_times(self):
        angles = list(range(22))
        poses = [(angles, 0, 7), (angles[::-1], 103, 300)]
        source = "frames = %r\nclient_action.action(frames)" % poses
        self.assertEqual(extract_course_action(source), {"steps": [
            {"type": "sdk_pose", "params": {"angles": a, "duration_ms": d, "hold_ms": h}}
            for a, d, h in poses]})
        for invalid in [([0] * 21, 100, 0), ([False] * 22, 100, 0), (angles, 100, -1), (angles, -3, 0)]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                extract_course_action("client_action.action(%r)" % [invalid])

    def test_music_and_order_of_two_calls(self):
        tracks = {"22": [[[100, 1], [0, 0], [0, 0]]]}
        music = [("speech.wav", 44.604)]
        poses = [([0] * 22, 0, 20)]
        source = ("client_action.custom_action([], %r)\nclient_action.music_action(%r, %r)"
                  % (tracks, music, poses))
        first, second = extract_course_action(source)["segments"]
        self.assertEqual(first, {"tracks": tracks})
        self.assertEqual(second["music"], music)
        self.assertEqual(second["steps"][0]["params"]["hold_ms"], 20)
        for other in [
            source.replace("speech.wav", "../speech.wav"),
            source.replace("44.604", "-1"),
            source.replace("\n", "\nrospy.sleep(2)\n"),
            "while sensor():\n " + source.replace("\n", "\n "),
        ]:
            with self.subTest(source=other), self.assertRaises(ValueError):
                extract_course_action(other)

    def test_ambiguous_dynamic_and_invalid_inputs(self):
        literal = '{"22":[[[1000, 0], [0, 0], [0, 0]]]}'
        call = "client_action.custom_action([], tracks)"
        for source in (
            "tracks = {}\ntracks.update(load_motion())\n" + call,
            "tracks = {}\ntracks = " + literal + "\n" + call,
            "def elsewhere():\n    tracks = " + literal + "\n" + call,
            "class Course:\n    tracks = " + literal + "\n    def run(self):\n        " + call,
            "tracks = " + literal + "\n" + call + "\n" + call,
            'client_action.custom_action(["sound.wav"], ' + literal + ')',
            'client_action.custom_action([], {22: load()})',
            'client_action.custom_action([], {22: [[[0,0],[0,0],[0,0]]], "22": []})',
            'client_action.custom_action([], {"23": []})',
            "#" * (MAX_SCRIPT_BYTES + 1),
        ):
            with self.subTest(source=source[:100]), self.assertRaises(ValueError):
                extract_action(source)


if __name__ == "__main__":
    unittest.main()
