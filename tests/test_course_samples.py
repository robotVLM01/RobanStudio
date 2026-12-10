"""Static parsing only: never import or execute the attached ROS programs."""
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from import_action import extract_action

class CourseSamples(unittest.TestCase):
    def test_attached_tracks_match_all_coordinates(self):
        root = Path(__file__).parent / 'fixtures' / 'course-actions'
        for name in ('举手', '伸展手臂', '点头', '鞠躬'):
            with self.subTest(name=name):
                actual = extract_action((root / (name + '.py')).read_text(encoding='utf-8'))
                expected = json.loads((root / (name + '.json')).read_text(encoding='utf-8'))
                self.assertEqual(actual, expected)
                self.assertEqual(set(actual), {str(i) for i in range(1, 23)})
