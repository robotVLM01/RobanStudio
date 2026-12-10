"""Confirm a Python source layout preserves entry point and control-flow semantics."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from import_action import MAX_SCRIPT_BYTES, describe_course_group


TRACK = '{"22":[[[100,3],[0,0],[0,0]]]}'
ACTION = "client_action.custom_action([], " + TRACK + ")"


class SourceLayoutTest(unittest.TestCase):
    def describe(self, source):
        return describe_course_group(source, "课程.py")

    def assert_whole(self, source):
        result = self.describe(source)
        self.assertEqual(set(result), {"steps"})
        [step] = result["steps"]
        self.assertEqual(step["type"], "source_module")
        self.assertEqual(step["params"]["source"], source)
        self.assertEqual(step["params"]["origin"], "课程.py")

    def test_source_helper_is_preserved_between_observable_steps(self):
        source = """from lejulib import *
def tell():
    print("您好")
def main():
    node_initial()
    %s
    tell(); rospy.sleep(0.25)
if __name__ == '__main__':
    main()
""" % ACTION
        result = self.describe(source)
        first, middle, last = result["segments"]
        self.assertTrue(result["keepOriginal"])
        self.assertEqual(first["tracks"]["22"][0][0], [100, 3])
        params = middle["steps"][0]["params"]
        self.assertEqual(params["entry"], "tell")
        self.assertEqual(params["source"], 'def tell():\n    print("您好")\n\ntell()')
        self.assertEqual(last["steps"], [{"type":"wait","params":{"duration_ms":250}}])

    def test_uncalled_definition_or_nonstandard_entry_stays_in_one_source_module(self):
        for source in [
            "def wake(message):\n    " + ACTION,
            "def main():\n    " + ACTION + "\n",
            "def main(arg):\n    " + ACTION + "\nmain()",
            "def main():\n    " + ACTION + "\nif enabled:\n    main()",
            "def main():\n    " + ACTION + "\nmain = another\nmain()",
            "@register\ndef helper(): pass\ndef main():\n    " + ACTION + "\nmain()",
            "def main():\n    " + ACTION + "\nrospy.Subscriber('x', Event, main)",
            "def helper():\n    sys.exit()\ndef main():\n    helper()\n    " + ACTION + "\nmain()",
        ]:
            with self.subTest(source=source):
                self.assert_whole(source)

    def test_callbacks_early_exits_and_nontrivial_cleanup_do_not_expose_unconditional_motion(self):
        for prefix in [
            'rospy.signal_shutdown("done")','rospy.spin()', 'rospy.Subscriber(topic, Bool, on_msg)',
            'return','if sensor():\n        return', 'raise RuntimeError()', 'node_initial(choose_owner())',
            'rospy = alternate', 'from third_party import client_action',
        ]:
            self.assert_whole("def main():\n    " + prefix + "\n    " + ACTION + "\nmain()")
        for suffix in [
            'except Exception as err:\n        serror(other())',
            'finally:\n        release_arm()', 'finally:\n        finishsend(cleanup())',
        ]:
            self.assert_whole("def main():\n    try:\n        " + ACTION + "\n    " + suffix + "\nmain()")
        self.assert_whole('before = make_state()\n'+ACTION+'\nfinish(before)')
        self.assert_whole('rospy.sleep(.1)\nimport rospy')

    def test_generated_wrapper_keeps_static_motion_only_when_cleanup_is_provably_empty(self):
        source = """from lejulib import *
clear_function = {}
def main():
    node_initial()
    try:
        %s
    except Exception as err:
        serror(err)
    finally:
        for name in clear_function:
            clear_function.get(name)()
        finishsend()
if __name__ == '__main__':
    main()
""" % ACTION
        self.assertEqual(self.describe(source), {"tracks":{"22":[[[100,3],[0,0],[0,0]]]}})
        self.assert_whole(source.replace("    node_initial()", "    clear_function['close'] = close\n    node_initial()"))
        self.assert_whole(source.replace("clear_function = {}", "clear_function = make_callbacks()"))
        fixtures = Path(__file__).parent / "fixtures" / "course-actions"
        for path in fixtures.glob("*.py"):
            self.assertIn("tracks", describe_course_group(path.read_text(),path.name), path.name)

    def test_visible_original_is_preserved_for_legacy_python_and_inputs_are_bounded(self):
        self.assert_whole('print "ready"')
        self.assert_whole('x = ' + repr("a" * (MAX_SCRIPT_BYTES - 6)))
        self.assert_whole("等待 = '准备'\nprint(等待)")
        for text, name in [("  ","x.py"), ("\ufeff  ","x.py"), ("x\x00","x.py"),
                           ("x","../x.py"), ("x","not.py.txt"), ("中"*MAX_SCRIPT_BYTES,"x.py")]:
            with self.assertRaises(ValueError):
                describe_course_group(text,name)


if __name__ == "__main__":
    unittest.main()
