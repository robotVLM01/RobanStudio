"""Exercise the remote supervisor over a local, non-network transport."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import robot_ssh


class SSHRunTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        (Path(self.home.name) / 'boot_id').write_text('initial-boot')
        self.network = threading.Event()
        self.network.set()
        # Keep the actual OpenSSH command boundary, upload, fork/lease, signals,
        # monitor and exit codes. Stand in only for the network and ROS setup.
        actual_run = subprocess.run

        def local_transport(argv, **kwargs):
            self.assertEqual(argv[0], 'ssh')
            self.assertIn('StrictHostKeyChecking=yes', argv)
            self.assertIn('BatchMode=yes', argv)
            if not self.network.is_set():
                return subprocess.CompletedProcess(argv, 255, stdout=b'', stderr=b'simulated link loss')
            interpreter, option, helper, op = shlex.split(argv[-1])
            self.assertEqual((interpreter, option), ('/usr/bin/python', '-c'))
            helper = helper.replace('if [ -f /opt/ros/noetic/setup.bash ]; then . /opt/ros/noetic/setup.bash; elif [ -f /opt/ros/kinetic/setup.bash ]; then . /opt/ros/kinetic/setup.bash; fi && . "$HOME/robot_ros_application/catkin_ws/devel/setup.bash" && exec /usr/bin/python',
                                    'exec ' + shlex.quote(sys.executable))
            helper = helper.replace("'/proc/sys/kernel/random/boot_id'", repr(str(Path(self.home.name) / 'boot_id')))
            env = dict(os.environ, HOME=self.home.name)
            return actual_run([sys.executable, '-c', helper, op], env=env, **kwargs)

        remote = patch('robot_ssh.subprocess.run', side_effect=local_transport)
        remote.start()
        self.addCleanup(remote.stop)
        self.client = self.new_client()
        self.client.connect()

    def new_client(self):
        client = robot_ssh.RobotSSH('roban.local', 'robot', 22)
        self.addCleanup(client.close)
        return client

    def wait_for(self, predicate, client=None):
        client = client or self.client
        end = time.monotonic() + 8
        while time.monotonic() < end:
            state = client.status()
            if predicate(state):
                return state
            time.sleep(0.03)
        self.fail('Timed out: ' + repr(client.status()))

    def test_node_events_completion_and_failure(self):
        self.client.run('print(\'@@ROBAN {"event":"node","index":0}\')\nprint("done")',
                        ['head'], 'graph1')
        done = self.wait_for(lambda s: s['state'] == 'completed')
        self.assertEqual((done['nodeId'], done['projectHash'], done['logs']), ('head', 'graph1', ['done']))
        self.client.run('raise ValueError("broken")', ['other'], 'graph2')
        self.assertIn('ValueError: broken', self.wait_for(lambda s: s['state'] == 'failed')['logs'])

    def test_disconnect_reconnect_stop_and_lease(self):
        runner = ('import sys,time\ntry:\n print(\'@@ROBAN {"event":"node","index":0}\')\n'
                  ' time.sleep(12)\nexcept KeyboardInterrupt:\n print("reset completed")\n sys.exit(130)')
        self.client.run(runner, ['active-node'], 'graph3')
        state = self.wait_for(lambda s: s['nodeId'] == 'active-node')
        job = state['jobId']
        self.network.clear()
        lost = self.wait_for(lambda s: s['state'] == 'unknown')
        self.assertFalse(lost['connected'])
        with self.assertRaises(RuntimeError):
            self.client.run('pass', [], 'other')
        self.network.set()
        other = self.new_client()
        other.connect()
        self.assertEqual((other.status()['jobId'], other.status()['projectHash']), (job, 'graph3'))
        with self.assertRaises(RuntimeError):
            other._request('start', {'jobId':'0'*32, 'code':'pass','nodeIds':[], 'projectHash':'other'})
        with self.assertRaises(RuntimeError):
            other._request('stop', {'jobId':'0'*32})
        self.client.connect()
        with self.assertRaises(RuntimeError):
            self.client.stop('0'*32)
        self.client.stop(job)
        result = self.wait_for(lambda s: s['state'] == 'stopped')
        self.assertEqual(result['exitCode'], 130)
        self.assertIn('reset completed', result['logs'])

    def test_robot_reboot_recovers_stale_lease(self):
        state_file = Path(self.home.name) / '.local/share/robanstudio/state.json'
        state_file.write_text(json.dumps(dict(state='running', bootId='previous-boot',
                                               jobId='ended', projectHash=None, nodeIds=[], nodeId=None, logs=[])))
        self.client.connect()
        self.assertEqual(self.client.status()['state'], 'failed')
        self.assertIn('rebooted', self.client.status()['logs'][-1])
        self.client.run('pass', ['p'], 'new')
        self.wait_for(lambda s: s['state'] == 'completed')

    def test_cleanup_error_after_stop_is_a_failure(self):
        self.client.run('import time\ntry:\n print(\'@@ROBAN {"event":"node","index":0}\')\n'
                        ' time.sleep(12)\nexcept KeyboardInterrupt:\n raise RuntimeError("reset failed")',
                        ['p'], 'graph4')
        self.wait_for(lambda s: s['nodeId'] == 'p')
        self.client.stop()
        result = self.wait_for(lambda s: s['state'] == 'failed')
        self.assertIn('RuntimeError: reset failed', result['logs'])


if __name__ == '__main__':
    unittest.main()
