"""Task evidence must not be associated with a previous SSH status."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from robot_ssh import RobotSSH


class RobotSSHStateTests(unittest.TestCase):
    def setUp(self):
        self.robot = RobotSSH('robot.local', 'lemon')
        self.previous = dict(state='completed', jobId='old-job', projectHash='old-project',
                             nodeId='old-node', logs=['old output'],
                             decision={'event': 'branch', 'branch': 'body'},
                             progress={'event': 'step'}, evidenceDir='/jobs/old-job',
                             codePath='/jobs/old-job/program.py', codeHash='old-code',
                             logPath='/jobs/old-job/output.log', eventsPath='/jobs/old-job/events.jsonl',
                             metadataPath='/jobs/old-job/metadata.json', evidenceComplete=True,
                             processState='completed', supervisorError={'error': 'old'},
                             eventSequence=42, createdAt=100, startedAt=101, finishedAt=105, stopRequestedAt=104)
        self.robot._accept(self.previous)

    def test_old_supervisor_status_clears_unsupported_evidence(self):
        self.robot._accept(dict(state='idle', jobId=None, projectHash=None, nodeId=None, logs=[]))
        state = self.robot.status()
        for key in ('progress', 'decision', 'evidenceDir', 'codePath', 'codeHash', 'logPath', 'eventsPath', 'metadataPath', 'evidenceComplete',
                    'processState', 'supervisorError', 'eventSequence', 'createdAt', 'startedAt', 'finishedAt', 'stopRequestedAt'):
            self.assertIsNone(state[key], key)
        self.assertEqual(state['evidenceErrors'], [])

    def test_new_submission_cannot_show_previous_decision_or_files(self):
        def request(operation, data):
            self.assertEqual(operation, 'start')
            pending = self.robot.status()
            self.assertNotEqual(pending['jobId'], 'old-job')
            self.assertEqual(pending['projectHash'], 'new-project')
            self.assertIsNone(pending['decision'])
            self.assertIsNone(pending['logPath'])
            self.assertIsNone(pending['processState'])
            self.assertIsNone(pending['supervisorError'])
            self.assertIsNone(pending['finishedAt'])
            self.assertEqual(pending['logs'], [])
            return dict(state='running', jobId=data['jobId'], projectHash=data['projectHash'],
                        nodeId=None, nodeIds=data['nodeIds'], logs=[])
        with patch.object(self.robot, '_request', side_effect=request):
            self.robot.run('print(1)', ['new-node'], 'new-project')
        self.assertIsNone(self.robot.status()['evidenceDir'])

    def test_connection_loss_keeps_known_task_for_reconnection_and_stop(self):
        self.robot._accept(dict(self.previous, state='running'))
        self.robot._lost(ConnectionError('test disconnect'))
        state = self.robot.status()
        self.assertEqual(state['state'], 'unknown')
        self.assertEqual(state['jobId'], 'old-job')
        self.assertEqual(state['logPath'], '/jobs/old-job/output.log')
        with self.assertRaisesRegex(RuntimeError, '任务已变化'):
            self.robot.stop('different-job')


if __name__ == '__main__':
    unittest.main()
