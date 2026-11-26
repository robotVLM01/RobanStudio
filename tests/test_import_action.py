"""Course-script import regression tests. Run with python3 -m unittest discover -s tests."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from import_action import MAX_SCRIPT_BYTES, extract_action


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

    def test_ambiguous_dynamic_and_invalid_inputs(self):
        literal = '{"22":[[[1000, 0], [0, 0], [0, 0]]]}'
        call = "client_action.custom_action([], tracks)"
        for source in (
            "tracks = {}\ntracks.update(load_motion())\n" + call,
            "tracks = {}\ntracks = " + literal + "\n" + call,
            "def elsewhere():\n    tracks = " + literal + "\n" + call,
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
