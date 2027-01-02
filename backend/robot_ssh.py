"""Run and monitor Roban jobs over one SSH connection from the desktop."""
import copy
import json
import shlex
import threading
import uuid

from robot_common import _ACTIVE , _MESSAGES , _REMOTE , target_fields


def _empty_trace():
    # Old supervisors omit these fields. Each accepted status is a snapshot,
    # so omitted evidence must never carry over from a different task.
    return dict(progress = None , decision = None , evidenceDir = None , logPath = None ,
                eventsPath = None , codePath = None , metadataPath = None , codeHash = None ,
                evidenceComplete = None , evidenceErrors = [] , processState = None ,
                supervisorError = None , eventSequence = None , bootId = None ,
                createdAt = None , startedAt = None , finishedAt = None , stopRequestedAt = None ,
                stopEscalated = None)


class RobotSSH:
    def __init__(self , host , user , port = 22 , password = None):
        self.host , self.user , self.port = target_fields(host , user , port)
        self.password = password or None
        self._client = None
        self._operations = threading.Lock()
        self._lock = threading.Lock()
        self._closed = threading.Event()
        self._watcher = None
        self._state = dict(state = 'idle' , connected = False , jobId = None , projectHash = None ,
                           nodeId = None , nodeIds = [] , logs = [] , message = '尚未连接')
        self._state.update(_empty_trace())

    def _drop_client(self):
        client , self._client = self._client , None
        if client is not None:
            try:
                client.close()
            except Exception:
                pass

    def _request(self , op , data):
        try:
            import paramiko
        except ModuleNotFoundError as exc:
            if exc.name != 'paramiko':
                raise
            raise ConnectionError('连接机器人需要 Paramiko，请使用当前 Python 运行 python -m pip install paramiko') from exc
        command = '/usr/bin/python -c ' + shlex.quote(_REMOTE) + ' ' + op
        try:
            if self._client is None:
                self._client = paramiko.SSHClient()
                # Paramiko rejects unknown or changed keys. Read the user's verified host keys.
                self._client.load_system_host_keys()
                auth = dict(password = self.password , look_for_keys = False , allow_agent = False) if self.password else {}
                self._client.connect(self.host , port = self.port , username = self.user , timeout = 10 ,
                                     banner_timeout = 15 , auth_timeout = 15 , **auth)
            stdin , stdout , stderr = self._client.exec_command(command , timeout = 18)
            stdin.write(json.dumps(data).encode('utf-8'))
            stdin.channel.shutdown_write()
            out = stdout.read().decode('utf-8' , 'replace')
            err = stderr.read().decode('utf-8' , 'replace').strip()
            code = stdout.channel.recv_exit_status()
        except paramiko.AuthenticationException as exc:
            self._drop_client()
            raise ConnectionError('认证失败，请检查用户名或密码') from exc
        except (paramiko.SSHException , OSError , EOFError) as exc:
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

    def _update(self , **values):
        with self._lock:
            self._state.update(values)

    def _accept(self , remote):
        state = remote['state']
        values = _empty_trace()
        values.update(remote)
        values.update(connected = True , exitCode = remote.get('exitCode') , message = _MESSAGES[state])
        self._update(**values)

    def _lost(self , exc):
        state = self.status()['state']
        self._update(connected = False , state = 'unknown' if state in _ACTIVE or state == 'unknown' else 'failed' ,
                     message = 'SSH 连接失败，请重新连接检查机器人状态。' + str(exc))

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
                    self._accept(self._request('status' , {}))
                except (RuntimeError , ConnectionError) as exc:
                    self._lost(exc)

    def connect(self):
        with self._operations:
            if self._closed.is_set():
                raise RuntimeError('连接已关闭')
            if self.status()['state'] not in _ACTIVE | {'unknown'}:
                self._update(state = 'connecting' , message = _MESSAGES['connecting'])
            try:
                self._accept(self._request('status' , {}))
            except (RuntimeError , ConnectionError) as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc
            if self._watcher is None:
                self._watcher = threading.Thread(target = self._watch , daemon = True)
                self._watcher.start()

    def run(self , code , node_ids , project_hash = None):
        with self._operations:
            before = self.status()
            if self._closed.is_set() or not before['connected']:
                raise RuntimeError('请先连接机器人')
            if before['state'] in _ACTIVE | {'unknown'}:
                raise RuntimeError('机器人上已有尚未结束的任务')
            job = uuid.uuid4().hex
            self._update(state = 'uploading' , message = _MESSAGES['uploading'] , jobId = job ,
                         projectHash = project_hash , nodeId = None , nodeIds = list(node_ids) , logs = [] ,
                         exitCode = None , **_empty_trace())
            try:
                self._accept(self._request('start' , dict(jobId = job , code = code ,
                                                          nodeIds = list(node_ids) , projectHash = project_hash)))
            except RuntimeError:
                self._update(state = 'unknown' , message = '启动未确认，请重新连接查看机器人任务')
                raise
            except ConnectionError as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc

    def stop(self , expected_job_id = None):
        with self._operations:
            state = self.status()
            job = state.get('jobId')
            if self._closed.is_set() or (expected_job_id is not None and job != expected_job_id):
                raise RuntimeError('任务已变化，请刷新机器人状态')
            if not job or state['state'] not in _ACTIVE | {'unknown'}:
                raise RuntimeError('没有运行中的任务')
            try:
                self._accept(self._request('stop' , {'jobId': job}))
            except ConnectionError as exc:
                self._lost(exc)
                raise RuntimeError(self.status()['message']) from exc

    def close(self):
        self._closed.set()
        with self._operations:
            self._drop_client()
