#!/usr/bin/env python
# -*- coding: utf-8 -*-
# RobanStudio · 经典 Roban / ROS 1 BodyHub
# 工程：真实课程点头示例

import rospy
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


def action_1():
    # 点头
    play_tracks({
        1: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        2: [
            [[1000 , -1.8] , [0 , 0] , [300 , 0]] ,
            [[2000 , -1.8] , [-300 , 0] , [0 , 0]] ,
        ] ,
        3: [
            [[1000 , 19.3] , [0 , 0] , [300 , 0]] ,
            [[2000 , 19.3] , [-300 , 0] , [0 , 0]] ,
        ] ,
        4: [
            [[1000 , -34.5] , [0 , 0] , [300 , 0]] ,
            [[2000 , -34.5] , [-300 , 0] , [0 , 0]] ,
        ] ,
        5: [
            [[1000 , -15.2] , [0 , 0] , [300 , 0]] ,
            [[2000 , -15.2] , [-300 , 0] , [0 , 0]] ,
        ] ,
        6: [
            [[1000 , -1.8] , [0 , 0] , [300 , 0]] ,
            [[2000 , -1.8] , [-300 , 0] , [0 , 0]] ,
        ] ,
        7: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        8: [
            [[1000 , 1.8] , [0 , 0] , [300 , 0]] ,
            [[2000 , 1.8] , [-300 , 0] , [0 , 0]] ,
        ] ,
        9: [
            [[1000 , -19.3] , [0 , 0] , [300 , 0]] ,
            [[2000 , -19.3] , [-300 , 0] , [0 , 0]] ,
        ] ,
        10: [
            [[1000 , 34.5] , [0 , 0] , [300 , 0]] ,
            [[2000 , 34.5] , [-300 , 0] , [0 , 0]] ,
        ] ,
        11: [
            [[1000 , 15.2] , [0 , 0] , [300 , 0]] ,
            [[2000 , 15.2] , [-300 , 0] , [0 , 0]] ,
        ] ,
        12: [
            [[1000 , 1.8] , [0 , 0] , [300 , 0]] ,
            [[2000 , 1.8] , [-300 , 0] , [0 , 0]] ,
        ] ,
        13: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        14: [
            [[1000 , -70] , [0 , 0] , [300 , 0]] ,
            [[2000 , -70] , [-300 , 0] , [0 , 0]] ,
        ] ,
        15: [
            [[1000 , -15] , [0 , 0] , [300 , 0]] ,
            [[2000 , -15] , [-300 , 0] , [0 , 0]] ,
        ] ,
        16: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        17: [
            [[1000 , 70] , [0 , 0] , [300 , 0]] ,
            [[2000 , 70] , [-300 , 0] , [0 , 0]] ,
        ] ,
        18: [
            [[1000 , 15] , [0 , 0] , [300 , 0]] ,
            [[2000 , 15] , [-300 , 0] , [0 , 0]] ,
        ] ,
        19: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        20: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        21: [
            [[1000 , 0] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
        22: [
            [[1000 , 20] , [0 , 0] , [300 , 0]] ,
            [[2000 , 0] , [-300 , 0] , [0 , 0]] ,
        ] ,
    })


def main():
    rospy.init_node('roban_studio' , anonymous = True)
    if SetBodyhubTo_setStatus(2) is not True:
        raise RuntimeError('BodyHub is not ready for control ID 2')
    try:
        action_1()  # 点头
    finally:
        ResetBodyhub()


if __name__ == '__main__':
    main()
