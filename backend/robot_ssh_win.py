"""Portable SSH transport for RobanStudio (Windows): pure-Python paramiko.

Unlike the native transport this one needs no system ``ssh`` binary, no Unix
domain socket and no ``/tmp``, so it runs natively on Windows (and also on
Linux/macOS). It supports both password and key login. It is the transport used
by ``backend/server_win.py``.
"""
import copy
import json
import shlex
import socket
import threading
import uuid

import paramiko

from robot_common import _ACTIVE, _MESSAGES, _REMOTE, target_fields


class RobotSSH:
    def __init__(self, host, user, port=22, password=None):
        self.host, self.user, self.port = target_fields(host, user, port)
        self.password = password or None
        self._client = None
        self._operations = threading.Lock()
        self._lock = threading.Lock()
        self._closed = threading.Event()
        self._watcher = None
        self._state = dict(state='idle', connected=False, jobId=None, projectHash=None,
                           nodeId=None, nodeIds=[], logs=[], message='尚未连接')

    def _drop_client(self):
        client, self._client = self._client, None
        if client is not None:
            try:
                client.close()
            except Exception:
                pass

    def _ssh_client(self):
        if self._client is not None:
            return self._client
        client = paramiko.SSHClient()
        # Trust the host key on first contact, mirroring the native flow's
        # "verify the fingerprint once" guidance. For strict checking, add the
        # robot's host key to ~/.ssh/known_hosts and use RejectPolicy instead.
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        kwargs = dict(port=self.port, username=self.user, timeout=10,
                      banner_timeout=15, auth_timeout=15)
        if self.password:
            kwargs.update(password=self.password, look_for_keys=False, allow_agent=False)
        client.connect(self.host, **kwargs)
        self._client = client
        return client

    def _request(self, op, data):
        command = '/usr/bin/python -c ' + shlex.quote(_REMOTE) + ' ' + op
        client = self._ssh_client()
        try:
            stdin, stdout, stderr = client.exec_command(command, timeout=18)
            stdin.write(json.dumps(data).encode('utf-8'))
            stdin.channel.shutdown_write()
            out = stdout.read().decode('utf-8', 'replace')
            err = stderr.read().decode('utf-8', 'replace').strip()
            code = stdout.channel.recv_exit_status()
        except paramiko.AuthenticationException as exc:
            self._drop_client()
            raise ConnectionError('认证失败，请检查用户名或密码') from exc
        except (paramiko.SSHException, socket.error, EOFError) as exc:
            self._drop_client()
            raise ConnectionError(str(exc)) from exc
        if code:
            self._drop_client()
            raise ConnectionError(err[-550:] or 'SSH exit %d' % code)
        try:
            response = json.loads(out)
        except ValueError as exc:
            raise ConnectionError('机器人返回了无法解析的数据') from exc
        if not response['ok']:
            raise RuntimeError(response['error'])
        return response['status']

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
            self._drop_client()
