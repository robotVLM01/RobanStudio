// Source modules adapted from the downloaded ROS course. Only registered
// functions execute inside a Studio program. Standalone scripts stay inspectable.
(() => {
    "use strict";
    const root = "ros_actions_node/scripts/";
    const entries = [], groups = [];
    const functions = new Map(), byDigest = new Map();

    function register(id, name, file, sourceVariable, source) {
        const item = Object.freeze({id, name, entry: id, origin: root + file, sourceVariable, source});
        entries.push(item);
        functions.set(id, item);
    }
    function group(courseId, name, file, category, digest, steps) {
        const item = {courseId, name, source: root + file, category, steps};
        groups.push(item);
        if (digest) byDigest.set(digest, item);
    }
    function wait(duration_ms) { return {type: "wait", params: {duration_ms}}; }
    function call(ref) { return {type: "source_module", params: {ref}}; }
    function original(name, file, entry, source) {
        return {type: "source_module", params: {name, origin: root + file, entry, source}};
    }

    register("detect_and_speak_digits", "识别数字并播报", "数字识别并播报.py", "detect_digits / speak", String.raw`def detect_and_speak_digits():
    import json
    import sys
    import traceback
    import rospy
    from ros_vision_node.srv import HeadCamDigitalDetectSrv
    from ros_AIUI_node.srv import textToSpeak

    MIN_CONFIDENCE = 0.5

    # ONNX模型标签和实际数字的对应关系
    LABEL_TO_DIGIT = {
        0: 4,
        1: 3,
        2: 1,
        3: 2
    }


    try:
        TEXT_TYPE = unicode
    except NameError:
        TEXT_TYPE = str

    def to_utf8(text):
        """解决Python 2输出中文时的ASCII编码错误。"""
        if sys.version_info[0] < 3 and isinstance(text, TEXT_TYPE):
            return text.encode("utf-8")
        return text

    def speak(text):
        """调用AIUI文字转语音服务。"""
        try:
            rospy.wait_for_service(
                "/aiui/text_to_speak",
                timeout=5
            )

            tts_client = rospy.ServiceProxy(
                "/aiui/text_to_speak",
                textToSpeak
            )

            response = tts_client(to_utf8(text))

            if not response.is_success:
                rospy.logerr(
                    to_utf8(u"AIUI语音播报服务返回失败")
                )
                return False

            return True

        except Exception:
            rospy.logerr(
                to_utf8(u"数字识别结果播报失败，完整异常如下：")
            )
            rospy.logerr(traceback.format_exc())
            return False

    def parse_detection_result(detect_result):
        """
        解析数字检测服务的JSON结果。

        map_item中每一项的格式：
        [模型标签, 置信度, 左上x, 左上y, 右下x, 右下y]
        """
        result = json.loads(detect_result)
        map_items = result.get("map_item", [])

        detected_items = []

        for item in map_items:
            if len(item) < 6:
                continue

            model_label = int(item[0])
            confidence = float(item[1])

            if confidence < MIN_CONFIDENCE:
                continue

            if model_label not in LABEL_TO_DIGIT:
                continue

            digit = LABEL_TO_DIGIT[model_label]

            left_x = float(item[2])
            right_x = float(item[4])
            center_x = (left_x + right_x) / 2.0

            detected_items.append({
                "digit": digit,
                "confidence": confidence,
                "center_x": center_x
            })

        return detected_items

    def remove_duplicate_digits(detected_items):
        """
        同一个数字可能产生多个检测框。
        每个数字只保留置信度最高的结果。
        """
        best_results = {}

        for item in detected_items:
            digit = item["digit"]

            if digit not in best_results:
                best_results[digit] = item
                continue

            if item["confidence"] > best_results[digit]["confidence"]:
                best_results[digit] = item

        return list(best_results.values())

    def build_speech_message(detected_items):
        """生成中文播报内容。"""
        if not detected_items:
            return False, u"我没有检测到数字，请把数字放到我的正前方"

        detected_items = remove_duplicate_digits(detected_items)

        # 根据数字在画面中的横坐标，从左向右排序
        detected_items.sort(key=lambda item: item["center_x"])

        digits = [str(item["digit"]) for item in detected_items]

        if len(digits) == 1:
            message = u"我检测到的数字是{}".format(digits[0])
        else:
            message = u"我从左到右检测到的数字是{}".format(
                u"，".join(digits)
            )

        return True, message

    def detect_digits():
        """调用头顶相机数字检测服务。"""
        try:
            rospy.wait_for_service(
                "/ros_vision_node/head_cam_digital_detection",
                timeout=5
            )

            digital_client = rospy.ServiceProxy(
                "/ros_vision_node/head_cam_digital_detection",
                HeadCamDigitalDetectSrv
            )

            response = digital_client()
            detect_result = response.detect_result

            if detect_result == "timeout":
                return False, u"等待头顶相机图像超时"

            detected_items = parse_detection_result(detect_result)

            success, message = build_speech_message(detected_items)

            rospy.loginfo(to_utf8(message))

            for item in detected_items:
                rospy.loginfo(
                    "digit=%d confidence=%.3f center_x=%.1f",
                    item["digit"],
                    item["confidence"],
                    item["center_x"]
                )

            return success, message

        except Exception:
            rospy.logerr(
                to_utf8(u"数字识别失败，完整异常如下：")
            )
            rospy.logerr(traceback.format_exc())

            return False, u"数字识别失败"

    success, message = detect_digits()
    if rospy.is_shutdown():
        return
    speak(message)
    if not success:
        rospy.logwarn("No valid digit detection result")
`);

    register("analyse_and_speak_face", "分析人脸并播报", "人脸识别并播报.py", "analyse_face / speak", String.raw`def analyse_and_speak_face():
    import json
    import sys
    import traceback
    import rospy
    from ros_vision_node.srv import FaceDetectService
    from ros_AIUI_node.srv import textToSpeak

    GENDER_MAP = {
        "Male": u"男性",
        "Female": u"女性"
    }

    EMOTION_MAP = {
        "Sad": u"悲伤",
        "Disgust": u"厌恶",
        "Happy": u"开心",
        "Fear": u"害怕",
        "Surprise": u"惊讶",
        "Neutral": u"平静",
        "Angry": u"生气"
    }


    try:
        TEXT_TYPE = unicode
    except NameError:
        TEXT_TYPE = str

    def to_utf8(text):
        """在Python 2中将Unicode转换为ROS可安全处理的UTF-8字节串。"""
        if sys.version_info[0] < 3 and isinstance(text, TEXT_TYPE):
            return text.encode("utf-8")
        return text

    def speak(text):
        """调用AIUI服务播报文字。"""
        try:
            rospy.wait_for_service("/aiui/text_to_speak", timeout=3)
            tts_client = rospy.ServiceProxy(
                "/aiui/text_to_speak",
                textToSpeak
            )

            response = tts_client(to_utf8(text))
            if not response.is_success:
                rospy.logerr(to_utf8(u"AIUI语音播报服务返回失败"))
                return False
            return True

        except Exception:
            rospy.logerr(to_utf8(u"语音播报失败，完整异常如下："))
            rospy.logerr(traceback.format_exc())
            return False

    def face_area(face):
        """计算人脸框面积，用于选择画面中最大的人脸。"""
        location = face.get("location", {})
        width = location.get("width", 0)
        height = location.get("height", 0)
        return width * height

    def analyse_face():
        """调用视觉服务并生成中文播报内容。"""
        try:
            rospy.wait_for_service(
                "/ros_vision_node/face_detect",
                timeout=5
            )

            face_client = rospy.ServiceProxy(
                "/ros_vision_node/face_detect",
                FaceDetectService
            )

            # 空路径表示使用头顶摄像头
            response = face_client("")

            if response.result == "Error":
                return False, u"人脸检测出现错误"

            faces = json.loads(response.result)

            if not faces:
                return False, u"我没有检测到人脸，请站到我的正前方"

            # 多张人脸时选择面积最大的一张
            target_face = max(faces, key=face_area)

            gender = GENDER_MAP.get(
                target_face.get("gender"),
                u"未知"
            )

            emotion = EMOTION_MAP.get(
                target_face.get("emotion"),
                u"未知"
            )

            age = target_face.get("age", u"未知")
            age = age.replace("-", u"到")

            if len(faces) == 1:
                message = (
                    u"我检测到一张人脸，"
                    u"性别可能是{}，"
                    u"年龄大约是{}岁，"
                    u"当前表情是{}"
                ).format(gender, age, emotion)
            else:
                message = (
                    u"我检测到{}张人脸。"
                    u"其中最大的人脸，"
                    u"性别可能是{}，"
                    u"年龄大约是{}岁，"
                    u"当前表情是{}"
                ).format(len(faces), gender, age, emotion)

            rospy.loginfo(to_utf8(message))
            return True, message

        except Exception:
            rospy.logerr(to_utf8(u"人脸信息分析失败，完整异常如下："))
            rospy.logerr(traceback.format_exc())
            return False, u"人脸信息分析失败"

    analysis_successful, message = analyse_face()
    speech_successful = speak(message)
    return analysis_successful and speech_successful
`);

    // Reuse the AIUI service used by the course's digit announcement. These
    // fixed messages report the visual branch without acquiring BodyHub control.
    for (const [side, label] of [["left", "左"], ["right", "右"]]) {
        const id = "announce_square_" + side;
        register(id, "播报「检测到方块在" + label + "侧」", "数字识别并播报.py", "speak (square side)", `def ${id}():
    import sys
    import rospy
    from ros_AIUI_node.srv import textToSpeak

    message = u"检测到方块在${label}侧"
    if sys.version_info[0] < 3:
        message = message.encode('utf-8')
    rospy.wait_for_service('/aiui/text_to_speak', timeout=5)
    response = rospy.ServiceProxy('/aiui/text_to_speak', textToSpeak)(message)
    if not response.is_success:
        raise RuntimeError('AIUI square-side announcement failed')
`);
    }

    register("speak_look_happy", "播报「你看起来很开心」", "tts_lookHappy.py", "text_to_speech", String.raw`def speak_look_happy():
    import subprocess
    import rospy
    from ros_speech_node.srv import TextService

    def text_to_speech(language, gender, text):
        """
        Transfer text to speech

        Args:
          language: target language, CN / EN
          gender: target gender, male / female
          text: target text

        No return, play the audio file instead
        """

        rospy.wait_for_service('/ros_speech_node/text_to_speech_service', timeout=2)
        text_client = rospy.ServiceProxy('/ros_speech_node/text_to_speech_service', TextService)
        result = text_client(language, gender, text)

        if result.errorMsg != "":
            raise Exception(result.errorMsg)
        else:
            subprocess.check_output(['play', result.filepath])

    text_to_speech("CN", "male", "你看起来很开心")
`);

    register("speak_no_apple", "播报「机器人不需要吃苹果」", "tts_notEatApple.py", "text_to_speech", String.raw`def speak_no_apple():
    import subprocess
    import rospy
    from ros_speech_node.srv import TextService

    def text_to_speech(language, gender, text):
        """
        Transfer text to speech

        Args:
          language: target language, CN / EN
          gender: target gender, male / female
          text: target text

        No return, play the audio file instead
        """

        rospy.wait_for_service('/ros_speech_node/text_to_speech_service', timeout=2)
        text_client = rospy.ServiceProxy('/ros_speech_node/text_to_speech_service', TextService)
        result = text_client(language, gender, text)

        if result.errorMsg != "":
            raise Exception(result.errorMsg)
        else:
            subprocess.check_output(['play', result.filepath])

    text_to_speech("CN", "male", "机器人不需要吃苹果")
`);

    register("speak_oh_yeah", "播报「oh yeah!」", "tts_ohYeah.py", "text_to_speech", String.raw`def speak_oh_yeah():
    import subprocess
    import rospy
    from ros_speech_node.srv import TextService

    def text_to_speech(language, gender, text):
        """
        Transfer text to speech

        Args:
          language: target language, CN / EN
          gender: target gender, male / female
          text: target text

        No return, play the audio file instead
        """

        rospy.wait_for_service('/ros_speech_node/text_to_speech_service', timeout=2)
        text_client = rospy.ServiceProxy('/ros_speech_node/text_to_speech_service', TextService)
        result = text_client(language, gender, text)

        if result.errorMsg != "":
            raise Exception(result.errorMsg)
        else:
            subprocess.check_output(['play', result.filepath])

    text_to_speech("EN", "male", "oh yeah!")
`);

    register("announce_battery_level", "读取并播报电量", "当前电量.py", "DetectBatteryLevel", String.raw`def announce_battery_level():
    import sys
    import time
    import rospy
    import rospkg
    import os

    keyboard_root = rospkg.RosPack().get_path("keyboards")
    driver_path = os.path.join(keyboard_root, "scripts")
    added = driver_path not in sys.path
    if added:
        sys.path.append(driver_path)
    try:
        from play_tts_file import Player
    finally:
        if added:
            sys.path.remove(driver_path)
    from sensor_msgs.msg import BatteryState

    LOW_POWER = 0
    FULL_POWER = 100
    PRE_BATTERY_LEVEL_PRECENT = 5
    MAINBOARD_ID = 200
    REGISTER_PRESENT_VOLTAGE_ADRESS = 50
    VOICE_FOLDER_PATH = os.path.join(keyboard_root, "voice", "")
    BATTERYLEVELPRECENT = {0:10.992, 5:11.0491, 10:11.0776, 15:11.1036, 20:11.1197, 25:11.1408, 30:11.1681, 35:11.214, 40:11.2549, 45:11.3219, 50:11.3777, 55:11.4645, 60:11.5352, 65:11.6307, 70:11.7001, 75:11.7858, 80:11.9208, 85:12.0256, 90:12.1341, 95:12.2543, 100:12.4603}

    class DetectBatteryLevel(Player):

        def __init__(self):
            Player.__init__(self)
            self.battery_level_precent_table = list(BATTERYLEVELPRECENT.values())
            self.battery_level_precent_table.sort()
            self.ADC_detect_data = 0
            self._subscription = None
            self.ADC_detect()

        def ADC_detect(self):
            try:
                self._subscription = rospy.Subscriber('/MediumSize/SensorHub/BatteryState', BatteryState, self.ADC_data_callback, queue_size=1)
            except:
                print("get '/MediumSize/SensorHub/BatteryState' timed out!")

        def ADC_data_callback(self, msg):
            self.ADC_detect_data = msg.voltage

        def baseboard_voltage_transform(self, voltage):
            if voltage < self.battery_level_precent_table[0]:
                return LOW_POWER

            for index, value in enumerate(self.battery_level_precent_table):
                if voltage < value:
                    return index * PRE_BATTERY_LEVEL_PRECENT - PRE_BATTERY_LEVEL_PRECENT * (value - voltage) / (value - self.battery_level_precent_table[index-1])
            return FULL_POWER

        def play_voltage_voice(self, precent):    # 0.0 ~ 100.0
            self.play_complete_voice(VOICE_FOLDER_PATH, 'voltage_precent')
            precent = str(precent)
            if precent == '100.0':
                self.play_complete_voice(VOICE_FOLDER_PATH, '100')    # hundred
            elif len(precent) == 3:
                self.play_single_voice(VOICE_FOLDER_PATH, precent[0])     # unit
            else:
                if precent[0] != '1':
                    self.play_single_voice(VOICE_FOLDER_PATH, precent[0])     # Ten
                self.play_complete_voice(VOICE_FOLDER_PATH, '10')     # ten
                if precent[1] != '0':
                    self.play_single_voice(VOICE_FOLDER_PATH, precent[1])     # unit
            self.play_complete_voice(VOICE_FOLDER_PATH, 'dot')      # point
            self.play_single_voice(VOICE_FOLDER_PATH, precent[-1])        # decimal

        def battery_level_detect(self):
            self.play_complete_voice(VOICE_FOLDER_PATH, 'detect_battery_level')
            try:
                if self.ADC_detect_data != 0:
                    ADC_data = self.ADC_detect_data
                    ADC_data = round(float(ADC_data), 2)
                    battery_level_precent = round(self.baseboard_voltage_transform(ADC_data), 1)
                    self.play_voltage_voice(battery_level_precent)
                else:
                    print("no")
            except Exception as err:
                print("ADC_detect error: " + str(err))

    detector = DetectBatteryLevel()
    try:
        time.sleep(0.1)
        detector.battery_level_detect()
    finally:
        if detector._subscription is not None:
            detector._subscription.unregister()
`);

    register("scan_and_report_servos", "扫描舵机并播报结果", "舵机扫描.py", "ServoScan.servo_2_scan", String.raw`def scan_and_report_servos():
    import sys
    import time
    import rospy
    import rospkg
    import os

    keyboard_root = rospkg.RosPack().get_path("keyboards")
    driver_path = os.path.join(keyboard_root, "scripts")
    added = driver_path not in sys.path
    if added:
        sys.path.append(driver_path)
    try:
        from play_tts_file import Player
    finally:
        if added:
            sys.path.remove(driver_path)
    from bodyhub.srv import SrvServoScan

    SCAN_TORSO = 'torso'
    SCAN_FSR = 'fsr'
    SCAN_BASEBOARD = 'baseboard'
    SCAN_ALL = 'all'

    class ServoScan(Player):

        def __init__(self):
            Player.__init__(self)
            self.voice_file_path = os.path.join(keyboard_root, "voice", "")
            self.srv_name = '/MediumSize/BodyHub/ScanServo'
            rospy.wait_for_service(self.srv_name)
            self.ask_srv = rospy.ServiceProxy(self.srv_name, SrvServoScan)
            self.correct_id_num = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 111, 112, 200]
            self.scan_results = {"torso":[], "fsr":[], "baseboard":[], "all":[]}
            self.miss_ids = [1] * len(self.correct_id_num)

        def __torso_scan(self):
            response_torso = self.ask_srv(SCAN_TORSO)
            self.scan_results['torso'] = list(response_torso.getData)

        def __fsr_scan(self):
            response_fsr = self.ask_srv(SCAN_FSR)
            self.scan_results['fsr'] = list(response_fsr.getData)
    
        def __baseboard_scan(self):
            response_baseboard = self.ask_srv(SCAN_BASEBOARD)
            self.scan_results['baseboard'] = list(response_baseboard.getData)

        def __all_scan(self):
            response_all = self.ask_srv(SCAN_ALL)
            self.scan_results['all'] = list(response_all.getData)

        def screen_id(self, scan_list_name='', scan_list=[]):
            if scan_list_name == SCAN_TORSO:
                standard_ids_list = self.correct_id_num[:22]
            elif scan_list_name == SCAN_FSR:
                standard_ids_list = self.correct_id_num[22:24]
            elif scan_list_name == SCAN_BASEBOARD:
                standard_ids_list = self.correct_id_num[-1]
            elif scan_list_name == SCAN_ALL:
                standard_ids_list = self.correct_id_num
            for index, correct_id in enumerate(standard_ids_list):
                for scan_list_id in scan_list:
                    if scan_list_id == correct_id:
                        scan_list.remove(scan_list_id)
                        self.miss_ids[index] = 1
                        break
                    else:
                        self.miss_ids[index] = 0

        def play_illegal_ids(self):
            if len(self.scan_results['torso']):
                self.play_complete_voice(self.voice_file_path, "recognized_servo")  # 未识别到不合法的躯干舵机编号为
                for illegal_id in self.scan_results['torso']:
                    self.play_single_voice(self.voice_file_path, str(illegal_id))
            if len(self.scan_results['fsr']):
                self.play_complete_voice(self.voice_file_path, "recognized_servo")  # 未识别到不合法的脚底压感编号为
                for illegal_id in self.scan_results['fsr']:
                    self.play_single_voice(self.voice_file_path, str(illegal_id))
            if len(self.scan_results['baseboard']):
                self.play_complete_voice(self.voice_file_path, "recognized_servo")  # 未识别到不合法的主板编号为
                for illegal_id in self.scan_results['baseboard']:
                    self.play_single_voice(self.voice_file_path, str(illegal_id))

        def play_miss_ids(self):
            miss_id_flag = False
            if self.miss_ids[-1] == 0:
                miss_id_flag = True
                self.play_complete_voice(self.voice_file_path, 'miss_baseboard')
            if 0 in self.miss_ids[22:24]:
                miss_id_flag = True
                self.play_complete_voice(self.voice_file_path, 'miss_fsr')
                for index, miss_id in enumerate(self.miss_ids[22:24]):
                    if miss_id == 0:
                        self.play_single_voice(self.voice_file_path, str(self.correct_id_num[22:24][index]))
                        time.sleep(0.5)
            if 0 in self.miss_ids[:22]:
                miss_id_flag = True
                self.play_complete_voice(self.voice_file_path, 'miss_torso')
                for index, miss_id in enumerate(self.miss_ids[:22]):
                    if miss_id == 0:
                        self.play_single_voice(self.voice_file_path, str(self.correct_id_num[:22][index]))
                        time.sleep(0.5)
            if miss_id_flag == False:
                print("work")
                self.play_complete_voice(self.voice_file_path, 'pass_scan')

        def servo_2_scan(self):
            self.play_complete_voice(self.voice_file_path, 'scan_servo')
            self.__all_scan()
            self.screen_id(SCAN_ALL, self.scan_results['all'])
            self.play_miss_ids()

    ServoScan().servo_2_scan()
`);

    register("announce_network_status", "读取并播报无线网络状态", "网络状态.py", "NetworkInfo.play_network_info", String.raw`def announce_network_status():
    import sys
    import time
    import rospy
    import rospkg
    import os

    keyboard_root = rospkg.RosPack().get_path("keyboards")
    driver_path = os.path.join(keyboard_root, "scripts")
    added = driver_path not in sys.path
    if added:
        sys.path.append(driver_path)
    try:
        from play_tts_file import Player
    finally:
        if added:
            sys.path.remove(driver_path)
    import re
    import psutil

    class NetworkInfo(Player):
        def __init__(self):
            Player.__init__(self)
            self.voice_file_path = os.path.join(keyboard_root, "voice", "")
            self.connect_status = False
            self.ssid = ''
            self.ipv4 = ''
            self.wlan = ''

        @property
        def get_connect_status(self):
            if os.popen("nmcli device wifi list | grep \"*\" -c").readlines()[0] == "2\n":
                self.connect_status = True

        def get_ssid(self):
            self.ssid = os.popen("nmcli device wifi list | grep \"*\" | grep -n \"\" | grep \"^2\" | awk -F \'*\' \'{print $2}\' | awk -F \'Infra\' \'{print $1}\'").read().strip()
            self.ssid = re.sub(r'[^A-Za-z0-9 ]+', ' ', self.ssid)     # filter characters except English and numbers
            if len(self.ssid) == 1 and self.ssid[0] == '':
                self.ssid = 'chinese'

        def get_ipv4(self):
            wlan = ''   # wlp*s*
            network_card_list = psutil.net_if_addrs().keys()
            pattern = re.compile(r'wlp(\d+)s(.+)')
            for network_card in network_card_list:
                search_wlan = pattern.search(network_card)
                if search_wlan:
                    wlan = search_wlan.group(0)
            self.ipv4 = psutil.net_if_addrs()[wlan][0].address

        def play_network_info(self):
            self.play_complete_voice(self.voice_file_path, "get_wifi_info")
            self.get_connect_status
            if self.connect_status == False:
                self.play_complete_voice(self.voice_file_path, "unconnected_wifi")
            else:
                self.get_ssid()
                self.get_ipv4()
                self.play_complete_voice(self.voice_file_path, "roban")
                self.play_complete_voice(self.voice_file_path, "ssid")
                if self.ssid == 'chinese':
                    self.play_complete_voice(self.voice_file_path, "chinese_wifiname")
                else:
                    self.play_single_voice(self.voice_file_path, self.ssid.lower())
                self.play_complete_voice(self.voice_file_path, "ip")
                self.play_single_voice(self.voice_file_path, self.ipv4.lower())

    NetworkInfo().play_network_info()
`);

    group("ros_detect_digits", "数字识别并播报", "数字识别并播报.py", "感知与播报", "741a32fd465c822ebb9445f309bfe46b23d17475d7966d653ec6d8c8a3569bb9", [wait(2000), call("detect_and_speak_digits")]);
    group("ros_face_speech_fragment", "人脸识别并播报（识别片段）", "人脸识别并播报.py", "感知与播报", null, [wait(2000), call("analyse_and_speak_face")]);
    group("ros_speak_look_happy", "播报「你看起来很开心」", "tts_lookHappy.py", "感知与播报", "ca3ed173d72d16f04593138150691b2636ecda5848a5ca3d9f0d4f8976a8b9cb", [call("speak_look_happy")]);
    group("ros_speak_no_apple", "播报「机器人不需要吃苹果」", "tts_notEatApple.py", "感知与播报", "1f1ee3e2c94630eec1fba402a2058a64a2e48ecaab443185ea03ec2eb3a50213", [call("speak_no_apple")]);
    group("ros_speak_oh_yeah", "播报「oh yeah!」", "tts_ohYeah.py", "感知与播报", "020241b08c129b53c80a7f0f8b1eca576c47ca74f7e39c528ae0ed781960ce51", [call("speak_oh_yeah")]);
    group("ros_battery_level", "当前电量", "当前电量.py", "状态检测", "d6bf31d9fe41bacd16b2ff95c465e2f68b1155f1d88c25beaf2f3cc567a5a7d7", [call("announce_battery_level")]);
    group("ros_servo_scan", "舵机扫描", "舵机扫描.py", "状态检测", "78b78a85423ef38502e67c79528c6865ae8d8aaf8ffa6e9ed73300af486acb4b", [call("scan_and_report_servos")]);
    group("ros_network_status", "网络状态", "网络状态.py", "状态检测", "c42d42cfd4c0a5102c9b80046f3484f1dfa5ffa9e7e1ffa3835ee1605deea70e", [call("announce_network_status")]);
    group("ros_node_face_track", "人脸识别并播报（含追踪）", "人脸识别并播报.py", "独立 ROS 案例", "dcccd9dffe0470b55009574d54a6da3695d9aa0f7db8dd6534cd64c71e600192", [original("人脸识别并播报（含追踪）", "人脸识别并播报.py", "main", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-

from __future__ import print_function
import json
import os
import sys
import traceback
import rospy

from ros_vision_node.srv import FaceDetectService
from ros_AIUI_node.srv import textToSpeak
from std_msgs.msg import String


TRACKING_SCRIPT = (
    "/home/lemon/robot_ros_application/catkin_ws/"
    "src/ros_actions_node/scripts/人脸追踪案例.py"
)

GENDER_MAP = {
    "Male": u"男性",
    "Female": u"女性"
}

EMOTION_MAP = {
    "Sad": u"悲伤",
    "Disgust": u"厌恶",
    "Happy": u"开心",
    "Fear": u"害怕",
    "Surprise": u"惊讶",
    "Neutral": u"平静",
    "Angry": u"生气"
}


try:
    TEXT_TYPE = unicode
except NameError:
    TEXT_TYPE = str


def to_utf8(text):
    """在Python 2中将Unicode转换为ROS可安全处理的UTF-8字节串。"""
    if sys.version_info[0] < 3 and isinstance(text, TEXT_TYPE):
        return text.encode("utf-8")
    return text


def terminate_callback(message):
    """响应ros_socket_node的停止指令。"""
    reason = message.data if message.data else "terminate_current_process"
    rospy.signal_shutdown(reason)


def speak(text):
    """调用AIUI服务播报文字。"""
    try:
        rospy.wait_for_service("/aiui/text_to_speak", timeout=3)
        tts_client = rospy.ServiceProxy(
            "/aiui/text_to_speak",
            textToSpeak
        )

        response = tts_client(to_utf8(text))
        if not response.is_success:
            rospy.logerr(to_utf8(u"AIUI语音播报服务返回失败"))
            return False
        return True

    except Exception:
        rospy.logerr(to_utf8(u"语音播报失败，完整异常如下："))
        rospy.logerr(traceback.format_exc())
        return False


def face_area(face):
    """计算人脸框面积，用于选择画面中最大的人脸。"""
    location = face.get("location", {})
    width = location.get("width", 0)
    height = location.get("height", 0)
    return width * height


def analyse_face():
    """调用视觉服务并生成中文播报内容。"""
    try:
        rospy.wait_for_service(
            "/ros_vision_node/face_detect",
            timeout=5
        )

        face_client = rospy.ServiceProxy(
            "/ros_vision_node/face_detect",
            FaceDetectService
        )

        # 空路径表示使用头顶摄像头
        response = face_client("")

        if response.result == "Error":
            return False, u"人脸检测出现错误"

        faces = json.loads(response.result)

        if not faces:
            return False, u"我没有检测到人脸，请站到我的正前方"

        # 多张人脸时选择面积最大的一张
        target_face = max(faces, key=face_area)

        gender = GENDER_MAP.get(
            target_face.get("gender"),
            u"未知"
        )

        emotion = EMOTION_MAP.get(
            target_face.get("emotion"),
            u"未知"
        )

        age = target_face.get("age", u"未知")
        age = age.replace("-", u"到")

        if len(faces) == 1:
            message = (
                u"我检测到一张人脸，"
                u"性别可能是{}，"
                u"年龄大约是{}岁，"
                u"当前表情是{}"
            ).format(gender, age, emotion)
        else:
            message = (
                u"我检测到{}张人脸。"
                u"其中最大的人脸，"
                u"性别可能是{}，"
                u"年龄大约是{}岁，"
                u"当前表情是{}"
            ).format(len(faces), gender, age, emotion)

        rospy.loginfo(to_utf8(message))
        return True, message

    except Exception:
        rospy.logerr(to_utf8(u"人脸信息分析失败，完整异常如下："))
        rospy.logerr(traceback.format_exc())
        return False, u"人脸信息分析失败"


def main():
    rospy.init_node("face_analysis_and_tracking", anonymous=True)
    rospy.Subscriber(
        "terminate_current_process",
        String,
        terminate_callback
    )

    # 等待配置中的“让我看看是哪个靓仔”播放完
    rospy.sleep(2)

    analysis_successful, message = analyse_face()
    speech_successful = speak(message)

    # 分析或播报失败时直接结束，避免把后续追踪误当成属性识别成功。
    if not analysis_successful or not speech_successful:
        return

    # 给信息播报预留时间
    rospy.sleep(5)

    if rospy.is_shutdown():
        return

    # 用当前进程继续运行原来的人脸追踪案例
    if os.path.exists(TRACKING_SCRIPT):
        python_executable = sys.executable or "/usr/bin/python"
        os.execv(
            python_executable,
            [python_executable, TRACKING_SCRIPT]
        )
    else:
        rospy.logerr(to_utf8(
            u"没有找到人脸追踪脚本: {}".format(TRACKING_SCRIPT)
        ))


if __name__ == "__main__":
    main()
`)]);
    group("ros_node_face_tracking", "人脸追踪", "人脸追踪案例.py", "独立 ROS 案例", "a155b8122d5e4d4d4a4e7c07456051454d039f514abc07f27b8337e983c4df0d", [original("人脸追踪", "人脸追踪案例.py", "main", String.raw`#!/usr/bin/python
# coding=utf-8
import sys
import os
import cv2
import signal
import Queue
import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge, CvBridgeError
import array
import time
import threading
from bodyhub.srv import *  # for SrvState.srv
from bodyhub.msg import JointControlPoint
from lejulib import *
import rospkg
SERVO = client_action.SERVO
QUEUE_IMG = Queue.Queue(maxsize=2)
bridge = CvBridge()

faceadd = rospkg.RosPack().get_path("ros_actions_node") + "/scripts/tracking/haarcascade_frontalface_alt2.xml"
face_detector = cv2.CascadeClassifier(faceadd)


class FaceConfig:
    def __init__(self):
        self.running = True
        self.size = 0.5
        self.face = 0, 0, 0, 0
        self.face_roi = 0, 0, 0, 0
        self.face_template = None
        self.found_face = False
        self.template_matching_running = False
        self.template_matching_start_time = 0
        self.template_matching_current_time = 0
        self.center_x = 160
        self.center_y = 120
        self.pan = 0
        self.tlt = 0
        self.error_pan = 0
        self.error_tlt = 0
        self.controlID=2
        self.HeadJointPub = rospy.Publisher('MediumSize/BodyHub/HeadPosition', JointControlPoint, queue_size=100)
        self.update_ctlid()
        
    def update_ctlid(self):#get the newest Main_controlID
        try:
            rospy.wait_for_service('MediumSize/BodyHub/GetMasterID',2)
        except:
            print ('error: wait_for_service GetMasterID!',sys.exc_info())
            return 0
        client = rospy.ServiceProxy('MediumSize/BodyHub/GetMasterID', SrvTLSstring)
        response = client('get')
        self.controlID= response.data
        return 1
Face = FaceConfig()


def doubleRectSize(input_rect, keep_inside):
    xi, yi, wi, hi = input_rect
    xk, yk, wk, hk = keep_inside
    wo = wi * 2
    ho = hi * 2
    xo = xi - wi // 2
    yo = yi - hi // 2
    if wo > wk:
        wo = wk
    if ho > hk:
        ho = hk
    if xo < xk:
        xo = xk
    if yo < yk:
        yo = yk
    if xo + wo > wk:
        xo = wk - wo
    if yo + ho > hk:
        yo = hk - ho
    return xo, yo, wo, ho


def face_size(face):
    x, y, w, h = face
    return w * h


def face_filter(face_list):
    face_size_list = map(face_size, face_list)
    target_index = face_size_list.index(max(face_size_list))
    return face_list[target_index]


def detectFaceAllSizes(frame):
    """Detect using cascades over whole image

    :param frame:
    :return:
    """
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)    
    # gray = cv2.equalizeHist(gray)
    face_locations = face_detector.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=3, minSize=(frame.shape[1] / 12, frame.shape[0] / 12),
        maxSize=(2 * frame.shape[1] / 3, 2 * frame.shape[1] / 3))
    if len(face_locations) <= 0:
        Face.face = 0, 0, 0, 0
        return
    Face.found_face = True
    Face.face = face_filter(face_locations)
    Face.face_template = frame[Face.face[1]:(Face.face[1] + Face.face[3]),
                         Face.face[0]:(Face.face[0] + Face.face[2])].copy()
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def detectFaceAroundRoi(frame):
    """Detect using cascades only in ROI

    :param frame:
    :return:
    """
    face_tem = frame[Face.face_roi[1]:Face.face_roi[1] + Face.face_roi[3],
               Face.face_roi[0]:Face.face_roi[0] + Face.face_roi[2]]
    gray = cv2.cvtColor(face_tem, cv2.COLOR_BGR2GRAY)
    face_locations = face_detector.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=3, minSize=(frame.shape[1] / 12, frame.shape[0] / 12),
        maxSize=(2 * frame.shape[1] / 3, 2 * frame.shape[1] / 3))
    if len(face_locations) <= 0:
        Face.template_matching_running = True
        if Face.template_matching_start_time == 0:
            Face.template_matching_start_time = cv2.getTickCount()
        return
    Face.template_matching_running = False
    Face.template_matching_current_time = 0
    Face.template_matching_start_time = 0

    Face.face = face_filter(face_locations)
    Face.face[0] += Face.face_roi[0]
    Face.face[1] += Face.face_roi[1]
    Face.face_template = frame[Face.face[1]:Face.face[1] + Face.face[3],
                         Face.face[0]:Face.face[0] + Face.face[2]].copy()
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def detectFacesTemplateMatching(frame):
    """Detect using template matching

    :param frame:
    :return:
    """
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    Face.template_matching_current_time = cv2.getTickCount()
    duration = (Face.template_matching_current_time - Face.template_matching_start_time) / cv2.getTickFrequency()
    print("duration",duration)
    if duration > 1:
        Face.found_face = False
        Face.template_matching_running = False
        Face.template_matching_start_time = 0
        Face.template_matching_current_time = 0
    target = gray[Face.face_roi[1]:Face.face_roi[1] + Face.face_roi[3],
             Face.face_roi[0]:Face.face_roi[0] + Face.face_roi[2]]
    Face.face_template = cv2.cvtColor(Face.face_template, cv2.COLOR_BGR2GRAY)
    res = cv2.matchTemplate(target, Face.face_template, cv2.TM_CCOEFF)
    min_val, max_val, min_loc, max_loc = cv2.minMaxLoc(res)
    max_x = max_loc[0] + Face.face_roi[0]
    max_y = max_loc[1] + Face.face_roi[1]

    Face.face = max_x, max_y, Face.face[2], Face.face[3]
    Face.face_template = frame[Face.face[1]:Face.face[1] + Face.face[3],
                         Face.face[0]:Face.face[0] + Face.face[2]].copy()
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def show_face(face):
    face_cx = (face[0] + face[2] / 2) / Face.size
    face_cy = (face[1] + face[3] / 2) / Face.size
    client_label.set_camera_label((255, 0, 0), (face_cx, face_cy), face[2]/Face.size, face[3]/Face.size)


def detectFace():
    rate = rospy.Rate(100)
    while not Face.found_face and Face.running:
        time.sleep(0.01)
        if not QUEUE_IMG.empty():
            frame = QUEUE_IMG.get()
        else:
            continue
        detectFaceAllSizes(frame)
        show_face(Face.face)

        while Face.found_face and Face.running:
            rate.sleep()
            if not Face.face_template.any():
                continue
            if not QUEUE_IMG.empty():
                frame = QUEUE_IMG.get()
            else:
                continue
            detectFaceAroundRoi(frame)
            if Face.template_matching_running:
                detectFacesTemplateMatching(frame)
            show_face(Face.face)


def async_do_job(func):
    async_thread = threading.Thread(target=func)
    async_thread.setDaemon(True)
    async_thread.start()


def set_head_servo(angles):
    """set head servos angle

    :param angles:[pan, tilt]
    :return:
    """
    # angles = array.array("d", angles)
    if not rospy.core.is_shutdown_requested():
        print("pub head rot",angles)
        Face.HeadJointPub.publish(positions=angles, mainControlID=Face.controlID)
    time.sleep(0.01)


def terminate(data):
    """Terminate all threads
    """
    rospy.loginfo(data.data)
    Face.running = False


def thread_face_center():
    while Face.running:
        time.sleep(0.01)
        face_x = Face.face[0] + Face.face[2] / 2
        face_y = Face.face[1] + Face.face[3] / 2
        if face_x == 0 and face_y == 0:
            face_x = Face.center_x
            face_y = Face.center_y
        Face.error_pan = Face.center_x - face_x
        Face.error_tlt = Face.center_y - face_y
        rospy.logdebug("Face.error_pan,Face.error_tlt %f,%f", Face.error_pan, Face.error_tlt)


def thread_set_servos():
    set_head_servo([Face.pan, Face.tlt])
    step = 0.01
    Face.update_ctlid()
    while Face.running:
        if abs(Face.error_pan) > 15 or abs(Face.error_tlt) > 15:
            if abs(Face.error_pan) > 15:
                Face.pan += step * Face.error_pan
            if abs(Face.error_tlt) > 15:
                Face.tlt += step * Face.error_tlt
            if Face.pan > 90.0:
                Face.pan = 90.0
            if Face.pan < -90.0:
                Face.pan = -90.0
            if Face.tlt > 25.0:
                Face.tlt = 25.0
            if Face.tlt < -25.0:
                Face.tlt = -25.0
            set_head_servo([Face.pan, -Face.tlt])
        else:
            time.sleep(0.01)



def image_callback(msg):
    try:
        cv2_img = bridge.imgmsg_to_cv2(msg, "bgr8")
    except CvBridgeError as err:
        print(err)
    else:
        cv2_img = cv2.resize(cv2_img, (0, 0), fx=Face.size, fy=Face.size)
        if QUEUE_IMG.full():
            QUEUE_IMG.get()
        QUEUE_IMG.put(cv2_img, block=True)

def face_tracking_stop():
    Face.running = False
    client_controller.send_label_on(False)
    client_controller.send_video_status(False, "/camera/label/image_raw",width=640,height=480)

def main():
    node_initial(name = "face_tracking")
    rospy.on_shutdown(face_tracking_stop)
    rospy.sleep(0.2)
    client_controller.send_label_on(True)
    client_controller.send_video_status(True, "/camera/label/image_raw",width=640,height=480)
    image_topic = "/camera/color/image_raw"
    rospy.Subscriber(image_topic, Image, image_callback)
    rospy.Subscriber('terminate_current_process', String, terminate)
    async_do_job(detectFace)
    async_do_job(thread_face_center)
    async_do_job(thread_set_servos)
    rospy.spin()


if __name__ == '__main__':
    main()
`)]);
    group("ros_node_face_conversation", "人脸追踪与语音对话", "人脸追踪+语音对话案例.py", "独立 ROS 案例", "bd0e899a761e7e2586b60bad61f6f16778d406af70c4e956cb267c6aa63831cb", [original("人脸追踪与语音对话", "人脸追踪+语音对话案例.py", "main", String.raw`#!/usr/bin/python
# coding=utf-8
import sys
import os
import cv2
import signal
import Queue
import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge, CvBridgeError
import array
import time
import threading
import subprocess
from ros_AIUI_node.srv import textToSpeakMultipleOptions
from bodyhub.srv import *  # for SrvState.srv
from bodyhub.msg import JointControlPoint
from lejulib import *
import rospkg
# 添加leju_lib_pkg包的路径到python查找目录中
sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
sys.path.append("/home/lemon/robot_ros_application/catkin_ws/src/leju_lib_pkg/src/motion")
file_path = "/home/lemon/robot_ros_application/catkin_ws/src/ros_AIUI_node/scripts/head_toward_sound.py"
faceadd = rospkg.RosPack().get_path("ros_actions_node") + "/scripts/tracking/haarcascade_frontalface_alt2.xml"

class FaceConfig:   # 储存人脸识别参数的类
    def __init__(self):
        self.running = True
        self.size = 0.5 # 识别的缩放比例，缩小分辨率可以加快识别速度
        self.face = 0, 0, 0, 0  # 人脸坐标
        self.face_roi = 0, 0, 0, 0  # 感兴趣区域的坐标，用于在上一次查找的人脸附近进行跟踪
        self.face_template = None   # 人脸模板，用于人脸短暂丢失时的查找
        self.found_face = False #表示是否找到了人脸，初始值为False
        self.template_matching_running = False #表示模板匹配是否正在运行，初始值为False
        self.template_matching_start_time = 0 #记录模板匹配的开始时间，初始值为0
        self.template_matching_current_time = 0 #记录当前时间，初始值为0
        self.center_x = 160 #表示图像中心点的横坐标和纵坐标，分别初始值为160和120
        self.center_y = 120
        self.pan = 0 #表示水平和垂直方向上的偏转角度，初始值都为0
        self.tlt = 0
        self.error_pan = 0 #表示水平和垂直方向上的误差，初始值都为0
        self.error_tlt = 0
        self.controlID=2 #控制ID，用于控制机器人的动作，初始值为2
        self.HeadJointPub = rospy.Publisher('MediumSize/BodyHub/HeadPosition', JointControlPoint, queue_size=100) #ROS话题，用于发布机器人头部位置的控制命令
        self.update_ctlid() #用于更新控制ID
        self.bridge = CvBridge() #将ROS图像消息转换为OpenCV图像格式
        self.SERVO = client_action.SERVO #控制舵机动作   
        self.QUEUE_IMG = Queue.Queue(maxsize=2) # 用于传递图像数据的队列
        self.face_detector = cv2.CascadeClassifier(faceadd)# 加载识别人脸的级联分类器
        self.reset_head_position = False  # 是否需要重新设置头部角度为[0, 0]
        self.tts_param = {              # 定义待转文字及合成的参数
            'text': '我看不到你，可以站在我面前吗',
            'vcn': 'qige',
            'speed': 50,
            'pitch': 5,
            'volume': 20
        }

    def text_to_speek(self):
            rospy.wait_for_service("/aiui/text_to_speak_multiple_options", timeout=2)   # 等待服务可用。超时时间这里设置为 2s，默认会一直等待，超时会抛出 rospy.ROSException 异常
            tts_client = rospy.ServiceProxy("/aiui/text_to_speak_multiple_options", textToSpeakMultipleOptions)     # 创建 ros 服务客户端
            tts_client(self.tts_param['text'], self.tts_param['vcn'], self.tts_param['speed'], self.tts_param['pitch'], self.tts_param['volume'])       # 客户端发起请求，参数与该服务的类型定义一一对应


    def update_ctlid(self):#get the newest Main_controlID
        try:
            rospy.wait_for_service('MediumSize/BodyHub/GetMasterID',2)
        except:
            print ('error: wait_for_service GetMasterID!',sys.exc_info())
            return 0
        client = rospy.ServiceProxy('MediumSize/BodyHub/GetMasterID', SrvTLSstring)
        response = client('get')
        self.controlID= response.data
        return 1



def doubleRectSize(input_rect, keep_inside):
    """将input_recta输入矩形围绕其中心放大2倍，同时确保不超出keep_inside的范围"""
    xi, yi, wi, hi = input_rect
    xk, yk, wk, hk = keep_inside
    wo = wi * 2
    ho = hi * 2
    xo = xi - wi // 2
    yo = yi - hi // 2
    if wo > wk:
        wo = wk
    if ho > hk:
        ho = hk
    if xo < xk:
        xo = xk
    if yo < yk:
        yo = yk
    if xo + wo > wk:
        xo = wk - wo
    if yo + ho > hk:
        yo = hk - ho
    return xo, yo, wo, ho


def face_size(face):
    """计算人脸面积"""
    x, y, w, h = face
    return w * h


def face_filter(face_list):
    """查找返回最大的人脸所在坐标"""
    face_size_list = map(face_size, face_list)
    target_index = face_size_list.index(max(face_size_list))
    return face_list[target_index]


def detectFaceAllSizes(frame):
    """Detect using cascades over whole image
    :param frame:
    :return:
    """
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)    
    face_locations = Face.face_detector.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=3, minSize=(frame.shape[1] / 12, frame.shape[0] / 12),
        maxSize=(2 * frame.shape[1] / 3, 2 * frame.shape[1] / 3))

    if len(face_locations) <= 0:
        Face.face = 0, 0, 0, 0
        return 
    Face.found_face = True
    Face.face = face_filter(face_locations)# 筛选出最大的人脸
    #储存人脸模板图片
    Face.face_template = frame[Face.face[1]:(Face.face[1] + Face.face[3]),
                         Face.face[0]:(Face.face[0] + Face.face[2])].copy()
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def detectFaceAroundRoi(frame):
    """Detect using cascades only in ROI
    在感兴趣区域附近检测人脸
    :param frame:
    :return:
    """
    face_tem = frame[Face.face_roi[1]:Face.face_roi[1] + Face.face_roi[3],
               Face.face_roi[0]:Face.face_roi[0] + Face.face_roi[2]]
    gray = cv2.cvtColor(face_tem, cv2.COLOR_BGR2GRAY)
    face_locations = Face.face_detector.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=3, minSize=(frame.shape[1] / 12, frame.shape[0] / 12),
        maxSize=(2 * frame.shape[1] / 3, 2 * frame.shape[1] / 3))
    if len(face_locations) <= 0:# 如果没有检测到人脸则准备使用模板匹配进行查找
        Face.template_matching_running = True
        if Face.template_matching_start_time == 0:
            Face.template_matching_start_time = cv2.getTickCount()# 记录开始模板匹配的时间
        return
    Face.template_matching_running = False
    Face.template_matching_current_time = 0
    Face.template_matching_start_time = 0

    Face.face = face_filter(face_locations)# 在ROI中查找最大人脸区域
    # 人脸在ROI中的坐标加上ROI的全局坐标才是人脸的全局坐标
    Face.face[0] += Face.face_roi[0]
    Face.face[1] += Face.face_roi[1]
    # 储存最新的人脸模板
    Face.face_template = frame[Face.face[1]:Face.face[1] + Face.face[3],
                         Face.face[0]:Face.face[0] + Face.face[2]].copy()
    # 将新的人脸区域放大两倍作为感兴趣区域(ROI)
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def detectFacesTemplateMatching(frame):
    """Detect using template matching

    :param frame:
    :return:
    """
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    Face.template_matching_current_time = cv2.getTickCount()
    duration = (Face.template_matching_current_time - Face.template_matching_start_time) / cv2.getTickFrequency()
    print("duration",duration)
    if duration > 1:# 如果1s内没有检测到人脸(使用模板匹配1s后)，则退出内循环进入外循环查找其他人脸
        Face.found_face = False
        Face.template_matching_running = False
        Face.template_matching_start_time = 0
        Face.template_matching_current_time = 0
    # 使用模板图片在感兴趣区域进行模板匹配
    target = gray[Face.face_roi[1]:Face.face_roi[1] + Face.face_roi[3],
             Face.face_roi[0]:Face.face_roi[0] + Face.face_roi[2]]
    Face.face_template = cv2.cvtColor(Face.face_template, cv2.COLOR_BGR2GRAY)
    res = cv2.matchTemplate(target, Face.face_template, cv2.TM_CCOEFF)
    min_val, max_val, min_loc, max_loc = cv2.minMaxLoc(res)
    max_x = max_loc[0] + Face.face_roi[0]
    max_y = max_loc[1] + Face.face_roi[1]
    # 使用模板匹配的结果作为人脸检测的结果
    Face.face = max_x, max_y, Face.face[2], Face.face[3]
    Face.face_template = frame[Face.face[1]:Face.face[1] + Face.face[3],
                         Face.face[0]:Face.face[0] + Face.face[2]].copy()
    # 将人脸区域围绕中心放大两倍作为感兴趣区域
    Face.face_roi = doubleRectSize(Face.face, (0, 0, frame.shape[1], frame.shape[0]))


def show_face(face):    #显示人脸位置
    # 根据人脸区域的尺寸和位置信息，在客户端标签上标记出人脸的中心点，并根据需要设置标签的颜色。
    face_cx = (face[0] + face[2] / 2) / Face.size
    face_cy = (face[1] + face[3] / 2) / Face.size
    client_label.set_camera_label((255, 0, 0), (face_cx, face_cy), face[2]/Face.size, face[3]/Face.size) #更新客户端标签


def detectFace():
    rate = rospy.Rate(100) #设置循环的频率为 100Hz
    while not Face.found_face and Face.running:
        time.sleep(0.01)
        if not Face.QUEUE_IMG.empty():
            frame = Face.QUEUE_IMG.get() #如果不为空，则从队列中获取一帧图像，并赋值给 frame
        else:
            continue
        detectFaceAllSizes(frame) #进行人脸检测
        show_face(Face.face) #检测到人脸

        while Face.found_face and Face.running:
            rate.sleep()
            if not Face.face_template.any(): #检查是否有人脸模板
                continue
            if not Face.QUEUE_IMG.empty(): #检查输入图像队列是否为空
                frame = Face.QUEUE_IMG.get()
            else:
                continue
            detectFaceAroundRoi(frame)
            if Face.template_matching_running: #检查是否启用了人脸模板匹配功能
                detectFacesTemplateMatching(frame)
            show_face(Face.face)


def async_do_job(func): #守护线程，异步执行三个线程
    async_thread = threading.Thread(target=func)
    async_thread.setDaemon(True) #当主线程结束时，该线程也会被终止
    async_thread.start() #启动线程，开始执行start函数

def set_head_servo(angles):
    """set head servos angle

    :param angles:[pan, tilt]
    :return:
    """
    # angles = array.array("d", angles)
    if not rospy.core.is_shutdown_requested():
        print("pub head rot",angles)
        Face.HeadJointPub.publish(positions=angles, mainControlID=Face.controlID)
    time.sleep(0.01)



def terminate(data):
    """Terminate all threads
    终止所有线程
    """
    rospy.loginfo(data.data)
    Face.running = False


def thread_face_center():
    """获取人脸中心位置"""
    while Face.running:
        time.sleep(0.01)
        face_x = Face.face[0] + Face.face[2] / 2
        face_y = Face.face[1] + Face.face[3] / 2
        if face_x == 0 and face_y == 0:
            face_x = Face.center_x
            face_y = Face.center_y
        Face.error_pan = Face.center_x - face_x
        Face.error_tlt = Face.center_y - face_y
        rospy.logdebug("Face.error_pan,Face.error_tlt %f,%f", Face.error_pan, Face.error_tlt)


def reset_servos():
    """
    将舵机回零
    """
    set_head_servo([0.0, 0.0])  # 设置头部角度为[0, 0]
    rospy.logerr("没有识别到人脸")
    print("回零")
    # 等待一段时间，确保舵机运动到零位
    Face.text_to_speek()
    time.sleep(3)
    

def thread_set_servos():
    """操作舵机控制头部运动"""
    set_head_servo([Face.pan, Face.tlt])
    step = 0.01
    Face.update_ctlid()
    no_face_count = 0  # 没有识别到人脸的计数器
    MAX_NO_FACE_COUNT = 100  # 最大连续没有识别到人脸的次数
    last_speak_time = 0  # 上次播报语音的时间戳
    speak_interval = 5  # 播报语音的时间间隔
    while Face.running:
        if abs(Face.error_pan) > 15 or abs(Face.error_tlt) > 15:
            if abs(Face.error_pan) > 15:
                Face.pan += step * Face.error_pan
            if abs(Face.error_tlt) > 15:
                Face.tlt += step * Face.error_tlt
            if Face.pan > 90.0:
                Face.pan = 90.0
            if Face.pan < -90.0:
                Face.pan = -90.0
            if Face.tlt > 25.0:
                Face.tlt = 25.0
            if Face.tlt < -25.0:
                Face.tlt = -25.0
            set_head_servo([Face.pan, -Face.tlt])
            Face.reset_head_position = False  # 重置为False，保持人脸追踪连续性
        else:
            if Face.reset_head_position or not Face.found_face:  # 如果需要回零或没有识别到人脸
                if time.time() - last_speak_time >= speak_interval:  # 判断是否达到播报时间间隔
                    Face.text_to_speek()
                    last_speak_time = time.time()  # 更新上次播报语音的时间戳
                time.sleep(0.1)
                no_face_count += 1
                print(no_face_count)
                Face.reset_head_position = False
                if not Face.found_face:  # 没有识别到人脸
                    if no_face_count >= MAX_NO_FACE_COUNT:  # 连续十秒没有识别到人脸，回零
                        reset_servos()  # 将舵机回零
                        Face.pan = 0.0 # 将两个舵机角度设置为初始值
                        Face.tlt = 0.0
                        Face.reset_head_position = True  # 设置为 True，从零点开始追踪
                        no_face_count = 0  # 重置计数器
                else:  # 重新识别到人脸
                    no_face_count = 0



def image_callback(msg): #处理接收的图像信息
    try:
        cv2_img = Face.bridge.imgmsg_to_cv2(msg, "bgr8") #将ROS图像消息转换为OpenCV格式的图像
    except CvBridgeError as err:
        print(err)
    else:
        cv2_img = cv2.resize(cv2_img, (0, 0), fx=Face.size, fy=Face.size)
        if Face.QUEUE_IMG.full():
            Face.QUEUE_IMG.get() #如果队列已满则从队列中取出一个元素，释放空间
        Face.QUEUE_IMG.put(cv2_img, block=True)

def face_tracking_stop(): #停止人脸追踪
    Face.running = False
    client_controller.send_label_on(False) #关闭标签显示功能
    client_controller.send_video_status(False, "/camera/label/image_raw",width=640,height=480) #关闭视频流
    subprocess.Popen(["python", file_path])  # 在新的进程中打开Python文件

def main():
    node_initial(name = "face_tracking") #初始化节点
    rospy.on_shutdown(face_tracking_stop)
    os.system("rosnode kill /head_toward_sound") #启动脚本时杀死声源定位节点
    rospy.sleep(0.2)
    client_controller.send_label_on(True) #启动标签显示功能
    client_controller.send_video_status(True, "/camera/label/image_raw",width=640,height=480) #启动视频流
    image_topic = "/camera/color/image_raw"
    rospy.Subscriber(image_topic, Image, image_callback) #当有新图像传入时，会调用image_callback进行处理
    rospy.Subscriber('terminate_current_process', String, terminate) #当接到消息时，会调用 terminate 函数进行处理，用于终止当前进程
    async_do_job(detectFace)
    async_do_job(thread_face_center)
    async_do_job(thread_set_servos)
    rospy.spin()

Face = FaceConfig()

if __name__ == '__main__':
    main()
    rospy.init_node("text_to_speak")`)]);
    group("ros_node_disturbance", "抗扰动", "抗扰动案例.py", "独立 ROS 案例", "5183c540223fa2f2d042d4aa56dcf8153756cdd81d774cf93e3b4caa5b516958", [original("抗扰动", "抗扰动案例.py", "main", String.raw`#!/usr/bin/env python
# coding=utf-8
import os
import rospy
from lejulib import *
import rosnode

JY901_NODE = "/jy901Module_node"
ANTI_DISTURBANCE_NODE = "/anti_disturbance_node"

def rosShutdownHook():
    os.system("rosnode kill {}".format(ANTI_DISTURBANCE_NODE))
    os.system("rosnode kill {}".format(JY901_NODE))

def main():
    rospy.init_node("anti_action_node")
    rospy.on_shutdown(rosShutdownHook)
    rospy.Subscriber('terminate_current_process', String, terminate)

    try:
        os.system(". ~/robot_ros_application/catkin_ws/devel/setup.sh")
        if rosnode.rosnode_ping(JY901_NODE, 1) == True:
            os.system("rosrun walking_controller walking_controller_node &")
            pass
        else:
            os.system("roslaunch walking_controller anti_disturbance.launch &")
            pass
        rospy.spin()

    except Exception as err:
        serror(err)

if __name__ == '__main__':
    main()
`)]);
    group("ros_node_sound_direction", "全方位声源定位", "全方位声源定位.py", "独立 ROS 案例", "5e147c6efed96f3ca211482235c91b62e5d5b5b2c52af5f9733afeb038cb8ba0", [original("全方位声源定位", "全方位声源定位.py", "main", String.raw`#!/usr/bin/env python
# coding=utf-8
import os
import rospy
from lejulib import *
import rosnode

MAIN_NODE = "/ros_sound_source_localization"

def rosShutdownHook():
    os.system("rosnode kill {}".format(MAIN_NODE))

def main():
    rospy.init_node("run_sound_source_localization")
    rospy.on_shutdown(rosShutdownHook)
    rospy.Subscriber('terminate_current_process', String, terminate)

    try:
        os.system(". ~/robot_ros_application/catkin_ws/devel/setup.sh")
        os.system("roslaunch ros_sound_source_localization sound_source_localization.launch")
        rospy.spin()

    except Exception as err:
        serror(err)

if __name__ == '__main__':
    main()
`)]);
    group("ros_node_self_balance", "自平衡", "自平衡案例.py", "独立 ROS 案例", "f22b7bc66a360661d3e5e0569ac18b88fbf117454bc0a05d1a8905415185712c", [original("自平衡", "自平衡案例.py", "", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-

import sys
import time
import sys, tty, termios

import rospy
import rospkg

from std_msgs.msg import *
from lejulib import terminate
from mediumsize_msgs.srv import *
sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
import motion.motionControl as mCtrl

CONTROL_ID = 2

def setBalanceBoard():
    try:
        rospy.wait_for_service('/MediumSize/BodyHub/standType', 15)
    except:
        print 'error: wait_for_service action!'
        return False
    client = rospy.ServiceProxy('/MediumSize/BodyHub/standType', SetAction)
    response = client(1, 'balanceBoard')
    if response.result == 1:
        return True
    return False

def setWalkStand():
    try:
        rospy.wait_for_service('/MediumSize/BodyHub/standType', 15)
    except:
        print 'error: wait_for_service action!'
        return False
    client = rospy.ServiceProxy('/MediumSize/BodyHub/standType', SetAction)
    response = client(0, 'setWalkStand')
    if response.result == 0:
        return True
    return False

def rosShutdownHook():
    setWalkStand()
    mCtrl.ResetBodyhub()

if __name__ == '__main__':
    rospy.init_node('balance_board', anonymous=True)
    rospy.Subscriber('terminate_current_process', String, terminate)
    time.sleep(0.2)
    rospy.on_shutdown(rosShutdownHook)
    rospy.loginfo('node runing...')

    if mCtrl.SetBodyhubTo_setStatus(CONTROL_ID) == False:
        rospy.logerr('bodyhub to ready failed!!')
        rospy.signal_shutdown('error')
        exit(1)
    if setBalanceBoard() == False:
        rospy.logerr('setBalanceBoard error!')
        rospy.signal_shutdown('error')
        exit(1)
    if mCtrl.SetBodyhubTo_walking(CONTROL_ID) == False:
        rospy.logerr('bodyhub to walk failed!')
        rospy.signal_shutdown('error')
        exit(1)

    while not rospy.is_shutdown():
        time.sleep(0.01)
        pass
`)]);
    group("ros_node_leave_balance", "退出自平衡", "退出自平衡.py", "独立 ROS 案例", "3bb2f0a19b78c455ebf978d4d3c13b5566cab0731a0d7c8b7ead2417af6832fd", [original("退出自平衡", "退出自平衡.py", "setWalkStand", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-

import sys
import time
import sys, tty, termios

import rospy
import rospkg

from std_msgs.msg import *
from lejulib import terminate
from mediumsize_msgs.srv import *
sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
import motion.motionControl as mCtrl

CONTROL_ID = 2

def setBalanceBoard():
    try:
        rospy.wait_for_service('/MediumSize/BodyHub/standType', 15)
    except:
        print 'error: wait_for_service action!'
        return False
    client = rospy.ServiceProxy('/MediumSize/BodyHub/standType', SetAction)
    response = client(1, 'balanceBoard')
    if response.result == 1:
        return True
    return False

def setWalkStand():
    try:
        rospy.wait_for_service('/MediumSize/BodyHub/standType', 15)
    except:
        print 'error: wait_for_service action!'
        return False
    client = rospy.ServiceProxy('/MediumSize/BodyHub/standType', SetAction)
    response = client(0, 'setWalkStand')
    if response.result == 0:
        return True
    return False

def rosShutdownHook():
    setWalkStand()
    mCtrl.ResetBodyhub()

if __name__ == '__main__':
    rospy.init_node('balanceBoard_node', anonymous=True)
    rospy.Subscriber('terminate_current_process', String, terminate)
    time.sleep(0.2)
    rospy.on_shutdown(rosShutdownHook)
    rospy.loginfo('node runing...')

    if mCtrl.SetBodyhubTo_setStatus(CONTROL_ID) == False:
        rospy.logerr('bodyhub to walk failed!')
        rospy.signal_shutdown('error')
        exit(1)
    setWalkStand()
    rospy.signal_shutdown('exit')
`)]);
    group("ros_node_balance_tracking", "自平衡与人脸追踪", "自平衡+人脸追踪.py", "独立 ROS 案例", "742d34d8701a28e497b8be58ab2b13575e2aa27beb39120e41b811187e43e9f6", [original("自平衡与人脸追踪", "自平衡+人脸追踪.py", "", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-
import rospy,sys,os

sys.path.append(os.path.split(sys.argv[0])[0])
from balance_face_tracking.balance_board import balance_board_start,balance_board_stop
from balance_face_tracking.face_tracking import face_tracking_start,face_tracking_stop
from lejulib import *


def on_shutdown(date=None):
    face_tracking_stop()
    balance_board_stop()
    
if __name__ == "__main__":
    rospy.init_node("balance_face_tracking", anonymous=True)
    rospy.Subscriber('terminate_current_process', String, terminate)
    balance_board_start()
    face_tracking_start()
    rospy.on_shutdown(on_shutdown)
    rospy.spin()

`)]);
    group("ros_node_march", "原地踏步", "原地踏步.py", "独立 ROS 案例", "6f5399a1a8bb77cccce5a51e729028b9463fc1a44751be177f16d5a5038ae73c", [original("原地踏步", "原地踏步.py", "", String.raw`#!/usr/bin/env python
# coding=utf-8
import os

os.system('. ~/robot_ros_application/catkin_ws/devel/setup.sh && rosrun ros_actions_node march_on_the_spot.py')`)]);
    group("ros_node_walk_s", "S 形曲线行走", "S形曲线行走案例.py", "独立 ROS 案例", "f65f80e1823d5d0a1574f7f42f4c23399657440ba162e2b00fc8234b5d139b64", [original("S 形曲线行走", "S形曲线行走案例.py", "Walking.start", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-

import sys
import math
import time
import tty
import termios

import rospy
import rospkg

from std_msgs.msg import *
from lejulib import terminate

sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
import motion.bodyhub_client as bodycli


class Action(object):
    '''
    robot action
    '''

    def __init__(self, name, ctl_id):
        rospy.init_node(name, anonymous=True)
        time.sleep(0.2)
        rospy.on_shutdown(self.__ros_shutdown_hook)

        self.bodyhub = bodycli.BodyhubClient(ctl_id)

    def __ros_shutdown_hook(self):
        if self.bodyhub.reset() == True:
            rospy.loginfo('bodyhub reset, exit')
        else:
            rospy.loginfo('exit')

    def bodyhub_ready(self):
        if self.bodyhub.ready() == False:
            rospy.logerr('bodyhub to ready failed!')
            rospy.signal_shutdown('error')
            time.sleep(1)
            exit(1)

    def bodyhub_walk(self):
        if self.bodyhub.walk() == False:
            rospy.logerr('bodyhub to walk failed!')
            rospy.signal_shutdown('error')
            time.sleep(1)
            exit(1)

    def start(self):
        print 'action start'


class Walking(Action):
    def __init__(self):
        super(Walking, self).__init__('walk_s_route', 2)
        rospy.Subscriber('terminate_current_process', String, terminate)

    def walk_s_route(self):
        for i in range(0, 5):
            self.bodyhub.walking(0.0, 0.0, 12.0)
        for i in range(0, 16):
            self.bodyhub.walking(0.07, 0.0, -7.5)
        for i in range(0, 16):
            self.bodyhub.walking(0.07, 0.0, 7.5)
        for i in range(0, 5):
            self.bodyhub.walking(0.0, 0.0, -12.0)
        self.bodyhub.wait_walking_done()

    def start(self):
        self.bodyhub_walk()
        self.walk_s_route()
        rospy.signal_shutdown('exit')


if __name__ == '__main__':
    Walking().start()
`)]);
    group("ros_node_stair_course", "上楼梯案例", "上楼梯案例.py", "独立 ROS 案例", "c3e6237aaa68b2608bbca96a542fa8ffd17701eee2c744392201231a22aa6ab6", [original("上楼梯案例", "上楼梯案例.py", "main", String.raw`#!/usr/bin/env python
# coding=utf-8
import os
import rospy
from lejulib import *
import subprocess

def main():
    rospy.init_node("up_stair",anonymous=False)
    rospy.Subscriber('terminate_current_process', String, terminate)

    try:
        process = subprocess.Popen("cd ~/robot_ros_application/catkin_ws/src/ros_actions_node/scripts && ./run_stair.sh",shell=True)
        
        def shutdown():
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        rospy.on_shutdown(shutdown)
        process.wait()
        
    except Exception as err:
        serror(err)

    # finally:
    #     finishsend()

if __name__ == '__main__':
    main()
`)]);
    group("ros_node_stair_approach", "定位楼梯", "climb_stairs.py", "独立 ROS 案例", "b176b2d4cb8126c2f2c4f1525d5bc4a0b48cbaa9f4c8c433cee799dba74de7be", [original("定位楼梯", "climb_stairs.py", "NearStairs.start", String.raw`#!/usr/bin/python
# -*- coding: utf-8 -*-
import cv2
import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge, CvBridgeError
import numpy as np
import threading
import time
import math
from lejufunc import client_walk
from motion.motionControl import SetBodyhubStatus, SetBodyhubTo_walking
from ik_module_climbstairs import ClimbStairs

WIDTH = 320
HEIGHT = 240
GAIT_RANGE = 0.05
ROTATION_RANGE = 10.0
Control_ID = 6
SLOP_ANGLE = 6


color_range = {
    'red': [(160, 51, 51), (179, 255, 255)],
    'red2': [(0, 51, 51), (10, 255, 255)],
    'green': [(35, 43, 46), (77, 255, 255)],
}


class NearStairs(threading.Thread):
    def __init__(self):
        super(NearStairs, self).__init__()
        self.bridge = CvBridge()
        self.walker = client_walk.WalkTransfer()
        self.climber = ClimbStairs()
        rospy.Subscriber("/chin_camera/image", Image, self.img_callback)

    def get_img(self):
        img = rospy.wait_for_message("/chin_camera/image", Image, 1)
        try:
            cv_img = self.bridge.imgmsg_to_cv2(img, 'bgr8')
            cv_image = cv2.resize(cv_img, (0, 0), fx=0.5, fy=0.5)
        except CvBridgeError as err:
            print(err)
        else:
            return cv_image[:110, :]

    def slow_walk(self, direction, gait=None, stepnum=None, angle=None):
        """
        :param direction: "forward" ,"backward", "left", "right"  or "rotation"
        :param gait: max:0.07
        :param stepnum: int num
        :param angle: degree
        :return:
        """
        array = [0.0, 0.0, 0.0]
        if direction == "forward":
            array[0] = gait
        elif direction == "backward":
            array[0] = -1 * gait
        elif direction == "left":
            array[1] = 0.8 * gait
        elif direction == "right":
            array[1] = -0.8 * gait
        elif direction == "rotation":
            array[2] = ROTATION_RANGE if angle > 0 else -1 * ROTATION_RANGE
            stepnum = int(abs(angle) / ROTATION_RANGE)
        else:
            rospy.logerr("error walk direction")
        self.walker.walkingPublish(array, stepnum)
        self.walker.waitForWalkingDone()

    def get_line(self, position, img, color):
        """
        :param position: 'bottom' or 'top'
        :param img: color_image
        :param color: hsv color range such as: [(167, 59, 152), (178, 210, 255)]
        :return: bottom_line points or top_line points
        """
        img = cv2.GaussianBlur(img, (5, 5), 0)
        hsv_img = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        mask = cv2.inRange(hsv_img, np.array(color_range[color][0]), np.array(color_range[color][1]))
        if color == 'red':
            mask2 = cv2.inRange(hsv_img, np.array(color_range['red2'][0]), np.array(color_range['red2'][1]))
            mask = mask | mask2
        mask = cv2.medianBlur(mask, 7)
        image, contours, hierarchy = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        if len(contours) > 0:
            max_area = max(contours, key=cv2.contourArea)
            epsilon = 0.05 * cv2.arcLength(max_area, True)
            approx = cv2.approxPolyDP(max_area, epsilon, True)
            cv2.drawContours(img, [approx], 0, (255, 0, 0), 2)
            approx_list = list(approx)
            approx_after = []
            for i in range(len(approx_list)):
                approx_after.append(approx_list[i][0])
            approx_after = sorted(approx_after, key=lambda x: x[0])
            if position == 'top':
                approx_after = sorted(approx_after, key=lambda x: x[1])
            elif position == 'bottom':
                approx_after = sorted(approx_after, key=lambda x: x[1], reverse=True)
            if approx_after[0][0] > approx_after[1][0]:
                approx_after[0], approx_after[1] = approx_after[1], approx_after[0]
            return approx_after[0], approx_after[1]
        else:
            return None

    def get_slope(self, line_list):
        x1, y1 = line_list[0]
        x2, y2 = line_list[1]
        if x1 == x2:
            k = -100
        else:
            k = float(y2 - y1) / (x2 - x1)
        return k

    def line_distance(self, line_list):
        x1, y1 = line_list[0]
        x2, y2 = line_list[1]
        dist = float(y1 + y2) / 2
        return dist

    def goto_stairs(self, color, distance, gait, line):
        """
        :param color: such as 'red', 'green', 'blue' ...
        :param distance: distance to line
        :param gait: step size
        :param line: 'bottom' or 'top'
        :return:
        """
        SetBodyhubTo_walking(Control_ID)
        while not rospy.is_shutdown():
            while not rospy.is_shutdown():
                img = self.get_img()
                borderline = self.get_line(line, img, color)
                if not borderline:
                    self.slow_walk("forward", 0.05, 2)
                    continue
                k = self.get_slope(borderline)
                if k > math.tan(-(SLOP_ANGLE - 5) * math.pi / 180):
                    self.slow_walk("rotation", angle=-10)
                elif k < math.tan(-(SLOP_ANGLE + 5) * math.pi / 180):
                    self.slow_walk("rotation", angle=10)
                else:
                    break
            img = self.get_img()
            borderline = self.get_line(line, img, color)
            dist = self.line_distance(borderline)
            if dist < distance:
                self.slow_walk("forward", gait, 1)
            else:
                SetBodyhubStatus(Control_ID, 'stop')
                break

    def run(self):
        self.climb_stairs()

    def climb_stairs(self):
        self.goto_stairs('red', distance=100, gait=0.03, line='bottom')
        self.goto_stairs('green', distance=13, gait=0.02, line='bottom')
        self.climber.toInitPoses()
        self.climber.getposes()
        self.climber.PosPara_wF.Torso_z = -self.climber.leftLegZ
        self.climber.PosPara_wF.Lfoot_y = self.climber.leftLegY
        self.climber.PosPara_wF.Rfoot_y = self.climber.rightLegY
        self.climber.climb_stairs('up')
        self.goto_stairs('green', distance=13, gait=0.02, line='top')
        self.climber.climb_stairs('up')
        self.goto_stairs('red', distance=50, gait=0.02, line='top')
        self.climber.climb_stairs('down')
        self.climber.reset()

    def img_callback(self, img):
        cv_img = self.bridge.imgmsg_to_cv2(img, 'bgr8')
        cv_image = cv2.resize(cv_img, (0, 0), fx=0.5, fy=0.5)
        cv_image = cv_image[:110, :]
        cv2.imshow("cv_image", cv_image)
        bottom_line1 = self.get_line('bottom', cv_image, 'red')
        bottom_line2 = self.get_line('bottom', cv_image, 'green')
        top_line1 = self.get_line('top', cv_image, 'green')
        top_line2 = self.get_line('top', cv_image, 'red')
        if bottom_line1:
            x1, y1 = bottom_line1[0]
            x2, y2 = bottom_line1[1]
            cv2.line(cv_image, (x1, y1), (x2, y2), (255, 0, 0), 2)
        if bottom_line2:
            x3, y3 = bottom_line2[0]
            x4, y4 = bottom_line2[1]
            cv2.line(cv_image, (x3, y3), (x4, y4), (255, 0, 0), 2)
        if top_line1:
            x5, y5 = top_line1[0]
            x6, y6 = top_line1[1]
            cv2.line(cv_image, (x5, y5), (x6, y6), (0, 0, 255), 2)
        if top_line2:
            x7, y7 = top_line2[0]
            x8, y8 = top_line2[1]
            cv2.line(cv_image, (x7, y7), (x8, y8), (255, 255, 0), 2)
        cv2.imshow("line_image", cv_image)
        if cv2.waitKey(1) == ord("q"):
            pass


if __name__ == '__main__':
    rospy.init_node("climb_stairs")
    near_stairs = NearStairs()
    near_stairs.start()
    rospy.spin()
`)]);
    group("ros_node_ik_stairs", "逆运动学上下楼梯", "ik_module_climbstairs.py", "独立 ROS 案例", "6567fda7086fe101bdbefe8c1092ee41f365a58666b8f95ebf3a587d6f55fc42", [original("逆运动学上下楼梯", "ik_module_climbstairs.py", "ClimbStairs.climb_stairs", String.raw`#!/usr/bin/env python
# coding=utf-8
import time
import math
import rospy
from sensor_msgs.msg import MultiDOFJointState
from geometry_msgs.msg import Transform
from ik_lib.paramofposture import ParameterOfPosture
from ik_lib.ikmodulesim import IkModuleSim
from ik_module.msg import PoseArray
from bodyhub.srv import SrvString
from ik_lib.ikmodulesim.CtrlType import CtrlType as C

Shoulder2_X = 0.0
Shoulder2_Y = 0.08138
Shoulder2_Z = 0.18392

Shoulder1_X = 0.00
Shoulder1_Y = 0.00
Shoulder1_Z = 0.00

Elbow1_X = 0.0
Elbow1_Y = 0.07581
Elbow1_Z = 0.0

Wrist1_X = 0.00
Wrist1_Y = 0.08179
Wrist1_Z = 0.0

count = 100

toPosesPub = rospy.Publisher('MediumSize/IKmodule/toPoses', MultiDOFJointState, queue_size=10)


class ClimbStairs(IkModuleSim):
    def __init__(self):
        super(ClimbStairs, self).__init__()

    def waitJointTrajDone(self):
        rospy.wait_for_service('MediumSize/BodyHub/GetStatus', 30)
        client = rospy.ServiceProxy('MediumSize/BodyHub/GetStatus', SrvString)
        while not rospy.is_shutdown():
            response = client.call('get')
            if response.jointQueueSize > 0 or response.poseQueueSize > 0:
                break
        while not rospy.is_shutdown():
            response = client.call('get')
            if response.jointQueueSize == 0 and response.poseQueueSize == 0:
                break
            time.sleep(0.1)

    def toInitPoses(self):
        if self.setstatus() and self.getposes():
            return True
        return False

    def waitPostureDone(self):
        rospy.wait_for_service('MediumSize/BodyHub/GetStatus', 30)
        jointTraj = rospy.ServiceProxy('MediumSize/BodyHub/GetStatus', SrvString)
        rospy.wait_for_service('MediumSize/IKmodule/GetStatus', 30)
        posture = rospy.ServiceProxy('MediumSize/IKmodule/GetStatus', SrvString)
        while not rospy.is_shutdown():
            response1 = jointTraj.call('get')
            response2 = posture.call('get')
            if (response1.jointQueueSize == 0 and response1.poseQueueSize == 0) and response2.poseQueueSize == 0:
                break
            time.sleep(0.1)

    def body_motion(self, type, value, count=300):
        """
        Args:
            - type: Ctrl_Type, or [Ctrl_Type]
            - value: list, or two dim list. RPY, xyz.
            - count: int. times of division

        """
        if not (isinstance(type, list) or isinstance(type, tuple)):
            type = [type]
            value = [value]

        d = {}

        for t, diff in zip(type, value):
            if isinstance(t.key(), str):
                d[t.key()] = diff
            else:
                for key, dif in zip(t.key(), diff):
                    d[key] = dif

        for index in range(count):
            for k, v in d.items():
                setattr(self.PosPara_wF, k, getattr(self.PosPara_wF, k) + v * 1.0 / count)

            poseArrayMsg = PoseArray()
            poseArrayMsg.poses.append(self.getleftlegPosMsg())
            poseArrayMsg.poses.append(self.getrightlegPosMsg())
            poseArrayMsg.poses.append(self.getleftarmPosMsg())
            poseArrayMsg.poses.append(self.getrightarmPosMsg())
            poseArrayMsg.controlId = 6
            self.targetPosesPub.publish(poseArrayMsg)

        rospy.loginfo("waitPostureDone...")
        self.waitPostureDone()

    def climb_stairs(self, direction):
        """
        Args:
            - direction: 'up' or 'down'
        """
        if self.toInitPoses():
            self.getposes()
            if direction == 'up':
                self.body_motion(C.Torso, [0, 0, 0, 0, 0.0, -0.04])  # 重心下降 4cm
                self.body_motion(C.Torso_y, 0.12)  # 重心向左腿偏移 12cm
                self.body_motion(C.Rfoot, [0, 0, 0, 0, 0.0, 0.05])  # 右腿向上移动 5cm
                self.body_motion([C.Torso, C.Rfoot],
                                 [[0, -math.pi / 8, 0, 0.0, 0, 0], [0, 0, 0, 0.20, 0.0, 0.0]])  # 右腿向前20cm
                self.body_motion([C.Torso, C.Rfoot],
                                 [[0, math.pi / 8, 0, 0.08, -0.12, 0.0], [0, 0, 0, 0, 0.0, -0.02]])  # 右腿下2cm

                self.body_motion([C.Torso, C.Lfoot], [[math.pi / 8, math.pi / 6, 0, 0.16, -0.10, 0.05],
                                                      [0, -math.pi / 6, 0, 0.06, 0.0, 0.14]])  # 抬左腿1
                self.body_motion([C.Torso, C.Lfoot], [[0.0, -math.pi / 9, 0, -0.04, 0.0, 0.0],
                                                      [0, math.pi / 6, 0, 0.14, 0.0, -0.05]])  # 左腿向前20cm
                self.body_motion([C.Torso, C.Lfoot],
                                 [[-math.pi / 8, -math.pi / 18, 0, 0, 0.10, 0.02], [0, 0, 0, 0.0, 0.0, -0.06]])  # #复原

            elif direction == 'down':
                self.body_motion(C.Torso_z, -0.05)  # 重心下降 5cm
                self.body_motion(C.Torso_y, 0.12)  # 重心向左腿偏移 12cm
                self.body_motion(C.Rfoot, [0, 0, 0, 0, 0.0, 0.01])  # 右腿向上移动 1cm
                self.body_motion([C.Torso, C.Rfoot],
                                 [[0, -math.pi / 8, 0, 0.0, 0, 0], [0, 0, 0, 0.14, 0.0, 0.0]])  # 右腿向前14cm
                self.body_motion([C.Torso, C.Rfoot],
                                 [[0, 0, 0, 0.0, 0.0, 0.0], [0, -math.pi / 8, 0, 0, 0.0, 0.0]])  # 右脚向上旋转
                self.body_motion([C.Torso, C.Rfoot], [[0, math.pi / 8, 0, 0.12, -0.22, -0.02],
                                                      [0, math.pi / 8, 0, 0.0, 0.0, -0.04]])  # 重心移右腿
                self.body_motion([C.Torso, C.Lfoot], [[0, 0, 0, 0.02, 0.0, 0], [0, 0, 0, 0.14, 0.0, 0.01]])  # 左腿向前14cm
                self.body_motion([C.Torso, C.Lfoot], [[0, 0, 0, 0.0, 0.10, 0.04], [0, 0, 0, 0.0, 0.0, -0.04]])  # 复原


if __name__ == '__main__':
    rospy.init_node('climb_stairs', anonymous=True)
    time.sleep(0.2)
    climb_stairs = ClimbStairs()


    def shut_down():
        climb_stairs.reset()

    rospy.on_shutdown(shut_down)

    # start the simulation once
    climb_stairs.climb_stairs('up')
`)]);
    group("ros_node_red_ball_case", "踢红球（含追球）", "踢红球案例.py", "独立 ROS 案例", "df4598e88885e253c9b30bffbd2b03f8c2441a9128a6f1fdc13cc9139fceb979", [original("踢红球（含追球）", "踢红球案例.py", "KickBall.start", String.raw`#!/usr/bin/env python
# -*- coding: utf-8 -*-

import sys
import math
import time
import rospy
import rospkg
import numpy as np
import cv2 as cv
from cv_bridge import *
from std_msgs.msg import *
from sensor_msgs.msg import *
from lejulib import terminate

sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
import motion.bodyhub_client as bodycli
import vision.imageProcessing as imgPrcs
import algorithm.pidAlgorithm as pidAlg
from lejufunc import client_action
from motion.motionControl import SetBodyhubTo_setStatus, ResetBodyhub
from action import kickball_frame


BALL_GOAL_POS = [240.0, 260.0, 260.0]

# HSV阈值
lowerOrange = np.array([15, 100, 100])
upperOrange = np.array([25, 255, 255])
lowerCyan = np.array([80, 100, 100])
upperCyan = np.array([95, 255, 255])
lowerRed = np.array([0, 192, 96])
upperRed = np.array([20, 255, 240])

class Action(object):
    '''
    robot action
    '''

    def __init__(self, name, ctl_id):
        rospy.init_node(name, anonymous=True)
        time.sleep(0.2)
        rospy.on_shutdown(self.__ros_shutdown_hook)

        self.bodyhub = bodycli.BodyhubClient(ctl_id)

    def __ros_shutdown_hook(self):
        if self.bodyhub.reset() == True:
            rospy.loginfo('bodyhub reset, exit')
        else:
            rospy.loginfo('exit')

    def bodyhub_ready(self):
        if self.bodyhub.ready() == False:
            rospy.logerr('bodyhub to ready failed!')
            rospy.signal_shutdown('error')
            time.sleep(1)
            exit(1)

    def bodyhub_walk(self):
        if self.bodyhub.walk() == False:
            rospy.logerr('bodyhub to walk failed!')
            rospy.signal_shutdown('error')
            time.sleep(1)
            exit(1)

class KickBall(Action):
    def __init__(self, argv):
        super(KickBall, self).__init__('kick_ball', 2)
        rospy.Subscriber('terminate_current_process', String, terminate)

        if len(argv) > 1 and argv[1] == 'sim':
            self.__run_type = 0
            self.__ball = imgPrcs.ColorObject(lowerOrange, upperOrange)
            self.__hole = imgPrcs.ColorObject(lowerCyan, upperCyan)
            image_topic = '/sim/camera/UVC/colorImage'
        else:
            self.__run_type = 1
            self.__ball = imgPrcs.ColorObject(lowerRed, upperRed)
            self.__hole = imgPrcs.ColorObject(lowerCyan, upperCyan)
            image_topic = '/chin_camera/image'

        self.__cv_bridge = CvBridge()
        self.__img_origin = np.zeros((640, 480, 3), np.uint8)
        self.__fps_time = 0
        rospy.Subscriber(image_topic, Image, self.__image_callback)

        self.__pid_x = pidAlg.PositionPID(p=0.0008)
        self.__pid_y = pidAlg.PositionPID(p=0.0003)
        self.__pid_a = pidAlg.PositionPID(p=0.09)
        self.__err_threshold = [20.0, 20.0, 20.0]

    def __image_callback(self, msg):
        try:
            self.__img_origin = self.__cv_bridge.imgmsg_to_cv2(msg, 'bgr8')
        except CvBridgeError as err:
            rospy.logerr(err)

        if False:
            t0 = time.time()
            imgPrcs.putVisualization(self.__img_origin, self.__ball.detection(self.__img_origin))
            t1 = time.time()
            fps = 1.0/(time.time() - self.__fps_time)
            self.__fps_time = time.time()
            imgPrcs.putTextInfo(self.__img_origin, fps, (t1-t0)*1000)
            cv.imshow("image window", self.__img_origin)
            cv.waitKey(1)

    def goto_ball(self, goal_pos):
        while not rospy.is_shutdown():
            result = self.__ball.detection(self.__img_origin)
            if result['find'] != False:
                xError = goal_pos[0] - result['Cy']
                yError = goal_pos[1] - result['Cx']
                aError = goal_pos[2] - result['Cx']
                if (abs(xError) < self.__err_threshold[0]) and (abs(yError) < self.__err_threshold[1]) and (abs(aError) < self.__err_threshold[2]):
                    break
                xLength = self.__pid_x.run(xError)
                yLength = self.__pid_y.run(yError)
                aLength = self.__pid_a.run(aError)
                self.bodyhub.walking_the_distance(xLength, yLength, aLength)
                self.bodyhub.wait_walking_done()
            else:
                rospy.logwarn('no ball found!')
                time.sleep(0.5)

    def prepare_kick(self, goal_pos):
        while not rospy.is_shutdown():
            result1 = self.__ball.detection(self.__img_origin)
            result2 = self.__hole.detection(self.__img_origin)
            if (result1['find'] != False) and (result2['find'] != False):
                xError = goal_pos[0] - result1['Cy']
                yError = goal_pos[1] - result1['Cx']
                aError = goal_pos[2] - result2['Cx']
                if (abs(xError) < self.__err_threshold[0]) and (abs(yError) < self.__err_threshold[1]) and (abs(aError) < self.__err_threshold[2]):
                    break
                xLength = self.__pid_x.run(xError)
                yLength = self.__pid_y.run(yError)
                aLength = self.__pid_a.run(aError)
                self.bodyhub.walking_the_distance(xLength, yLength, aLength)
                self.bodyhub.wait_walking_done()

    def kick(self):
        id = 2
        SetBodyhubTo_setStatus(id)
        kick_ball_points_musics, kick_ball_points_frames = kickball_frame.kick_ball()
        client_action.custom_action(kick_ball_points_musics, kick_ball_points_frames)
        ResetBodyhub()

    def start(self):
        if self.__run_type == 0:
            self.bodyhub_walk()
            self.goto_ball([330.0, 320.0, 320.0])
            self.prepare_kick([360.0, 280.0, 285.0])
            self.bodyhub_ready()
            self.kick()
        else:
            self.bodyhub_walk()
            self.goto_ball(BALL_GOAL_POS)
            self.bodyhub_ready()
            self.kick()


if __name__ == '__main__':
    KickBall(sys.argv).start()
`)]);
    group("ros_node_avoid_obstacles", "避障", "避障案例.py", "独立 ROS 案例", "0bd18dc1658430f470c97e27e3330d9eff1cbbe750e3e4d8e9d714bd0a596f04", [original("避障", "避障案例.py", "", String.raw`#!/usr/bin/python
# coding=utf-8
import rospy
from cv_bridge import CvBridge
from sensor_msgs.msg import Image
from lejulib import *
import numpy as np
from motion.motionControl import *

GAIT_RANGE = 0.05
ROTATION_RANGE = 10.0
ROI = (100, 100)


def slow_walk(direction, stepnum=1, angle=None):
    """
    :param direction: "forward" ,"backward" or "rotation"
    :param stepnum: int num
    :return:
    """
    array = [0.0, 0.0, 0.0]
    if direction == "forward":
        array[0] = GAIT_RANGE
    elif direction == "backward":
        array[0] = -1 * GAIT_RANGE
    elif direction == "rotation":
        array[2] = ROTATION_RANGE if angle > 0 else -1 * ROTATION_RANGE
        stepnum = int(abs(angle) / ROTATION_RANGE)
    else:
        rospy.logerr("error walk direction")
    for _ in range(stepnum):
        SendGaitCommand(array[0], array[1], array[2])


def move(mean_distance):
    print(mean_distance)
    if mean_distance < 150:
        print("离得太近了，我识别不到了。")
        return
    elif mean_distance > 1000:
        print("前方障碍物比较远，我可以走的快一些")
        slow_walk("forward", 4)
    elif mean_distance > 500:
        print("我准备往前走了。")
        slow_walk("forward", 1)
    elif mean_distance < 250:
        print("有点近，我需要后退一下")
        slow_walk("backward", 1)
    else:
        print("前方有障碍物，我准备右转30度")
        slow_walk("rotation", angle=-30)
    WaitForWalkingDone()


def callback(image):
    cv_image = bridge.imgmsg_to_cv2(image, "16UC1")

    cv_image = np.array(cv_image)
    height, width = cv_image.shape
    roi_image = cv_image[height / 2 - ROI[1] / 2: height / 2 + ROI[1] / 2,
                         width / 2 - ROI[0] / 2: width / 2 + ROI[0] / 2]
    mean_distance = roi_image.mean()
    return mean_distance


if __name__ == "__main__":
    rospy.init_node('roban_avoidance')
    rospy.Subscriber('terminate_current_process', String, terminate)
    bridge = CvBridge()
    topic = "/camera/depth/image_rect_raw"
    print SetBodyhubTo_walking(2)

    while not rospy.is_shutdown():
        means_distance = []
        for _ in range(5):
            means_distance.append(
                callback(rospy.wait_for_message(topic, Image)))
        move(sum(means_distance) / len(means_distance))
`)]);
    group("ros_node_botec", "BOTEC 演示关卡", "BOTEC演示关卡案例.py", "独立 ROS 案例", "a21abaf831c01401b1c680c2162bed582ab059a3607cf2c0416f1cf0d2aa416d", [original("BOTEC 演示关卡", "BOTEC演示关卡案例.py", "main", String.raw`#!/usr/bin/env python
# coding=utf-8
import os
from lejulib import *
import time

def main():
    node_initial()

    try:
        # os.system('cd ~/robot_ros_application/catkin_ws/src/ros_actions_node/scripts/shell && ./botec.sh')
        # os.system(os.environ['/home/lemon/robot_ros_application/catkin_ws/devel/setup.sh'])
        os.system('cd ~/robot_ros_application/catkin_ws/src/ros_actions_node/scripts/shell && ./slam_node.sh')
        os.system('. /home/lemon/robot_ros_application/catkin_ws/devel/setup.sh && roslaunch ar_track_alvar roban_chin_camera.launch &')
        os.system('. /home/lemon/robot_ros_application/catkin_ws/devel/setup.sh && rosrun ros_actions_node pose_board_company.py')
        os.system('rosnode kill /RGBD')
        os.system('cd /home/lemon/robot_ros_application/catkin_ws/src/ros_actions_node/scripts/shell && ./stair_node.sh')
        os.system('rosnode kill /action_node')
        os.system('. /home/lemon/robot_ros_application/catkin_ws/devel/setup.sh && rosrun ros_actions_node to_pile_company.py')
        os.system('cd /home/lemon/robot_ros_application/catkin_ws/src/ros_actions_node/scripts/shell && ./pile_node.sh')
        os.system('rosnode kill $(rosnode list | grep color_detect)')
        os.system('rosnode kill /chin/ar_track_alvar')
        os.system('rosnode kill /action_node')

    except Exception as err:
        serror(err)

    finally:
        finishsend()

if __name__ == '__main__':
    main()
`)]);
    group("ros_node_door", "通过门", "door.py", "独立 ROS 案例", "d3b8e643e593223f0188eb9f4569b58e41abb3fba6a7b2c2dfe0c7b41e5150f6", [original("通过门", "door.py", "", String.raw`#!/usr/bin/python
# coding=utf-8

import rospy
from sensor_msgs.msg import Image
from cv_bridge import CvBridge
from std_msgs.msg import Float64MultiArray 
import cv2 as cv
import numpy as np 
from motion.motionControl import SendGaitCommand, WaitForWalkingDone, WalkTheDistance, SetBodyhubTo_walking
import math
import time

BLUE_HSV = ((78, 43, 46), (124, 255, 255))
BLACK_HSV = ((0, 0, 0), (180, 255, 46))

# 障碍物可以出现在的最低点，即最大 Y 值
LAND_MAX_Y = 180

# 可跨越宽度像素值
GO_WIDTH = 350
CENTER_DIFF = 40

# 机器人中点到边线的最大距离 cm
ROBOT_CENTER_DIFF = 15

# 地板的宽度 cm
FLOOR_WIDTH = 80

IMAGE_WIDTH = 640
IMAGE_HEIGHT = 480


def get_chin_image():
    chin_topic = "/chin_camera/image"
    image = rospy.wait_for_message(chin_topic, Image)
    bridge = CvBridge()
    image = bridge.imgmsg_to_cv2(image, "bgr8")
    src_point = np.float32(((218, 0), (200, 240), (484, 0), (494, 240)))
    dst_point = np.float32(((200, 0), (200, 240), (494, 0), (494, 240)))
    matrix = cv.getPerspectiveTransform(src_point, dst_point)
    image = cv.warpPerspective(image, matrix, image.shape[1::-1])
    # cv.imshow("src", img)
    return image[:240]


def get_eye_image():
    topic = "/camera/color/image_raw"
    image = rospy.wait_for_message(topic, Image)
    bridge = CvBridge()
    image = bridge.imgmsg_to_cv2(image, "bgr8")
    return image

def get_eye_depth_image():
    topic = "/camera/depth/image_rect_raw"
    image = rospy.wait_for_message(topic, Image)
    bridge = CvBridge()
    image = bridge.imgmsg_to_cv2(image, "16UC1")
    return image


class Door():
    def __init__(self, get_chin_image, get_eye_image, get_eye_depth_image):
        self.get_chin_image = get_chin_image
        self.get_eye_image = get_eye_image
        self.get_eye_depth_image = get_eye_depth_image
        self.start()

    def image_to_blue(self):
        image = self.get_eye_image()
        binary = cv.cvtColor(image, cv.COLOR_BGR2HSV)
        binary = cv.inRange(binary, BLUE_HSV[0], BLUE_HSV[1])
        return image, binary

    def image_to_black(self):
        image = self.get_chin_image()
        binary = cv.cvtColor(image, cv.COLOR_BGR2HSV)
        binary = cv.inRange(binary, BLACK_HSV[0], BLACK_HSV[1])
        return image, binary

    def get_distance(self):
        image, binary = self.image_to_blue()
        depth_image = self.get_eye_depth_image()
        print(depth_image.shape)
        cv.imshow("image", image)
        cv.imshow("binary", binary)
        cv.waitKey(1)
        image = depth_image[binary == 255]
        image = image[image != 0]
        image = image[image < 800]
        return np.sum(image) / image.size

    def find_contours(self):
        _, binary = self.image_to_black()
        _, contours, _ = cv.findContours(binary, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE)
        contours = [ cv.approxPolyDP(contour, 10, True) for contour in contours if len(cv.approxPolyDP(contour, 10, True)) == 4 ]
        return contours

    def get_wall_scope_x(self):
        contours = self.find_contours()
        if len(contours) == 0:
            return
        contour = contours[0]
        points = [ point[0] for point in contour ]
        p1 = points[0] - points[1]
        width = math.hypot(p1[0], p1[1])
        p2 = points[0] - points[3]
        height = math.hypot(p2[0], p2[1])
        if width > height:
            scope = math.atan(p1[1] * 1.0 / p1[0] ) / math.pi * 180
        else:
            scope = math.atan(p2[1] * 1.0 / p2[0] ) / math.pi * 180

        max_x = max(points, key=lambda n: n[0])[0]
        min_x = min(points, key=lambda n: n[0])[0]
        return scope, (max_x + min_x) / 2




    def start(self):
        SetBodyhubTo_walking(2)
        center_x = 400
        is_center = False
        # WalkTheDistance(0.50, 0, 0)
        import time
        while not rospy.is_shutdown():
            # 获取边线 如果没有，则往边上挪挪
            time.sleep(2)
            if is_center == False:
                wall_par = self.get_wall_scope_x()
                if wall_par == None:
                    WalkTheDistance(0, 0.10, 0)
                    continue
                scope, mid_x = wall_par
                center_x = 320 - mid_x
                angle = scope
                symbol = 1 if angle > 0 else -1
                angle = (90 - angle * symbol) * symbol
                if angle < -5 or angle > 5:
                    print("", angle)
                    WalkTheDistance(0, 0, angle)
                    continue
            
                distance = self.get_distance()
                print(distance)
                if distance == 0:
                    WalkTheDistance(0.10, 0, 0)
                elif distance > 250:
                    WalkTheDistance((distance - 250) / 1000.0, 0, 0)
                else:
                    WalkTheDistance(0, -(400 - center_x) / 1000.0, 0)
                    WalkTheDistance(0.40, 0, 0)
                    break



            print self.get_distance()

            # print("exit")
            # return


        
if __name__ == "__main__":
    rospy.init_node("landmine_node")

    a = np.array([1,2,3,4,5])
    # print a[a==2].size
    Door(get_chin_image, get_eye_image, get_eye_depth_image)
    rospy.spin()
    `)]);
    group("ros_node_hurdle", "跨越障碍", "hurdle.py", "独立 ROS 案例", "22d6bc0c98ede16c19dee2fcf5b365faa203036e604fc7054bc2111952e02afb", [original("跨越障碍", "hurdle.py", "Hurdle.main", String.raw`#!/usr/bin/env python
# coding=utf-8
import time
import math
import rospy
from sensor_msgs.msg import MultiDOFJointState

from ik_lib.ikmodulesim import IkModuleSim
from bodyhub.srv import SrvString

from ik_lib.ikmodulesim.CtrlType import CtrlType as C



toPosesPub = rospy.Publisher(
    'MediumSize/IKmodule/toPoses', MultiDOFJointState, queue_size=10)

class Hurdle(IkModuleSim):
    def __init__(self):
        super(Hurdle, self).__init__()

    def waitJointTrajDone(self):
        rospy.wait_for_service('MediumSize/BodyHub/GetStatus', 30)
        client = rospy.ServiceProxy('MediumSize/BodyHub/GetStatus', SrvString)
        while not rospy.is_shutdown():
            response = client.call('get')
            if response.jointQueueSize > 0 or response.poseQueueSize > 0:
                break
        while not rospy.is_shutdown():
            response = client.call('get')
            if response.jointQueueSize == 0 and response.poseQueueSize == 0:
                break
            time.sleep(0.1)

    def toInitPoses(self):
        if self.setstatus() and self.getposes():
            return True
        return False

    def waitPostureDone(self):
        rospy.wait_for_service('MediumSize/BodyHub/GetStatus', 30)
        jointTraj = rospy.ServiceProxy(
            'MediumSize/BodyHub/GetStatus', SrvString)
        rospy.wait_for_service('MediumSize/IKmodule/GetStatus', 30)
        posture = rospy.ServiceProxy(
            'MediumSize/IKmodule/GetStatus', SrvString)
        while not rospy.is_shutdown():
            response1 = jointTraj.call('get')
            response2 = posture.call('get')
            if (response1.jointQueueSize == 0 and response1.poseQueueSize == 0) and response2.poseQueueSize == 0:
                break
            time.sleep(0.1)

    def main(self):
        if self.setstatus() and self.getposes():
            self.PosPara_wF.Torso_z = -self.leftLegZ
            self.PosPara_wF.Lfoot_y = self.leftLegY
            self.PosPara_wF.Rfoot_y = self.rightLegY

            self.body_motion(C.Torso, [math.pi / 12, -math.pi / 12, 0 ,0, -0.08, -0.05])
            self.body_motion(C.Lfoot, [0, 0, 0, 0, 0.05, 0.09])
            self.body_motion(C.Lfoot, [0, 0, 0, 0.20, -0.03, 0])
            self.body_motion([C.Lfoot, C.Torso], [[0, -math.pi / 6, 0, 0, 0, -0.045], [-math.pi / 12, 0, math.pi / 12, 0.04, 0.02, 0.03]])
            self.body_motion([C.Lfoot, C.Torso], [[0, math.pi / 12, 0, 0, 0, -0.025], [0, 0, 0, 0.02, 0.02, -0.02]])
            self.body_motion([C.Lfoot, C.Torso], [[0, math.pi / 12, 0, 0, 0, -0.02], [0, 0, 0, 0.04, 0.04, -0.01]])
            self.body_motion(C.Torso, [0, math.pi / 6, 0, 0.03, 0.03, 0])
            self.body_motion([C.Rfoot, C.Torso], [[0, math.pi / 12, 0, 0, 0, 0.03], [0, 0, 0, 0.03, 0.03, 0.0]])
            self.body_motion([C.Rfoot, C.Torso], [[0, math.pi / 12, 0, 0, 0, 0.03], [0, 0, 0, 0.03, 0.03, 0.0]])
            self.body_motion([C.Rfoot, C.Torso], [[0, -math.pi / 12, 0, 0, 0, 0.05], [0, 0, math.pi / 12, 0, 0, 0.03]])
            self.body_motion(C.Rfoot, [0, 0, 0, 0.20, -0.04, 0.0], 300)
            self.body_motion(C.Rfoot, [0, -math.pi / 12, 0, 0, 0.04, -0.09])
            self.reset()



if __name__ == '__main__':

    hurdle = Hurdle()
    def rosShutdownHook():
        hurdle.reset()
        rospy.signal_shutdown('node_close')

    rospy.init_node('hurdles', anonymous=True)

    rospy.on_shutdown(rosShutdownHook)

    hurdle.main()
`)]);
    group("ros_node_narrow_bridge", "通过窄桥", "walk_narrow_bridge.py", "独立 ROS 案例", "2788f982e39eac844dd01ef65ab88220b7920c030681510991d924ff529c2972", [original("通过窄桥", "walk_narrow_bridge.py", "WalkNarrowBridge.start", String.raw`#!/usr/bin/python
# -*- coding: utf-8 -*-
import rospy
import math
from motion.motionControl import SetBodyhubStatus, SetBodyhubTo_walking
from climb_stairs import NearStairs

Control_ID = 6
SLOP_ANGLE = 3


class WalkNarrowBridge:
    def __init__(self):
        self.near_line = NearStairs()

    def start(self):
        SetBodyhubTo_walking(Control_ID)
        self.goto_line()
        self.cross_bridge()
        SetBodyhubStatus(Control_ID, 'stop')

    def goto_line(self):
        while not rospy.is_shutdown():
            while not rospy.is_shutdown():
                image = self.near_line.get_img()
                bottom_line = self.near_line.get_line('bottom', image, 'green')
                if not bottom_line:
                    self.near_line.slow_walk("forward", 0.05, 2)
                    continue
                k = self.near_line.get_slope(bottom_line)
                if k > math.tan(-(SLOP_ANGLE - 5) * math.pi / 180):
                    self.near_line.slow_walk("rotation", angle=-10)
                elif k < math.tan(-(SLOP_ANGLE + 5) * math.pi / 180):
                    self.near_line.slow_walk("rotation", angle=10)
                else:
                    break
            image = self.near_line.get_img()
            bottom_line = self.near_line.get_line('bottom', image, 'green')
            dist = self.near_line.line_distance(bottom_line)
            if dist < 100:
                self.near_line.slow_walk("forward", 0.05, 1)
            else:
                break
        while not rospy.is_shutdown():
            image = self.near_line.get_img()
            bottom_line = self.near_line.get_line('bottom', image, 'green')
            if not bottom_line:
                continue
            mid_x = float(bottom_line[0][0] + bottom_line[1][0]) / 2
            if mid_x > 165:
                self.near_line.slow_walk('right', gait=0.03, stepnum=1)
            elif mid_x < 135:
                self.near_line.slow_walk('left', gait=0.03, stepnum=1)
            else:
                self.near_line.slow_walk("forward", 0.05, 1)
                break

    def cross_bridge(self):
        while not rospy.is_shutdown():
            while not rospy.is_shutdown():
                image = self.near_line.get_img()
                top_line = self.near_line.get_line('top', image, 'green')
                bottom_line = self.near_line.get_line('bottom', image, 'green')
                if not top_line or not bottom_line:
                    break
                x1, y1 = top_line[0]
                x2, y2 = bottom_line[0]
                diff = x2 - x1
                if x2 > 100:
                    self.near_line.slow_walk('right', gait=0.03, stepnum=1)
                elif x2 < 72:
                    self.near_line.slow_walk('left', gait=0.03, stepnum=1)
                else:
                    if diff < -10:
                        self.near_line.slow_walk("rotation", angle=-10)  # turn right
                    elif diff > 0:
                        self.near_line.slow_walk("rotation", angle=10)  # turn left
                    else:
                        break
            image = self.near_line.get_img()
            top_line = self.near_line.get_line('top', image, 'green')
            if top_line[0][1] < 15:
                self.near_line.slow_walk('forward', gait=0.05, stepnum=2)
            elif top_line[0][1] < 40:
                self.near_line.slow_walk('forward', gait=0.03, stepnum=1)
            else:
                self.near_line.slow_walk('forward', gait=0.06, stepnum=6)
                break


if __name__ == '__main__':
    rospy.init_node("walk_narrow_bridge")
    cross_bridge = WalkNarrowBridge()
    cross_bridge.start()

`)]);
    group("ros_node_integrated", "综合应用", "integrated_apply.py", "独立 ROS 案例", "64429579ea1e3d55b5a7fb31a1e7d6b63fcf4fa4bdc6d612eaab808b9faadc70", [original("综合应用", "integrated_apply.py", "main", String.raw`#!/usr/bin/python
# coding=utf-8
import os
import json
import rospy
import subprocess
import time
from std_msgs.msg import String
from bodyhub.srv import *  # for SrvState.srv
from lejulib import *
from ros_face_node.srv import FaceDetect
from ros_fruit_node.srv import FruitCognition
GAIT_RANGE = 0.05
ROTATION_RANGE = 10.0
FACE_CENTER_X = 160
FACE_CENTER_Y = 120
FACE_THRESHOLD_FORWARD = 5000
FACE_THRESHOLD_BACKWARD = 10000
Walker = client_walk.WalkTransfer()


def slow_walk(direction, stepnum=None, angle=None):
    """
    :param direction: "forward" ,"backward" or "rotation"
    :param stepnum: int num
    :return:
    """
    array = [0.0, 0.0, 0.0]
    if direction == "forward":
        array[0] = GAIT_RANGE
    elif direction == "backward":
        array[0] = -1 * GAIT_RANGE
    elif direction == "rotation":
        array[2] = ROTATION_RANGE if angle > 0 else -1*ROTATION_RANGE
        stepnum = int(abs(angle) / ROTATION_RANGE)
    else:
        rospy.logerr("error walk direction")
    Walker.walkingPublish(array,stepnum)
    Walker.waitForWalkingDone()


def getfile(fname):
    """

    :param fname:
    :return:
    """
    return os.path.join(os.environ['HOME'], 'Music', 'greetings', fname)


def get_angle_value(angle):
    """

    :param angle: the angle from micarrays
    :return: [-180.0 , 180.0]
    """
    angle = 300.0 - angle
    if angle > 180.0 and angle <= 300.0:
        angle = angle - 360.0
        return angle
    else:
        return angle

def facelocation():
    """

    :return:
    """
    rospy.wait_for_service('ros_face_node/face_detect')
    client = rospy.ServiceProxy('ros_face_node/face_detect', FaceDetect)
    result = client()
    face_x, face_y, face_area = result.result
    return face_x, face_y, face_area


def facedetect():
    """
    :return:
    """
    result = client_face.face_service()
    target_face = client_face.face_filter(result)
    gender = target_face.get('gender')['type']
    age = target_face.get('age')
    return gender,age


def fruitdetect():
    """
    :return:
    """
    rospy.wait_for_service("ros_fruit_node/fruit_cognition")
    client = rospy.ServiceProxy("ros_fruit_node/fruit_cognition", FruitCognition)
    while not rospy.is_shutdown():
        result = client().result
        print(result)
        if result == "苹果":
            rospy.loginfo("苹果")
            subprocess.check_output(['play', getfile("apple.wav")])
        elif result == "香蕉":
            rospy.loginfo("香蕉")
            subprocess.check_output(['play', getfile("banana.wav")])
        elif result == "橙子":
            rospy.loginfo("橙子")
            subprocess.check_output(['play', getfile("orange.wav")])
        elif result == "梨":
            rospy.loginfo("梨")
            subprocess.check_output(['play', getfile("pear.wav")])
        elif result == "红心火龙果":
            rospy.loginfo("红心火龙果")
            subprocess.check_output(['play', getfile("pitaya.wav")])
        else:
            rospy.loginfo("没有识别到水果，请重新识别一次")
            time.sleep(2)

def walktarget():
    """
    :return:
    """
    while not rospy.is_shutdown():
        face_x,face_y,area = facelocation()
        x_err = FACE_CENTER_X - face_x
        if abs(x_err) > 20:
            angle = ROTATION_RANGE if x_err > 0 else -1*ROTATION_RANGE
            slow_walk("rotation", angle=angle)
        else:
            break


def motowalk(angle):
    """

    :param angle:
    :return:
    """
    angle_value = get_angle_value(angle)
    rospy.loginfo("angle:%s", str(angle_value))
    slow_walk("rotation",angle=angle_value)
    face_x,face_y,area = facelocation()
    while area < FACE_THRESHOLD_FORWARD:
        slow_walk("forward",2)
        walktarget()
        face_x,face_y,area = facelocation()
    while area > FACE_THRESHOLD_BACKWARD:
        slow_walk("backward",2)
        walktarget()
        face_x,face_y,area = facelocation()


def main():
    try:
        node_initial()
        sound_topic = "/micarrays/wakeup"
        msg = rospy.wait_for_message(sound_topic, String)
        data = json.loads(msg.data.replace("'", '"'))
        angle = float(data['angle'])
        Walker.walkingClient("walking")
        motowalk(angle)
        gender,age = facedetect()
        if gender == 'male':
            if age > 30:
                print("hello gentlenman")
                subprocess.check_output(['play', getfile("hello_gentleman.wav")])
            else:
                print("hello xiaogege")
                subprocess.check_output(['play', getfile("hello_xiaogege.wav")])
        else:
            if age > 30:
                print("hello madam")
                subprocess.check_output(['play', getfile("hello_madam.wav")])
            else:
                print("hello xiaojiejie")
                subprocess.check_output(['play', getfile("hello_xiaojiejie.wav")])
        subprocess.check_output(['play', getfile("greeting.wav")])
        fruitdetect()
    except Exception as err:
        serror(err)
    finally:
        finishsend()
        Walker.walkingClient("stop")


if __name__ == '__main__':
    main()`)]);

    // Legacy fixed-distance forward walk kept only so projects saved with the
    // old course group still resolve its source reference. New work uses the
    // native walk_distance block, which validates distance/step and emits
    // walk_forward() instead of calling this function.
    register("walk_distance", "可变距离行走（旧版固定 22 cm）", "walk_distance.py", "walk_distance", String.raw`def walk_distance(distance_cm=22, step_cm=5.5):
    """Walk straight forward by distance_cm using equal steps of at most step_cm."""
    import math
    import rospy
    import rospkg
    import sys
    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
    import motion.bodyhub_client as bodycli
    from motion.motionControl import SetBodyhubTo_setStatus

    if not distance_cm > 0:
        raise ValueError('distance_cm must be positive')
    if not 0 < step_cm <= 7.0:
        raise ValueError('step_cm must be within (0, 7]')
    steps = int(math.ceil(distance_cm / step_cm))
    step_m = distance_cm / steps / 100.0

    body = bodycli.BodyhubClient(2)
    if body.walk() != True:
        raise RuntimeError('BodyHub could not enter walking mode')
    try:
        for _ in range(steps):
            if rospy.is_shutdown():
                raise rospy.ROSInterruptException('ROS shutdown')
            if body.walking(step_m, 0.0, 0.0) != 0:
                raise RuntimeError('Walking command timeout')
        body.wait_walking_done()
    finally:
        restored = SetBodyhubTo_setStatus(2)
    if restored != True:
        raise RuntimeError('BodyHub could not return to ready mode after walking')
`);

    // One medium backward step for the pick/place task library. 5 cm sits in
    // the middle of the course scripts' 2-7 cm step range.
    register("walk_backward", "后退", "walk_backward.py", "walk_backward", String.raw`def walk_backward(step_cm=5.0):
    """Take one backward step with the walking controller."""
    import rospy
    import rospkg
    import sys
    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
    import motion.bodyhub_client as bodycli
    from motion.motionControl import SetBodyhubTo_setStatus

    if not 0 < step_cm <= 7.0:
        raise ValueError('step_cm must be within (0, 7]')
    step_m = -step_cm / 100.0

    body = bodycli.BodyhubClient(2)
    if body.walk() != True:
        raise RuntimeError('BodyHub could not enter walking mode')
    try:
        if rospy.is_shutdown():
            raise rospy.ROSInterruptException('ROS shutdown')
        if body.walking(step_m, 0.0, 0.0) != 0:
            raise RuntimeError('Walking command timeout')
        body.wait_walking_done()
    finally:
        restored = SetBodyhubTo_setStatus(2)
    if restored != True:
        raise RuntimeError('BodyHub could not return to ready mode after walking')
`);
    group("ros_walk_backward", "后退", "walk_backward.py", "取放任务", null, [call("walk_backward")]);

    // Legacy fixed 10-degree left turn kept so projects saved before the
    // adjustable native turn_left block still compile. The action-group entry
    // was removed; the native block now lives in the task-motion library.
    register("turn_left", "左转（固定 10°，旧版）", "turn_left.py", "turn_left", String.raw`def turn_left(angle_deg=10.0):
    """Turn left in place by angle_deg using steps of at most 10 degrees."""
    import math
    import rospy
    import rospkg
    import sys
    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))
    import motion.bodyhub_client as bodycli
    from motion.motionControl import SetBodyhubTo_setStatus

    if not angle_deg > 0:
        raise ValueError('angle_deg must be positive')
    steps = int(math.ceil(angle_deg / 10.0))
    step_deg = angle_deg / steps

    body = bodycli.BodyhubClient(2)
    if body.walk() != True:
        raise RuntimeError('BodyHub could not enter walking mode')
    try:
        for _ in range(steps):
            if rospy.is_shutdown():
                raise rospy.ROSInterruptException('ROS shutdown')
            if body.walking(0.0, 0.0, step_deg) != 0:
                raise RuntimeError('Walking command timeout')
        body.wait_walking_done()
    finally:
        restored = SetBodyhubTo_setStatus(2)
    if restored != True:
        raise RuntimeError('BodyHub could not return to ready mode after walking')
`);
    window.RobanSources = Object.freeze({
        entries: Object.freeze(entries), groups: Object.freeze(groups),
        get: id => functions.get(id),
        fromDigest: digest => byDigest.get(digest)
    });
})();
