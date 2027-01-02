#!/usr/bin/env python
# -*- coding: utf-8 -*-
# RobanStudio · 经典 Roban / ROS 1 BodyHub
# 工程：举手与自定义模块示例

import rospy
import sys
import math
from motion.bezierPlan import BezierPlan , toKeyFrames
from motion.motionControl import (GetJointAngle , ResetBodyhub , SendJointCommand ,
                                  SetBodyhubTo_setStatus , WaitTrajectoryExecute)


JOINT_LIMITS = [
    (-160 , 160) , (-75 , 30) , (-75 , 70) , (-100 , 0) , (-43 , 62) , (-28 , 28) ,
    (-160 , 160) , (-30 , 75) , (-70 , 75) , (0 , 100) , (-62 , 43) , (-28 , 28) ,
    (-160 , 90) , (-85 , 28) , (-90 , 0) , (-90 , 160) , (-28 , 85) , (0 , 90) ,
    (-35 , 0) , (0 , 35) , (-85 , 85) , (-20 , 30) ,
]


def joint_samples(servo , frames):
    low , high = JOINT_LIMITS[servo - 1]
    plan = BezierPlan(10.0 , toKeyFrames(frames) , minData = low , maxData = high)
    while plan.planing():
        # 下一段从本段限速后的末点继续规划。
        for point in plan.getTrajectory(plan.getTrajLen() - 1):
            yield point.y
    for point in plan.getTrajectory(plan.getTrajLen()):
        yield point.y


def play_tracks(tracks):
    if rospy.is_shutdown():
        raise rospy.ROSInterruptException('ROS shutdown')
    prepared = dict(tracks)
    late = [servo for servo in tracks if tracks[servo][0][0][0] > 0]
    if late:
        angles = GetJointAngle(list(range(1 , 23)))
        if angles is None or len(angles) != 22:
            raise RuntimeError('Expected the 22-joint BodyHub state')
        for servo in late:
            angle = float(angles[servo - 1])
            if math.isnan(angle) or math.isinf(angle):
                raise ValueError('Invalid BodyHub angle for joint %d' % servo)
            origin = [[0 , angle] , [0 , 0] , [0 , 0]]
            prepared[servo] = [origin] + tracks[servo]
    ids = sorted(prepared)
    samples = [joint_samples(servo , prepared[servo]) for servo in ids]
    positions = [None] * len(ids)
    # 每个刻度同步下发一次；短轨迹停在最后一个实际规划角。
    while True:
        if rospy.is_shutdown():
            raise rospy.ROSInterruptException('ROS shutdown')
        tick = [next(stream , None) for stream in samples]
        if all(angle is None for angle in tick):
            break
        for index , angle in enumerate(tick):
            if angle is not None:
                positions[index] = angle
        SendJointCommand(2 , ids , list(positions))
        WaitTrajectoryExecute()
    WaitTrajectoryExecute(True)


def _bodyhub_busy(error):
    name = type(error).__name__
    text = str(error).lower()
    return name in ('ServiceException' , 'ROSException') or 'service' in text or 'fsm' in text or 'busy' in text


def bodyhub_status():
    try:
        from motion.motionControl import GetBodyhubStatus
        status = GetBodyhubStatus()
        return 'unknown' if status is None else str(status.data)
    except Exception:
        return 'unknown'


def _bodyhub_timeout(default):
    try:
        import os
        value = float(os.environ.get('ROBAN_STUDIO_BODYHUB_TIMEOUT' , ''))
        if value > 0:
            return value
    except Exception:
        pass
    return default


def bodyhub_to_ready(timeout=None, cancelled=None):
    import time
    timeout = _bodyhub_timeout(20.0 if timeout is None else timeout)
    deadline = time.time() + float(timeout)
    last = None
    while not rospy.is_shutdown():
        if cancelled is not None and cancelled():
            return False
        try:
            if SetBodyhubTo_setStatus(2) is True:
                return True
        except Exception as error:
            if not _bodyhub_busy(error):
                raise
            last = error
        if time.time() >= deadline:
            break
        time.sleep(0.4)
    if last is not None:
        print('BodyHub was still busy while taking control: %s' % last)
    print('BodyHub state before giving up: %s' % bodyhub_status())
    return False


def bodyhub_ready(timeout=None, cancelled=None):
    if bodyhub_to_ready(timeout, cancelled) is True:
        return True
    if cancelled is not None and cancelled():
        return False
    if rospy.is_shutdown():
        raise rospy.ROSInterruptException('ROS shutdown')
    raise RuntimeError('BodyHub is not ready for control ID 2 (state=%s). Wait a few seconds and retry; if another node owns BodyHub or FSM service busy persists, run bodyhub_recover.py or restart BodyHub on the robot.' % bodyhub_status())


def bodyhub_to_reset(timeout=None):
    import time
    timeout = _bodyhub_timeout(10.0 if timeout is None else timeout)
    deadline = time.time() + float(timeout)
    last = None
    while not rospy.is_shutdown():
        try:
            result = ResetBodyhub()
        except Exception as error:
            if not _bodyhub_busy(error):
                raise
            last = error
        else:
            if result is True:
                return True
            last = result
        if time.time() >= deadline:
            break
        time.sleep(0.4)
    print('BodyHub reset was not confirmed (result=%r, state=%s). Wait and retry; if FSM service busy persists, restart BodyHub on the robot.' % (last , bodyhub_status()))
    return False


def enter_walking(body, timeout=None):
    import time
    timeout = _bodyhub_timeout(20.0 if timeout is None else timeout)
    deadline = time.time() + float(timeout)
    last = None
    while not rospy.is_shutdown():
        try:
            result = body.walk()
        except Exception as error:
            if not _bodyhub_busy(error):
                raise
            last = error
        else:
            if result is True:
                return True
            last = result
        if time.time() >= deadline:
            break
        time.sleep(0.4)
    print('BodyHub could not enter walking mode (result=%r, state=%s)' % (last , bodyhub_status()))
    return False


def wait_walking_done_for(body, timeout):
    import threading
    timeout = _bodyhub_timeout(timeout)
    done = [False]
    failure = [None]
    def wait():
        try:
            body.wait_walking_done()
            done[0] = True
        except BaseException as error:
            failure[0] = error
    thread = threading.Thread(target=wait)
    thread.daemon = True
    thread.start()
    thread.join(float(timeout))
    if thread.is_alive():
        return False
    if failure[0] is not None:
        raise failure[0]
    return True


def move_to(targets , duration_ms):
    tracks = {servo: [[[duration_ms , angle] , [0 , 0] , [0 , 0]]]
              for servo , angle in targets.items()}
    play_tracks(tracks)


def action_1():
    # 举手
    play_tracks({
        1: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        2: [
            [[2290 , -1.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , -1.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -1.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        3: [
            [[2290 , 16.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , 16.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 16.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        4: [
            [[2290 , -34.1] , [0 , 0] , [870 , 0]] ,
            [[5190 , -34.1] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -34.1] , [-513 , 0] , [0 , 0]] ,
        ] ,
        5: [
            [[2290 , -17.6] , [0 , 0] , [870 , 0]] ,
            [[5190 , -17.6] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -17.6] , [-513 , 0] , [0 , 0]] ,
        ] ,
        6: [
            [[2290 , -1.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , -1.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -1.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        7: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        8: [
            [[2290 , 1.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , 1.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 1.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        9: [
            [[2290 , -16.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , -16.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -16.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        10: [
            [[2290 , 34.1] , [0 , 0] , [870 , 0]] ,
            [[5190 , 34.1] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 34.1] , [-513 , 0] , [0 , 0]] ,
        ] ,
        11: [
            [[2290 , 17.6] , [0 , 0] , [870 , 0]] ,
            [[5190 , 17.6] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 17.6] , [-513 , 0] , [0 , 0]] ,
        ] ,
        12: [
            [[2290 , 1.5] , [0 , 0] , [870 , 0]] ,
            [[5190 , 1.5] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 1.5] , [-513 , 0] , [0 , 0]] ,
        ] ,
        13: [
            [[2290 , -150] , [0 , 0] , [870 , 0]] ,
            [[5190 , 59.2] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        14: [
            [[2290 , -70] , [0 , 0] , [870 , 0]] ,
            [[5190 , -70] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -70] , [-513 , 0] , [0 , 0]] ,
        ] ,
        15: [
            [[2290 , -15] , [0 , 0] , [870 , 0]] ,
            [[5190 , -15] , [-870 , 0] , [513 , 0]] ,
            [[6900 , -15] , [-513 , 0] , [0 , 0]] ,
        ] ,
        16: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        17: [
            [[2290 , 70] , [0 , 0] , [870 , 0]] ,
            [[5190 , 70] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 70] , [-513 , 0] , [0 , 0]] ,
        ] ,
        18: [
            [[2290 , 15] , [0 , 0] , [870 , 0]] ,
            [[5190 , 15] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 15] , [-513 , 0] , [0 , 0]] ,
        ] ,
        19: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        20: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        21: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
        22: [
            [[2290 , 0] , [0 , 0] , [870 , 0]] ,
            [[5190 , 0] , [-870 , 0] , [513 , 0]] ,
            [[6900 , 0] , [-513 , 0] , [0 , 0]] ,
        ] ,
    })


import ast
import __future__

_ROBOT_FLAGS = __future__.division.compiler_flag | __future__.unicode_literals.compiler_flag
_ROBOT_ARITY = {'wait_ms': 1 , 'move_joint': 3 , 'pose': 2 , 'play_action': 1 ,
                'wait_for_ball': 1 , 'ball_visible': 1}

# Public numerical/vision operations; loaded only on the robot when a module uses them.
_ROBOT_LIBRARIES = {
    'cv2': frozenset((
        'cvtColor inRange bitwise_and bitwise_or bitwise_not bitwise_xor add absdiff resize flip '
        'GaussianBlur medianBlur blur threshold adaptiveThreshold Canny Sobel Laplacian '
        'morphologyEx getStructuringElement erode dilate findContours contourArea arcLength '
        'boundingRect minEnclosingCircle minAreaRect approxPolyDP convexHull moments '
        'countNonZero mean minMaxLoc circle rectangle line drawContours HoughCircles HoughLinesP '
        'matchTemplate split merge COLOR_BGR2HSV COLOR_BGR2GRAY COLOR_BGR2RGB COLOR_RGB2BGR '
        'COLOR_RGB2HSV COLOR_GRAY2BGR COLOR_BGR2LAB RETR_EXTERNAL RETR_LIST RETR_TREE RETR_CCOMP '
        'CHAIN_APPROX_SIMPLE CHAIN_APPROX_NONE MORPH_OPEN MORPH_CLOSE MORPH_ELLIPSE MORPH_RECT '
        'MORPH_CROSS THRESH_BINARY THRESH_BINARY_INV THRESH_OTSU ADAPTIVE_THRESH_GAUSSIAN_C '
        'ADAPTIVE_THRESH_MEAN_C HOUGH_GRADIENT TM_CCOEFF_NORMED INTER_AREA INTER_LINEAR'
    ).split()) ,
    'numpy': frozenset((
        'array asarray zeros ones full zeros_like ones_like clip mean median sum min max std '
        'argmax argmin count_nonzero where nonzero any all abs sqrt hypot sin cos arctan2 '
        'logical_and logical_or logical_not bitwise_or bitwise_and concatenate stack '
        'uint8 uint16 int16 int32 int64 float32 float64 pi'
    ).split()) ,
    'math': frozenset('pi e sqrt hypot sin cos tan asin acos atan atan2 radians degrees floor ceil fabs log exp'.split()) ,
    'rospy': frozenset(('wait_for_message' , 'is_shutdown' , 'get_param' , 'sleep' , 'ROSException')) ,
    'cv_bridge': frozenset(('CvBridge' , 'CvBridgeError')) ,
    'sensor_msgs.msg': frozenset(('Image' , 'Range')) ,
    'std_msgs.msg': frozenset(('Bool' , 'Int32' , 'Float32' , 'Float64'))
}
_ROBOT_DATA_ATTRS = frozenset('shape size ndim dtype width height encoding data range min_range max_range'.split())
_ROBOT_DATA_METHODS = frozenset((
    'imgmsg_to_cv2 reshape astype copy flatten ravel sum mean min max any all '
    'argmin argmax append extend get items keys values'
).split())
_ROBOT_FUNCTIONS = {'abs': abs , 'min': min , 'max': max , 'round': round , 'sum': sum , 'any': any ,
                    'all': all , 'sorted': sorted , 'int': int , 'float': float , 'len': len , 'bool': bool ,
                    'enumerate': enumerate , 'zip': zip , 'list': list , 'tuple': tuple , 'dict': dict}
_ROBOT_SYNTAX = frozenset((
    'Assign AugAssign Expr If While For Break Continue Return Pass Call Attribute Name keyword '
    'Load Store Constant Num Str NameConstant List Tuple Dict Subscript Index Slice ExtSlice '
    'BinOp Add Sub Mult Div FloorDiv Mod Pow BitOr BitAnd BitXor UnaryOp UAdd USub Not Invert '
    'BoolOp And Or Compare Eq NotEq Lt LtE Gt GtE In NotIn Is IsNot IfExp '
    'ListComp DictComp GeneratorExp comprehension Try TryExcept ExceptHandler Raise'
).split())

try:
    _robot_text = (basestring ,)
    _robot_integer = (int , long)
except NameError:
    _robot_text = (str ,)
    _robot_integer = (int ,)


def _robot_range(*values):
    if not 1 <= len(values) <= 3 or any(type(v) not in _robot_integer or abs(v) > 100000 for v in values):
        raise ValueError('range needs one to three integers between -100000 and 100000')
    return range(*values)


def _robot_error(node , message):
    raise ValueError(u'第 %s 行：%s' % (getattr(node , 'lineno' , 1) , message))


def _robot_literal(node):
    try:
        return ast.literal_eval(node)
    except (ValueError , TypeError , SyntaxError):
        _robot_error(node , u'模块常量和参数默认值须为字面值；计算请写入函数')


def _robot_constant(node):
    if hasattr(node , 'value'):
        return node.value
    return getattr(node , 's' , getattr(node , 'n' , None))


def _robot_signature(fn , reserved):
    args = fn.args
    names = [getattr(a , 'arg' , getattr(a , 'id' , None)) for a in args.args]
    if (fn.decorator_list or args.vararg or args.kwarg or getattr(args , 'kwonlyargs' , [])
            or getattr(args , 'posonlyargs' , []) or getattr(fn , 'returns' , None)
            or getattr(fn , 'type_params' , []) or any(getattr(a , 'annotation' , None) for a in args.args)
            or any(not name for name in names)):
        _robot_error(fn , u'请使用兼容 ROS Python 2.7 的普通函数定义')
    if fn.name == 'run' and (names[:1] != ['robot'] or len(args.defaults) != len(names) - 1):
        _robot_error(fn , u'入口须为 def run(robot)，其余输入须有默认值')
    for name in names:
        if name.startswith('__') or name in reserved and name != 'robot':
            _robot_error(fn , u'函数参数与接口或函数名冲突')
    for value in args.defaults:
        _robot_literal(value)
    return names


def _robot_imports(node):
    result = []
    for alias in node.names:
        member = None
        if isinstance(node , ast.Import):
            library = alias.name
            local = alias.asname or library
        else:
            library , member = node.module , alias.name
            local = alias.asname or member
        if (getattr(node , 'level' , 0) or library not in _ROBOT_LIBRARIES
                or member is not None and member not in _ROBOT_LIBRARIES[library] or '.' in local):
            _robot_error(node , u'不支持这个导入；可引入 ROS 图像、cv_bridge、cv2、numpy 和 math 的公开接口')
        result.append((local , (library , member)))
    return result


def _robot_inputs(fn , names):
    inputs = []
    for name , node in zip(names[1:] , fn.args.defaults):
        value = _robot_literal(node)
        if not all(c in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_' for c in name):
            _robot_error(fn , u'为兼容 ROS，请用英文、数字和下划线命名模块输入')
        if isinstance(value , _robot_text):
            if len(value) > 256:
                _robot_error(node , u'模块文本输入不能超过 256 字')
        elif not isinstance(value , _robot_integer + (float , bool)) or not abs(value) <= 9007199254740991:
            _robot_error(node , u'模块输入默认值只能是数字、字符串或布尔值')
        inputs.append({'name': name , 'default': value})
    return inputs


def _robot_check_time(method , node):
    # Expressions are checked against the actual value by ModuleRobot.
    try:
        value = ast.literal_eval(node)
    except (ValueError , TypeError , SyntaxError):
        return
    if type(value) not in _robot_integer or not 0 <= value <= 9007199254740991:
        _robot_error(node , u'时长必须是非负整数毫秒')
    if method != 'wait_ms' and (not value or value % 10):
        _robot_error(node , u'运动时长必须是 10 毫秒的正整数倍')


def _robot_inspect_body(fn , parameters , imports , functions , reserved , actions , uses):
    nodes = [n for stmt in fn.body for n in ast.walk(stmt)]
    called = {id(n.func) for n in nodes if isinstance(n , ast.Call)}
    builtins = set(_ROBOT_FUNCTIONS) | {'range'}
    known = (reserved - {'robot'}) | set(parameters) | {'True' , 'False' , 'None'}
    known.update(n.id for n in nodes if isinstance(n , ast.Name) and isinstance(n.ctx , ast.Store))
    known.update(n.name for n in nodes if isinstance(n , ast.ExceptHandler) and isinstance(n.name , _robot_text))
    for node in nodes:
        kind = type(node).__name__
        if kind not in _ROBOT_SYNTAX:
            _robot_error(node , u'不支持的 Python 语法：' + kind)
        if kind == 'Name':
            if node.id.startswith('__') or isinstance(node.ctx , ast.Store) and node.id in reserved:
                _robot_error(node , u'请使用未被占用的普通局部变量名称')
            if isinstance(node.ctx , ast.Load) and node.id not in known:
                _robot_error(node , u'未定义的名称：' + node.id)
        elif kind == 'Attribute':
            owner = node.value.id if isinstance(node.value , ast.Name) else None
            module , member = imports.get(owner , (None , None))
            if not isinstance(node.ctx , ast.Load):
                _robot_error(node , u'请在局部变量中保存数据')
            if owner == 'robot':
                if node.attr not in _ROBOT_ARITY or id(node) not in called:
                    _robot_error(node , u'未提供这个机器人方法，请直接调用 robot 的公开方法')
            elif module and member is None:
                if node.attr not in _ROBOT_LIBRARIES[module]:
                    _robot_error(node , u'未提供这个库接口：' + module + '.' + node.attr)
            elif not (node.attr in _ROBOT_DATA_ATTRS or node.attr in _ROBOT_DATA_METHODS and id(node) in called):
                _robot_error(node , u'未提供这个对象属性或方法：' + node.attr)
        elif kind in ('Try' , 'TryExcept'):
            if getattr(node , 'finalbody' , []):
                _robot_error(node , u'请用显式异常处理相机读取或转换失败')
        elif kind == 'ExceptHandler':
            exceptions = node.type.elts if isinstance(node.type , ast.Tuple) else [node.type]
            for entry in exceptions:
                if isinstance(entry , ast.Attribute) and isinstance(entry.value , ast.Name):
                    library , member = imports.get(entry.value.id , (None , None))
                    key = (library , entry.attr) if member is None else None
                elif isinstance(entry , ast.Name):
                    key = imports.get(entry.id)
                else:
                    key = None
                if key not in (('rospy' , 'ROSException') , ('cv_bridge' , 'CvBridgeError')):
                    _robot_error(node , u'请显式捕获 rospy.ROSException 或 cv_bridge.CvBridgeError')
            if isinstance(node.name , _robot_text) and (node.name.startswith('__') or node.name in reserved):
                _robot_error(node , u'异常变量的名称与接口冲突')
        elif kind == 'Raise':
            if any(getattr(node , field , None) is not None for field in node._fields):
                _robot_error(node , u'仅支持在异常处理中使用 raise 重新抛出异常')
        elif kind == 'Dict' and any(key is None for key in node.keys):
            _robot_error(node , u'不支持字典展开')
        elif kind == 'Call':
            if (getattr(node , 'starargs' , None) or getattr(node , 'kwargs' , None)
                    or any(not k.arg or k.arg.startswith('_') for k in node.keywords)):
                _robot_error(node , u'请显式填写参数')
            if isinstance(node.func , ast.Name):
                name = node.func.id
                if not (name in builtins or name in functions or name in imports and imports[name][1]):
                    _robot_error(node , u'未定义或不支持的函数：' + name)
            elif isinstance(node.func , ast.Attribute):
                if isinstance(node.func.value , ast.Name) and node.func.value.id == 'robot':
                    method = node.func.attr
                    if method not in _ROBOT_ARITY or node.keywords or len(node.args) != _ROBOT_ARITY[method]:
                        _robot_error(node , u'未知机器人方法或位置参数数量错误：' + method)
                    uses.add(method)
                    if method in ('wait_ms' , 'move_joint' , 'pose'):
                        _robot_check_time(method , node.args[-1])
                    if method == 'play_action':
                        arg = node.args[0]
                        value = _robot_constant(arg)
                        if not isinstance(value , _robot_text) or not value.strip():
                            _robot_error(node , u'play_action 需要动作目录中的字符串 ID')
                        actions.add(value)
            else:
                _robot_error(node , u'请直接调用函数或公开接口')
        elif kind in ('Constant' , 'Num' , 'Str' , 'NameConstant'):
            val = _robot_constant(node)
            if val is not None and not isinstance(val , _robot_text + _robot_integer + (float , bool)):
                _robot_error(node , u'不支持的常量')


def _robot_condition(fn):
    # Reject definite non-boolean exits here. Computed results are checked per sample.
    returns = [n.value for n in ast.walk(fn) if isinstance(n , ast.Return)]
    for value in returns:
        if value is None:
            return False
        try:
            if type(ast.literal_eval(value)) is not bool:
                return False
        except (ValueError , TypeError , SyntaxError):
            pass
    return bool(returns)


def _robot_tree(source):
    if not isinstance(source , _robot_text) or not 0 < len(source) <= 16000:
        raise ValueError(u'Python 模块源码长度须为 1 至 16000 字')
    tree = compile(source , '<Roban module>' , 'exec' , ast.PyCF_ONLY_AST | _ROBOT_FLAGS , True)
    imports , functions = {} , set()
    reserved = set(_ROBOT_FUNCTIONS) | {'robot' , 'range'}
    for stmt in tree.body:
        if isinstance(stmt , (ast.Import , ast.ImportFrom)):
            bindings = _robot_imports(stmt)
            names = [name for name , value in bindings]
            imports.update(bindings)
        elif isinstance(stmt , ast.FunctionDef):
            names = [stmt.name]
            functions.add(stmt.name)
        elif isinstance(stmt , ast.Assign) and len(stmt.targets) == 1 and isinstance(stmt.targets[0] , ast.Name):
            names = [stmt.targets[0].id]
            _robot_literal(stmt.value)
        elif isinstance(stmt , ast.Expr) and isinstance(_robot_constant(stmt.value) , _robot_text):
            names = []
        else:
            _robot_error(stmt , u'模块顶层可写导入、常量和函数；请将执行语句缩进函数体内')
        for name in names:
            if name.startswith('__') or name in reserved:
                _robot_error(stmt , u'重复或保留的名称：' + name)
            reserved.add(name)
    actions , uses = set() , set()
    candidates = {}
    for stmt in tree.body:
        if isinstance(stmt , ast.FunctionDef):
            parameters = _robot_signature(stmt , reserved)
            if (parameters[:1] == ['robot'] and len(stmt.args.defaults) == len(parameters) - 1
                    and not stmt.name.startswith('_')):
                candidates[stmt.name] = (stmt , parameters)
            _robot_inspect_body(stmt , parameters , imports , functions , reserved , actions , uses)
    if 'run' in candidates:
        entrypoint = 'run'
    elif len(candidates) == 1:
        entrypoint = next(iter(candidates))
    elif candidates:
        raise ValueError(u'找到多个接受 robot 的入口：%s。请将辅助函数改为以下划线开头，或用 def run(robot): 指定入口' % u'、'.join(candidates))
    else:
        raise ValueError(u'请定义一个公开入口，例如 def wave_hand(robot, count=2):，robot 后的输入须有默认值')
    compile(tree , '<Roban module>' , 'exec' , _ROBOT_FLAGS , True)
    fn , parameters = candidates[entrypoint]
    metadata = {'entrypoint': entrypoint , 'actionIds': sorted(actions) , 'uses': sorted(uses)}
    if len(parameters) > 1:
        metadata['inputs'] = _robot_inputs(fn , parameters)
    if not uses and _robot_condition(fn):
        metadata['returnsValue'] = True
    return tree , imports , metadata


def inspect_robot_source(source):
    return _robot_tree(source)[2]


def check_robot_dependencies(metadata , action_ids , uses):
    if metadata['actionIds'] != sorted(action_ids) or metadata['uses'] != sorted(uses):
        raise ValueError('Python module dependencies do not match its source')


def _robot_cv_bridge(native_bridge):
    class ImageBridge(object):
        def __init__(self):
            self._bridge = native_bridge()

        def imgmsg_to_cv2(self , img_msg , desired_encoding = 'passthrough'):
            # Kinetic's Boost.Python codecs require a native Python 2 str.
            # Keep Unicode in module code and normalize only at this boundary.
            if isinstance(desired_encoding , _robot_text):
                desired_encoding = str(desired_encoding)
            return self._bridge.imgmsg_to_cv2(img_msg , desired_encoding)
    return ImageBridge


def run_robot_module(source , robot , action_ids , uses , arguments = None):
    tree , imports , metadata = _robot_tree(source)
    check_robot_dependencies(metadata , action_ids , uses)
    import importlib
    import time
    import sys
    import rospy

    def checkpoint():
        if rospy.is_shutdown():
            raise rospy.ROSInterruptException('ROS shutdown')
        time.sleep(0.001)

    def check_interrupt():
        # In ROS 1, ROSInterruptException inherits both ROSException and KeyboardInterrupt.
        # A user timeout handler must not swallow a stop or continue into another motion.
        error = sys.exc_info()[1]
        if isinstance(error , KeyboardInterrupt) or rospy.is_shutdown():
            raise error

    # Imports are resolved from the inspected table, not by an import hook exposed to user code.
    tree.body = [n for n in tree.body if not isinstance(n , (ast.Import , ast.ImportFrom))]
    for stmt in ast.walk(tree):
        if isinstance(stmt , (ast.While , ast.For)):
            stmt.body.insert(0 , ast.copy_location(ast.parse('__roban_tick()').body[0] , stmt))
        elif isinstance(stmt , ast.ExceptHandler):
            stmt.body.insert(0 , ast.copy_location(ast.parse('__roban_interrupt()').body[0] , stmt))
    scope = {'__builtins__': {} , '__roban_tick': checkpoint , '__roban_interrupt': check_interrupt ,
             'range': _robot_range ,
             'True': True , 'False': False , 'None': None}
    scope.update(_ROBOT_FUNCTIONS)
    # Hand source namespaces containing only the published members, even when aliased.
    class Library(object):
        pass

    messages = set()
    packages = {}
    for module in sorted({library for library , member in imports.values()}):
        native = importlib.import_module(module)
        package = Library()
        for key in _ROBOT_LIBRARIES[module]:
            if hasattr(native , key):
                value = getattr(native , key)
                if module == 'cv_bridge' and key == 'CvBridge':
                    value = _robot_cv_bridge(value)
                setattr(package , key , value)
                if module in ('std_msgs.msg' , 'sensor_msgs.msg'):
                    messages.add(value)
        packages[module] = package

    if 'rospy' in packages:
        def read_message(topic , topic_type , timeout = 5):
            if topic_type not in messages or not isinstance(topic , _robot_text):
                raise ValueError('Expected a ROS topic name and a supported message type')
            if isinstance(timeout , bool) or not isinstance(timeout , _robot_integer + (float ,)) or not 0 < timeout <= 60:
                raise ValueError('ROS message timeout must be between 0 and 60 seconds')
            return rospy.wait_for_message(topic , topic_type , timeout = timeout)

        def private_param(name , default = None):
            if not isinstance(name , _robot_text) or not name.startswith('~') or '/' in name or len(name) < 2:
                raise ValueError('Expected a private parameter such as ~camera_topic')
            return rospy.get_param(name , default)

        packages['rospy'].wait_for_message = read_message
        packages['rospy'].get_param = private_param

    for local , (module , member) in imports.items():
        scope[local] = getattr(packages[module] , member) if member is not None else packages[module]
    eval(compile(ast.fix_missing_locations(tree) , '<Roban module>' , 'exec' , _ROBOT_FLAGS , True) , scope , scope)
    return scope[metadata['entrypoint']](robot , **(arguments or {}))


try:
    ROBOT_INTEGER_TYPES = (int , long)
except NameError:
    ROBOT_INTEGER_TYPES = (int ,)


def robot_duration(ms , motion):
    if isinstance(ms , bool) or not isinstance(ms , ROBOT_INTEGER_TYPES) or not 0 <= ms <= 9007199254740991:
        raise ValueError('Duration must be a non-negative integer in milliseconds')
    if motion and (ms < 10 or ms % 10):
        raise ValueError('Motion duration must be a positive multiple of 10 ms')

class ModuleRobot(object):
    def __init__(self , actions):
        self._actions = actions
        self._camera = None

    def _pose(self , targets , duration_ms):
        robot_duration(duration_ms , True)
        if not isinstance(targets , dict) or not targets:
            raise ValueError('Expected a non-empty map of joints to angles')
        for joint , angle in targets.items():
            if isinstance(joint , bool) or not isinstance(joint , ROBOT_INTEGER_TYPES) or not 1 <= joint <= len(JOINT_LIMITS):
                raise ValueError('Joint must be an integer from 1 to 22')
            low , high = JOINT_LIMITS[joint - 1]
            if isinstance(angle , bool) or not isinstance(angle , ROBOT_INTEGER_TYPES + (float ,)) or not low <= angle <= high:
                raise ValueError('Target is outside the range for joint %d' % joint)
        move_to(targets , duration_ms)

    def move_joint(self , joint , angle , duration_ms):
        self._pose({joint: angle} , duration_ms)


module_1_source = u"def run(robot):\n    robot.move_joint(22, 0, 800)\n"
module_1_actions = []
module_1_uses = [u"move_joint"]
check_robot_dependencies(inspect_robot_source(module_1_source) , module_1_actions , module_1_uses)


def module_1(arguments=None):
    # 头部回正示例
    robot = ModuleRobot({})
    return run_robot_module(module_1_source , robot , module_1_actions , module_1_uses , arguments)


def main():
    rospy.init_node('roban_studio' , anonymous = True)
    if bodyhub_ready() is not True:
        raise RuntimeError('BodyHub is not ready for control ID 2')
    try:
        action_1()  # 举手
        rospy.sleep(1000 / 1000.0)
        module_1()  # 头部回正示例
    finally:
        failed = sys.exc_info()[0] is not None
        try:
            if bodyhub_to_reset() is not True:
                raise RuntimeError('Could not confirm BodyHub reset')
        except BaseException as reset_error:
            if not failed:
                raise
            sys.stderr.write('BodyHub reset failed; original task error preserved: %s\n' % reset_error)


if __name__ == '__main__':
    main()
