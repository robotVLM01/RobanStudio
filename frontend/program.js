// AI, bundled examples and the canvas use the same step types and dependency checks.
(() => {
    "use strict";
    const core = window.RobanCore;
    const maxSteps = 64;
    const fields = {
        wait: ["duration_ms"],
        move_joint: ["joint_id", "target_deg", "duration_ms"],
        pose: ["targets", "duration_ms"],
        call_action: ["action_id"],
        call_module: ["module_id", "args"],
        repeat: ["count", "body", "module_id", "args"],
        if_bool: ["condition_id", "args", "topic", "timeout_ms", "expected", "operand", "operator", "threshold",
            "consecutive", "samples", "body", "otherwise", "module_id", "else_module_id"]
    };

    const prompt = `你的任务是为 RobanStudio 设计可编辑的积木流程。输出格式改为单个 JSON 对象
{"kind":"program","name":"流程名称","modules":[],"steps":[{"type":"wait","params":{"duration_ms":500}}]}。
steps 为插入主画布的步骤，不写 start、连线或坐标。每步有 type 与 params。允许的 type 和对应参数名为 ${JSON.stringify(fields)}。
优先复用提供的动作和模块。call_action 引用 actions 里的动作，call_module 引用 modules 中的动作模块或新定义的模块。已有模块只能按 ID 引用，不要在输出的 modules 里重新定义。输入参数见 inputs，使用 args 传值。move_joint 的角度须在对应关节范围内；pose.targets 为 [{joint_id,target_deg}]。repeat 的 count 为 1 至 10000 的整数。
新模块在输出 modules 内定义，最多 16 个。每个使用新的简短英文 id、中文 name。组合写 {"id":"greet","name":"问候","kind":"steps","steps":[...]}，可引用其他模块，禁止递归。自定义算法写 {"id":"near","name":"距离检测","kind":"python","source":"完整的 Python 源码"}。只定义会用到的模块。动作 ID 与模块 ID 不能混用。
repeat.params.body 是每次循环执行的步骤列表。if_bool.params.body 与 otherwise 分别是条件满足和不满足时的步骤列表。每个列表与 steps 同格式，允许嵌套。也可用 module_id、else_module_id 分别代替 body、otherwise 引用单个模块，不执行写 null。同一区域不可同时提供两者。
if_bool.params 在循环内部可用 operand="iteration"、operator（==、!=、<、<=、>、>= 之一）、threshold（1 至 10000 的整数）比较最近一层循环的轮次，从 1 开始，不读传感器，不提供采样参数。
感知判断用 topic 和 timeout_ms 读取 ROS Bool，或加 operator（<、<=、>、>= 之一）和数字 threshold 比较 ROS Float32。也可用 condition_id 引用只返回 True/False 的 Python 判断函数。只有布尔判断可设置 expected，默认 true。samples 为最多采样次数，consecutive 为连续命中次数，均默认 1。不要把感知和后续动作都写进 Python。每次判断只读一帧，超时抛错，连续判断留给积木。返回原生 bool，不能调用 robot 动作或等待。args 可按参数名覆盖默认值，if_bool 的 args 只给判断函数。
例如判断距离并等待：{"kind":"program","name":"接近检测","modules":[{"kind":"python","id":"near","name":"目标接近","source":"import rospy\\nfrom sensor_msgs.msg import Range\\n\\ndef is_near(robot, limit=0.4):\\n    msg = rospy.wait_for_message('/range', Range, timeout=3)\\n    return msg.min_range <= msg.range < limit"},{"kind":"steps","id":"pause","name":"停留","steps":[{"type":"wait","params":{"duration_ms":500}}]}],"steps":[{"type":"if_bool","params":{"condition_id":"near","args":{"limit":0.3},"consecutive":2,"samples":5,"module_id":"pause","else_module_id":null}}]}。
如有 currentProgram，保留用户未要求更改的步骤、参数和模块引用，在此基础上返回完整新版本。每段最多 ${maxSteps} 步。无法完成时仅返回 {"unsupported":"简要原因"}。`;

    function check(condition, message) {
        if (!condition) throw new Error(message);
    }
    function only(value, keys) {
        return value && typeof value === "object" && !Array.isArray(value)
            && Object.keys(value).every(key => keys.includes(key));
    }
    function validName(text) {
        return typeof text === "string" && text.trim() && text.length <= 80;
    }
    function checkSteps(steps, depth = 0) {
        check(depth <= core.maxFlowDepth, "流程嵌套过深");
        check(Array.isArray(steps) && steps.length && steps.length <= maxSteps, "每段流程需要 1 至 " + maxSteps + " 个步骤");
        steps.forEach((step, i) => {
            const label = "第 " + (i + 1) + " 步";
            check(only(step, ["type", "params"]) && typeof step.type === "string" && Object.hasOwn(fields, step.type),
                label + "的积木类型无效");
            const {type, params} = step;
            check(only(params, fields[type]), label + "包含不支持的 " + type + " 参数");
            for (const key of core.branchKeys(type)) {
                if (params[key] === undefined) continue;
                check(Array.isArray(params[key]), label + "需要步骤列表");
                if (params[key].length) checkSteps(params[key], depth + 1);
            }
            if (type === "repeat") check(params.module_id || params.body?.length, label + "缺少循环体");
            if (type === "if_bool") check(params.module_id || params.else_module_id || params.body?.length ||
                params.otherwise?.length, label + "至少需要一个分支");
            if (type === "pose") check(Array.isArray(params.targets) &&
                params.targets.every(t => only(t, ["joint_id", "target_deg"])), label + "的关节列表无效");
        });
    }

    function chain(steps) {
        const nodes = [{type: "start", params: {}}, ...steps].map((step, i) =>
            ({...step, id: String(i), x: 40 + 196 * i, y: 80}));
        return {nodes, edges: nodes.slice(1).map((node, i) => ({from: nodes[i].id, to: node.id}))};
    }

    function prepare(draft, actions, available, inspect) {
        check(only(draft, ["kind", "name", "steps", "modules"]) && draft.kind === "program" && validName(draft.name),
            "需要 kind=program、流程名称、模块和步骤列表");
        checkSteps(draft.steps);
        const definitions = draft.modules ?? [];
        check(Array.isArray(definitions) && definitions.length <= 16, "新模块最多 16 个");
        for (const item of definitions) {
            check(only(item, ["id", "name", "kind", item?.kind === "python" ? "source" : "steps"]) &&
                validName(item.name) && typeof item.id === "string" && /^[A-Za-z][\w-]{0,63}$/.test(item.id),
                "新模块需要独立的英文 ID、名称和实现");
            if (item.kind === "python") {
                check(typeof item.source === "string" && item.source.trim() && item.source.length <= 16000,
                    "请为「" + item.name + "」提供完整 Python 源码");
            } else {
                check(item.kind === "steps", "模块类型应为 python 或 steps");
                checkSteps(item.steps);
            }
        }
        const sources = definitions.filter(m => m.kind === "python").map(m => m.source);
        check(!sources.length || inspect, "含自定义 Python 的流程需要在本机工作台校验后插入");
        const metadata = sources.length ? inspect(sources) : [];
        let index = 0;
        const modules = definitions.map(({id, name, kind, steps, source}) => {
            if (kind === "steps") return {id, name, ...chain(steps)};
            const info = metadata[index++];
            check(!info.uses.some(key => ["ball_visible", "wait_for_ball"].includes(key)),
                "请用图像和 OpenCV 实现感知逻辑");
            return {id, name, kind, source, ...info};
        });
        const {ordered, moduleChains} = core.inspectProgram({...chain(draft.steps), modules},
            new Set(actions.map(a => a.id)), available);
        const used = core.dependencies(ordered, moduleChains);
        const predicates = new Set([...available, ...modules].filter(core.isCondition).map(m => m.id));
        for (const {params: p} of core.walkSteps(ordered.concat(...moduleChains.values()))) {
            check(!predicates.has(p.module_id) && !predicates.has(p.else_module_id),
                "判断函数的返回值需要接入条件积木，请通过 condition_id 引用它");
        }
        for (const m of modules) check(used.has(m.id), "新模块「" + m.name + "」没有被流程引用");
        return {kind: "program", name: draft.name, steps: draft.steps, modules};
    }

    function describe(plan) {
        const modules = plan.modules.map(({id, name, source, nodes}) => source
            ? {id, name, kind: "python", source}
            : {id, name, kind: "steps", steps: nodes.slice(1).map(({type, params}) => ({type, params}))});
        return {...plan, modules};
    }

    // Only connected operations and their public arguments are sent when editing a canvas.
    function fromCanvas(ordered) {
        if (ordered.length < 2 || ordered.length - 1 > maxSteps) return null;
        function publicStep({type, params}) {
            const values = Object.fromEntries(fields[type].filter(k => Object.hasOwn(params, k)).map(k => [k, params[k]]));
            for (const key of core.branchKeys(type)) {
                if (values[key]) values[key] = values[key].map(publicStep);
            }
            return {type, params: values};
        }
        return {kind: "program", name: "当前主程序", steps: ordered.slice(1).map(publicStep), modules: []};
    }

    function sameStep(a, b) {
        return a?.type === b.type && JSON.stringify(a.params) === JSON.stringify(b.params);
    }
    function sameChain(before, current) {
        return before.length === current.length && before.every((node, i) =>
            node.id === current[i].id && sameStep(node, current[i]));
    }
    function firstChange(before, after) {
        const i = after.findIndex((step, index) => !sameStep(before[index], step));
        if (i >= 0) return i;
        return before.length > after.length ? after.length - 1 : 0;
    }
    // Packaging and AI revisions both replace a connected range, preserving detached work.
    function replaceRange(project, ordered, before, after) {
        const start = ordered.findIndex(n => n.id === before[0].id);
        const current = ordered.slice(start, start + before.length);
        check(start > 0 && sameChain(before, current), "画布内容已更改，请根据最新流程重新操作。");
        const removed = new Set(current.map(n => n.id));
        project.nodes = project.nodes.filter(n => !removed.has(n.id));
        project.edges = project.edges.filter(e => !removed.has(e.from) && !removed.has(e.to));
        let previous = ordered[start - 1];
        for (const [i, step] of after.entries()) {
            const {x, y} = current[i] || {x: previous.x + 196, y: previous.y};
            const node = {...step, x, y};
            project.nodes.push(node);
            project.edges.push({from: previous.id, to: node.id});
            previous = node;
        }
        const successor = ordered[start + before.length];
        if (successor) project.edges.push({from: previous.id, to: successor.id});
    }

    // Model-proposed IDs are local to the draft. Only allocate project IDs on acceptance.
    function instantiate(plan, uid) {
        const {steps, modules} = structuredClone(plan);
        const ids = new Map(modules.map(m => [m.id, uid("module")]));
        for (const m of modules) m.id = ids.get(m.id);
        const actionIds = new Set(modules.flatMap(m => m.actionIds || []));
        for (const {type, params} of core.walkSteps(steps.concat(modules.flatMap(m => m.nodes || [])))) {
            if (type === "call_action") actionIds.add(params.action_id);
            for (const key of ["module_id", "else_module_id", "condition_id"]) {
                if (ids.has(params[key])) params[key] = ids.get(params[key]);
            }
        }
        return {steps, modules, actionIds};
    }
    window.RobanProgram = {prompt, prepare, describe, fromCanvas, sameChain, firstChange, replaceRange, instantiate};
})();
