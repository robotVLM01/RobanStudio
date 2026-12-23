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
        // The recorder and the walking controller disagree on arm sides.
        // Keep these labels tied to the on-wire servo ID.
        [13, "肩俯仰（13 号）"], [14, "肩侧摆（14 号）"], [15, "肘部（15 号）"],
        [16, "肩俯仰（16 号）"], [17, "肩侧摆（17 号）"], [18, "肘部（18 号）"],
        [19, "右手爪"], [20, "左手爪"],
        [21, "头部转向"], [22, "头部俯仰"],
    ]);

    function jointName(id) {
        return jointNames.get(Number(id)) || "舵机 " + id;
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
        if (type === "repeat") return ["body"];
        if (type === "if_bool") return ["body", "otherwise"];
        return [];
    }

    function branchName(type, key) {
        return type === "repeat" ? "循环内" : key === "body" ? "满足时" : "否则";
    }

    // Older readers ignore unfamiliar parameters. Mark extended flows so an
    // older compiler will reject the file instead of silently omitting steps.
    function projectVersion(project) {
        const extended = ({type, params: p}) => (type === "repeat" && p.body !== undefined) ||
            (type === "if_bool" && (p.body !== undefined || p.otherwise !== undefined ||
                p.operator !== undefined || p.expected === false));
        return project.version === 2 || project.nodes.some(extended) ||
            project.modules?.some(m => m.nodes?.some(extended)) ? 2 : 1;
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
            case "move_joint":
                checkTarget(p.joint_id, p.target_deg, label);
                checkMotionTime(p.duration_ms, false, label + "的运动时长");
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
        return inspectModule(module, new Set(actions.map(action => action.id)),
            modules && new Map(modules.map(m => [m.id, m])));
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
        return {...inspectChain(project, actionIds, catalogue), moduleChains};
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

    const numberRuntime = `def read_number(topic, timeout):
    import math
    value = rospy.wait_for_message(topic, Float32, timeout=timeout).data
    if math.isnan(value) or math.isinf(value):
        raise ValueError('Invalid Float32 message on %s' % topic)
    return value`;

    function needsConfirmation(p) {
        return p.condition_id || p.samples > 1 || p.expected === false;
    }

    function conditionExpression(p, functions, loopDepth) {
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
        if (!needsConfirmation(p)) return test;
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
        const needsMoveTo = pythonMethods.has("move_joint") || pythonMethods.has("pose") ||
            executable.some(n => n.type === "move_joint" || n.type === "pose");
        const usesCoursePoses = executable.some(node => node.type === "course_poses");
        const usesCourseMusic = executable.some(node =>
            (node.type === "course_tracks" || node.type === "course_poses") && node.params.music.length);
        const usesMotion = needsMoveTo || usesCoursePoses || pythonMethods.has("play_action") ||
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
        if (reportProgress) {
            lines.push("import signal", "import sys", "", "", "def report_node(index):",
                "    sys.stdout.write('@@ROBAN {\"event\":\"node\",\"index\":%d}\\n' % index)",
                "    sys.stdout.flush()");
        }
        if (usesMotion) {
            if (reportProgress) lines.push("from contextlib import contextmanager");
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
            if (reportProgress) {
                lines.push("", "", "@contextmanager", "def motion_control():",
                    "    stopped = [False]",
                    "    def defer_stop(signum , frame):",
                    "        stopped[0] = True",
                    "    # Finish the ownership transition even if Stop arrives during a ROS service call.",
                    "    signal.signal(signal.SIGINT , defer_stop)",
                    "    if SetBodyhubTo_setStatus(2) is not True:",
                    "        raise RuntimeError('BodyHub is not ready for control ID 2')",
                    "    try:",
                    "        signal.signal(signal.SIGINT , signal.default_int_handler)",
                    "        if stopped[0]:",
                    "            raise KeyboardInterrupt",
                    "        yield",
                    "    except KeyboardInterrupt:",
                    "        stopped[0] = True",
                    "    finally:",
                    "        signal.signal(signal.SIGINT , defer_stop)",
                    "        if ResetBodyhub() is not True:",
                    "            raise RuntimeError('Could not confirm BodyHub reset')",
                    "    if stopped[0]:",
                    "        sys.exit(130)");
            }
        }
        if (needsMoveTo) {
            lines.push("", "", "def move_to(targets , duration_ms):",
                "    tracks = {servo: [[[duration_ms , angle] , [0 , 0] , [0 , 0]]]",
                "              for servo , angle in targets.items()}",
                "    play_tracks(tracks)");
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
        if (conditions.some(n => needsConfirmation(n.params))) lines.push("", "", conditionRuntime);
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
        // Runtime helpers can span many lines. Main statements are emitted
        // one line at a time, so offsets relative to def main() remain stable.
        const flowLines = new Map();
        let mainStart;
        function writeBlock(node, indent, loopDepth = 0) {
            const p = node.params;
            if (mainStart !== undefined && branchKeys(node.type).length) flowLines.set(node, lines.length - mainStart);
            if (node.type === "source_module") {
                if (p.module_id !== undefined) {
                    const fn = moduleFunctions.get(p.module_id);
                    lines.push(indent + fn.symbol + "()  # " + fn.name);
                } else if (sourceFunctions.has(p.ref)) {
                    const fn = sourceFunctions.get(p.ref);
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
                const loop = usesTurns ? "for turn_" + (loopDepth + 1) + " in range(1, " + p.count + " + 1):" :
                    "for _ in range(" + p.count + "):";
                lines.push(indent + loop,
                    indent + "    if rospy.is_shutdown():",
                    indent + "        raise rospy.ROSInterruptException('ROS shutdown')");
                writeBranch(branchSteps(node, "body"), indent, loopDepth + 1);
                return;
            }
            if (node.type === "if_bool") {
                lines.push(indent + "if " + conditionExpression(p, moduleFunctions, loopDepth) + ":");
                writeBranch(branchSteps(node, "body"), indent, loopDepth);
                const otherwise = branchSteps(node, "otherwise");
                if (otherwise.length) {
                    lines.push(indent + "else:");
                    writeBranch(otherwise, indent, loopDepth);
                }
                return;
            }
            if (node.type === "call_module") {
                const fn = moduleFunctions.get(p.module_id);
                lines.push(indent + fn.symbol + "(" + pythonArgs(p.args) + ")  # " + fn.name);
                return;
            }
            if (node.type === "call_action") {
                const action = functions.get(p.action_id);
                lines.push(indent + action.symbol + "()  # " + action.name);
            } else if (node.type === "wait") {
                lines.push(indent + "rospy.sleep(" + p.duration_ms + " / 1000.0)");
            } else {
                const targets = node.type === "pose" ? p.targets : [p];
                const pairs = targets.map(target => target.joint_id + ": " + target.target_deg);
                lines.push(indent + "move_to({" + pairs.join(" , ") + "} , " + p.duration_ms + ")");
            }
        }

        function writeBranch(steps, indent, loopDepth) {
            if (!steps.length) lines.push(indent + "    pass");
            for (const step of steps) writeBlock(step, indent + "    ", loopDepth);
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
                lines.push("", "", "def " + symbol + "():", "    # " + name);
                for (const node of moduleChains.get(module.id)) writeBlock(node, "    ");
            }
        }

        mainStart = lines.length + 2;
        lines.push("", "", "def main():", reportProgress
            ? "    rospy.init_node('roban_studio' , anonymous = True , disable_signals = True)"
            : "    rospy.init_node('roban_studio' , anonymous = True)");
        if (usesMotion) {
            if (reportProgress) lines.push("    with motion_control():");
            else lines.push("    if SetBodyhubTo_setStatus(2) is not True:",
                "        raise RuntimeError('BodyHub is not ready for control ID 2')",
                "    try:");
        }
        const indent = usesMotion ? "        " : "    ";
        let step = 0;
        for (const node of ordered) {
            if (node.type === "start") continue;
            if (reportProgress) lines.push(indent + "report_node(" + step++ + ")");
            writeBlock(node, indent);
        }
        if (usesMotion && !reportProgress) lines.push("    finally:", "        ResetBodyhub()");
        lines.push("", "", "if __name__ == '__main__':");
        if (reportProgress) lines.push("    signal.signal(signal.SIGINT , signal.default_int_handler)",
            "    try:", "        main()", "    except KeyboardInterrupt:", usesMotion
            ? "        raise RuntimeError('Interrupted before BodyHub state could be confirmed')"
            : "        sys.exit(130)");
        else lines.push("    main()");
        lines.push("");
        return {code: lines.join("\n"), ordered, detached, unresolved, usedModules, flowLines};
    }

    window.RobanCore = Object.freeze({validateProject, validateModule, validateTrackStructure, timeIncreases,
        comparisons, iterationComparisons, maxFlowDepth, projectVersion, branchKeys, branchName, branchSteps, walkSteps,
        compile, limits, jointName, moduleReferences, isCondition, inspectProgram, dependencies});
})();
