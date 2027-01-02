#!/usr/bin/python
# -*- coding: utf-8 -*-
"""尝试把经典 Roban 的 BodyHub 从 failed / walking / stopping 状态恢复到 preReady。

用于 RobanStudio 任务失败后，BodyHub 提示
``FSM service busy! Request_state:stop``、新任务无法再次取得控制权的情况。
脚本只调用 BodyHub 的 StateJump 服务，不直接发关节或步态指令；复位时 BodyHub
自身可能把机器人带回开机姿态，执行前请确保机器人周围安全。

兼容 Python 2.7 与 Python 3，需在机器人上先 source ROS 与 catkin 工作空间。
示例：
  /usr/bin/python -u bodyhub_recover.py
  /usr/bin/python -u bodyhub_recover.py --timeout 20
  /usr/bin/python -u bodyhub_recover.py --check-only
"""
from __future__ import print_function

import argparse
import math
import signal
import sys
import time

SERVICES = (
    'MediumSize/BodyHub/GetStatus',
    'MediumSize/BodyHub/GetMasterID',
    'MediumSize/BodyHub/StateJump',
)


def say(message):
    print(message)
    sys.stdout.flush()


class ServiceCallTimeout(RuntimeError):
    pass


def clock():
    return getattr(time, 'monotonic', time.time)()


def bounded_call(label, function, arguments, deadline):
    """Interrupt a blocked ROS call in this process; never leave a worker behind."""
    remaining = deadline - clock()
    if remaining <= 0:
        raise ServiceCallTimeout('%s: 已达到总等待时限' % label)

    def expired(signum, frame):
        raise ServiceCallTimeout('%s: ROS 服务调用未在时限内返回' % label)

    # The recovery tool runs on Linux, in the main thread (Python 2.7 included).
    # wait_for_service(timeout=...) alone does not limit ServiceProxy's recv().
    started = clock()
    previous_handler = signal.signal(signal.SIGALRM, expired)
    previous_timer = signal.setitimer(signal.ITIMER_REAL, remaining)
    try:
        return function(*arguments)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)
        if previous_timer[0] > 0:
            signal.setitimer(signal.ITIMER_REAL,
                             max(0.001, previous_timer[0] - (clock() - started)),
                             previous_timer[1])


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--timeout', type=float, default=15.0,
                        help='复位重试的最长秒数（默认 15）')
    parser.add_argument('--check-only', action='store_true',
                        help='只读取 BodyHub 状态和控制 ID，不发送任何请求')
    parser.add_argument('--master-id', type=int, default=2,
                        help='只恢复此控制 ID 的任务（RobanStudio 默认 2），不会接管其他 ID')
    args = parser.parse_args(argv)
    if math.isnan(args.timeout) or math.isinf(args.timeout) or args.timeout <= 0 or args.timeout > 120:
        raise ValueError('--timeout 需大于 0 且不超过 120 秒')
    if not 1 <= args.master_id <= 65535:
        raise ValueError('--master-id 需在 1 至 65535 之间')
    return args


def main(argv=None):
    args = parse_args(argv)
    try:
        import rospy
        from bodyhub.srv import SrvTLSstring, SrvState, SrvString
    except Exception as error:
        say('FAIL: 无法导入 ROS/bodyhub 服务类型：%s' % error)
        say('请在机器人终端先执行：')
        say('  source /opt/ros/kinetic/setup.bash')
        say('  source ~/robot_ros_application/catkin_ws/devel/setup.bash')
        return 1

    rospy.init_node('roban_bodyhub_recover', anonymous=True)
    status_proxy = rospy.ServiceProxy('MediumSize/BodyHub/GetStatus', SrvString)
    master_proxy = rospy.ServiceProxy('MediumSize/BodyHub/GetMasterID', SrvTLSstring)
    jump_proxy = rospy.ServiceProxy('MediumSize/BodyHub/StateJump', SrvState)
    deadline = clock() + args.timeout

    def read_state():
        return bounded_call('GetStatus', status_proxy, ('get',), deadline).data

    def read_master():
        return int(bounded_call('GetMasterID', master_proxy, ('get',), deadline).data)

    def jump(master, request):
        # The state machine returns false (rospy.ServiceException) while its
        # mutex is held by an unfinished transition.
        bounded_call('StateJump %s' % request, jump_proxy, (master, request), deadline)

    for name in SERVICES:
        try:
            bounded_call('等待 %s' % name, rospy.wait_for_service,
                         (name, min(5.0, max(0.001, deadline - clock()))), deadline)
        except Exception as error:
            say('FAIL: 等待服务 %s 失败：%s' % (name, error))
            say('请确认 BodyHub 已启动，例如 rosnode list 中能看到 /BodyHubNode。')
            return 1

    try:
        state = read_state()
        master = read_master()
    except Exception as error:
        say('FAIL: 读取 BodyHub 状态失败：%s' % error)
        return 1
    say('INITIAL state=%s masterID=%s' % (state, master))

    if args.check_only:
        say('CHECK-ONLY: 未发送任何状态请求。')
        return 0

    if master not in (0, args.master_id):
        say('REFUSED: BodyHub 由控制 ID %s 占用；本工具只恢复 ID %s，未发送任何状态请求。'
            % (master, args.master_id))
        return 3

    say('TIP: 如 RobanStudio 仍有运行中的任务，请先在网页点「停止」或结束该脚本；'
        '本脚本会向 BodyHub 请求 stop/reset。')
    say('TIP: 复位时机器人可能回到开机姿态，请确保周围无障碍并有人看护。')

    attempt = 0
    last_error = None
    while clock() < deadline and not rospy.is_shutdown():
        attempt += 1
        try:
            state = read_state()
            master = read_master()
        except ServiceCallTimeout as error:
            last_error = error
            say('TIMEOUT: %s；停止继续请求，BodyHub 的恢复尚未确认。' % error)
            break
        except Exception as error:
            last_error = error
            say('attempt %d: 读取状态失败：%s' % (attempt, error))
            time.sleep(0.4)
            continue
        say('attempt %d: state=%s masterID=%s' % (attempt, state, master))
        if master not in (0, args.master_id):
            say('REFUSED: 控制 ID 已变为 %s；停止恢复，避免干扰其他任务。' % master)
            return 3
        if state == 'preReady' and master == 0:
            say('OK: BodyHub 已处于 preReady，新的 RobanStudio 任务可以重新接管。')
            return 0
        try:
            target_master = master
            if state in ('running', 'pause', 'walking'):
                say('attempt %d: 请求 stop' % attempt)
                jump(target_master, 'stop')
                state = read_state()
                say('attempt %d: stop 后 state=%s' % (attempt, state))
            if state == 'stoping':
                # A normal stop finishes stoping->ready in the same callback;
                # seeing stoping with a free FSM means the transition was cut
                # short. external_control is the only request that moves out
                # of stoping; a following reset then performs the stand.
                say('attempt %d: state 仍为 stoping，尝试 external_control 后 reset' % attempt)
                jump(target_master, 'external_control')
                state = read_state()
                say('attempt %d: external_control 后 state=%s' % (attempt, state))
            if state != 'preReady':
                say('attempt %d: 请求 reset' % attempt)
                jump(target_master, 'reset')
                time.sleep(0.2)
                state = read_state()
                say('attempt %d: reset 后 state=%s masterID=%s' % (attempt, state, read_master()))
            if state == 'preReady' and read_master() == 0:
                say('OK: BodyHub 已恢复到 preReady，新的 RobanStudio 任务可以重新接管。')
                return 0
        except ServiceCallTimeout as error:
            last_error = error
            say('TIMEOUT: %s；服务端可能仍在处理，恢复尚未确认，不再重复发送。' % error)
            break
        except Exception as error:
            last_error = error
            say('attempt %d: BodyHub 暂时拒绝状态请求：%s' % (attempt, error))
        time.sleep(0.5)

    say('FAILED: %.1f 秒内未能让 BodyHub 恢复到 preReady（最后错误：%s）。' % (args.timeout, last_error))
    say('“FSM service busy! Request_state:stop” 中的 stop 是被拒绝的请求，不是机器人实际状态。'
        '持续 busy 可能是锁未释放或状态转换卡住；服务不返回也不能认定已停止。')
    say('若确认持续卡住，需要重启 BodyHub/原自启动脚本：')
    say('  1. 先扶稳/固定机器人，确认不会因重启而摔倒。')
    say('  2. 在机器人终端检查是否有残留任务：pgrep -af "robanstudio/jobs"；'
        '必要时结束该任务进程，再执行本脚本。')
    say('  3. 在启动 BodyHub 的终端结束并重新运行原启动命令；不要同时启动两个同名节点。')
    say('  4. 若本机确实使用 ~/start.sh，按本机原来的停机方式结束后，再执行 cd ~/ && ./start.sh。')
    say('  5. 用 rosnode list 检查 BodyHub 已启动，再运行本工具 --check-only，确认 state=preReady masterID=0。')
    say('  6. 本地源码若存在 jointControlCallback 异常返回漏解锁，可用 bodyhub_fsm_patch.py 检查并修补；需重新编译和重启才生效。')
    return 2


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
