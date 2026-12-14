// Robot-side API for a Python module. The compiler emits the capabilities its modules use.
(() => {
    "use strict";
    const methods = ["wait_ms", "move_joint", "pose", "play_action", "wait_for_ball", "ball_visible"];
    function runtime(uses) {
        const lines = [];
        const camera = uses.has("wait_for_ball") || uses.has("ball_visible");
        if (camera) lines.push(`
def ball_in_frame(frame , color):
    import cv2
    ranges = {'red': [(0 , 10) , (170 , 179)] , 'green': [(35 , 85)] , 'blue': [(95 , 135)]}
    if color not in ranges:
        raise ValueError('Ball color must be red, green or blue')
    hsv = cv2.cvtColor(frame , cv2.COLOR_BGR2HSV)
    mask = None
    for low , high in ranges[color]:
        part = cv2.inRange(hsv , (low , 90 , 55) , (high , 255 , 255))
        mask = part if mask is None else cv2.bitwise_or(mask , part)
    contours = cv2.findContours(mask , cv2.RETR_EXTERNAL , cv2.CHAIN_APPROX_SIMPLE)[-2]
    minimum_area = max(50 , frame.shape[0] * frame.shape[1] * 0.0006)
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < minimum_area:
            continue
        perimeter = cv2.arcLength(contour , True)
        _ , radius = cv2.minEnclosingCircle(contour)
        if perimeter > 0 and radius > 0:
            circularity = 4.0 * 3.14159265 * area / (perimeter * perimeter)
            fill = area / (3.14159265 * radius * radius)
            if circularity >= 0.78 and fill >= 0.78:
                return True
    return False


class BallCamera(object):
    def __init__(self):
        import threading
        from cv_bridge import CvBridge
        from sensor_msgs.msg import Image
        self.bridge = CvBridge()
        self.condition = threading.Condition()
        self.message = None
        self.last_stamp = None
        self.topic = rospy.get_param('~camera_topic' , '/camera/color/image_raw')
        self.sub = rospy.Subscriber(self.topic , Image , self.receive , queue_size = 1 , buff_size = 2 ** 24)

    def receive(self , msg):
        with self.condition:
            stamp = getattr(getattr(msg , 'header' , None) , 'stamp' , None)
            if stamp is not None and stamp.to_sec() > 0:
                if stamp == self.last_stamp or rospy.Time.now().to_sec() - stamp.to_sec() > 5.0:
                    return
                self.last_stamp = stamp
            self.message = msg
            self.condition.notify()

    def sees(self , color):
        import time
        clock = getattr(time , 'monotonic' , time.time)
        until = clock() + 5.0
        with self.condition:
            # Only evaluate a frame received after this observation started.
            self.message = None
            while self.message is None:
                if rospy.is_shutdown():
                    raise rospy.ROSInterruptException('ROS shutdown')
                remaining = until - clock()
                if remaining <= 0:
                    raise RuntimeError('No fresh camera frame on %s for 5 seconds' % self.topic)
                self.condition.wait(min(remaining , 0.2))
            msg = self.message
        return ball_in_frame(self.bridge.imgmsg_to_cv2(msg , 'bgr8') , color)`);
        const timed = uses.has("wait_ms") || uses.has("move_joint") || uses.has("pose");
        if (timed) lines.push(`
try:
    ROBOT_INTEGER_TYPES = (int , long)
except NameError:
    ROBOT_INTEGER_TYPES = (int ,)


def robot_duration(ms , motion):
    if isinstance(ms , bool) or not isinstance(ms , ROBOT_INTEGER_TYPES) or not 0 <= ms <= 9007199254740991:
        raise ValueError('Duration must be a non-negative integer in milliseconds')
    if motion and (ms < 10 or ms % 10):
        raise ValueError('Motion duration must be a positive multiple of 10 ms')`);
        lines.push(`
class ModuleRobot(object):
    def __init__(self , actions):
        self._actions = actions
        self._camera = None`);
        if (camera) lines.push(`
    def close(self):
        if self._camera is not None:
            self._camera.sub.unregister()

    def _sees(self , color):
        if color not in ('red' , 'green' , 'blue'):
            raise ValueError('Ball color must be red, green or blue')
        if self._camera is None:
            self._camera = BallCamera()
        return self._camera.sees(color)`);
        if (uses.has("ball_visible")) lines.push(`
    def ball_visible(self , color):
        return self._sees(color)`);
        if (uses.has("wait_for_ball")) lines.push(`
    def wait_for_ball(self , color):
        hits = 0
        while hits < 2:
            hits = hits + 1 if self._sees(color) else 0`);
        if (uses.has("wait_ms")) lines.push(`
    def wait_ms(self , duration_ms):
        robot_duration(duration_ms , False)
        rospy.sleep(duration_ms / 1000.0)`);
        if (uses.has("move_joint") || uses.has("pose")) lines.push(`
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
        move_to(targets , duration_ms)`);
        if (uses.has("move_joint")) lines.push(`
    def move_joint(self , joint , angle , duration_ms):
        self._pose({joint: angle} , duration_ms)`);
        if (uses.has("pose")) lines.push(`
    def pose(self , targets , duration_ms):
        self._pose(targets , duration_ms)`);
        if (uses.has("play_action")) lines.push(`
    def play_action(self , action_id):
        if action_id not in self._actions:
            raise ValueError('Action is not part of this module')
        self._actions[action_id]()`);
        return lines.join("\n");
    }

    window.RobanPythonRobot = {methods: Object.freeze(methods), runtime};
})();
