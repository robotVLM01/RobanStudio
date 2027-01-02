/* Classic Roban (ROS 1 / BodyHub). The teaching SDK's limits and units are
   documented alongside the source references in README.md. */
(() => {
    "use strict";

    const ranges = [
        [-160, 160], [-75, 30], [-75, 70], [-100, 0], [-43, 62], [-28, 28],
        [-160, 160], [-30, 75], [-70, 75], [0, 100], [-62, 43], [-28, 28],
        [-160, 90], [-85, 28], [-90, 0], [-90, 160], [-28, 85], [0, 90],
        [-35, 0], [0, 35], [-85, 85], [-20, 30],
    ];
    const limits = Object.freeze(Object.fromEntries(
        ranges.map((pair, index) => [index + 1, Object.freeze(pair)])
    ));

    const jointNames = new Map([
        // Shoulder sides/directions were checked on this robot on 2026-12-30.
        [13, "右肩前后摆（13 号）"], [14, "右肩侧摆（14 号）"], [15, "肘部（15 号）"],
        [16, "左肩前后摆（16 号）"], [17, "左肩侧摆（17 号）"], [18, "肘部（18 号）"],
        [19, "右手爪"], [20, "左手爪"],
        [21, "头部转向"], [22, "头部俯仰"],
    ]);

    function jointName(id) {
        return jointNames.get(Number(id)) || "舵机 " + id;
    }

    // Small absolute targets from this robot's shoulder checks, not a calibrated
    // chair/grasp height. Only the selected shoulder pair is ever commanded.
    const graspPreparation = Object.freeze({arm: "right", pitch_deg: -3.2,
        roll_deg: -60.558838, duration_ms: 3000});

    function shoulderTargets(params) {
        requireValue(params.arm === "right" || params.arm === "left", "取物准备的手臂须为 right 或 left");
        const first = params.arm === "right" ? 13 : 16;
        return [{joint_id: first, target_deg: params.pitch_deg},
            {joint_id: first + 1, target_deg: params.roll_deg}];
    }

    function switchGraspArm(params, arm) {
        requireValue(arm === "right" || arm === "left", "取物准备的手臂须为 right 或 left");
        shoulderTargets(params);
        if (arm !== params.arm) {
            params.pitch_deg = -params.pitch_deg;
            params.roll_deg = -params.roll_deg;
            params.arm = arm;
        }
        return params;
    }

    const taskMotionTypes = Object.freeze(["head_yaw", "head_pitch", "gripper"]);

    function taskMotionDefaults(type) {
        requireValue(taskMotionTypes.includes(type), "取放动作类型无效");
        return type === "gripper"
            ? {hand: "right", right_deg: 0, left_deg: 0, duration_ms: 1500}
            : {target_deg: 0, duration_ms: 1000};
    }

    function taskMotionTargets(type, params) {
        requireValue(taskMotionTypes.includes(type) && record(params), "取放动作类型或参数无效");
        if (type !== "gripper") {
            return [{joint_id: type === "head_yaw" ? 21 : 22, target_deg: params.target_deg}];
        }
        requireValue(["right", "left", "both"].includes(params.hand), "夹爪须选择 right、left 或 both");
        return [
            ...(params.hand !== "left" ? [{joint_id: 19, target_deg: params.right_deg}] : []),
            ...(params.hand !== "right" ? [{joint_id: 20, target_deg: params.left_deg}] : [])
        ];
    }

    // In-place left turn uses the walking controller's rotation command, not a
    // servo target. The default is one 10-degree step and can be set to 0-90.
    const turnLeftDefaults = Object.freeze({angle_deg: 10});
    const turnLeftLimits = Object.freeze([0, 90]);

    function checkTurnLeft(params, label) {
        requireValue(record(params) && Object.keys(params).every(key => key === "angle_deg"),
            label + "的左转只能设置角度");
        requireValue(typeof params.angle_deg === "number" && Number.isFinite(params.angle_deg) &&
            params.angle_deg >= turnLeftLimits[0] && params.angle_deg <= turnLeftLimits[1],
            label + "的左转角度须在 0 至 90 度之间");
    }

    // Forward walking with an explicit distance and step. Both are centimetres;
    // the distance must be an exact integer multiple of the step.
    const walkDistanceDefaults = Object.freeze({distance_cm: 22, step_cm: 5.5});
    const walkDistanceLimits = Object.freeze({minDistance: 0, minStep: 0.1, maxStep: 7});

    function checkWalkDistance(params, label) {
        requireValue(record(params) && Object.keys(params).every(key => key === "distance_cm" || key === "step_cm"),
            label + "的可变距离行走只能设置距离和步幅");
        const {distance_cm, step_cm} = params;
        requireValue(typeof distance_cm === "number" && Number.isFinite(distance_cm) &&
            distance_cm >= walkDistanceLimits.minDistance,
            label + "的行走距离须是不小于 " + walkDistanceLimits.minDistance + " cm 的数值");
        requireValue(typeof step_cm === "number" && Number.isFinite(step_cm) &&
            step_cm >= walkDistanceLimits.minStep && step_cm <= walkDistanceLimits.maxStep,
            label + "的步幅须在 " + walkDistanceLimits.minStep + " 至 " + walkDistanceLimits.maxStep + " cm 之间");
        const steps = distance_cm / step_cm;
        requireValue(Math.abs(steps - Math.round(steps)) < 1e-9,
            label + "的行走距离须能被步幅整除（" + distance_cm + " cm ÷ " + step_cm + " cm 不是整数步）");
    }

    function requireValue(condition, message) {
        if (!condition) throw new Error(message);
    }

    function record(value) {
        return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    function nonemptyString(value) {
        return typeof value === "string" && value.trim().length > 0;
    }

    function checkDuration(value, allowZero, label) {
        const minimum = allowZero ? 0 : 1;
        requireValue(Number.isSafeInteger(value) && value >= minimum,
            label + "必须是" + (allowZero ? "非负" : "正") + "整数毫秒");
    }

    function checkMotionTime(value, allowZero, label) {
        checkDuration(value, allowZero, label);
        requireValue(value % 10 === 0, label + "必须对齐 BodyHub 的 10 ms 刻度");
    }

    function timeIncreases(duration, rightOffset, leftOffset) {
        // The x derivative of a cubic is a quadratic Bézier. For endpoint
        // slopes a,c >= 0 and middle coefficient b it is nonnegative exactly
        // when b >= -sqrt(a*c). This also permits valid overlapping handles.
        const a = rightOffset / duration;
        const c = -leftOffset / duration;
        if (a < 0 || c < 0) return false;
        const difference = Math.sqrt(a) - Math.sqrt(c);
        return (a + c + difference * difference) / 2 <= 1 + 4 * Number.EPSILON;
    }

    function checkTarget(id, degree, label) {
        requireValue(Number.isInteger(id) && id >= 1 && id <= 22,
            label + "的舵机编号必须是 1 至 22 的整数");
        const [minimum, maximum] = limits[id];
        requireValue(Number.isFinite(degree) && degree >= minimum && degree <= maximum,
            label + "的 " + id + " 号目标角必须在 " + minimum + "° 至 " + maximum + "° 之间");
    }

    function validateTrackStructure(tracks, label = "动作文件") {
        requireValue(record(tracks) && Object.keys(tracks).length > 0,
            label + "至少需要一条舵机轨迹");
        for (const [key, frames] of Object.entries(tracks)) {
            const id = Number(key);
            requireValue(Number.isInteger(id) && id >= 1 && id <= 22 && String(id) === key,
                label + "的轨迹键必须是舵机编号 1 至 22");
            requireValue(Array.isArray(frames) && frames.length > 0,
                label + "的 " + key + " 号轨迹至少需要一个关键点");
            for (const frame of frames) {
                requireValue(Array.isArray(frame) && frame.length === 3 && frame.every(
                    pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
                ), label + "的关键点必须包含目标、左控制点和右控制点三对数值");
            }
        }
    }

    function checkTracks(tracks, label) {
        validateTrackStructure(tracks, label);
        for (const [key, frames] of Object.entries(tracks)) {
            const id = Number(key);
            let previous;
            let previousRight = 0;
            for (const frame of frames) {
                const [time, degree] = frame[0];
                checkMotionTime(time, true, label + "的关键点时间");
                requireValue(previous === undefined || time > previous,
                    label + "的 " + key + " 号轨迹时间必须严格递增");
                if (time > 0) {
                    // For a delayed first key, play_tracks inserts a zero-time key
                    // with zero offsets at the live starting angle.
                    requireValue(timeIncreases(time - (previous || 0), previousRight, frame[1][0]),
                        label + "的 " + key + " 号舵机在 " + time + " ms 前的控制点使时间轴倒退");
                }
                checkTarget(id, degree, label);
                previous = time;
                previousRight = frame[2][0];
            }
        }
    }

    const comparisons = Object.freeze({"<": "小于", "<=": "小于等于", ">": "大于", ">=": "大于等于"});
    const iterationComparisons = Object.freeze({"==": "等于", "!=": "不等于", ...comparisons});
    // Leave room for the surrounding try/with and the shutdown check on Python 2.
    const maxFlowDepth = 16;

    function branchKeys(type) {
        if (["repeat", "body_lean", "knee_bend"].includes(type)) return ["body"];
        if (type === "if_bool") return ["body", "otherwise"];
        return [];
    }

    function branchName(type, key) {
        return type === "body_lean" ? "前倾后" : type === "knee_bend" ? "屈膝后" : type === "repeat" ? "循环内" : key === "body" ? "满足时" : "否则";
    }

    // Older readers ignore unfamiliar parameters. Mark extended flows so an
    // older compiler will reject the file instead of silently omitting steps.
    function projectVersion(project) {
        const extended = ({type, params: p}) => ["body_lean", "knee_bend"].includes(type) || (type === "repeat" && p.body !== undefined) ||
            (type === "if_bool" && (p.body !== undefined || p.otherwise !== undefined ||
                p.operator !== undefined || p.expected === false));
        return project.version === 2 || Array.from(walkSteps(project.nodes)).some(extended) ||
            project.modules?.some(m => m.nodes && Array.from(walkSteps(m.nodes)).some(extended)) ? 2 : 1;
    }

    // A legacy branch is a single call. Expose the same sequence to the editor
    // without rewriting an opened project or copying a shared definition.
    function branchSteps({type, params: p}, key) {
        if (p[key]) return p[key];
        const module_id = key === "body" ? p.module_id : p.else_module_id;
        if (module_id == null) return [];
        const params = {module_id};
        if (type === "repeat" && p.args) params.args = p.args;
        return [{type: "call_module", params}];
    }

    function* walkSteps(steps) {
        for (const step of steps) {
            yield step;
            for (const key of branchKeys(step.type)) {
                if (step.params[key]) yield* walkSteps(step.params[key]);
            }
        }
    }

    function directReferences(node) {
        const {module_id, else_module_id, condition_id} = node.params;
        if (node.type === "if_bool") return [condition_id, module_id, else_module_id].filter(id => id != null);
        if (["repeat", "call_module", "source_module"].includes(node.type) && module_id != null) return [module_id];
        return [];
    }

    function moduleReferences(node) {
        return Array.from(walkSteps([node])).flatMap(directReferences);
    }

    // Callers of a saved action: visible steps (including nested branches),
    // step-module definitions and Python modules that declare the action ID.
    function actionReferences(project, actionId) {
        const calls = [], moduleCalls = [], pythonModules = [];
        for (const node of project.nodes || []) {
            for (const step of walkSteps([node])) {
                if (step.type === "call_action" && step.params.action_id === actionId) calls.push(step);
            }
        }
        for (const module of project.modules || []) {
            if (module.kind === "python") {
                if ((module.actionIds || []).includes(actionId)) pythonModules.push(module);
                continue;
            }
            for (const node of module.nodes || []) {
                for (const step of walkSteps([node])) {
                    if (step.type === "call_action" && step.params.action_id === actionId)
                        moduleCalls.push({module, step});
                }
            }
        }
        return {calls, moduleCalls, pythonModules};
    }

    function isCondition(module) {
        return module?.kind === "python" && module.returnsValue === true && module.uses?.length === 0;
    }

    function scalar(value) {
        return typeof value === "boolean" || (typeof value === "string" && Array.from(value).length <= 256)
            || (Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER);
    }

    function checkInputs(module) {
        if (module.inputs === undefined) return;
        const names = new Set();
        requireValue(Array.isArray(module.inputs), "模块输入应为列表");
        for (const input of module.inputs) {
            requireValue(record(input) && nonemptyString(input.name) && /^[a-zA-Z_]\w*$/.test(input.name)
                && !input.name.startsWith("__") && input.name !== "robot" && !names.has(input.name)
                && scalar(input.default), "「" + module.name + "」的输入名称重复或默认值无效");
            names.add(input.name);
        }
    }

    function checkArguments(args, module, label) {
        if (args === undefined) return;
        requireValue(record(args) && module?.kind === "python", label + "需要绑定 Python 模块输入");
        for (const [name, value] of Object.entries(args)) {
            const input = module.inputs?.find(item => item.name === name);
            requireValue(input && scalar(value) && typeof value === typeof input.default,
                label + "的输入「" + name + "」不存在或类型不匹配");
        }
    }

    function checkSource(source, label) {
        requireValue(record(source) && nonemptyString(source.name) && nonemptyString(source.source) &&
            source.source.length <= 262144 &&
            Object.keys(source).every(k => ["name", "source", "origin", "entry"].includes(k)) &&
            (source.origin === undefined || typeof source.origin === "string") &&
            (source.entry === undefined || typeof source.entry === "string"),
            label + "需要源码占位的名称和不超过 262144 字符的源代码");
    }

    function checkCondition(p, modules, label, inLoop) {
        if (p.operand !== undefined) {
            requireValue(p.operand === "iteration", label + "的判断来源无效");
            requireValue(inLoop, "「当前轮次」只能在循环内判断，请先更换判断来源");
            requireValue(p.topic === undefined && p.timeout_ms === undefined && p.condition_id == null &&
                p.expected === undefined && p.samples === undefined && p.consecutive === undefined,
                label + "的轮次判断不能同时读取其他信号或连续采样");
            requireValue(typeof p.operator === "string" && Object.hasOwn(iterationComparisons, p.operator) &&
                Number.isInteger(p.threshold) && p.threshold >= 1 && p.threshold <= 10000,
                label + "需要有效的比较方式，轮次为 1 至 10000 的整数");
            return;
        }
        const {samples = 1, consecutive = 1} = p;
        requireValue(Number.isInteger(samples) && Number.isInteger(consecutive)
            && 1 <= consecutive && consecutive <= samples && samples <= 1000,
            label + "的连续命中次数与采样上限须满足 1 ≤ 连续命中 ≤ 采样上限 ≤ 1000");
        if (p.operator !== undefined || p.threshold !== undefined) {
            requireValue(p.condition_id == null && p.expected === undefined &&
                typeof p.operator === "string" && Object.hasOwn(comparisons, p.operator) &&
                Number.isFinite(p.threshold), label + "的数值判断需要有效的比较符和有限阈值");
        } else {
            requireValue(p.expected === undefined || typeof p.expected === "boolean", label + "的预期结果需要真或假");
        }
        if (p.condition_id != null) {
            requireValue(isCondition(modules.get(p.condition_id)), label + "需要只返回判断结果、不调用运动或等待的 Python 模块");
            requireValue(p.topic === undefined && p.timeout_ms === undefined, label + "只能选择一种条件来源");
        } else {
            requireValue(typeof p.topic === "string" && p.topic === p.topic.trim() &&
                /^\/?[A-Za-z][A-Za-z0-9_]*(?:\/[A-Za-z][A-Za-z0-9_]*)*$/.test(p.topic),
                "ROS 话题名称无效。每段须以字母开头，只能含字母、数字和下划线，例如 /sensor_ready");
            checkDuration(p.timeout_ms, false, label + "的感知超时");
        }
    }

    function checkParams(node, actionIds, modules, internal, context = {}) {
        const {depth = 0, label = "积木「" + node.id + "」", inLoop = false} = context;
        const p = node.params;
        requireValue(record(p), label + "缺少参数对象");
        const keys = branchKeys(node.type);
        if (keys.length) requireValue(depth < maxFlowDepth, "循环和条件最多内嵌 " + maxFlowDepth + " 层");
        for (const key of ["body", "otherwise"]) {
            if (p[key] === undefined) continue;
            const ref = key === "body" ? p.module_id : p.else_module_id;
            requireValue(keys.includes(key) && Array.isArray(p[key]) && ref == null,
                label + "的同一区域只能使用步骤列表或模块引用");
            const branch = branchName(node.type, key);
            p[key].forEach((step, i) => {
                const location = label + " / " + branch + "第 " + (i + 1) + " 步";
                requireValue(record(step) && step.type !== "start", location + "需要可执行的积木");
                checkParams(step, actionIds, modules, false, {
                    depth: depth + 1, label: location, inLoop: inLoop || node.type === "repeat"
                });
            });
        }
        if (node.type === "call_module" || node.type === "repeat" || node.type === "if_bool") {
            requireValue(modules, "程序模块内部不能再调用未提供的模块");
            requireValue(directReferences(node).every(id => modules.has(id)), label + "引用的程序模块不存在");
            checkArguments(p.args, modules.get(node.type === "if_bool" ? p.condition_id : p.module_id), label);
        }
        switch (node.type) {
            case "start":
                break;
            case "body_lean":
                requireValue(Object.keys(p).every(key => ["body", "offset_deg"].includes(key)) && Array.isArray(p.body),
                    label + "的身体前倾只接受「前倾后」步骤列表和可选前倾增量");
                if (p.offset_deg !== undefined) requireValue(Number.isFinite(p.offset_deg) && p.offset_deg >= 0 && p.offset_deg <= 30,
                    label + "的前倾增量须为 0 至 30 度的有限数；这是关节增量，不是稳定性保证");
                break;
            case "knee_bend":
                requireValue(Object.keys(p).length === 1 && Array.isArray(p.body),
                    label + "的屈膝只接受「屈膝后」步骤列表，屈膝和回退参数固定");
                break;
            case "move_joint":
                checkTarget(p.joint_id, p.target_deg, label);
                checkMotionTime(p.duration_ms, false, label + "的运动时长");
                break;
            case "prepare_grasp":
                requireValue(Object.keys(p).every(key => ["arm", "pitch_deg", "roll_deg", "duration_ms"].includes(key)),
                    label + "的取物准备只能设置手臂、两个肩角和过渡时长");
                shoulderTargets(p).forEach(target => checkTarget(target.joint_id, target.target_deg, label));
                checkMotionTime(p.duration_ms, false, label + "的运动时长");
                break;
            case "head_yaw":
            case "head_pitch":
            case "gripper": {
                const allowed = Object.keys(taskMotionDefaults(node.type));
                requireValue(Object.keys(p).every(key => allowed.includes(key)),
                    label + "包含不支持的取放动作参数");
                const targets = taskMotionTargets(node.type, p);
                if (node.type === "gripper") {
                    // Keep both saved angle fields valid even when only one hand
                    // is selected; changing hand must not reveal a latent target.
                    checkTarget(19, p.right_deg, label);
                    checkTarget(20, p.left_deg, label);
                } else targets.forEach(target => checkTarget(target.joint_id, target.target_deg, label));
                checkMotionTime(p.duration_ms, false, label + "的运动时长");
                break;
            }
            case "turn_left":
                checkTurnLeft(p, label);
                break;
            case "walk_distance":
                checkWalkDistance(p, label);
                break;
            case "pose": {
                requireValue(Array.isArray(p.targets) && p.targets.length > 0, label + "至少要选择一个关节");
                const ids = new Set();
                for (const target of p.targets) {
                    requireValue(record(target), label + "的目标项必须包含关节和角度");
                    checkTarget(target.joint_id, target.target_deg, label);
                    requireValue(!ids.has(target.joint_id), label + "同一姿态中出现了重复舵机 " + target.joint_id);
                    ids.add(target.joint_id);
                }
                checkMotionTime(p.duration_ms, false, label + "的运动时长");
                break;
            }
            case "wait":
                checkDuration(p.duration_ms, true, label + "的等待时长");
                break;
            case "sdk_pose":
                requireValue(internal, label + "是动作组内部的全身姿态步骤");
                requireValue(Array.isArray(p.angles) && p.angles.length === 22, label + "需要 22 个关节角");
                for (let i = 0; i < 22; i++) checkTarget(i + 1, p.angles[i], label);
                // The source SDK accepts zero and applies its own minimum interval.
                checkDuration(p.duration_ms, true, label + "的到达时间");
                checkDuration(p.hold_ms, true, label + "的停留时间");
                break;
            case "track_keyframe":
                requireValue(internal, label + "是动作组内部的轨迹关键帧");
                checkMotionTime(p.time_ms, true, label + "的关键帧时间");
                requireValue(record(p.points) && Object.keys(p.points).length > 0, label + "至少需要一个关节");
                for (const [id, point] of Object.entries(p.points)) {
                    requireValue(String(Number(id)) === id && Array.isArray(point) && point.length === 3 &&
                        [point[1], point[2]].every(pair => Array.isArray(pair) && pair.length === 2 &&
                            pair.every(Number.isFinite)), label + "的关键点需要关节角及左右控制点");
                    checkTarget(Number(id), point[0], label);
                }
                break;
            case "source_module": {
                requireValue(internal, label + "是动作组内部的源码模块");
                const fields = Object.keys(p);
                if (Object.hasOwn(p, "ref") || Object.hasOwn(p, "module_id")) {
                    requireValue(fields.length === 1 && nonemptyString(p[fields[0]]),
                        label + "只能指定一个课程函数或 MyBlock");
                    if (node.sourceDraft !== undefined) checkSource(node.sourceDraft, label);
                } else {
                    checkSource(p, label);
                }
                break;
            }
            case "course_music":
                requireValue(internal, label + "是动作组内部的同步配乐");
                requireValue(typeof p.file === "string" && p.file.length <= 255 &&
                    /^[^./\\\x00-\x1f\x7f][^/\\\x00-\x1f\x7f]*\.(wav|mp3|ogg)$/i.test(p.file),
                    label + "需要一个音频文件名");
                requireValue(Number.isFinite(p.delay_ms) && p.delay_ms >= 0 && p.delay_ms <= Number.MAX_SAFE_INTEGER,
                    label + "的播放后间隔必须是非负毫秒数");
                break;
            case "call_action":
                requireValue(actionIds.has(p.action_id), label + "引用的动作不存在");
                break;
            case "repeat":
                requireValue(Number.isSafeInteger(p.count) && p.count >= 1 && p.count <= 10000,
                    label + "的重复次数必须是 1 至 10000 的整数");
                break;
            case "if_bool":
                checkCondition(p, modules, label, inLoop);
                break;
            case "call_module":
                requireValue(modules.has(p.module_id), label + "引用的程序模块不存在");
                break;
            default:
                throw new Error(label + "类型无法识别");
        }
    }

    function inspectChain(graph, actionIds, modules, internal = false) {
        requireValue(Array.isArray(graph.nodes) && Array.isArray(graph.edges), "需要节点和连线列表");
        const nodes = new Map();
        let start;
        for (const node of graph.nodes) {
            requireValue(record(node) && nonemptyString(node.id), "每块积木都需要文本 ID");
            requireValue(!nodes.has(node.id), "积木 ID 重复：" + node.id);
            requireValue(Number.isFinite(node.x) && Number.isFinite(node.y), "积木「" + node.id + "」缺少有效坐标");
            checkParams(node, actionIds, modules, internal);
            nodes.set(node.id, node);
            if (node.type === "start") {
                requireValue(!start, "一个工程只允许一个开始块");
                start = node;
            }
        }
        requireValue(start, "工程缺少开始块");
        const next = new Map();
        const incoming = new Set();
        for (const edge of graph.edges) {
            requireValue(record(edge) && nodes.has(edge.from) && nodes.has(edge.to), "连线指向了不存在的积木");
            requireValue(edge.to !== start.id, "开始块不能有输入连线");
            requireValue(!next.has(edge.from), "积木「" + edge.from + "」有多条输出连线");
            requireValue(!incoming.has(edge.to), "积木「" + edge.to + "」有多条输入连线");
            incoming.add(edge.to);
            next.set(edge.from, edge.to);
        }
        const visited = new Set();
        function follow(id, collect) {
            while (id !== undefined) {
                visited.add(id);
                if (collect) collect.push(nodes.get(id));
                id = next.get(id);
            }
        }
        const ordered = [];
        follow(start.id, ordered);
        const detached = graph.nodes.filter(node => !visited.has(node.id));
        for (const node of detached) {
            if (!incoming.has(node.id)) follow(node.id);
        }
        if (visited.size !== nodes.size) {
            const cyclic = graph.nodes.find(node => !visited.has(node.id));
            throw new Error("积木「" + cyclic.id + "」位于循环连线中");
        }
        return {ordered, detached};
    }

    // Source scripts pass each pose sequence to the SDK as one list. Preserving
    // that boundary gives the Bézier planner its lookahead and live starting pose.
    function groupModuleSteps(nodes) {
        const steps = [];
        let i = 0;
        while (i < nodes.length) {
            const music = [];
            while (nodes[i]?.type === "course_music") music.push(nodes[i++].params);
            const type = nodes[i]?.type;
            if (type !== "sdk_pose" && type !== "track_keyframe") {
                requireValue(!music.length, "同步配乐后需要全身姿态或轨迹关键帧");
                steps.push(nodes[i++]);
                continue;
            }
            const start = i;
            while (nodes[i]?.type === type) i++;
            const sequence = nodes.slice(start, i).map(node => node.params);
            if (type === "sdk_pose") {
                steps.push({type: "course_poses", params: {sequence, music}});
            } else {
                const tracks = Object.create(null);
                for (const [index, {time_ms, points}] of sequence.entries()) {
                    if (index && time_ms <= sequence[index - 1].time_ms) {
                        const step = start + index;
                        const error = new Error("第 " + step + "、" + (step + 1) + " 步的关键帧时间必须严格递增");
                        error.frameIndex = step;
                        throw error;
                    }
                    for (const [id, [angle, left, right]] of Object.entries(points)) {
                        if (!tracks[id]) tracks[id] = [];
                        tracks[id].push([[time_ms, angle], left, right]);
                    }
                }
                checkTracks(tracks, "课程动作轨迹");
                steps.push({type: "course_tracks", params: {tracks, music}});
            }
        }
        return steps;
    }

    function inspectModule(module, actionIds, modules) {
        requireValue(record(module) && nonemptyString(module.id) && nonemptyString(module.name),
            "每个程序模块都需要有效的 ID 和名称");
        requireValue(module.description === undefined || typeof module.description === "string",
            "程序模块的描述必须是文本");
        if (module.kind === "python") {
            const label = "Python 模块「" + module.name + "」";
            checkInputs(module);
            requireValue(module.returnsValue === undefined || module.returnsValue === true, label + "返回值声明有误");
            requireValue(nonemptyString(module.source) && Array.from(module.source).length <= 16000,
                label + "需要 1 至 16000 字的函数源码");
            requireValue(module.nodes === undefined && module.edges === undefined, label + "同时包含节点和源码");
            requireValue(Array.isArray(module.actionIds) && new Set(module.actionIds).size === module.actionIds.length &&
                module.actionIds.every(id => actionIds.has(id)), label + "动作依赖重复或引用的动作不存在");
            requireValue(Array.isArray(module.uses) && new Set(module.uses).size === module.uses.length &&
                module.uses.every(method => window.RobanPythonRobot.methods.includes(method)), label + "使用了未知或重复的接口");
            return {ordered: [], detached: [], steps: []};
        }
        const sequence = inspectChain(module, actionIds, modules, true);
        requireValue(!sequence.detached.length, "程序模块「" + module.name + "」内有未连接的积木");
        requireValue(sequence.ordered.length > 1, "程序模块「" + module.name + "」至少需要一个执行积木");
        return {...sequence, steps: groupModuleSteps(sequence.ordered.slice(1))};
    }

    function validateModule(module, actions = [], modules) {
        const catalogue = modules && new Map(modules.map(m => [m.id, m]));
        const result = inspectModule(module, new Set(actions.map(action => action.id)), catalogue);
        if (module.kind !== "python") {
            const chains = new Map([[module.id, result.steps]]);
            for (const entry of modules || []) {
                if (entry.kind !== "python" && entry.id !== module.id)
                    chains.set(entry.id, inspectModule(entry, new Set(actions.map(action => action.id)), catalogue).steps);
            }
            checkBodyLeanScopes(result.steps, chains, catalogue, actions);
        }
        return result;
    }

    // Posture scopes allow only verifiable arm/hand motion. A lean additionally
    // permits the managed knee scope, whose saved leg pose unwinds first.
    function checkBodyLeanScopes(nodes, moduleChains, modules, actions = []) {
        const actionById = new Map(actions.map(action => [action.id, action]));
        function check(step, path, active = new Set(), inKnee = false) {
            const p = step.params;
            const label = path + "内只允许 13 至 20 号手臂和夹爪动作";
            if (["prepare_grasp", "gripper", "wait"].includes(step.type)) return;
            if (step.type === "knee_bend") {
                requireValue(!inKnee, path + "不能再次嵌套屈膝");
                p.body.forEach((child, index) => check(child,
                    path + " / 屈膝后第 " + (index + 1) + " 步", active, true));
                return;
            }
            if (step.type === "move_joint") {
                requireValue(p.joint_id >= 13 && p.joint_id <= 20, label);
                return;
            }
            if (step.type === "pose") {
                requireValue(p.targets.every(target => target.joint_id >= 13 && target.joint_id <= 20), label);
                return;
            }
            if (step.type === "repeat" || step.type === "if_bool") {
                for (const key of branchKeys(step.type)) {
                    branchSteps(step, key).forEach((child, index) =>
                        check(child, path + " / " + branchName(step.type, key) + "第 " + (index + 1) + " 步", active, inKnee));
                }
                return;
            }
            if (step.type === "call_module") {
                const id = p.module_id;
                requireValue(modules?.get(id)?.kind !== "python" && moduleChains.has(id),
                    label + "；Python 模块无法静态证明只控制手臂，请使用步骤模块");
                requireValue(!active.has(id), label + "；步骤模块不能循环调用");
                const nested = new Set(active).add(id);
                moduleChains.get(id).forEach((child, index) =>
                    check(child, path + " / 模块「" + modules.get(id).name + "」第 " + (index + 1) + " 步", nested, inKnee));
                return;
            }
            if (step.type === "call_action") {
                const tracks = actionById.get(p.action_id)?.tracks;
                requireValue(tracks && Object.keys(tracks).every(id => Number(id) >= 13 && Number(id) <= 20),
                    label + "；所选动作的所有轨迹须属于 13 至 20 号舵机");
                return;
            }
            requireValue(false, step.type === "body_lean" ? path + (inKnee ? "的屈膝内部不能嵌套身体前倾" : "不能再次嵌套身体前倾")
                : label + "；不支持「" + step.type + "」，不能包含行走、头部、腿部或未验证源码动作");
        }
        for (const step of walkSteps(nodes)) {
            if (!["body_lean", "knee_bend"].includes(step.type)) continue;
            const knee = step.type === "knee_bend";
            step.params.body.forEach((child, index) => check(child,
                (knee ? "屈膝 / 屈膝后第 " : "身体前倾 / 前倾后第 ") + (index + 1) + " 步", new Set(), knee));
        }
    }

    function inspectGraph(project) {
        requireValue(record(project) && [1, 2].includes(project.version), "需要版本为 1 或 2 的 RobanStudio 工程");
        requireValue(project.name === undefined || typeof project.name === "string", "工程名称必须是文本");
        const actions = project.actions === undefined ? [] : project.actions;
        requireValue(Array.isArray(actions), "动作库必须是列表");
        const actionIds = new Set();
        for (const action of actions) {
            requireValue(record(action) && nonemptyString(action.id) && nonemptyString(action.name),
                "每个动作都需要有效的 ID 和名称");
            requireValue(!actionIds.has(action.id), "动作 ID 重复：" + action.id);
            checkTracks(action.tracks, "动作「" + action.name + "」");
            actionIds.add(action.id);
        }
        return inspectProgram(project, actionIds);
    }

    // A draft can refer to an existing catalogue without sending its source or trajectories.
    function inspectProgram(project, actionIds, available = []) {
        const modules = project.modules === undefined ? [] : project.modules;
        requireValue(Array.isArray(modules), "程序模块库必须是列表");
        const catalogue = new Map(available.map(m => [m.id, m]));
        for (const module of modules) {
            requireValue(record(module) && !catalogue.has(module.id), "程序模块 ID 重复：" + module?.id);
            catalogue.set(module.id, module);
        }
        const moduleChains = new Map();
        for (const module of modules) {
            const chain = inspectModule(module, actionIds, catalogue);
            moduleChains.set(module.id, chain.steps);
        }
        const chain = inspectChain(project, actionIds, catalogue);
        // Authoring catalogues may contain metadata only. Validate referenced
        // implementations when supplied, while leaving metadata-only references
        // unresolved; posture scopes reject those when joint scope is unknown.
        const referenced = new Set(chain.ordered.concat(...moduleChains.values()).flatMap(moduleReferences));
        for (const id of referenced) {
            if (!moduleChains.has(id)) {
                const module = catalogue.get(id);
                const hasImplementation = module.kind === "python" ? Object.hasOwn(module, "source")
                    : Object.hasOwn(module, "nodes") || Object.hasOwn(module, "edges");
                if (hasImplementation) {
                    const result = inspectModule(module, actionIds, catalogue);
                    moduleChains.set(id, result.steps);
                }
            }
            for (const step of moduleChains.get(id) || []) {
                for (const ref of moduleReferences(step)) referenced.add(ref);
            }
        }
        const active = new Set(), depths = new Map();
        function depth(id) {
            if (!moduleChains.has(id)) return 0;
            if (depths.has(id)) return depths.get(id);
            requireValue(!active.has(id), "模块「" + catalogue.get(id).name + "」存在循环调用");
            requireValue(active.size < 64, "模块嵌套不能超过 64 层");
            active.add(id);
            let height = 1;
            for (const step of moduleChains.get(id)) {
                if (step.type === "source_module" && step.params.module_id !== undefined) {
                    requireValue(catalogue.get(step.params.module_id)?.kind === "python",
                        "模块「" + id + "」的源码步骤需要引用工程中已有的 Python MyBlock");
                }
                for (const ref of moduleReferences(step)) height = Math.max(height, 1 + depth(ref));
            }
            requireValue(height <= 64, "模块嵌套不能超过 64 层");
            active.delete(id);
            depths.set(id, height);
            return height;
        }
        for (const id of moduleChains.keys()) depth(id);
        checkBodyLeanScopes(project.nodes.concat(Array.from(moduleChains.values()).flat()),
            moduleChains, catalogue, project.actions);
        return {...chain, moduleChains};
    }

    function dependencies(ordered, moduleChains) {
        const ids = new Set(ordered.flatMap(moduleReferences));
        // Set iteration also visits new entries appended while following dependencies.
        for (const id of ids) {
            for (const step of moduleChains.get(id) || []) {
                for (const ref of moduleReferences(step)) ids.add(ref);
            }
        }
        return ids;
    }

    function validateProject(project) {
        inspectGraph(project);
    }

    // User-visible names used as comments must stay on a single line.
    function commentText(name) {
        return name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ");
    }

    function encodeTracks(tracks, indent) {
        const prefix = " ".repeat(indent);
        const rows = ["{"];
        for (const [key, frames] of Object.entries(tracks)) {
            rows.push(prefix + "    " + key + ": [");
            for (const frame of frames) {
                const pairs = frame.map(pair => "[" + pair.join(" , ") + "]");
                rows.push(prefix + "        [" + pairs.join(" , ") + "] ,");
            }
            rows.push(prefix + "    ] ,");
        }
        rows.push(prefix + "}");
        return rows.join("\n");
    }

    // Build a Python Unicode string literal; user-authored source is parsed by the
    // robot-side verifier, never inserted as statements into the surrounding script.
    function pythonString(value) {
        return "u" + JSON.stringify(value).replace(/[\u007f-\u{10ffff}]/gu, char => {
            const code = char.codePointAt(0);
            return code <= 65535 ? "\\u" + code.toString(16).padStart(4, "0")
                : "\\U" + code.toString(16).padStart(8, "0");
        });
    }

    function pythonArgs(args) {
        if (!args || !Object.keys(args).length) return "";
        function literal(value) {
            if (typeof value === "string") return pythonString(value);
            if (typeof value === "boolean") return value ? "True" : "False";
            return String(value);
        }
        return "{" + Object.entries(args).map(([key, value]) => pythonString(key) + ": " + literal(value)).join(", ") + "}";
    }

    const conditionRuntime = `def confirmed(read, consecutive, samples, expected=True):
    hits = 0
    for _ in range(samples):
        if rospy.is_shutdown():
            raise rospy.ROSInterruptException('ROS shutdown')
        value = read()
        if type(value) is not bool:
            raise TypeError('A condition must return True or False')
        hits = hits + 1 if value is expected else 0
        if hits >= consecutive:
            return True
    return False`;

    // Execution tracing belongs to the compiler, outside restricted MyBlock code.
    // Keep it separate from exported programs and never change signal handlers here.
    const executionTraceRuntime = `import json
import time


_trace_state = {'nodeId': None, 'seq': 0, 'invocation': 0}


def trace_event(event, path=None, iterations=None, **fields):
    _trace_state['seq'] += 1
    record = {'event': event, 'seq': _trace_state['seq'], 'time': time.time(),
              'nodeId': _trace_state['nodeId'], 'path': list(path or []),
              'iterations': list(iterations or [])}
    record.update(fields)
    sys.stdout.write('@@ROBAN ' + json.dumps(record, ensure_ascii=True) + '\\n')
    sys.stdout.flush()


def report_node(index, node_id):
    _trace_state['nodeId'] = node_id
    trace_event('node', index=index)


def trace_condition(read, consecutive, samples, expected, condition_id, source,
                    parameters, path, iterations):
    _trace_state['invocation'] += 1
    common = {'invocation': _trace_state['invocation'], 'conditionId': condition_id,
              'source': source, 'parameters': parameters, 'expected': expected,
              'consecutive': consecutive, 'samples': samples}
    trace_event('condition_start', path, iterations, **common)
    hits = 0
    sample = 0
    try:
        for sample in range(1, samples + 1):
            if rospy.is_shutdown():
                raise rospy.ROSInterruptException('ROS shutdown')
            value = read()
            if type(value) is not bool:
                raise TypeError('A condition must return True or False')
            hits = hits + 1 if value is expected else 0
            trace_event('sample', path, iterations, sample=sample, value=value,
                        hits=hits, **common)
            if hits >= consecutive:
                trace_event('branch', path, iterations, branch='body', matched=True,
                            hits=hits, sample=sample, **common)
                return True
    except Exception as exc:
        try:
            detail = type(u'')(exc)
        except Exception:
            detail = repr(exc)
        trace_event('condition_error', path, iterations, errorType=type(exc).__name__,
                    error=detail, sample=sample, hits=hits, **common)
        raise
    trace_event('branch', path, iterations, branch='otherwise', matched=False,
                hits=hits, sample=sample, **common)
    return False`;

    const numberRuntime = `def read_number(topic, timeout):
    import math
    value = rospy.wait_for_message(topic, Float32, timeout=timeout).data
    if math.isnan(value) or math.isinf(value):
        raise ValueError('Invalid Float32 message on %s' % topic)
    return value`;

    function needsConfirmation(p) {
        return p.condition_id || p.samples > 1 || p.expected === false;
    }

    function conditionRead(p, functions, loopDepth) {
        if (p.operand === "iteration") return "turn_" + loopDepth + " " + p.operator + " " + p.threshold;
        const timeout = p.timeout_ms + " / 1000.0";
        let test;
        if (p.condition_id) {
            test = functions.get(p.condition_id).symbol + "(" + pythonArgs(p.args) + ")";
        } else if (p.operator) {
            test = "read_number(" + pythonString(p.topic) + ", " + timeout + ") " + p.operator + " " + p.threshold;
        } else {
            test = "rospy.wait_for_message(" + pythonString(p.topic) + " , Bool , timeout = " + timeout + ").data";
        }
        return test;
    }

    function conditionExpression(p, functions, loopDepth) {
        const test = conditionRead(p, functions, loopDepth);
        if (p.operand === "iteration" || !needsConfirmation(p)) return test;
        const expected = p.expected === false ? ", expected=False" : "";
        return "confirmed(lambda: " + test + ", " + (p.consecutive ?? 1) + ", " + (p.samples ?? 1) + expected + ")";
    }

    const courseMusicRuntime = `from contextlib import contextmanager


@contextmanager
def course_audio(cues):
    import os
    import subprocess
    import sys
    import threading
    import time
    import rospkg

    roots = [os.path.expanduser('~/Music/actmusic')]
    workspaces = [p for p in rospkg.get_ros_paths() if 'src' in p]
    if workspaces:
        roots.append(os.path.join(workspaces[0] , '..' , '..' , 'Music'))
    playlist = []
    for name , delay in cues:
        if sys.version_info[0] == 2:
            name = name.encode('utf-8')
        candidates = [os.path.join(root , name) for root in roots]
        path = next((p for p in candidates if os.path.isfile(p)) , None)
        if path is None:
            raise IOError('Missing course audio file: %r' % name)
        playlist.append((path , delay))

    stop = threading.Event()
    errors = []
    def play():
        try:
            for path , delay in playlist:
                if stop.is_set():
                    break
                player = subprocess.Popen(['play' , '-q' , path] , close_fds = True)
                try:
                    while player.poll() is None and not stop.wait(0.05):
                        pass
                    if stop.is_set():
                        break
                    if player.returncode:
                        raise RuntimeError('Audio player failed: %r' % path)
                finally:
                    if player.poll() is None:
                        player.terminate()
                        for unused in range(20):
                            if player.poll() is not None:
                                break
                            time.sleep(0.05)
                        if player.poll() is None:
                            player.kill()
                        player.wait()
                if stop.wait(delay / 1000.0):
                    break
        except Exception as exc:
            errors.append(exc)

    worker = threading.Thread(target = play)
    try:
        worker.start()
        yield
        while worker.is_alive():
            worker.join(0.1)
            if rospy.is_shutdown():
                raise rospy.ROSInterruptException('ROS shutdown')
        if errors:
            raise errors[0]
    finally:
        stop.set()
        if worker.ident is not None:
            worker.join()`;

    function compile(project, {reportProgress = false, allowUnresolved = false} = {}) {
        const {ordered, detached, moduleChains} = inspectGraph(project);
        const usedModuleIds = dependencies(ordered, moduleChains);
        const executable = Array.from(walkSteps(ordered.concat(Array.from(usedModuleIds, id => moduleChains.get(id)).flat())));
        const sourceFunctions = new Map();
        const missing = new Set();
        for (const node of executable) {
            if (node.type !== "source_module") continue;
            const p = node.params;
            if (p.module_id !== undefined) continue;
            const source = p.ref && window.RobanSources?.get(p.ref);
            if (!source || source.id !== p.ref) {
                missing.add(p.name || p.ref);
            } else if (!sourceFunctions.has(p.ref)) {
                const symbol = "course_" + (sourceFunctions.size + 1) + "_" + source.entry;
                sourceFunctions.set(p.ref, {source, symbol});
            }
        }
        const unresolved = Array.from(missing);
        const unresolvedMessage = "源码模块未选择执行函数：" + unresolved.join("、");
        if (unresolved.length && !allowUnresolved) throw new Error(unresolvedMessage);
        const usedModules = (project.modules || []).filter(m => usedModuleIds.has(m.id));
        const pythonModules = usedModules.filter(m => m.kind === "python");
        const pythonMethods = new Set(pythonModules.flatMap(m => m.uses));
        const usesBodyLean = executable.some(node => node.type === "body_lean");
        const usesKneeBend = executable.some(node => node.type === "knee_bend");
        const usesPostureScope = usesBodyLean || usesKneeBend;
        // A lean must finish its hip-only return before a cooperative Ctrl-C
        // releases BodyHub, including in exported (untraced) programs.
        const managedMotion = reportProgress || usesPostureScope;
        const needsMoveTo = pythonMethods.has("move_joint") || pythonMethods.has("pose") ||
            usesPostureScope || executable.some(n => ["move_joint", "pose", "prepare_grasp", ...taskMotionTypes].includes(n.type));
        const usesCoursePoses = executable.some(node => node.type === "course_poses");
        const usesCourseMusic = executable.some(node =>
            (node.type === "course_tracks" || node.type === "course_poses") && node.params.music.length);
        // Projects saved with the old source-based 左转 still call the registered
        // turn_left function; run them through the same live-pose-preserving helper.
        const legacyTurn = Array.from(sourceFunctions.values()).some(fn => fn.source.id === "turn_left");
        const poseRestoringRefs = new Set(["walk_distance", "walk_backward"]);
        const usesTurnWalking = executable.some(node => node.type === "turn_left") || legacyTurn;
        const usesForwardWalking = executable.some(node => node.type === "walk_distance");
        const usesWalking = usesTurnWalking || usesForwardWalking;
        const usesPoseHelpers = usesWalking || executable.some(node => node.type === "source_module" &&
            node.params.ref && poseRestoringRefs.has(node.params.ref));
        const usesMotion = needsMoveTo || usesPoseHelpers || usesCoursePoses || pythonMethods.has("play_action") ||
            Array.from(sourceFunctions.values()).some(fn => fn.source.bodyMotion) ||
            executable.some(n => n.type === "call_action" || n.type === "course_tracks");
        const lines = ["#!/usr/bin/env python", "# -*- coding: utf-8 -*-", "# RobanStudio · 经典 Roban / ROS 1 BodyHub"];
        if (project.name) lines.push("# 工程：" + commentText(project.name));
        if (unresolved.length) {
            // A copied preview must also stop before any earlier motion in the chain.
            lines.push("# " + commentText(unresolvedMessage), "raise RuntimeError(" + pythonString(unresolvedMessage) + ")");
        }
        lines.push("", "import rospy");
        const conditions = executable.filter(node => node.type === "if_bool");
        if (conditions.some(n => !n.params.condition_id && !n.params.operator)) lines.push("from std_msgs.msg import Bool");
        const readsNumbers = conditions.some(n => n.params.topic && n.params.operator);
        const usesTurns = conditions.some(n => n.params.operand === "iteration");
        if (readsNumbers) lines.push("from std_msgs.msg import Float32");
        if (managedMotion) lines.push("import signal", "import sys");
        else if (usesMotion) lines.push("import signal", "import sys");
        if (reportProgress) lines.push("", "", executionTraceRuntime);
        if (usesMotion) {
            if (managedMotion) lines.push("from contextlib import contextmanager");
            lines.push("import math", "from motion.bezierPlan import BezierPlan , toKeyFrames",
                "from motion.motionControl import (GetJointAngle , ResetBodyhub , SendJointCommand ,",
                "                                  SetBodyhubTo_setStatus , WaitTrajectoryExecute)",
                "", "", "JOINT_LIMITS = [");
            for (let i = 0; i < ranges.length; i += 6) {
                lines.push("    " + ranges.slice(i, i + 6).map(pair => "(" + pair.join(" , ") + ")").join(" , ") + " ,");
            }
            lines.push("]", "", "", "def joint_samples(servo , frames):",
                "    low , high = JOINT_LIMITS[servo - 1]",
                "    plan = BezierPlan(10.0 , toKeyFrames(frames) , minData = low , maxData = high)",
                "    while plan.planing():",
                "        # 下一段从本段限速后的末点继续规划。",
                "        for point in plan.getTrajectory(plan.getTrajLen() - 1):",
                "            yield point.y",
                "    for point in plan.getTrajectory(plan.getTrajLen()):",
                "        yield point.y",
                "", "", "def play_tracks(tracks):",
                "    if rospy.is_shutdown():",
                "        raise rospy.ROSInterruptException('ROS shutdown')",
                "    prepared = dict(tracks)",
                "    late = [servo for servo in tracks if tracks[servo][0][0][0] > 0]",
                "    if late:",
                "        angles = GetJointAngle(list(range(1 , 23)))",
                "        if angles is None or len(angles) != 22:",
                "            raise RuntimeError('Expected the 22-joint BodyHub state')",
                "        for servo in late:",
                "            angle = float(angles[servo - 1])",
                "            if math.isnan(angle) or math.isinf(angle):",
                "                raise ValueError('Invalid BodyHub angle for joint %d' % servo)",
                "            origin = [[0 , angle] , [0 , 0] , [0 , 0]]",
                "            prepared[servo] = [origin] + tracks[servo]",
                "    ids = sorted(prepared)",
                "    samples = [joint_samples(servo , prepared[servo]) for servo in ids]",
                "    positions = [None] * len(ids)",
                "    # 每个刻度同步下发一次；短轨迹停在最后一个实际规划角。",
                "    while True:",
                "        if rospy.is_shutdown():",
                "            raise rospy.ROSInterruptException('ROS shutdown')",
                "        tick = [next(stream , None) for stream in samples]",
                "        if all(angle is None for angle in tick):",
                "            break",
                "        for index , angle in enumerate(tick):",
                "            if angle is not None:",
                "                positions[index] = angle",
                "        SendJointCommand(2 , ids , list(positions))",
                "        WaitTrajectoryExecute()",
                "    WaitTrajectoryExecute(True)");
            // BodyHub rejects StateJump while a previous state transition is
            // still running ("FSM service busy! Request_state:stop"). A failed
            // task used to give up after that single rejection and leave the
            // robot in walking mode, so every later task failed as well.
            // Retry the ownership transfer and reset for a bounded time, and
            // report the BodyHub state when it still does not recover.
            lines.push(
                "", "", "class _BodyhubCallTimeout(RuntimeError):",
                "    pass",
                "", "", "def _bodyhub_now():",
                "    import time",
                "    return getattr(time , 'monotonic' , time.time)()",
                "", "", "def _bodyhub_call(function, timeout, label):",
                "    # A retry deadline alone cannot interrupt ServiceProxy.recv().",
                "    # Run synchronously: a timed-out worker must never send a late command.",
                "    if timeout <= 0:",
                "        raise _BodyhubCallTimeout('%s exceeded its deadline' % label)",
                "    started = _bodyhub_now()",
                "    def expired(signum, frame):",
                "        # Legacy motionControl has bare except clauses around service discovery.",
                "        # Rearm so swallowing the first exception cannot remove the deadline.",
                "        signal.setitimer(signal.ITIMER_REAL , 0.05)",
                "        raise _BodyhubCallTimeout('%s did not return before its deadline; BodyHub recovery is unconfirmed' % label)",
                "    previous_handler = signal.signal(signal.SIGALRM , expired)",
                "    previous_timer = signal.setitimer(signal.ITIMER_REAL , timeout)",
                "    try:",
                "        result = function()",
                "        if _bodyhub_now() - started >= timeout:",
                "            raise _BodyhubCallTimeout('%s exceeded its deadline' % label)",
                "        return result",
                "    finally:",
                "        signal.setitimer(signal.ITIMER_REAL , 0)",
                "        signal.signal(signal.SIGALRM , previous_handler)",
                "        if previous_timer[0] > 0:",
                "            signal.setitimer(signal.ITIMER_REAL , max(0.001 , previous_timer[0] - (_bodyhub_now() - started)) , previous_timer[1])",
                "", "", "def _bodyhub_busy(error):",
                "    name = type(error).__name__",
                "    text = str(error).lower()",
                "    return name in ('ServiceException' , 'ROSException') or 'service' in text or 'fsm' in text or 'busy' in text",
                "", "", "def bodyhub_status():",
                "    try:",
                "        from motion.motionControl import GetBodyhubStatus",
                "        status = _bodyhub_call(GetBodyhubStatus , 1.0 , 'GetBodyhubStatus')",
                "        return 'unknown' if status is None else str(status.data)",
                "    except Exception:",
                "        return 'unknown'",
                "", "", "def _bodyhub_timeout(default):",
                "    try:",
                "        import os",
                "        value = float(os.environ.get('ROBAN_STUDIO_BODYHUB_TIMEOUT' , ''))",
                "        if value > 0 and not math.isnan(value) and not math.isinf(value):",
                "            return value",
                "    except Exception:",
                "        pass",
                "    return default",
                "", "", "def bodyhub_to_ready(timeout=None, cancelled=None):",
                "    import time",
                "    timeout = _bodyhub_timeout(20.0 if timeout is None else timeout)",
                "    deadline = _bodyhub_now() + float(timeout)",
                "    last = None",
                "    while not rospy.is_shutdown():",
                "        if cancelled is not None and cancelled():",
                "            return False",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        try:",
                "            if _bodyhub_call(lambda: SetBodyhubTo_setStatus(2) , deadline - _bodyhub_now() , 'Taking BodyHub control') is True:",
                "                return True",
                "        except Exception as error:",
                "            if not _bodyhub_busy(error):",
                "                raise",
                "            last = error",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        time.sleep(min(0.4 , max(0.0 , deadline - _bodyhub_now())))",
                "    if last is not None:",
                "        print('BodyHub was still busy while taking control: %s' % last)",
                "    print('BodyHub state before giving up: %s' % bodyhub_status())",
                "    return False",
                "", "", "def bodyhub_ready(timeout=None, cancelled=None):",
                "    if bodyhub_to_ready(timeout, cancelled) is True:",
                "        return True",
                "    if cancelled is not None and cancelled():",
                "        return False",
                "    if rospy.is_shutdown():",
                "        raise rospy.ROSInterruptException('ROS shutdown')",
                "    raise RuntimeError('BodyHub is not ready for control ID 2 (state=%s). Wait a few seconds and retry; if another node owns BodyHub or FSM service busy persists, run bodyhub_recover.py or restart BodyHub on the robot.' % bodyhub_status())",
                "", "", "def bodyhub_to_reset(timeout=None):",
                "    import time",
                "    timeout = _bodyhub_timeout(10.0 if timeout is None else timeout)",
                "    deadline = _bodyhub_now() + float(timeout)",
                "    last = None",
                "    while not rospy.is_shutdown():",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        try:",
                "            result = _bodyhub_call(ResetBodyhub , deadline - _bodyhub_now() , 'ResetBodyhub')",
                "        except Exception as error:",
                "            if not _bodyhub_busy(error):",
                "                raise",
                "            last = error",
                "        else:",
                "            if result is True:",
                "                return True",
                "            last = result",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        time.sleep(min(0.4 , max(0.0 , deadline - _bodyhub_now())))",
                "    print('BodyHub reset was not confirmed (result=%r, state=%s). Wait and retry; if FSM service busy persists, restart BodyHub on the robot.' % (last , bodyhub_status()))",
                "    return False",
                "", "", "def enter_walking(body, timeout=None):",
                "    import time",
                "    timeout = _bodyhub_timeout(20.0 if timeout is None else timeout)",
                "    deadline = _bodyhub_now() + float(timeout)",
                "    last = None",
                "    while not rospy.is_shutdown():",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        try:",
                "            result = _bodyhub_call(body.walk , deadline - _bodyhub_now() , 'Entering BodyHub walking mode')",
                "        except Exception as error:",
                "            if not _bodyhub_busy(error):",
                "                raise",
                "            last = error",
                "        else:",
                "            if result is True:",
                "                return True",
                "            last = result",
                "        if _bodyhub_now() >= deadline:",
                "            break",
                "        time.sleep(min(0.4 , max(0.0 , deadline - _bodyhub_now())))",
                "    print('BodyHub could not enter walking mode (result=%r, state=%s)' % (last , bodyhub_status()))",
                "    return False",
                "", "", "def wait_walking_done_for(body, timeout):",
                "    import threading",
                "    timeout = _bodyhub_timeout(timeout)",
                "    done = [False]",
                "    failure = [None]",
                "    def wait():",
                "        try:",
                "            body.wait_walking_done()",
                "            done[0] = True",
                "        except BaseException as error:",
                "            failure[0] = error",
                "    thread = threading.Thread(target=wait)",
                "    thread.daemon = True",
                "    thread.start()",
                "    thread.join(float(timeout))",
                "    if thread.is_alive():",
                "        return False",
                "    if failure[0] is not None:",
                "        raise failure[0]",
                "    return True");
            if (managedMotion) {
                lines.push("", "", "def bodyhub_control_id():",
                    "    try:",
                    "        from bodyhub.srv import SrvTLSstring",
                    "        def read():",
                    "            name = '/MediumSize/BodyHub/GetMasterID'",
                    "            rospy.wait_for_service(name , timeout=1.0)",
                    "            return int(rospy.ServiceProxy(name , SrvTLSstring)('get').data)",
                    "        return _bodyhub_call(read , 1.0 , 'GetMasterID')",
                    "    except Exception:",
                    "        return None",
                    "", "", "@contextmanager", "def motion_control():",
                    "    stopped = [False]",
                    "    acquired = False",
                    "    def defer_stop(signum , frame):",
                    "        stopped[0] = True",
                    "    # Finish the ownership transition even if Stop arrives during a ROS service call.",
                    "    signal.signal(signal.SIGINT , defer_stop)",
                    "    try:",
                    "        if bodyhub_ready(cancelled=lambda: stopped[0]) is not True:",
                    "            if stopped[0]:",
                    "                raise KeyboardInterrupt",
                    "            raise RuntimeError('BodyHub is not ready for control ID 2')",
                    "        acquired = True",
                    "        signal.signal(signal.SIGINT , signal.default_int_handler)",
                    "        if stopped[0]:",
                    "            raise KeyboardInterrupt",
                    "        yield",
                    "    except KeyboardInterrupt:",
                    "        stopped[0] = True",
                    "    finally:",
                    "        signal.signal(signal.SIGINT , defer_stop)");
                // A reset failure must not hide the error that failed the task.
                lines.push(
                    "        failed = sys.exc_info()[0] is not None",
                    "        try:",
                    "            # Acquisition can fail after the robot has already granted ID 2.",
                    "            # Only clean up a partial acquisition when its owner is confirmed.",
                    "            owner = 2 if acquired else bodyhub_control_id()",
                    "            if owner is None:",
                    "                raise RuntimeError('Cannot confirm BodyHub ownership after interrupted acquisition; run bodyhub_recover.py')",
                    "            if owner == 2 and bodyhub_to_reset() is not True:",
                    "                raise RuntimeError('Could not confirm BodyHub reset')",
                    "        except BaseException as reset_error:",
                    "            if not failed:",
                    "                raise",
                    "            sys.stderr.write('BodyHub reset failed; original task error preserved: %s\\n' % reset_error)");
                lines.push("    if stopped[0]:", "        sys.exit(130)");
            }
        }
        if (needsMoveTo) {
            lines.push("", "", "def move_to(targets , duration_ms):",
                "    tracks = {servo: [[[duration_ms , angle] , [0 , 0] , [0 , 0]]]",
                "              for servo , angle in targets.items()}",
                "    play_tracks(tracks)");
        }
        if (usesBodyLean) {
            lines.push("", "", "@contextmanager", "def body_lean_pose(offset_deg=None):",
                "    angles = GetJointAngle(list(range(1 , 23)))",
                "    if angles is None or len(angles) != 22:",
                "        raise RuntimeError('Cannot lean: expected the 22-joint BodyHub state')",
                "    saved = {servo: float(angles[servo - 1]) for servo in (3 , 9)}",
                "    for servo , angle in saved.items():",
                "        low , high = JOINT_LIMITS[servo - 1]",
                "        if math.isnan(angle) or math.isinf(angle) or not low <= angle <= high:",
                "            raise ValueError('Cannot lean: invalid starting hip angle for joint %d' % servo)",
                "    # Missing offset preserves saved projects with the original absolute targets.",
                "    if offset_deg is None:",
                "        targets = {3: 23.0 , 9: -23.0}",
                "    else:",
                "        offset_deg = float(offset_deg)",
                "        if math.isnan(offset_deg) or math.isinf(offset_deg) or not 0.0 <= offset_deg <= 30.0:",
                "            raise ValueError('Cannot lean: offset must be a finite value from 0 to 30 degrees')",
                "        targets = {3: saved[3] + offset_deg , 9: saved[9] - offset_deg}",
                "    for servo , angle in targets.items():",
                "        low , high = JOINT_LIMITS[servo - 1]",
                "        if math.isnan(angle) or math.isinf(angle) or not low <= angle <= high:",
                "            raise ValueError('Cannot lean: target angle outside limits for joint %d' % servo)",
                "    print('BODY_LEAN mode=%s offset_deg=%s target_3=%.6f target_9=%.6f' %",
                "          ('legacy' if offset_deg is None else 'relative' , offset_deg , targets[3] , targets[9]))",
                "    try:",
                "        move_to(targets , 1500)",
                "        yield",
                "        # Only a normally completed arm/hand sequence gets the fixed hold.",
                "        rospy.sleep(2.0)",
                "    finally:",
                "        failed = sys.exc_info()[0] is not None",
                "        stopped = [False]",
                "        def defer_return_stop(signum , frame):",
                "            stopped[0] = True",
                "        previous_handler = signal.signal(signal.SIGINT , defer_return_stop)",
                "        try:",
                "            if rospy.is_shutdown():",
                "                raise RuntimeError('Cannot restore lean: ROS shutdown; hip pose was not restored')",
                "            # Preserve the completed arm/hand pose; restore only the hips.",
                "            move_to(saved , 810)",
                "        except BaseException as restore_error:",
                "            if not failed:",
                "                raise",
                "            sys.stderr.write('Body lean return failed; original task error preserved: %s\\n' % restore_error)",
                "        finally:",
                "            signal.signal(signal.SIGINT , previous_handler)",
                "        if stopped[0] and not failed:",
                "            raise KeyboardInterrupt");
        }
        if (usesKneeBend) {
            lines.push("", "", "@contextmanager", "def knee_bend_pose():",
                "    angles = GetJointAngle(list(range(1 , 23)))",
                "    if angles is None or len(angles) != 22:",
                "        raise RuntimeError('Cannot knee bend: expected the 22-joint BodyHub state')",
                "    saved = {servo: float(angles[servo - 1]) for servo in (3 , 4 , 5 , 9 , 10 , 11)}",
                "    for servo , angle in saved.items():",
                "        low , high = JOINT_LIMITS[servo - 1]",
                "        if math.isnan(angle) or math.isinf(angle) or not low <= angle <= high:",
                "            raise ValueError('Cannot knee bend: invalid starting leg angle for joint %d' % servo)",
                "    # Preserve the entry pitch offset at the target, using the source squat ratios.",
                "    offsets = {3: saved[3] + saved[4] - saved[5] , 4: 0.0 , 5: 0.0 ,",
                "               9: saved[9] + saved[10] - saved[11] , 10: 0.0 , 11: 0.0}",
                "    slopes = {3: 58.0 , 4: -98.0 , 5: -40.0 , 9: -58.0 , 10: 98.0 , 11: 40.0}",
                "    minimum , maximum = 0.0 , 1.0",
                "    for servo , slope in slopes.items():",
                "        low , high = JOINT_LIMITS[servo - 1]",
                "        bounds = sorted(((low - offsets[servo]) / slope , (high - offsets[servo]) / slope))",
                "        minimum = max(minimum , bounds[0])",
                "        maximum = min(maximum , bounds[1])",
                "    if maximum <= 1e-9 or minimum > maximum:",
                "        raise ValueError('Cannot knee bend: no feasible positive depth for the entry leg pose')",
                "    depth = maximum",
                "    if depth < 1.0 and minimum < maximum:",
                "        # Stay inside a floating-point boundary without clipping any individual joint.",
                "        depth -= min(1e-10 , (maximum - minimum) / 2.0)",
                "    targets = {servo: offsets[servo] + slopes[servo] * depth for servo in slopes}",
                "    for servo , angle in targets.items():",
                "        low , high = JOINT_LIMITS[servo - 1]",
                "        if math.isnan(angle) or math.isinf(angle) or not low <= angle <= high:",
                "            raise ValueError('Cannot knee bend: target angle outside limits for joint %d' % servo)",
                "    print('KNEE_BEND depth=%.6f' % depth)",
                "    try:",
                "        move_to(targets , 800)",
                "        yield",
                "    finally:",
                "        failed = sys.exc_info()[0] is not None",
                "        stopped = [False]",
                "        def defer_return_stop(signum , frame):",
                "            stopped[0] = True",
                "        previous_handler = signal.signal(signal.SIGINT , defer_return_stop)",
                "        try:",
                "            if rospy.is_shutdown():",
                "                raise RuntimeError('Cannot restore knee bend: ROS shutdown; leg pose was not restored')",
                "            move_to(saved , 1000)",
                "        except BaseException as restore_error:",
                "            if not failed:",
                "                raise",
                "            sys.stderr.write('Knee bend return failed; original task error preserved: %s\\n' % restore_error)",
                "        finally:",
                "            signal.signal(signal.SIGINT , previous_handler)",
                "        if stopped[0] and not failed:",
                "            raise KeyboardInterrupt");
        }
        if (usesPoseHelpers) {
            // BodyHub's walking state resets all 22 joints to the startup pose.
            // Save the angles before walking and restore only the joints that
            // differ afterwards, so later blocks continue the previous pose.
            lines.push("", "", "def save_joint_pose():",
                "    try:",
                "        angles = GetJointAngle(list(range(1 , 23)))",
                "    except Exception:",
                "        if rospy.is_shutdown():",
                "            raise",
                "        return None",
                "    if angles is None or len(angles) != 22:",
                "        return None",
                "    saved = []",
                "    for angle in angles:",
                "        value = float(angle)",
                "        if math.isnan(value) or math.isinf(value):",
                "            return None",
                "        saved.append(value)",
                "    return saved",
                "", "", "def restore_joint_pose(saved):",
                "    if saved is None or rospy.is_shutdown():",
                "        return",
                "    try:",
                "        current = GetJointAngle(list(range(1 , 23)))",
                "    except Exception:",
                "        if rospy.is_shutdown():",
                "            raise",
                "        current = None",
                "    targets = {}",
                "    if current is None or len(current) != 22:",
                "        for index in range(22):",
                "            targets[index + 1] = [[[1500 , saved[index]] , [0 , 0] , [0 , 0]]]",
                "    else:",
                "        for index in range(22):",
                "            value = float(current[index])",
                "            if (math.isnan(value) or math.isinf(value) or",
                "                    abs(saved[index] - value) > 0.5):",
                "                targets[index + 1] = [[[1500 , saved[index]] , [0 , 0] , [0 , 0]]]",
                "    if targets:",
                "        play_tracks(targets)");
        }
        if (usesTurnWalking) {
            lines.push("", "", "def walk_turn_left(angle_deg):",
                "    if angle_deg <= 0:",
                "        return",
                "    import math",
                "    import rospkg",
                "    import sys",
                "    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))",
                "    import motion.bodyhub_client as bodycli",
                "    steps = int(math.ceil(angle_deg / 10.0))",
                "    step_deg = angle_deg / steps",
                "    saved = save_joint_pose()",
                "    body = bodycli.BodyhubClient(2)",
                "    if enter_walking(body) is not True:",
                "        raise RuntimeError('BodyHub could not enter walking mode')",
                "    try:",
                "        for _ in range(steps):",
                "            if rospy.is_shutdown():",
                "                raise rospy.ROSInterruptException('ROS shutdown')",
                "            if body.walking(0.0, 0.0, step_deg) != 0:",
                "                raise RuntimeError('Walking command timeout')",
                "        if wait_walking_done_for(body, max(15.0, steps * 2.0 + 10.0)) is not True:",
                "            raise RuntimeError('Turning did not finish in time; check the robot and retry')",
                "    finally:",
                "        restored = bodyhub_to_ready(15.0)",
                "    if restored != True:",
                "        raise RuntimeError('BodyHub could not return to ready mode after walking')",
                "    restore_joint_pose(saved)");
        }
        if (usesForwardWalking) {
            lines.push("", "", "def walk_forward(distance_cm, step_cm):",
                "    if distance_cm <= 0:",
                "        return",
                "    import math",
                "    import rospkg",
                "    import sys",
                "    sys.path.append(rospkg.RosPack().get_path('leju_lib_pkg'))",
                "    import motion.bodyhub_client as bodycli",
                "    ratio = float(distance_cm) / float(step_cm)",
                "    steps = int(round(ratio))",
                "    if steps < 1 or abs(ratio - steps) > 1e-9:",
                "        raise ValueError('Walk distance must be an integer multiple of the step')",
                "    step_m = float(step_cm) / 100.0",
                "    saved = save_joint_pose()",
                "    body = bodycli.BodyhubClient(2)",
                "    if enter_walking(body) is not True:",
                "        raise RuntimeError('BodyHub could not enter walking mode')",
                "    try:",
                "        for _ in range(steps):",
                "            if rospy.is_shutdown():",
                "                raise rospy.ROSInterruptException('ROS shutdown')",
                "            if body.walking(step_m, 0.0, 0.0) != 0:",
                "                raise RuntimeError('Walking command timeout')",
                "        if wait_walking_done_for(body, max(15.0, steps * 2.0 + 10.0)) is not True:",
                "            raise RuntimeError('Walking did not finish in time; check the robot and retry')",
                "    finally:",
                "        restored = bodyhub_to_ready(15.0)",
                "    if restored != True:",
                "        raise RuntimeError('BodyHub could not return to ready mode after walking')",
                "    restore_joint_pose(saved)");
        }
        if (usesCoursePoses) lines.push("", "", `def play_course_poses(frames):
    import os
    import sys
    import rospkg
    scripts = os.path.join(rospkg.RosPack().get_path('ros_actions_node') , 'scripts')
    if scripts not in sys.path:
        sys.path.insert(0 , scripts)
    from lejufunc import client_action
    client_action.action(frames)`);
        if (usesCourseMusic) lines.push("", "", courseMusicRuntime);
        const used = new Set(executable.filter(n => n.type === "call_action").map(n => n.params.action_id));
        for (const module of pythonModules) {
            for (const id of module.actionIds) used.add(id);
        }
        const functions = new Map();
        for (const action of project.actions || []) {
            if (!used.has(action.id)) continue;
            const symbol = "action_" + (functions.size + 1);
            functions.set(action.id, {symbol, name: commentText(action.name)});
            lines.push("", "", "def " + symbol + "():", "    # " + commentText(action.name),
                "    play_tracks(" + encodeTracks(action.tracks, 4) + ")");
        }

        if (pythonModules.length) {
            lines.push("", "", window.RobanPython.guard, "", window.RobanPythonRobot.runtime(pythonMethods));
        }
        if (readsNumbers) lines.push("", "", numberRuntime);
        if (!reportProgress && conditions.some(n => needsConfirmation(n.params))) lines.push("", "", conditionRuntime);
        if (sourceFunctions.size) {
            // Each course function can have its own module globals. Preserve the
            // original name for recursion and isolate equal names across ROS files.
            lines.push("", "", "def bind_course_function(function , original_name):",
                "    from types import FunctionType",
                "    scope = {'__builtins__': __builtins__ , '__name__': function.__name__}",
                "    bound = FunctionType(function.__code__ , scope , original_name , function.__defaults__)",
                "    scope[original_name] = bound",
                "    return bound");
            for (const {source, symbol} of sourceFunctions.values()) {
                requireValue(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(source.entry), "课程函数入口无效");
                const signature = new RegExp("^def " + source.entry + "(?=\\s*\\()", "m");
                requireValue(signature.test(source.source), "课程函数缺少入口 " + source.entry);
                lines.push("", "", "# " + commentText(source.origin), source.source.trimEnd().replace(signature, "def " + symbol),
                    symbol + " = bind_course_function(" + symbol + " , '" + source.entry + "')");
            }
        }
        const moduleFunctions = new Map(usedModules.map((m, index) => [
            m.id, {symbol: "module_" + (index + 1), name: commentText(m.name)}
        ]));
        const moduleById = new Map(usedModules.map(module => [module.id, module]));
        const pathWith = (path, ...parts) => path + " + [" + parts.map(pythonString).join(", ") + "]";
        function tracedCondition(p, loopDepth, path, iterations) {
            let source, parameters;
            if (p.condition_id) {
                source = "python";
                parameters = Object.fromEntries((moduleById.get(p.condition_id).inputs || []).map(input => [input.name, input.default]));
                Object.assign(parameters, p.args);
            } else if (p.operand === "iteration") {
                source = "iteration";
                parameters = {operator: p.operator, threshold: p.threshold};
            } else {
                source = p.operator ? "ros_float32" : "ros_bool";
                parameters = {topic: p.topic, timeout_ms: p.timeout_ms};
                if (p.operator) Object.assign(parameters, {operator: p.operator, threshold: p.threshold});
            }
            return "trace_condition(lambda: " + conditionRead(p, moduleFunctions, loopDepth) + ", " +
                (p.consecutive ?? 1) + ", " + (p.samples ?? 1) + ", " + (p.expected === false ? "False" : "True") + ", " +
                (p.condition_id ? pythonString(p.condition_id) : "None") + ", " + pythonString(source) + ", " +
                (pythonArgs(parameters) || "{}") + ", " + path + ", " + iterations + ")";
        }
        function moduleCall(id, args, path, iterations) {
            const fn = moduleFunctions.get(id);
            if (reportProgress && moduleById.get(id).kind !== "python")
                return fn.symbol + "(" + pathWith(path, "module", id) + ", " + iterations + ")  # " + fn.name;
            return fn.symbol + "(" + pythonArgs(args) + ")  # " + fn.name;
        }
        // Runtime helpers can span many lines. Main statements are emitted
        // one line at a time, so offsets relative to def main() remain stable.
        const flowLines = new Map();
        let mainStart;
        function writeBlock(node, indent, loopDepth = 0, path = "[]", iterations = "[]") {
            const p = node.params;
            if (reportProgress) lines.push(indent + "trace_event('step', " + path + ", " + iterations +
                ", type=" + pythonString(node.type) + ")");
            if (mainStart !== undefined && branchKeys(node.type).length && node.type !== "if_bool")
                flowLines.set(node, lines.length - mainStart);
            if (node.type === "source_module") {
                if (p.module_id !== undefined) {
                    lines.push(indent + moduleCall(p.module_id, null, path, iterations));
                } else if (sourceFunctions.has(p.ref)) {
                    const fn = sourceFunctions.get(p.ref);
                    if (fn.source.id === "turn_left")
                        lines.push(indent + "walk_turn_left(10.0)  # " + commentText(fn.source.name));
                    else if (poseRestoringRefs.has(fn.source.id)) {
                        lines.push(indent + "_walk_saved_pose = save_joint_pose()");
                        lines.push(indent + fn.symbol + "()  # " + commentText(fn.source.name));
                        lines.push(indent + "restore_joint_pose(_walk_saved_pose)");
                    }
                    else
                        lines.push(indent + fn.symbol + "()  # " + commentText(fn.source.name));
                } else {
                    lines.push(indent + "raise RuntimeError(" + pythonString("未选择执行函数的源码模块：" + (p.name || p.ref)) + ")");
                }
                return;
            }
            if (node.type === "course_tracks" || node.type === "course_poses") {
                if (p.music.length) {
                    const cues = p.music.map(cue => "(" + pythonString(cue.file) + " , " + cue.delay_ms + ")");
                    lines.push(indent + "with course_audio([" + cues.join(" , ") + "]):");
                    indent += "    ";
                }
                if (node.type === "course_tracks") {
                    lines.push(indent + "play_tracks(" + encodeTracks(p.tracks, indent.length) + ")");
                } else {
                    lines.push(indent + "play_course_poses([");
                    for (const pose of p.sequence) {
                        lines.push(indent + "    ([" + pose.angles.join(" , ") + "] , " +
                            pose.duration_ms + " , " + pose.hold_ms + ") ,");
                    }
                    lines.push(indent + "])");
                }
                return;
            }
            if (node.type === "repeat") {
                const turn = "turn_" + (loopDepth + 1);
                const loop = usesTurns || reportProgress ? "for " + turn + " in range(1, " + p.count + " + 1):" :
                    "for _ in range(" + p.count + "):";
                lines.push(indent + loop,
                    indent + "    if rospy.is_shutdown():",
                    indent + "        raise rospy.ROSInterruptException('ROS shutdown')");
                const nestedIterations = reportProgress ? iterations + " + [" + turn + "]" : iterations;
                if (reportProgress) lines.push(indent + "    trace_event('loop', " + path + ", " + nestedIterations +
                    ", iteration=" + turn + ", count=" + p.count + ")");
                writeBranch(branchSteps(node, "body"), indent, loopDepth + 1, pathWith(path, "body"), nestedIterations);
                return;
            }
            if (node.type === "body_lean" || node.type === "knee_bend") {
                const postureArgument = node.type === "body_lean" && p.offset_deg !== undefined ? p.offset_deg : "";
                lines.push(indent + "with " + (node.type === "body_lean" ? "body_lean_pose" : "knee_bend_pose") +
                    "(" + postureArgument + "):");
                writeBranch(p.body, indent, loopDepth, pathWith(path, "body"), iterations);
                return;
            }
            if (node.type === "if_bool") {
                let expression = conditionExpression(p, moduleFunctions, loopDepth);
                if (reportProgress) {
                    const traced = tracedCondition(p, loopDepth, path, iterations);
                    // Keep the editor's pure loop comparison visible at its mapped source line.
                    // It has no sensor read or user-code side effect to repeat.
                    if (p.operand === "iteration") lines.push(indent + traced);
                    else expression = traced;
                }
                if (mainStart !== undefined) flowLines.set(node, lines.length - mainStart);
                lines.push(indent + "if " + expression + ":");
                writeBranch(branchSteps(node, "body"), indent, loopDepth, pathWith(path, "body"), iterations);
                const otherwise = branchSteps(node, "otherwise");
                if (otherwise.length) {
                    lines.push(indent + "else:");
                    writeBranch(otherwise, indent, loopDepth, pathWith(path, "otherwise"), iterations);
                }
                return;
            }
            if (node.type === "call_module") {
                lines.push(indent + moduleCall(p.module_id, p.args, path, iterations));
                return;
            }
            if (node.type === "call_action") {
                const action = functions.get(p.action_id);
                lines.push(indent + action.symbol + "()  # " + action.name);
            } else if (node.type === "turn_left") {
                lines.push(indent + "walk_turn_left(" + p.angle_deg + ")");
            } else if (node.type === "walk_distance") {
                lines.push(indent + "walk_forward(" + p.distance_cm + ", " + p.step_cm + ")");
            } else if (node.type === "wait") {
                lines.push(indent + "rospy.sleep(" + p.duration_ms + " / 1000.0)");
            } else {
                const targets = node.type === "prepare_grasp" ? shoulderTargets(p)
                    : taskMotionTypes.includes(node.type) ? taskMotionTargets(node.type, p)
                    : node.type === "pose" ? p.targets : [p];
                const pairs = targets.map(target => target.joint_id + ": " + target.target_deg);
                lines.push(indent + "move_to({" + pairs.join(" , ") + "} , " + p.duration_ms + ")");
            }
        }

        function writeBranch(steps, indent, loopDepth, path = "[]", iterations = "[]") {
            if (!steps.length) lines.push(indent + "    pass");
            steps.forEach((step, index) => writeBlock(step, indent + "    ", loopDepth,
                pathWith(path, String(index)), iterations));
        }

        for (const module of usedModules) {
            const {symbol, name} = moduleFunctions.get(module.id);
            if (module.kind === "python") {
                const source = symbol + "_source", actions = symbol + "_actions", methods = symbol + "_uses";
                lines.push("", "", source + " = " + pythonString(module.source),
                    actions + " = [" + module.actionIds.map(pythonString).join(" , ") + "]",
                    methods + " = [" + module.uses.map(pythonString).join(" , ") + "]",
                    "check_robot_dependencies(inspect_robot_source(" + source + ") , " + actions + " , " + methods + ")",
                    "", "", "def " + symbol + "(arguments=None):", "    # " + name);
                const entries = module.actionIds.map(id => pythonString(id) + ": " + functions.get(id).symbol);
                lines.push("    robot = ModuleRobot({" + entries.join(" , ") + "})");
                const call = "return run_robot_module(" + source + " , robot , " + actions + " , " + methods + " , arguments)";
                if (module.uses.includes("wait_for_ball") || module.uses.includes("ball_visible")) {
                    lines.push("    try:", "        " + call, "    finally:", "        robot.close()");
                } else lines.push("    " + call);
            } else {
                lines.push("", "", "def " + symbol + (reportProgress ? "(trace_path=None, trace_iterations=None):" : "():"), "    # " + name);
                if (reportProgress) lines.push("    trace_path = list(trace_path or [])", "    trace_iterations = list(trace_iterations or [])");
                for (const [index, node] of moduleChains.get(module.id).entries()) writeBlock(node, "    ", 0,
                    reportProgress ? pathWith("trace_path", node.id ?? String(index)) : "[]",
                    reportProgress ? "trace_iterations" : "[]");
            }
        }

        mainStart = lines.length + 2;
        lines.push("", "", "def main():", managedMotion
            ? "    rospy.init_node('roban_studio' , anonymous = True , disable_signals = True)"
            : "    rospy.init_node('roban_studio' , anonymous = True)");
        if (usesMotion) {
            if (managedMotion) lines.push("    with motion_control():");
            else lines.push("    if bodyhub_ready() is not True:",
                "        raise RuntimeError('BodyHub is not ready for control ID 2')",
                "    try:");
        }
        const indent = usesMotion ? "        " : "    ";
        let step = 0;
        for (const node of ordered) {
            if (node.type === "start") continue;
            if (reportProgress) lines.push(indent + "report_node(" + step++ + ", " + pythonString(node.id) + ")");
            writeBlock(node, indent);
        }
        if (usesMotion && !managedMotion) lines.push("    finally:",
            "        failed = sys.exc_info()[0] is not None",
            "        try:",
            "            if bodyhub_to_reset() is not True:",
            "                raise RuntimeError('Could not confirm BodyHub reset')",
            "        except BaseException as reset_error:",
            "            if not failed:",
            "                raise",
            "            sys.stderr.write('BodyHub reset failed; original task error preserved: %s\\n' % reset_error)");
        lines.push("", "", "if __name__ == '__main__':");
        if (managedMotion) lines.push("    signal.signal(signal.SIGINT , signal.default_int_handler)",
            "    try:", "        main()", "    except KeyboardInterrupt:", usesMotion
            ? "        raise RuntimeError('Interrupted before BodyHub state could be confirmed')"
            : "        sys.exit(130)");
        else lines.push("    main()");
        lines.push("");
        return {code: lines.join("\n"), ordered, detached, unresolved, usedModules, flowLines};
    }

    window.RobanCore = Object.freeze({validateProject, validateModule, validateTrackStructure, timeIncreases,
        comparisons, iterationComparisons, maxFlowDepth, projectVersion, branchKeys, branchName, branchSteps, walkSteps,
        compile, limits, jointName, graspPreparation, shoulderTargets, switchGraspArm,
        taskMotionTypes, taskMotionDefaults, taskMotionTargets,
        turnLeftDefaults, turnLeftLimits, walkDistanceDefaults, walkDistanceLimits,
        moduleReferences, actionReferences, isCondition, inspectProgram, dependencies});
})();
