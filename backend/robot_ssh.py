"""Native SSH transport for RobanStudio (Linux/macOS): system OpenSSH + ControlMaster.

This is the original transport. It relies on the system ``ssh`` binary, a Unix
domain socket for connection multiplexing and ``/tmp``, so it runs on Linux and
macOS but not natively on Windows. Password login is delegated to ``sshpass``;
when no password is given it keeps the strict ``BatchMode`` key/agent flow.
"""
import copy
import json
import shlex
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
import uuid

from robot_common import _ACTIVE, _MESSAGES, _REMOTE, target_fields


class RobotSSH:
    def __init__(self, host, user, port=22, password=None):
        self.host, self.user, self.port = target_fields(host, user, port)
        self.password = password or None
        if self.password and shutil.which('sshpass') is None:
            raise ValueError('密码登录需要安装 sshpass（Linux: apt install sshpass；macOS: brew install sshpass）。'
                             'Windows 请改用 backend/server_win.py。')
        # A private, short Unix-socket path also fits the macOS sun_path limit.
        self._control = tempfile.TemporaryDirectory(prefix='roban-ssh-', dir='/tmp')
        self._socket = str(Path(self._control.name) / 'mux')
        self._operations = threading.Lock()
        self._lock = threading.Lock()
        self._closed = threading.Event()
        self._watcher = None
        self._state = dict(state='idle', connected=False, jobId=None, projectHash=None,
                           nodeId=None, nodeIds=[], logs=[], message='尚未连接')

    def _ssh(self, *options):
        args = ['-F', '/dev/null', '-T', '-o', 'StrictHostKeyChecking=yes',
                '-o', 'ForwardAgent=no', '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=5',
                '-o', 'ControlMaster=auto', '-o', 'ControlPersist=20s', '-S', self._socket,
                *options, '-p', str(self.port), '-l', self.user, '--', self.host]
        if self.password:
            # sshpass feeds the password to the prompt, so BatchMode must stay off.
            return ['sshpass', '-p', self.password, 'ssh'] + args
        return ['ssh', '-o', 'BatchMode=yes'] + args

    def _request(self, op, data):
        command = self._ssh() + ['/usr/bin/python -c ' + shlex.quote(_REMOTE) + ' ' + op]
        try:
            result = subprocess.run(command, input=json.dumps(data).encode('utf-8'),
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=18)
            if result.returncode:
                detail = result.stderr.decode('utf-8', 'replace').strip()[-550:]
                raise OSError(detail or 'SSH exit %d' % result.returncode)
            response = json.loads(result.stdout)
            if not response['ok']:
                raise RuntimeError(response['error'])
            return response['status']
        except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as exc:
            raise ConnectionError(str(exc)) from exc

    def _update(self, **values):
        with self._lock:
            self._state.update(values)

    def _accept(self, remote):
        state = remote['state']
        self._update(**dict(remote, connected=True, exitCode=remote.get('exitCode'), message=_MESSAGES[state]))

    def _lost(self, exc):
        state = self.status()['state']
        self._update(connected=False, state='unknown' if state in _ACTIVE or state == 'unknown' else 'failed',
                     message='SSH 连接失败，请重新连接检查机器人状态。' + str(exc))

    def status(self):
        with self._lock:
            return copy.deepcopy(self._state)

    def _watch(self):
        while not self._closed.wait(0.5):
            if self.status()['state'] not in _ACTIVE:
                continue
            with self._operations:
                if self._closed.is_set() or self.status()['state'] not in _ACTIVE:
                    continue
                try:
                    self._accept(self._request('status', {}))
                except (RuntimeError, ConnectionError) as exc:
                    self._lost(exc)

    def connect(self):
        with self._operations:
            if self._closed.is_set():
                raise RuntimeError('连接已关闭')
            if self.status()['state'] not in _ACTIVE | {'unknown'}:
                self._update(state='connecting', message=_MESSAGES['connecting'])
            try:
                self._accept(self._request('status', {}))
            except (RuntimeError, ConnectionError) as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc
            if self._watcher is None:
                self._watcher = threading.Thread(target=self._watch, daemon=True)
                self._watcher.start()

    def run(self, code, node_ids, project_hash=None):
        with self._operations:
            before = self.status()
            if self._closed.is_set() or not before['connected']:
                raise RuntimeError('请先连接机器人')
            if before['state'] in _ACTIVE | {'unknown'}:
                raise RuntimeError('机器人上已有尚未结束的任务')
            job = uuid.uuid4().hex
            self._update(state='uploading', message=_MESSAGES['uploading'], jobId=job,
                         projectHash=project_hash, nodeId=None, nodeIds=list(node_ids), logs=[], exitCode=None)
            try:
                self._accept(self._request('start', dict(jobId=job, code=code,
                                                         nodeIds=list(node_ids), projectHash=project_hash)))
            except RuntimeError:
                # The remote may already be busy with another Studio instance.
                self._update(state='unknown', message='启动未确认，请重新连接查看机器人任务')
                raise
            except ConnectionError as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc

    def stop(self, expected_job_id=None):
        with self._operations:
            state = self.status()
            job = state.get('jobId')
            if self._closed.is_set() or (expected_job_id is not None and job != expected_job_id):
                raise RuntimeError('任务已变化，请刷新机器人状态')
            if not job or state['state'] not in _ACTIVE | {'unknown'}:
                raise RuntimeError('没有运行中的任务')
            try:
                self._accept(self._request('stop', {'jobId': job}))
            except ConnectionError as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc

    def close(self):
        self._closed.set()
        with self._operations:
            try:
                if Path(self._socket).exists():
                    subprocess.run(self._ssh('-O', 'exit'), stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL, timeout=3)
            except (OSError, subprocess.TimeoutExpired):
                pass
            finally:
                self._control.cleanup()
