"""Robot-side task supervisor, connection target validation and status messages."""
import ipaddress
import re

# This helper also runs under the robot's Python 2.7. Only Studio selects the
# operation. The payload travels over stdin, separate from the SSH command.
# The ROS distro is auto-detected: classic Roban ships Kinetic (Ubuntu 16.04),
# newer machines run Noetic (Ubuntu 20.04). Both use the same BodyHub interface.
_REMOTE = r'''
from __future__ import print_function
import collections
import errno
import fcntl
import hashlib
import json
import os
import re
import select
import signal
import subprocess
import sys
import time

try:
    text_types = (basestring ,)
    text_value = unicode
except NameError:
    text_types = (str ,)
    text_value = str

os.umask(0o077)
base = os.path.expanduser('~/.local/share/robanstudio')
state_file = os.path.join(base , 'state.json')
terminal = ('completed' , 'stopped' , 'failed' , 'idle')
launch = 'if [ -f /opt/ros/noetic/setup.bash ]; then . /opt/ros/noetic/setup.bash; elif [ -f /opt/ros/kinetic/setup.bash ]; then . /opt/ros/kinetic/setup.bash; fi && . "$HOME/robot_ros_application/catkin_ws/devel/setup.bash" && exec /usr/bin/python -u "$1"'
# Escalation keeps a blocked cleanup (for example a stuck BodyHub service
# call) from holding the task lease forever. The robot may still need a manual
# BodyHub reset after SIGKILL; the UI shows stopEscalated when that happened.
STOP_TERM_AFTER = 15.0
STOP_KILL_AFTER = 20.0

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
        return dict(state = 'idle' , jobId = None , nodeId = None , nodeIds = [] , projectHash = None , logs = [] ,
                    progress = None , decision = None , codeHash = None , evidenceDir = None , logPath = None ,
                    eventsPath = None , codePath = None , metadataPath = None , evidenceComplete = None , evidenceErrors = [])

def persist(state):
    write_json(state_file , state)

def write_json(path , value):
    name = path + '.' + str(os.getpid())
    with open(name , 'w') as handle:
        json.dump(value , handle , ensure_ascii = True)
    os.rename(name , path)

def evidence_error(state , logs , operation , exc):
    message = '%s: %s: %s' % (operation , type(exc).__name__ , exc)
    errors = state.setdefault('evidenceErrors' , [])
    if message not in errors:
        if len(errors) < 20:
            errors.append(message)
        logs.append(('EVIDENCE ERROR ' + message)[-450:])
    state['evidenceComplete'] = False

def finish_state(state):
    # An exit code of zero does not pass an evidence-based acceptance test if
    # recording failed. Preserve the actual process outcome separately.
    if state.get('state') == 'completed' and state.get('evidenceComplete') is False:
        state['state'] = 'failed'

def publish(state , logs):
    state['logs'] = list(logs)
    finish_state(state)
    # Evidence I/O must never unwind the supervisor while the robot is moving.
    # Write metadata before the public state, so a metadata failure cannot be
    # followed by publishing a successful completion.
    state_failed = False
    for path , operation in ((state.get('metadataPath') , 'write metadata') , (state_file , 'write state')):
        if not path:
            continue
        try:
            write_json(path , state)
        except Exception as exc:
            evidence_error(state , logs , operation , exc)
            finish_state(state)
            state['logs'] = list(logs)
            state_failed = state_failed or path == state_file
    if state_failed and state.get('metadataPath'):
        # The state file may be unwritable while the per-task directory still
        # works. Do not leave its manifest claiming unqualified completion.
        try:
            write_json(state['metadataPath'] , state)
        except Exception as exc:
            evidence_error(state , logs , 'write metadata' , exc)

def event_location(value):
    parts = [text_value(value.get('nodeId') or '?')]
    parts.extend(text_value(item) for item in value.get('path' , []))
    location = '/'.join(parts)
    if value.get('iterations'):
        location += ' iterations=' + str(value['iterations'])
    if value.get('invocation') is not None:
        location += ' invocation=' + str(value['invocation'])
    return location

def event_summary(value):
    event = value['event']
    location = event_location(value)
    if event in ('step' , 'loop'):
        return '%s %s %s' % (event.upper() , location , value.get('type' , ''))
    if event == 'condition_start':
        return 'CONDITION %s id=%s source=%s parameters=%s' % (
            location , value.get('conditionId') , value.get('source') ,
            json.dumps(value.get('parameters' , {}) , ensure_ascii = True , sort_keys = True))
    if event == 'sample':
        return 'SAMPLE %s #%s value=%s expected=%s hits=%s/%s samples=%s' % (
            location , value.get('sample') , value.get('value') , value.get('expected') ,
            value.get('hits') , value.get('consecutive') , value.get('samples'))
    if event == 'branch':
        return 'BRANCH %s %s matched=%s' % (location , value.get('branch') , value.get('matched'))
    return 'CONDITION ERROR %s %s: %s' % (location , value.get('errorType') , value.get('error'))

def available(lock):
    try:
        fcntl.flock(lock , fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except IOError as exc:
        if exc.errno not in (errno.EAGAIN , errno.EACCES):
            raise
        return False

def marker(line , state , logs , record = None):
    try:
        if line.startswith('@@ROBAN '):
            value = json.loads(line[8:])
            if not isinstance(value , dict):
                raise ValueError('Expected an event object')
            if value['event'] == 'node':
                index = value['index']
                if type(index) is int and 0 <= index < len(state['nodeIds']):
                    state['nodeId'] = state['nodeIds'][index]
                    if record:
                        record(value)
                    return
            elif value['event'] in ('step' , 'loop' , 'condition_start' , 'sample' , 'branch' , 'condition_error'):
                # Only the compiler emits these records. A bad record remains
                # visible as ordinary output and must not stop supervision.
                if not isinstance(value.get('path' , []) , list) or not isinstance(value.get('iterations' , []) , list):
                    raise ValueError('Expected event paths and iterations to be lists')
                if value['event'] in ('step' , 'loop'):
                    state['progress'] = value
                else:
                    state['decision'] = value
                if record:
                    record(value)
                logs.append(event_summary(value)[-450:])
                return
    except (ValueError , KeyError , TypeError , UnicodeError):
        pass
    if line:
        logs.append(line[-450:])

def supervise(state , script , stop_file):
    # The forked supervisor owns the flock until the runner exits. Its SSH
    # connection may be lost and restored without losing control of the job.
    os.setsid()
    with open(os.devnull , 'r+b' , 0) as null:
        for fd in (0 , 1 , 2):
            os.dup2(null.fileno() , fd)
    logs = collections.deque(maxlen = 20)
    child = None
    sinks = {}
    signalled = False
    escalated = None
    parser = dict(pending = b'' , dropped = False)

    def write_sink(kind , payload):
        handle = sinks.get(kind)
        if handle is None:
            return
        try:
            handle.write(payload)
            handle.flush()
        except Exception as exc:
            evidence_error(state , logs , 'write ' + kind , exc)
            sinks[kind] = None
            try:
                handle.close()
            except Exception:
                pass

    def record(value):
        try:
            entry = dict(value)
            state['eventSequence'] = state.get('eventSequence' , 0) + 1
            entry.update(jobId = state['jobId'] , projectHash = state.get('projectHash') ,
                         receivedAt = time.time() , sequence = state['eventSequence'])
            write_sink('events' , (json.dumps(entry , ensure_ascii = True) + '\n').encode('ascii'))
        except Exception as exc:
            evidence_error(state , logs , 'serialize event' , exc)

    def consume(chunk):
        # Save bytes before any decoding, splitting or live-tail limit.
        write_sink('output' , chunk)
        rows = (parser['pending'] + chunk).split(b'\n')
        parser['pending'] = rows.pop()
        for row in rows:
            if parser['dropped']:
                logs.append('Long output line: live preview truncated; see output.log')
                parser['dropped'] = False
            marker(row.decode('utf-8' , 'replace').strip() , state , logs , record)
        # Bound live parsing memory independently of the full byte log.
        if len(parser['pending']) > 1048576:
            parser['pending'] = parser['pending'][-4096:]
            parser['dropped'] = True

    def stopped_by_request():
        return os.path.exists(stop_file)

    def request_stop():
        if not state.get('stopRequestedAt'):
            state['stopRequestedAt'] = time.time()
            record(dict(event = 'supervisor' , action = 'stop_requested'))
        state['state'] = 'stopping'
        publish(state , logs)

    def escalate_stop(previous):
        # Also used after a monitoring failure: its recovery loop must not
        # retain the task lease forever when a blocked child ignores Stop.
        if child is None or child.poll() is not None or not state.get('stopRequestedAt'):
            return previous
        waited = time.time() - state['stopRequestedAt']
        try:
            if waited >= STOP_KILL_AFTER and previous != 'kill':
                child.send_signal(signal.SIGKILL)
                state['stopEscalated'] = 'SIGKILL'
                logs.append('Task had not exited %.1f s after Stop; sent SIGKILL. Check BodyHub on the robot before running again.' % waited)
                record(dict(event = 'supervisor' , action = 'stop_escalate' , signal = 'SIGKILL' , waited = waited))
                publish(state , logs)
                return 'kill'
            if waited >= STOP_TERM_AFTER and previous is None:
                child.terminate()
                state['stopEscalated'] = 'SIGTERM'
                logs.append('Task had not exited %.1f s after Stop; sent SIGTERM.' % waited)
                record(dict(event = 'supervisor' , action = 'stop_escalate' , signal = 'SIGTERM' , waited = waited))
                publish(state , logs)
                return 'term'
        except OSError:
            pass
        return previous

    try:
        # Refuse to launch when the evidence files cannot even be opened. A
        # later disk error is handled by write_sink without losing stop control.
        try:
            sinks['output'] = open(state['logPath'] , 'ab')
            sinks['events'] = open(state['eventsPath'] , 'ab')
        except Exception as exc:
            evidence_error(state , logs , 'open evidence files' , exc)
            raise
        child = subprocess.Popen(['/bin/bash' , '-c' , launch , 'robanstudio' , script] ,
                                 stdout = subprocess.PIPE , stderr = subprocess.STDOUT , close_fds = True)
        state['startedAt'] = time.time()
        state['state'] = 'running'
        record(dict(event = 'supervisor' , action = 'running' , pid = child.pid))
        publish(state , logs)
        pipe = child.stdout.fileno()
        eof = False
        while True:
            if not signalled and stopped_by_request() and child.poll() is None:
                child.send_signal(signal.SIGINT)
                signalled = True
                request_stop()
            if signalled:
                escalated = escalate_stop(escalated)
            ready = select.select([pipe] , [] , [] , 0.1)[0] if not eof else []
            if ready:
                chunk = os.read(pipe , 8192)
                eof = not chunk
                consume(chunk)
                publish(state , logs)
            elif eof:
                time.sleep(0.05)
            rc = child.poll()
            if rc is not None and eof:
                break
        if parser['pending']:
            if parser['dropped']:
                logs.append('Long output line: live preview truncated; see output.log')
            marker(parser['pending'].decode('utf-8' , 'replace').strip() , state , logs , record)
            parser['pending'] = b''
        if stopped_by_request() and not state.get('stopRequestedAt'):
            request_stop()
        state['exitCode'] = rc
        if rc == 0:
            outcome = 'completed'
        elif rc == 130 and signalled:
            outcome = 'stopped'
        else:
            outcome = 'failed'
        if escalated is not None:
            logs.append('Stop was escalated to %s; the task did not confirm a clean exit.' % state.get('stopEscalated'))
        state['processState'] = outcome
        state['state'] = outcome
        state['finishedAt'] = time.time()
        record(dict(event = 'supervisor' , action = 'finished' , processState = outcome , exitCode = rc))
    except BaseException as exc:
        state['supervisorError'] = dict(errorType = type(exc).__name__ , error = str(exc))
        evidence_error(state , logs , 'supervise' , exc)
        logs.append(('SUPERVISOR ERROR %s: %s' % (type(exc).__name__ , exc))[-450:])
        record(dict(event = 'supervisor' , action = 'error' , **state['supervisorError']))
        # An unexpected monitoring error must not drop the lease while an
        # unconfirmed process may still be moving. Keep supervising its exit.
        if child is not None and child.poll() is None:
            state['state'] = 'unknown'
            publish(state , logs)
            recovery_pipe = None
            try:
                recovery_pipe = child.stdout.fileno()
                flags = fcntl.fcntl(recovery_pipe , fcntl.F_GETFL)
                fcntl.fcntl(recovery_pipe , fcntl.F_SETFL , flags | os.O_NONBLOCK)
            except Exception as recovery_error:
                logs.append(('Output recovery unavailable: ' + str(recovery_error))[-450:])
                recovery_pipe = None
            while child.poll() is None:
                if not signalled and stopped_by_request():
                    try:
                        child.send_signal(signal.SIGINT)
                        signalled = True
                        request_stop()
                    except OSError:
                        pass
                if signalled:
                    escalated = escalate_stop(escalated)
                if recovery_pipe is not None:
                    try:
                        chunk = os.read(recovery_pipe , 8192)
                        if chunk:
                            # Recovery needs no select or event parser. Continue
                            # draining the pipe so output cannot block SIGINT.
                            write_sink('output' , chunk)
                    except OSError as recovery_error:
                        if recovery_error.errno not in (errno.EAGAIN , errno.EWOULDBLOCK , errno.EINTR):
                            recovery_pipe = None
                    except Exception:
                        recovery_pipe = None
                time.sleep(0.1)
            if recovery_pipe is not None:
                while True:
                    try:
                        chunk = os.read(recovery_pipe , 8192)
                        if not chunk:
                            break
                        write_sink('output' , chunk)
                    except OSError:
                        break
        state['state'] = 'failed'
        state['exitCode'] = child.poll() if child is not None else None
        state['processState'] = ('completed' if state['exitCode'] == 0 else
                                 'stopped' if state['exitCode'] == 130 and signalled else 'failed')
        state['finishedAt'] = time.time()
        record(dict(event = 'supervisor' , action = 'finished' , processState = state['processState'] ,
                    exitCode = state['exitCode'] , supervisorFailed = True))
    if child is not None and child.stdout is not None:
        try:
            child.stdout.close()
        except Exception as exc:
            evidence_error(state , logs , 'close process output' , exc)
    for kind , handle in sinks.items():
        if handle is not None:
            try:
                handle.close()
            except Exception as exc:
                evidence_error(state , logs , 'close ' + kind , exc)
    publish(state , logs)
    # Keep program.py, output.log, events.jsonl and metadata.json for every run.
    for name in (stop_file ,):
        try:
            os.unlink(name)
        except OSError:
            pass

def dispatch(op , data):
    try:
        os.makedirs(base , 0o700)
    except OSError as exc:
        if exc.errno != errno.EEXIST:
            raise
    with open(os.path.join(base , 'lease') , 'a+') as lock:
        if op == 'start':
            if not available(lock):
                raise ValueError('Another task owns the robot')
            if snapshot()['state'] not in terminal:
                raise ValueError('Previous robot task has no confirmed exit')
            job = data['jobId']
            if not isinstance(job , text_types) or not re.match(r'^[A-Za-z0-9_-]{1,128}$' , job):
                raise ValueError('Invalid task ID')
            directory = os.path.join(base , 'jobs' , job)
            os.makedirs(directory , 0o700)
            script = os.path.join(directory , 'program.py')
            code = data['code'].encode('utf-8')
            with open(script , 'wb') as handle:
                handle.write(code)
            state = dict(jobId = job , bootId = boot_id() , projectHash = data['projectHash'] , nodeId = None ,
                         nodeIds = data['nodeIds'] , state = 'uploading' , logs = [] , progress = None , decision = None ,
                         codeHash = hashlib.sha256(code).hexdigest() , createdAt = time.time() , startedAt = None ,
                         finishedAt = None , stopRequestedAt = None , evidenceComplete = True , evidenceErrors = [] ,
                         evidenceDir = directory , codePath = script , logPath = os.path.join(directory , 'output.log') ,
                         eventsPath = os.path.join(directory , 'events.jsonl') , metadataPath = os.path.join(directory , 'metadata.json'))
            for path in (state['logPath'] , state['eventsPath']):
                with open(path , 'wb'):
                    pass
            write_json(state['metadataPath'] , state)
            persist(state)
            try:
                pid = os.fork()
            except OSError:
                state['state'] = 'failed'
                state['finishedAt'] = time.time()
                publish(state , collections.deque(['Could not fork the task supervisor'] , maxlen = 20))
                raise
            if pid == 0:
                try:
                    supervise(state , script , os.path.join(base , job + '.stop'))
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
                    state['finishedAt'] = time.time()
                    publish(state , collections.deque(state['logs'] , maxlen = 20))
                else:
                    state['state'] = 'unknown'
        if op == 'stop':
            if state.get('jobId') != data['jobId']:
                raise ValueError('Robot task changed; reconnect to inspect it')
            if state['state'] in ('uploading' , 'running' , 'stopping' , 'unknown'):
                with open(os.path.join(base , data['jobId'] + '.stop') , 'a'):
                    pass
                state['state'] = 'stopping'
        return state

try:
    data = json.load(sys.stdin)
    print(json.dumps(dict(ok = True , status = dispatch(sys.argv[1] , data)) , ensure_ascii = True))
except Exception as exc:
    print(json.dumps(dict(ok = False , error = str(exc)) , ensure_ascii = True))
'''

_ACTIVE = {'uploading' , 'running' , 'stopping'}
_MESSAGES = {'idle': '已连接，等待运行' , 'connecting': '正在连接机器人' , 'uploading': '正在上传任务' ,
             'running': '正在执行' , 'stopping': '已请求停止，等待机器人确认' , 'stopped': '机器人已确认停止' ,
             'completed': '程序已完成' , 'failed': '机器人执行失败' , 'unknown': '机器人任务状态未知'}


def target_fields(host , user , port):
    if not isinstance(host , str) or not host or len(host) > 253 or '%' in host:
        raise ValueError('请输入机器人的 IP 地址或主机名')
    try:
        ipaddress.ip_address(host)
    except ValueError:
        label = r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
        if not all(re.fullmatch(label , part) for part in host.split('.')):
            raise ValueError('请输入有效的 IP 地址或主机名') from None
    if not isinstance(user , str) or not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_.-]{0,63}' , user):
        raise ValueError('请输入机器人的 SSH 用户名')
    if type(port) is not int or not 1 <= port <= 65535:
        raise ValueError('SSH 端口必须为 1 至 65535 的整数')
    return host , user , port
