"""SSH transport for RobanStudio's locally compiled programs (ROS Kinetic)."""
import copy
import ipaddress
import json
import re
import shlex
import subprocess
import tempfile
import threading
from pathlib import Path
import uuid


# This helper also runs under the robot's Python 2.7. Only Studio selects the
# operation. The payload travels over stdin, separate from the SSH command.
_REMOTE = r'''
from __future__ import print_function
import collections
import errno
import fcntl
import json
import os
import select
import signal
import subprocess
import sys
import time

os.umask(0o077)
base = os.path.expanduser('~/.local/share/robanstudio')
state_file = os.path.join(base, 'state.json')
terminal = ('completed', 'stopped', 'failed', 'idle')
launch = 'source /opt/ros/kinetic/setup.bash && source "$HOME/robot_ros_application/catkin_ws/devel/setup.bash" && exec /usr/bin/python -u "$1"'

def boot_id():
    try:
        with open('/proc/sys/kernel/random/boot_id') as handle:
            return handle.read().strip()
    except IOError:
        return None

def snapshot():
    try:
        with open(state_file) as handle:
            return json.load(handle)
    except IOError as exc:
        if exc.errno != errno.ENOENT:
            raise
        return dict(state='idle', jobId=None, nodeId=None, nodeIds=[], projectHash=None, logs=[])

def persist(state):
    name = state_file + '.' + str(os.getpid())
    with open(name, 'w') as handle:
        json.dump(state, handle, ensure_ascii=True)
    os.rename(name, state_file)

def available(lock):
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except IOError as exc:
        if exc.errno not in (errno.EAGAIN, errno.EACCES):
            raise
        return False

def marker(line, state, logs):
    try:
        if line.startswith('@@ROBAN '):
            value = json.loads(line[8:])
            if value['event'] == 'node':
                index = value['index']
                if type(index) is int and 0 <= index < len(state['nodeIds']):
                    state['nodeId'] = state['nodeIds'][index]
                    return
    except (ValueError, KeyError, TypeError):
        pass
    if line:
        logs.append(line[-450:])

def supervise(state, script, stop_file):
    # The forked supervisor owns the flock until the runner exits. Its SSH
    # connection may be lost and restored without losing control of the job.
    os.setsid()
    with open(os.devnull, 'r+b', 0) as null:
        for fd in (0, 1, 2):
            os.dup2(null.fileno(), fd)
    logs = collections.deque(maxlen=20)
    child = None
    try:
        child = subprocess.Popen(['/bin/bash', '-c', launch, 'robanstudio', script],
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, close_fds=True)
        state['state'] = 'running'
        persist(state)
        pending = b''
        signalled = False
        pipe = child.stdout.fileno()
        eof = False
        while True:
            if not signalled and os.path.exists(stop_file) and child.poll() is None:
                child.send_signal(signal.SIGINT)
                signalled = True
                state['state'] = 'stopping'
                persist(state)
            ready = select.select([pipe], [], [], 0.1)[0] if not eof else []
            if ready:
                chunk = os.read(pipe, 8192)
                eof = not chunk
                rows = (pending + chunk).split(b'\n')
                pending = rows.pop()[-4096:]
                for row in rows:
                    marker(row.decode('utf-8', 'replace').strip(), state, logs)
                state['logs'] = list(logs)
                persist(state)
            elif eof:
                time.sleep(0.05)
            rc = child.poll()
            if rc is not None and not ready:
                break
        if pending:
            marker(pending.decode('utf-8', 'replace').strip(), state, logs)
        state['exitCode'] = rc
        if rc == 0:
            state['state'] = 'completed'
        elif rc == 130 and signalled:
            state['state'] = 'stopped'
        else:
            state['state'] = 'failed'
        state['logs'] = list(logs)
    except BaseException as exc:
        # If monitoring failed after launch the motion process may still exist.
        state['state'] = 'unknown' if child is not None else 'failed'
        state['logs'] = list(logs) + [str(exc)]
    persist(state)
    for name in (script, stop_file):
        try:
            os.unlink(name)
        except OSError:
            pass

def dispatch(op, data):
    try:
        os.makedirs(base, 0o700)
    except OSError as exc:
        if exc.errno != errno.EEXIST:
            raise
    with open(os.path.join(base, 'lease'), 'a+') as lock:
        if op == 'start':
            if not available(lock):
                raise ValueError('Another task owns the robot')
            if snapshot()['state'] not in terminal:
                raise ValueError('Previous robot task has no confirmed exit')
            job = data['jobId']
            script = os.path.join(base, job + '.py')
            with open(script, 'wb') as handle:
                handle.write(data['code'].encode('utf-8'))
            state = dict(jobId=job, bootId=boot_id(), projectHash=data['projectHash'], nodeId=None,
                         nodeIds=data['nodeIds'], state='uploading', logs=[])
            persist(state)
            try:
                pid = os.fork()
            except OSError:
                state['state'] = 'failed'
                persist(state)
                raise
            if pid == 0:
                try:
                    supervise(state, script, os.path.join(base, job + '.stop'))
                finally:
                    os._exit(0)
            return state
        state = snapshot()
        if state['state'] not in terminal and available(lock):
            # Re-read while holding the lease: the supervisor may have just
            # committed the terminal state between snapshot() and flock().
            state = snapshot()
            if state['state'] not in terminal:
                boot = boot_id()
                if boot and state.get('bootId') and boot != state['bootId']:
                    state['state'] = 'failed'
                    state['logs'].append('Robot rebooted before the task reported its exit.')
                    persist(state)
                else:
                    state['state'] = 'unknown'
        if op == 'stop':
            if state.get('jobId') != data['jobId']:
                raise ValueError('Robot task changed; reconnect to inspect it')
            if state['state'] in ('uploading', 'running', 'stopping'):
                with open(os.path.join(base, data['jobId'] + '.stop'), 'a'):
                    pass
                state['state'] = 'stopping'
        return state

try:
    data = json.load(sys.stdin)
    print(json.dumps(dict(ok=True, status=dispatch(sys.argv[1], data)), ensure_ascii=True))
except Exception as exc:
    print(json.dumps(dict(ok=False, error=str(exc)), ensure_ascii=True))
'''

_ACTIVE = {'uploading', 'running', 'stopping'}
_MESSAGES = {'idle': '已连接，等待运行', 'connecting': '正在连接机器人', 'uploading': '正在上传任务',
             'running': '正在执行', 'stopping': '已请求停止，等待机器人确认', 'stopped': '机器人已确认停止',
             'completed': '程序已完成', 'failed': '机器人执行失败', 'unknown': '机器人任务状态未知'}


def target_fields(host, user, port):
    if not isinstance(host, str) or not host or len(host) > 253 or '%' in host:
        raise ValueError('请输入机器人的 IP 地址或主机名')
    try:
        ipaddress.ip_address(host)
    except ValueError:
        label = r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
        if not all(re.fullmatch(label, part) for part in host.split('.')):
            raise ValueError('请输入有效的 IP 地址或主机名') from None
    if not isinstance(user, str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_.-]{0,63}', user):
        raise ValueError('请输入机器人的 SSH 用户名')
    if type(port) is not int or not 1 <= port <= 65535:
        raise ValueError('SSH 端口必须为 1 至 65535 的整数')
    return host, user, port


class RobotSSH:
    def __init__(self, host, user, port=22):
        self.host, self.user, self.port = target_fields(host, user, port)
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
        return ['ssh', '-F', '/dev/null', '-T', '-o', 'BatchMode=yes',
                   '-o', 'StrictHostKeyChecking=yes', '-o', 'ForwardAgent=no',
                   '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=5',
                   '-o', 'ControlMaster=auto', '-o', 'ControlPersist=20s', '-S', self._socket,
                   *options, '-p', str(self.port), '-l', self.user, '--', self.host]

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
