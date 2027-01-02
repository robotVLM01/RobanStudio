"""Offline checks for the portable BodyHub C++ mutex repair tool."""
import contextlib
import importlib.util
import io
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "robot" / "bodyhub_fsm_patch.py"
SPEC = importlib.util.spec_from_file_location("bodyhub_fsm_patch_under_test", SCRIPT)
PATCH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PATCH)

# The four lock entry/exit shapes are copied from the supported BodyHub source;
# their payloads are self-contained C++ so lock behavior can be checked without ROS.
SOURCE = b'''#include <atomic>
#include <iostream>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#define ROS_WARN(...) do {} while (0)
std::mutex mtxFSM;
bool fail_payload = false;
int currentControlId = 2;
void payload() { if (fail_payload) throw std::runtime_error("payload failed"); }
namespace sensor_msgs {
struct JointState {
  typedef std::shared_ptr<const JointState> ConstPtr;
  std::vector<std::string> name;
};
}
namespace bodyhub {
struct JointControlPoint {
  typedef std::shared_ptr<const JointControlPoint> ConstPtr;
  int mainControlID = 2;
};
struct SrvState {
  struct Request { int masterID = 2; std::string stateReq = "stop"; };
  struct Response { int stateRes = 0; };
};
}
void jointControlCallback(const sensor_msgs::JointState::ConstPtr &msg) {
  if (!mtxFSM.try_lock()) return;
  int msgId;
  try {
    msgId = std::stoi(msg->name.at(msg->name.size() - 1));
  } catch (const std::exception &e) {
    return;
  }
  if (currentControlId == msgId) payload();
  mtxFSM.unlock();
}
void MotoPositionCallback(const bodyhub::JointControlPoint::ConstPtr &msg) {
  if (!mtxFSM.try_lock()) return;
  if (currentControlId == msg->mainControlID) payload();
  mtxFSM.unlock();
}
void HeadPositionCallback(const bodyhub::JointControlPoint::ConstPtr &msg) {
  // Keep this entry comment, including its fake brace } and mtxFSM text.
  if (!mtxFSM.try_lock()) return;
  if (currentControlId == msg->mainControlID) payload();
  mtxFSM.unlock();
}
bool StateSrvCallback(bodyhub::SrvState::Request &req,
                      bodyhub::SrvState::Response &res) {
  if (mtxFSM.try_lock()) {
    if (req.masterID == currentControlId) {
      payload();
      res.stateRes = 22;
    } else res.stateRes = currentControlId;
    mtxFSM.unlock();
    return true;
  }
  ROS_WARN("FSM service busy! Request_state:%s", req.stateReq.c_str());
  return false;
}
'''

HARNESS = b'''
bool released() {
  // Inspect from another thread: try_lock on a non-recursive mutex already
  // owned by this thread would itself have undefined behavior.
  bool result = false;
  std::thread observer([&]() {
    result = mtxFSM.try_lock();
    if (result) mtxFSM.unlock();
  });
  observer.join();
  return result;
}
template <class F> bool busy_returns(F callback) {
  std::atomic<bool> held(false), finish(false);
  std::thread owner([&]() {
    std::lock_guard<std::mutex> lock(mtxFSM);
    held = true;
    while (!finish.load()) std::this_thread::yield();
  });
  while (!held.load()) std::this_thread::yield();
  callback();
  finish = true;
  owner.join();
  return released();
}
int main() {
  std::shared_ptr<sensor_msgs::JointState> mutable_joint(new sensor_msgs::JointState());
  sensor_msgs::JointState::ConstPtr joint = mutable_joint;
  // This early return is the proven leak in the original source.
  jointControlCallback(joint);
  if (!released()) {
    mtxFSM.unlock(); // The original callback leaked the main thread's lock.
    std::cout << "lock leaked on empty name";
    return 3;
  }
  mutable_joint->name.push_back("not-a-control-id");
  jointControlCallback(joint);
  if (!released()) return 4;
  mutable_joint->name.back() = "99999999999999999999999999999999999";
  jointControlCallback(joint);
  if (!released()) return 5;
  mutable_joint->name.back() = "2";
  bodyhub::JointControlPoint::ConstPtr point(new bodyhub::JointControlPoint());
  bodyhub::SrvState::Request request;
  bodyhub::SrvState::Response response;
  jointControlCallback(joint);
  MotoPositionCallback(point);
  HeadPositionCallback(point);
  if (!StateSrvCallback(request, response) || !released()) return 6;
  fail_payload = true;
  try { jointControlCallback(joint); } catch (const std::runtime_error &) {}
  if (!released()) return 7;
  try { MotoPositionCallback(point); } catch (const std::runtime_error &) {}
  if (!released()) return 8;
  try { HeadPositionCallback(point); } catch (const std::runtime_error &) {}
  if (!released()) return 9;
  try { StateSrvCallback(request, response); } catch (const std::runtime_error &) {}
  if (!released()) return 10;
  fail_payload = false;
  if (!busy_returns([&]() { jointControlCallback(joint); })) return 11;
  if (!busy_returns([&]() { MotoPositionCallback(point); })) return 12;
  if (!busy_returns([&]() { HeadPositionCallback(point); })) return 13;
  bool state_returned = true;
  if (!busy_returns([&]() { state_returned = StateSrvCallback(request, response); })) return 14;
  if (state_returned) return 15;
  std::cout << "all four locks released after early returns and exceptions; busy ownership preserved";
  return 0;
}
'''


class BodyhubFSMPatchTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="roban-fsm-patch-test-")
        self.directory = Path(self.temporary.name)
        self.source = self.directory / "BodyHubNode.cpp"
        self.source.write_bytes(SOURCE)

    def tearDown(self):
        self.temporary.cleanup()

    def run_main(self, *arguments):
        output, errors = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            code = PATCH.main([str(self.source), *arguments])
        return code, output.getvalue(), errors.getvalue()

    def test_default_only_checks_and_preserves_comments(self):
        code, output, errors = self.run_main()
        self.assertEqual((code, errors), (0, ""))
        self.assertIn("CHECK-ONLY", output)
        self.assertEqual(self.source.read_bytes(), SOURCE)
        self.assertEqual(list(self.directory.glob("*.fsm-backup-*")), [])
        repaired, statuses = PATCH.patch_source(SOURCE)
        self.assertEqual([status for _, status in statuses], ["needs repair"] * 4)
        self.assertIn(b"// Keep this entry comment, including its fake brace } and mtxFSM text.", repaired)
        self.assertEqual(repaired.count(PATCH.LOCK_DECL), 4)

    def test_apply_creates_exact_backup_and_is_idempotent(self):
        os.chmod(self.source, 0o640)
        code, output, errors = self.run_main("--apply")
        self.assertEqual((code, errors), (0, ""))
        self.assertIn("APPLIED", output)
        backups = list(self.directory.glob("*.fsm-backup-*"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), SOURCE)
        self.assertEqual(stat.S_IMODE(self.source.stat().st_mode), 0o640)
        repaired = self.source.read_bytes()
        code, output, errors = self.run_main("--apply")
        self.assertEqual((code, errors), (0, ""))
        self.assertIn("already use", output)
        self.assertEqual(self.source.read_bytes(), repaired)
        self.assertEqual(list(self.directory.glob("*.fsm-backup-*")), backups)

    def test_unknown_layout_is_refused_without_backup(self):
        for unknown in (
            SOURCE.replace(b"  mtxFSM.unlock();", b"  mtxFSM.unlock(); mtxFSM.lock();", 1),
            SOURCE.replace(b"  mtxFSM.unlock();", b"  /* unknown explicit unlock */", 1),
            SOURCE.replace(b"std::mutex mtxFSM;", b"std::mutex mtxFSM;\nvoid other() { mtxFSM.lock(); }"),
            SOURCE.replace(b"void HeadPositionCallback", b"void UnknownHeadCallback"),
        ):
            with self.subTest(source=unknown[-100:]):
                self.source.write_bytes(unknown)
                code, _, errors = self.run_main("--apply")
                self.assertEqual(code, 2)
                self.assertIn("REFUSED", errors)
                self.assertEqual(self.source.read_bytes(), unknown)
                self.assertEqual(list(self.directory.glob("*.fsm-backup-*")), [])

    def test_preserves_non_utf8_comments_and_crlf(self):
        source = SOURCE.replace(b"#include <mutex>\n", b"").replace(b"\n", b"\r\n")
        source = b"// legacy comment: \xff\xfe\r\n" + source
        repaired, _ = PATCH.patch_source(source)
        self.assertTrue(repaired.startswith(b"#include <mutex>\r\n"))
        self.assertIn(b"// legacy comment: \xff\xfe\r\n", repaired)
        self.assertNotIn(b"\n", repaired.replace(b"\r\n", b""))
        repeated, statuses = PATCH.patch_source(repaired)
        self.assertEqual(repeated, repaired)
        self.assertEqual([status for _, status in statuses], ["already repaired"] * 4)

    @unittest.skipUnless(shutil.which("g++"), "g++ is required for the standalone mutex harness")
    def test_standalone_cpp_proves_original_leak_and_repaired_release(self):
        repaired, _ = PATCH.patch_source(SOURCE)
        for label, source, expected in (("original", SOURCE, 3), ("repaired", repaired, 0)):
            cpp = self.directory / (label + ".cpp")
            binary = self.directory / label
            cpp.write_bytes(source + HARNESS)
            subprocess.run(["g++", "-std=c++11", "-pthread", str(cpp), "-o", str(binary)],
                           check=True, capture_output=True, timeout=30)
            result = subprocess.run([str(binary)], capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
            self.assertIn("lock leaked" if label == "original" else "all four locks released", result.stdout)


if __name__ == "__main__":
    unittest.main()
