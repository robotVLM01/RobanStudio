"""Exercise the portable (paramiko) transport without a network."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

try:
    import robot_ssh_win
    HAS_PARAMIKO = True
except ImportError:
    robot_ssh_win = None
    HAS_PARAMIKO = False


def status_response(payload):
    stdin = Mock()
    stdin.channel = Mock()
    stdout = Mock()
    stdout.read.return_value = json.dumps(payload).encode("utf-8")
    stdout.channel.recv_exit_status.return_value = 0
    stderr = Mock()
    stderr.read.return_value = b""
    return stdin, stdout, stderr


@unittest.skipUnless(HAS_PARAMIKO, "paramiko not installed")
class ParamikoTransportTests(unittest.TestCase):
    def test_password_is_forwarded_to_paramiko(self):
        client = Mock()
        client.exec_command.return_value = status_response(
            {"ok": True, "status": {"state": "idle", "jobId": None, "nodeId": None,
                                    "nodeIds": [], "projectHash": None, "logs": []}})
        with patch.object(robot_ssh_win.paramiko, "SSHClient", return_value=client):
            robot = robot_ssh_win.RobotSSH("10.0.0.5", "lemon", 22, password="softdev")
            robot.connect()
        connect = client.connect.call_args
        self.assertEqual(connect.args, ("10.0.0.5",))
        self.assertEqual(connect.kwargs["password"], "softdev")
        self.assertFalse(connect.kwargs["look_for_keys"])
        self.assertFalse(connect.kwargs["allow_agent"])
        self.assertEqual(robot.status()["state"], "idle")
        self.assertTrue(robot.status()["connected"])
        robot.close()

    def test_key_login_keeps_agent_and_keys_enabled(self):
        client = Mock()
        client.exec_command.return_value = status_response(
            {"ok": True, "status": {"state": "idle", "jobId": None, "nodeId": None,
                                    "nodeIds": [], "projectHash": None, "logs": []}})
        with patch.object(robot_ssh_win.paramiko, "SSHClient", return_value=client):
            robot = robot_ssh_win.RobotSSH("10.0.0.5", "lemon", 22)
            robot.connect()
        connect = client.connect.call_args.kwargs
        self.assertNotIn("password", connect)
        robot.close()

    def test_authentication_failure_reports_a_clear_error(self):
        client = Mock()
        client.exec_command.side_effect = robot_ssh_win.paramiko.AuthenticationException("denied")
        with patch.object(robot_ssh_win.paramiko, "SSHClient", return_value=client):
            robot = robot_ssh_win.RobotSSH("10.0.0.5", "lemon", 22, password="bad")
            with self.assertRaises(RuntimeError):
                robot.connect()
        self.assertIn("认证失败", robot.status()["message"])
        robot.close()


if __name__ == "__main__":
    unittest.main()
