"""Run the robot supervisor locally, with temporary evidence and no ROS or SSH."""

import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from robot_common import _REMOTE


class RobotLoggingTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="roban-evidence-")
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        prefix, entry = _REMOTE.rsplit("\ntry:\n    data = json.load(sys.stdin)", 1)
        self.prefix = prefix
        self.entry = "\ntry:\n    data = json.load(sys.stdin)" + entry
        self.configuration = (
            "\nbase = " + repr(str(self.base))
            + "\nstate_file = os.path.join(base, 'state.json')"
            + "\nlaunch = " + repr("exec " + shlex.quote(sys.executable) + " -u \"$1\"") + "\n"
        )
        self.jobs = []
        # A failed test must still stop its local child before deleting its files.
        self.addCleanup(self.stop_remaining)

    def stop_remaining(self):
        for job in self.jobs:
            if (self.base / "jobs" / job).exists():
                (self.base / (job + ".stop")).touch()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            state = self.read_state()
            if not state or state.get("state") in ("completed", "stopped", "failed", "idle"):
                break
            time.sleep(0.02)

    def command(self, operation, body=None, injection=""):
        script = self.prefix + self.configuration + injection + self.entry
        result = subprocess.run(
            [sys.executable, "-I", "-c", script, operation],
            input=json.dumps(body or {}), text=True, capture_output=True, timeout=8,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def read_state(self):
        try:
            return json.loads((self.base / "state.json").read_text())
        except FileNotFoundError:
            return {}

    def wait_for(self, predicate, timeout=8):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            state = self.read_state()
            if predicate(state):
                return state
            time.sleep(0.02)
        self.fail("Local supervisor did not reach the requested state: " + repr(self.read_state()))

    def start(self, code, injection="", project_hash="project-version-a"):
        job = uuid.uuid4().hex
        self.jobs.append(job)
        result = self.command("start", {
            "jobId": job, "projectHash": project_hash, "code": code, "nodeIds": ["outer", "after"],
        }, injection)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["status"]["jobId"], job)
        return job

    def finished(self, job):
        return self.wait_for(lambda state: state.get("jobId") == job and state.get("state") in (
            "completed", "stopped", "failed"))

    def events(self, state):
        return [json.loads(line) for line in Path(state["eventsPath"]).read_text().splitlines()]

    def test_raw_output_is_complete_across_chunks_long_lines_and_tail_limit(self):
        payload = (b"BEGIN-" + b"x" * 30000 + b"-END\n"
                   + b"".join(("row-%02d\n" % i).encode() for i in range(40))
                   + b"invalid-byte-\xff\nno-final-newline")
        code = "import os\nos.write(1, " + repr(payload) + ")\n"
        job = self.start(code)
        state = self.finished(job)
        self.assertEqual(state["state"], "completed")
        self.assertEqual(Path(state["logPath"]).read_bytes(), payload)
        self.assertEqual(len(state["logs"]), 20)
        self.assertNotIn("row-00", state["logs"])
        self.assertEqual(state["logs"][-1], "no-final-newline")
        self.assertEqual(Path(state["codePath"]).read_text(), code)
        self.assertEqual(state["codeHash"], hashlib.sha256(code.encode()).hexdigest())
        self.assertTrue(state["evidenceComplete"])
        metadata = json.loads(Path(state["metadataPath"]).read_text())
        for key in ("jobId", "projectHash", "codeHash", "nodeIds", "state", "processState", "logPath", "codePath"):
            self.assertEqual(metadata[key], state[key])
        self.assertLessEqual(metadata["createdAt"], metadata["startedAt"])
        self.assertLessEqual(metadata["startedAt"], metadata["finishedAt"])

    def test_events_preserve_large_unicode_parameters_paths_and_decisions(self):
        location = {"nodeId": "outer", "path": ["body", "0", "otherwise", "1", "识别"],
                    "iterations": [2, 1], "invocation": 3}
        parameters = {"camera_topic": "/camera/color/image_raw", "description": "中文参数" * 3000}
        events = [
            {"event": "node", "index": 0},
            {"event": "loop", "type": "repeat", **location},
            {"event": "step", "type": "if_bool", **location},
            {"event": "condition_start", "conditionId": "red", "source": "python", "parameters": parameters, **location},
            {"event": "sample", "sample": 1, "value": True, "expected": True, "hits": 1, "consecutive": 2, "samples": 5, **location},
            {"event": "sample", "sample": 2, "value": False, "expected": True, "hits": 0, "consecutive": 2, "samples": 5, **location},
            {"event": "sample", "sample": 3, "value": True, "expected": True, "hits": 1, "consecutive": 2, "samples": 5, **location},
            {"event": "sample", "sample": 4, "value": True, "expected": True, "hits": 2, "consecutive": 2, "samples": 5, **location},
            {"event": "branch", "branch": "body", "matched": True, **location},
        ]
        payload = "".join("@@ROBAN " + json.dumps(event, ensure_ascii=False) + "\n" for event in events)
        job = self.start("import os\nos.write(1, " + repr(payload.encode()) + ")\n")
        state = self.finished(job)
        self.assertEqual(state["state"], "completed")
        self.assertEqual(Path(state["logPath"]).read_bytes(), payload.encode())
        records = [item for item in self.events(state) if item["event"] != "supervisor"]
        self.assertEqual(len(records), len(events))
        for actual, expected in zip(records, events):
            for key, value in expected.items():
                self.assertEqual(actual[key], value)
            self.assertEqual(actual["jobId"], job)
            self.assertEqual(actual["projectHash"], "project-version-a")
        self.assertEqual([item["hits"] for item in records if item["event"] == "sample"], [1, 0, 1, 2])
        self.assertEqual(state["nodeId"], "outer")
        self.assertEqual(state["progress"], events[2])
        self.assertEqual(state["decision"], events[-1])
        self.assertFalse(any(line.startswith("@@ROBAN") for line in state["logs"]))
        self.assertTrue(any("BRANCH" in line and "body" in line for line in state["logs"]))

    def test_error_is_failed_and_archives_survive_a_second_task(self):
        event = {"event": "condition_error", "nodeId": "outer", "path": ["body", "0"],
                 "iterations": [], "invocation": 1, "errorType": "RuntimeError", "error": "No Image 相机超时"}
        first = self.start("print(" + repr("@@ROBAN " + json.dumps(event)) + ")\nraise RuntimeError('No Image')\n")
        failed = self.finished(first)
        self.assertEqual(failed["state"], "failed")
        self.assertEqual(failed["decision"], event)
        self.assertNotEqual(failed["exitCode"], 0)
        first_files = {path.name: path.read_bytes() for path in Path(failed["evidenceDir"]).iterdir()}
        second = self.start("print('second task')\n", project_hash="project-version-b")
        completed = self.finished(second)
        self.assertEqual(completed["state"], "completed")
        self.assertIsNone(completed["progress"])
        self.assertIsNone(completed["decision"])
        self.assertNotEqual(completed["evidenceDir"], failed["evidenceDir"])
        for name, contents in first_files.items():
            self.assertEqual((Path(failed["evidenceDir"]) / name).read_bytes(), contents)
        self.assertFalse(any(item["event"] == "branch" for item in self.events(failed)))

    def sleeping_script(self):
        return (
            "import signal, sys, time\n"
            "signal.signal(signal.SIGINT, signal.default_int_handler)\n"
            "print('@@ROBAN {\"event\":\"node\",\"index\":0}')\n"
            "try:\n    time.sleep(30)\n"
            "except KeyboardInterrupt:\n    print('interrupted')\n    sys.exit(130)\n"
        )

    def test_reconnect_and_stop_preserve_code_output_manifest_and_stop_event(self):
        job = self.start(self.sleeping_script())
        self.wait_for(lambda state: state.get("nodeId") == "outer")
        current = self.command("status")["status"]
        self.assertEqual(current["jobId"], job)
        self.assertEqual(current["state"], "running")
        other = self.command("stop", {"jobId": "another-task"})
        self.assertFalse(other["ok"])
        response = self.command("stop", {"jobId": job})
        self.assertTrue(response["ok"])
        stopped = self.finished(job)
        self.assertEqual(stopped["state"], "stopped")
        self.assertEqual(stopped["exitCode"], 130)
        self.assertIsNotNone(stopped["stopRequestedAt"])
        actions = [item.get("action") for item in self.events(stopped)]
        self.assertEqual(actions.count("stop_requested"), 1)
        self.assertIn("finished", actions)
        self.assertIn(b"interrupted", Path(stopped["logPath"]).read_bytes())
        self.assertTrue(Path(stopped["codePath"]).is_file())
        self.assertFalse((self.base / (job + ".stop")).exists())

    def test_runtime_output_failure_still_parses_and_stops_the_child(self):
        injection = '''
real_open = open
class BrokenOutput(object):
    def write(self, value):
        raise IOError('simulated output disk full')
    def flush(self):
        pass
    def close(self):
        pass
def open(path, mode='r', *args):
    if path.endswith('/output.log') and mode == 'ab':
        return BrokenOutput()
    return real_open(path, mode, *args)
'''
        job = self.start(self.sleeping_script(), injection)
        running = self.wait_for(lambda state: state.get("nodeId") == "outer")
        self.assertEqual(running["state"], "running")
        self.assertFalse(running["evidenceComplete"])
        self.assertTrue(self.command("stop", {"jobId": job})["ok"])
        stopped = self.finished(job)
        self.assertEqual(stopped["state"], "stopped")
        self.assertEqual(stopped["exitCode"], 130)
        self.assertTrue(any("simulated output disk full" in item for item in stopped["evidenceErrors"]))

    def test_metadata_failure_does_not_report_successful_completion(self):
        injection = '''
real_write_json = write_json
def write_json(path, value):
    if path.endswith('/metadata.json') and value.get('state') != 'uploading':
        raise IOError('simulated metadata failure')
    return real_write_json(path, value)
'''
        job = self.start("print('a successful process with failed evidence')\n", injection)
        state = self.finished(job)
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["processState"], "completed")
        self.assertEqual(state["exitCode"], 0)
        self.assertFalse(state["evidenceComplete"])
        self.assertIn(b"successful process", Path(state["logPath"]).read_bytes())

    def test_state_file_failure_keeps_manifest_honest_and_stop_control_alive(self):
        injection = '''
real_write_json = write_json
def write_json(path, value):
    if path == state_file and value.get('state') != 'uploading':
        raise IOError('simulated state write failure')
    return real_write_json(path, value)
'''
        job = self.start(self.sleeping_script(), injection)
        manifest = self.base / "jobs" / job / "metadata.json"
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            metadata = json.loads(manifest.read_text())
            if metadata.get("nodeId") == "outer":
                break
            time.sleep(0.02)
        self.assertEqual(metadata.get("nodeId"), "outer")
        self.assertTrue(self.command("stop", {"jobId": job})["ok"])
        while time.monotonic() < deadline:
            metadata = json.loads(manifest.read_text())
            if metadata.get("finishedAt"):
                break
            time.sleep(0.02)
        self.assertEqual(metadata["state"], "stopped")
        self.assertFalse(metadata["evidenceComplete"])
        self.assertEqual(metadata["exitCode"], 130)
        self.assertTrue(any("simulated state write failure" in item for item in metadata["evidenceErrors"]))
        # The public state deliberately remained uploading during this fault.
        # Use the confirmed manifest to finish this test's cleanup bookkeeping.
        (self.base / "state.json").write_text(json.dumps(metadata))

    def test_unexpected_monitor_failure_drains_output_and_can_still_stop(self):
        injection = '''
def broken_select(*args):
    raise RuntimeError('simulated select failure')
select.select = broken_select
'''
        code = (
            "import os, signal, sys, time\n"
            "signal.signal(signal.SIGINT, signal.default_int_handler)\n"
            "print('RECOVERY-READY')\n"
            "try:\n"
            "    while True:\n"
            "        os.write(1, b'x' * 8192)\n"
            "except KeyboardInterrupt:\n"
            "    print('RECOVERY-STOPPED')\n"
            "    sys.exit(130)\n"
        )
        job = self.start(code, injection)
        unknown = self.wait_for(lambda state: state.get("state") == "unknown")
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and Path(unknown["logPath"]).stat().st_size < 73728:
            time.sleep(0.02)
        self.assertGreater(Path(unknown["logPath"]).stat().st_size, 65536)
        self.assertTrue(self.command("stop", {"jobId": job})["ok"])
        state = self.finished(job)
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["processState"], "stopped")
        self.assertEqual(state["exitCode"], 130)
        self.assertFalse(state["evidenceComplete"])
        self.assertIn(b"RECOVERY-STOPPED", Path(state["logPath"]).read_bytes())
        self.assertEqual(state["supervisorError"]["errorType"], "RuntimeError")

    def test_idle_state_and_legacy_running_task_do_not_require_evidence_fields(self):
        idle = self.command("status")["status"]
        self.assertEqual(idle["state"], "idle")
        self.assertIsNone(idle["progress"])
        self.assertIsNone(idle["evidenceDir"])
        legacy = {"state": "running", "jobId": "old-job", "nodeId": "outer", "nodeIds": ["outer"], "logs": []}
        (self.base / "state.json").write_text(json.dumps(legacy))
        # Model an existing old supervisor holding the same historical lease.
        injection = "\navailable = lambda lock: False\n"
        self.assertEqual(self.command("status", injection=injection)["status"], legacy)
        result = self.command("stop", {"jobId": "old-job"}, injection)
        self.assertTrue(result["ok"])
        self.assertEqual(result["status"]["state"], "stopping")
        self.assertTrue((self.base / "old-job.stop").is_file())
        legacy["state"] = "stopped"
        (self.base / "state.json").write_text(json.dumps(legacy))

    def test_stop_escalates_when_a_task_ignores_sigint_and_sigterm(self):
        code = (
            "import signal, time\n"
            "signal.signal(signal.SIGINT, signal.SIG_IGN)\n"
            "signal.signal(signal.SIGTERM, signal.SIG_IGN)\n"
            "print('ready', flush=True)\n"
            "time.sleep(30)\n"
        )
        injection = "\nSTOP_TERM_AFTER = 0.2\nSTOP_KILL_AFTER = 0.5\n"
        job = self.start(code, injection)
        self.wait_for(lambda state: state.get("jobId") == job and "ready" in state.get("logs", []))
        stopped = self.command("stop", {"jobId": job}, injection)["status"]
        self.assertEqual(stopped["state"], "stopping")
        state = self.finished(job)
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["stopEscalated"], "SIGKILL")
        self.assertIsNotNone(state["stopRequestedAt"])
        self.assertIsNotNone(state["finishedAt"])
        self.assertFalse((self.base / (job + ".stop")).exists())
        signals = [item.get("signal") for item in self.events(state)
                   if item.get("event") == "supervisor" and item.get("action") == "stop_escalate"]
        self.assertEqual(signals, ["SIGTERM", "SIGKILL"])
        self.assertTrue(any("Stop was escalated to SIGKILL" in line for line in state["logs"]))
        # The lease is released, so the next task can start without a reconnect.
        next_job = self.start("print('next')\n", injection)
        self.assertEqual(self.finished(next_job)["state"], "completed")

    def test_monitor_failure_also_escalates_stop_and_releases_lease(self):
        injection = '''
STOP_TERM_AFTER = 0.2
STOP_KILL_AFTER = 0.5
def broken_select(*args):
    raise RuntimeError('simulated select failure')
select.select = broken_select
'''
        code = (
            "import signal, time\n"
            "signal.signal(signal.SIGINT, signal.SIG_IGN)\n"
            "signal.signal(signal.SIGTERM, signal.SIG_IGN)\n"
            "print('IGNORE-READY', flush=True)\n"
            "time.sleep(30)\n"
        )
        job = self.start(code, injection)
        state = self.wait_for(lambda value: value.get("state") == "unknown")
        deadline = time.monotonic() + 3
        while b"IGNORE-READY" not in Path(state["logPath"]).read_bytes():
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.02)
        self.assertTrue(self.command("stop", {"jobId": job})["ok"])
        state = self.finished(job)
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["stopEscalated"], "SIGKILL")
        self.assertEqual(state["supervisorError"]["errorType"], "RuntimeError")
        next_job = self.start("print('next after monitoring fault')\n")
        self.assertEqual(self.finished(next_job)["state"], "completed")

    def test_failed_process_releases_lease_and_accepts_a_new_task(self):
        job = self.start("raise RuntimeError('simulated motion failure')\n")
        self.assertEqual(self.finished(job)["state"], "failed")
        next_job = self.start("print('retry accepted')\n")
        self.assertEqual(self.finished(next_job)["state"], "completed")

    def test_remote_code_uses_python2_compatible_syntax(self):
        # The development host has no Python 2 interpreter. Its system Python
        # still ships the shared Python 2/3 grammar; this is a syntax check,
        # not a claim of a run on Kinetic/Python 2.7.
        interpreter = Path("/usr/bin/python3")
        if not interpreter.is_file():
            self.skipTest("System Python with lib2to3 is unavailable")
        code = (
            "import sys, warnings\n"
            "warnings.simplefilter('ignore', DeprecationWarning)\n"
            "from lib2to3 import pygram, pytree\n"
            "from lib2to3.pgen2 import driver\n"
            "driver.Driver(pygram.python_grammar_no_print_statement, convert=pytree.convert).parse_string(sys.stdin.read())\n"
        )
        result = subprocess.run([str(interpreter), "-I", "-c", code], input=_REMOTE,
                                text=True, capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
