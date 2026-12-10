"""Malformed settings must not mutate credentials or escape as TypeError."""
import sys
from pathlib import Path
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from llm import ModelSettings

class SettingsInputTests(unittest.TestCase):
    def test_non_objects_leave_settings_unchanged(self):
        settings = ModelSettings()
        before = settings.status()
        for body in (None, True, 42, "reset", [], [["unhashable"]]):
            with self.subTest(body=body):
                with self.assertRaises(ValueError):
                    settings.update(body)
                self.assertEqual(settings.status(), before)

if __name__ == "__main__":
    unittest.main()
