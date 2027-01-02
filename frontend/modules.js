(() => {
    "use strict";

    const types = {call_action: "调用动作", wait: "等待", move_joint: "关节转到", pose: "同步姿态", prepare_grasp: "举手 · 取物准备",
        head_yaw: "摆头", head_pitch: "低头", gripper: "开闭夹爪", turn_left: "左转", walk_distance: "可变距离行走"};
    const nestedTypes = {call_module: "调用模块", if_bool: "如果…否则", repeat: "循环", body_lean: "身体前倾", knee_bend: "屈膝"};
    const stepTypes = {...types, sdk_pose: "全身姿态帧", track_keyframe: "轨迹关键帧", course_music: "同步配乐", source_module: "模块"};
    const jointIds = Array.from({length: 22}, (_, index) => index + 1);
    const armJointIds = jointIds.filter(id => id >= 13 && id <= 20);
    const armTypes = new Set(["call_action", "wait", "move_joint", "pose", "prepare_grasp", "gripper",
        "call_module", "if_bool", "repeat"]);
    const core = window.RobanCore;
    const {element, button, field, select, numberField, watchTextareaSize, copySourceButton, flowFields} = window.RobanControls;
    function dialog(title) {
        const el = element("dialog", "module-dialog");
        el.setAttribute("aria-label", title);
        el.append(element("h2", "", title));
        const sizing = watchTextareaSize(el);
        el.addEventListener("close", () => {
            sizing?.disconnect();
            el.remove();
        }, {once: true});
        document.body.append(el);
        return el;
    }
    function kindLabel(module) {
        return module.kind === "python" ? "MyBlock" : module.courseId ? "动作组" : "积木组合";
    }
    function basicStepText(step, actions, modules = []) {
        const p = step.params;
        const name = id => {
            const item = modules.find(m => m.id === id);
            return item ? window.RobanControls.resourceName(modules, item) : "跳过";
        };
        if (step.type === "call_module") return name(p.module_id);
        function sequence(key) {
            const items = core.branchSteps(step, key);
            if (!items.length) return "跳过";
            return items.map(item => {
                const detail = basicStepText(item, actions, modules);
                if (item.type === "repeat") return "循环（" + detail + "）";
                if (item.type === "if_bool") return "如果（" + detail + "）";
                return item.type === "wait" ? "等待 " + detail : detail;
            }).join(" → ");
        }
        if (step.type === "repeat") return p.count + " 次 · " + sequence("body");
        if (step.type === "body_lean") return (Object.hasOwn(p, "offset_deg")
            ? "前倾增量 " + p.offset_deg + "°" : "旧版固定目标 3=23° / 9=−23°") +
            " → " + sequence("body") + " → 固定等待 2 秒 → 恢复前倾前身体角度";
        if (step.type === "knee_bend") return "屈膝 → " + sequence("body") + " → 恢复屈膝前腿部姿态";
        if (step.type === "if_bool") {
            const {source, test, sampling} = window.RobanControls.conditionParts(p, modules);
            return [source + " " + test, sampling, "满足时 " + sequence("body"), "否则 " + sequence("otherwise")]
                .filter(Boolean).join(" · ");
        }
        if (step.type === "call_action") {
            const action = actions.find(a => a.id === p.action_id);
            return action ? window.RobanControls.resourceName(actions, action) : "";
        }
        if (step.type === "pose") return p.targets.length + " 个关节 · " + p.duration_ms + " ms";
        if (step.type === "prepare_grasp") return (p.arm === "right" ? "右手" : "左手") +
            " · 前后 " + p.pitch_deg + "° · 侧摆 " + p.roll_deg + "° · " + p.duration_ms + " ms";
        if (step.type === "turn_left") return "原地 " + p.angle_deg + "°";
        if (step.type === "walk_distance") return "行走 " + p.distance_cm + " cm · 步幅 " + p.step_cm + " cm";
        if (core.taskMotionTypes.includes(step.type)) return core.taskMotionTargets(step.type, p)
            .map(target => core.jointName(target.joint_id) + " " + target.target_deg + "°").join(" · ") + " · " + p.duration_ms + " ms";
        if (step.type === "move_joint") return core.jointName(p.joint_id) + " · " + p.target_deg + "° · " + p.duration_ms + " ms";
        return p.duration_ms + " ms";
    }

    function chooseRange({ordered, selected, actions, modules, onChoose}) {
        const list = ordered;
        const labels = {...types, ...nestedTypes};
        const titles = list.map(node => labels[node.type] ? labels[node.type] + " · " + basicStepText(node, actions, modules) : "");
        const options = titles.flatMap((title, i) => title ? [[String(i), (i + 1) + ". " + title]] : []);
        if (!options.length) return;
        const el = dialog("封装画布片段");
        el.classList.add("module-range-dialog");
        const firstIndex = list.findIndex(node => node.id === selected);
        const first = select(options, options.find(([id]) => Number(id) === firstIndex)?.[0] ?? options[0][0], update);
        const last = element("select");
        const preview = element("ol", "module-range-preview");
        const count = element("h3");
        count.setAttribute("aria-live", "polite");
        function previewRange() {
            const start = Number(first.value), end = Number(last.value);
            count.textContent = "选中步骤 · " + (end - start + 1);
            preview.start = start + 1;
            preview.replaceChildren(...list.slice(start, end + 1).map(node => {
                const item = element("li");
                item.append(element("strong", "", labels[node.type]), element("span", "", basicStepText(node, actions, modules)));
                return item;
            }));
        }
        function update() {
            const start = Number(first.value);
            last.replaceChildren();
            for (let i = start; i < list.length && titles[i]; i++) {
                last.add(new Option((i + 1) + ". " + titles[i], String(i)));
            }
            last.selectedIndex = last.options.length - 1;
            previewRange();
        }
        last.onchange = previewRange;
        update();
        const fields = element("div", "module-range-fields");
        fields.append(field("起始积木", first), field("结束积木", last));
        const group = element("section", "module-selected-range");
        group.append(count, preview);
        const buttons = element("div", "module-buttons");
        buttons.append(button("取消", () => el.close()), button("下一步", () => {
            const nodes = list.slice(Number(first.value), Number(last.value) + 1);
            el.close();
            onChoose(nodes);
        }));
        const body = element("div", "module-range-body");
        body.append(fields, group, buttons);
        el.append(body);
        el.showModal();
    }

    function open({id, original, scope, steps: initial, capture, actionOptions, actions = actionOptions, modules = [], uid, onSave}) {
        const choices = modules.filter(m => m.id !== id);
        const firstCall = choices.find(m => !core.isCondition(m));
        const pythonModules = choices.filter(m => m.kind === "python");
        const title = original?.courseId ? "编辑动作组" : original ? "编辑积木组合" : capture ? "封装积木组合" : "新建积木组合";
        const el = dialog(title);
        const form = element("form", "module-step-form");
        const name = element("input");
        name.required = true;
        name.className = "module-name";
        name.value = original?.name ?? "";
        name.placeholder = "例如：点头致意";
        const description = element("textarea");
        description.rows = 2;
        description.value = original?.description ?? "";
        description.placeholder = "这个组合完成什么动作？";
        const header = element("div", "module-metadata");
        if (scope) header.append(scope.control);
        header.append(field("模块名称", name), field("说明（选填）", description));

        if (original?.courseId && original.source) {
            const source = original.source + (original.sourceVariable ? " · " + original.sourceVariable : "");
            const origin = element("p", "field-note module-origin");
            origin.append(element("span", "", "来源"), element("span", "", source));
            header.append(origin);
        }
        const steps = structuredClone(initial ?? []);
        // Check references in their complete container context. A knee container
        // is allowed during a lean, but a knee cannot hide another knee or lean.
        const safeReferences = new Map();
        let probeId = "__posture_editor_probe__";
        while (modules.some(module => module.id === probeId)) probeId += "_";
        function allowReference(type, reference, insideLean, insideKnee, result) {
            const params = type === "call_action" ? {action_id: reference.id} : {module_id: reference.id};
            let item = {type, params};
            if (insideKnee) item = {type: "knee_bend", params: {body: [item]}};
            if (insideLean) item = {type: "body_lean", params: {body: [item]}};
            const probe = {id: probeId, name: "姿态容器范围检查", nodes: [
                {id: "start", type: "start", params: {}, x: 0, y: 0},
                {id: "posture", ...item, x: 196, y: 0}
            ], edges: [{from: "start", to: "posture"}]};
            try {
                core.validateModule(probe, actions, choices);
                result[type].add(reference.id);
            } catch (_) { /* Invalid or wider motion is not an arm-only choice. */ }
        }
        function postureReferences(insideLean, insideKnee) {
            const key = JSON.stringify([insideLean, insideKnee]);
            if (!safeReferences.has(key)) {
                const result = {call_action: new Set(), call_module: new Set()};
                actionOptions.forEach(action => allowReference("call_action", action, insideLean, insideKnee, result));
                choices.filter(module => !core.isCondition(module)).forEach(module =>
                    allowReference("call_module", module, insideLean, insideKnee, result));
                safeReferences.set(key, result);
            }
            return safeReferences.get(key);
        }
        if (typeof original?.originalSource === "string" && original.originalSource &&
            !(steps.length === 1 && steps[0].params?.source === original.originalSource)) {
            const originalFile = element("details", "module-original");
            const pre = element("pre", "module-original-source", original.originalSource);
            pre.tabIndex = 0;
            originalFile.append(element("summary", "", "查看原始文件"), pre);
            header.append(originalFile);
        }
        const pythonById = new Map(pythonModules.map(module => [module.id, module]));
        function binding(p) {
            if (p.ref) return window.RobanSources?.get(p.ref);
            if (p.module_id) {
                const module = pythonById.get(p.module_id);
                if (module) return {name: module.name, source: module.source, entry: (module.entrypoint || "run") + "(robot)", origin: "工程模块库 · " + module.name};
            }
        }

        const stepList = element("div", "module-steps");
        const count = element("h3");
        const alert = element("p", "module-alert");
        alert.setAttribute("role", "status");
        const save = element("button", "module-primary", original ? "保存修改" : capture ? "封装并替换片段" : "保存并插入");
        save.type = "submit";
        function updateSave() {
            save.disabled = !name.value.trim() || !steps.length;
        }
        name.addEventListener("input", updateSave);

        const pageSize = 24;
        let page = 0, lastFrame = null;
        const expanded = new Set();
        const navigation = element("nav", "module-range");
        navigation.setAttribute("aria-label", "动作组步骤分页");

        function definition(draftName, sequence) {
            const start = original?.nodes?.find(n => n.type === "start") || {id: uid("start"), type: "start", params: {}, x: 40, y: 80};
            const nodes = [start, ...sequence.map((s, i) => ({
                ...s, id: s.id || uid("step"), x: start.x + (i + 1) * 196, y: start.y
            }))];
            const priorEdges = new Map(original?.edges?.map(edge => [edge.from, edge]));
            const edges = nodes.slice(1).map((n, i) => {
                const from = nodes[i].id;
                const prior = priorEdges.get(from);
                return prior?.to === n.id ? prior : {from, to: n.id};
            });
            return {...original, id, name: draftName, description: description.value.trim(), nodes, edges};
        }

        function defaults(type, index, loopCount, insideLean = false, insideKnee = false) {
            const armOnly = insideLean || insideKnee;
            switch (type) {
                case "call_module": return {module_id: armOnly
                    ? choices.find(module => postureReferences(insideLean, insideKnee).call_module.has(module.id))?.id : firstCall.id};
                case "body_lean": return {offset_deg: 1, body: []};
                case "knee_bend": return {body: []};
                case "repeat":
                case "if_bool": return window.RobanFlow.defaults(type, loopCount);
                case "call_action": return {action_id: (armOnly
                    ? actionOptions.find(action => postureReferences(insideLean, insideKnee).call_action.has(action.id)) : actionOptions[0])?.id ?? ""};
                case "move_joint": return {joint_id: armOnly ? 13 : 22, target_deg: 0, duration_ms: 800};
                case "pose": return {targets: (armOnly ? [13, 14] : [21, 22])
                    .map(joint_id => ({joint_id, target_deg: 0})), duration_ms: 800};
                case "prepare_grasp": return {...core.graspPreparation};
                case "head_yaw":
                case "head_pitch":
                case "gripper": return core.taskMotionDefaults(type);
                case "turn_left": return {...core.turnLeftDefaults};
                case "walk_distance": return {...core.walkDistanceDefaults};
                case "sdk_pose": return {angles: Array(22).fill(0), duration_ms: 800, hold_ms: 0};
                case "course_music": return {file: "", delay_ms: 0};
                case "source_module": return {name: "自定义函数", entry: "custom_step", source: "def custom_step():\n    pass\n"};
                case "track_keyframe": {
                    const previous = steps[index - 1];
                    const time = previous?.type === type ? previous.params.time_ms + 10 : 0;
                    return {time_ms: time, points: {"22": [0, [0, 0], [0, 0]]}};
                }
                default: return {duration_ms: 500};
            }
        }
        function insert(index, sequence = steps, refresh = showStep) {
            const step = {type: "wait", params: defaults("wait", index)};
            if (sequence === steps) step.id = uid("step");
            sequence.splice(index, 0, step);
            expanded.add(step);
            refresh(index);
        }

        function stepText(step) {
            const p = step.params;
            switch (step.type) {
                case "sdk_pose": return "到达 " + p.duration_ms + " ms · 停留 " + p.hold_ms + " ms";
                case "track_keyframe": return p.time_ms + " ms · " + Object.keys(p.points).length + " 个关节";
                case "course_music": return (p.file || "填写文件名") + " · 间隔 " + p.delay_ms + " ms";
                case "source_module": {
                    const implementation = binding(p);
                    return implementation ? implementation.name : (p.name || p.ref || p.module_id || "源码") + " · 未选择执行函数";
                }
                default: return basicStepText(step, actionOptions, modules);
            }
        }
        function jointSelector(id, used, onChange, allowed = jointIds) {
            const available = allowed.filter(n => n === id || !used.includes(n));
            return select(available.map(n => [n, n + " · " + core.jointName(n)]), id, value => onChange(Number(value)));
        }

        function sourceEditor(body, step, update, rebuild) {
            const p = step.params;
            const implementation = binding(p);
            const bound = Boolean(p.ref || p.module_id);
            const panel = element("section", "module-source");
            panel.setAttribute("aria-label", "模块");
            const picker = element("select");
            picker.add(new Option("未选择执行函数", ""));
            function options(title, items, prefix) {
                if (!items.length) return;
                const group = element("optgroup");
                group.label = title;
                for (const item of items) group.append(new Option(item.name, prefix + item.id));
                picker.append(group);
            }
            options("课程函数", window.RobanSources?.entries || [], "course:");
            options("工程 MyBlock", pythonModules, "project:");
            const selected = p.ref ? "course:" + p.ref : p.module_id ? "project:" + p.module_id : "";
            if (bound && !implementation) picker.add(new Option("原执行函数已不可用", selected));
            picker.value = selected;
            picker.onchange = () => {
                // The executable reference and the editable source have different lifetimes.
                if (picker.value) {
                    if (!bound) step.sourceDraft = p;
                    step.params = picker.value.startsWith("course:")
                        ? {ref: picker.value.slice(7)} : {module_id: picker.value.slice(8)};
                } else {
                    step.params = step.sourceDraft || (implementation ? {
                        name: implementation.name, origin: implementation.origin, entry: implementation.entry, source: implementation.source
                    } : defaults("source_module"));
                    delete step.sourceDraft;
                }
                rebuild(".module-source select");
            };
            panel.append(field("模块实现", picker));
            if (bound && step.sourceDraft) {
                panel.append(element("p", "field-note", "运行时使用所选实现。选择「未选择执行函数」可恢复「" +
                    step.sourceDraft.name + "」的源码。"));
            }
            if (bound && !implementation) {
                panel.append(element("p", "field-note", "原执行函数已不可用。请在「模块实现」重新选择课程函数或工程 MyBlock。"));
                body.append(panel);
                return;
            }

            const data = implementation || p;
            if (bound) {
                const meta = element("p", "field-note course-source");
                meta.textContent = [data.origin, data.entry && "入口 " + data.entry].filter(Boolean).join(" · ");
                panel.append(meta);
                if (p.module_id) panel.append(element("p", "field-note", "调用工程中的 MyBlock。在模块库编辑后，此处同步显示最新源码。"));
            } else {
                const info = element("div", "module-source-meta");
                for (const [key, label] of [["name", "模块名称"], ["origin", "来源文件"], ["entry", "入口函数"]]) {
                    const input = element("input");
                    input.value = p[key] || "";
                    input.required = key === "name";
                    input.oninput = () => { p[key] = input.value; update(); };
                    info.append(field(label, input));
                }
                panel.append(element("p", "field-note", "源码已保存。要导出或运行这一步，请在「模块实现」选择课程函数或工程 MyBlock，再保存。"), info);
            }
            const source = element("textarea", "module-step-source");
            source.value = data.source || "";
            source.rows = 3;
            source.wrap = "off";
            source.spellcheck = false;
            source.readOnly = bound;
            source.required = !bound;
            if (!bound) source.oninput = () => { p.source = source.value; };
            const note = element("span", "field-note");
            note.setAttribute("role", "status");
            const actions = element("div", "module-source-actions");
            actions.append(copySourceButton(source, note), note);
            panel.append(field("Python 源码", source), actions);
            body.append(panel);
        }

        function editParams(body, step, update, rebuild, loopCount, insideLean = false, insideKnee = false) {
            const p = step.params;
            const armOnly = insideLean || insideKnee;
            const allowedJoints = armOnly ? armJointIds : jointIds;
            function numeric(label, object, key, min, max, increment = "any") {
                return numberField(label, object[key], min, max, increment, v => { object[key] = v; update(); });
            }
            function angle(label, id, object, key) {
                return numeric(label, object, key, ...core.limits[id]);
            }
            function addJoint(used, add) {
                const available = allowedJoints.filter(id => !used.includes(id));
                if (!available.length) return;
                const group = element("div", "module-target");
                const joint = select(available.map(id => [id, id + " · " + core.jointName(id)]), available[0], () => {});
                group.classList.add("module-add-joint");
                group.append(field("待添加关节", joint), button("添加关节", () => {
                    const id = Number(joint.value);
                    add(id);
                    rebuild('[data-joint="' + id + '"] input');
                }));
                body.append(group);
            }
            function targetRow(target, used, remove) {
                const group = element("div", "module-target");
                group.dataset.joint = target.joint_id;
                group.append(field("关节", jointSelector(target.joint_id, used, id => {
                    target.joint_id = id;
                    rebuild('[data-joint="' + id + '"] select');
                }, allowedJoints)), angle("目标角度（°）", target.joint_id, target, "target_deg"));
                if (remove && used.length > 1) group.append(button("移除关节", () => {
                    remove();
                    rebuild(".module-add-joint select");
                }));
                body.append(group);
            }
            if (Object.hasOwn(nestedTypes, step.type)) {
                const availableModules = armOnly ? choices.filter(module => core.isCondition(module) ||
                    postureReferences(insideLean, insideKnee).call_module.has(module.id)) : choices;
                body.append(flowFields(step, availableModules, change => { change(p); rebuild(); }, {
                    loopCount,
                    bind(input, assign) {
                        input.oninput = () => {
                            assign(p, input.type === "number" ? input.valueAsNumber : input.value);
                            update();
                        };
                    }
                }));
            } else if (step.type === "prepare_grasp") {
                const [pitch, roll] = core.shoulderTargets(p);
                body.append(field("取物手臂", select([["right", "右手"], ["left", "左手"]], p.arm, arm => {
                    core.switchGraspArm(p, arm);
                    rebuild();
                })), angle("肩前后摆目标角度（" + pitch.joint_id + "号，°）", pitch.joint_id, p, "pitch_deg"),
                angle("肩侧摆目标角度（" + roll.joint_id + "号，°）", roll.joint_id, p, "roll_deg"),
                numeric("过渡时长（ms）", p, "duration_ms", 10, undefined, 10),
                element("p", "field-note", "仅调整所选手臂的两个肩关节。绝对角度需按实际取物高度调试。"));
            } else if (step.type === "head_yaw" || step.type === "head_pitch") {
                const id = step.type === "head_yaw" ? 21 : 22;
                body.append(angle(core.jointName(id) + "目标角度（" + id + "号，°）", id, p, "target_deg"),
                    numeric("过渡时长（ms）", p, "duration_ms", 10, undefined, 10),
                    element("p", "field-note", "仅调整" + id + "号舵机，使用绝对角度；请按实际视线调试。"));
            } else if (step.type === "turn_left") {
                body.append(numeric("左转角度（°，0～90）", p, "angle_deg", ...core.turnLeftLimits, 0.1),
                    element("p", "field-note", "原地左转；0° 不动作；转向由行走控制器按每步不超过 10° 执行；转完自动恢复左转前的关节角度。"));
            } else if (step.type === "walk_distance") {
                body.append(numeric("行走距离（cm）", p, "distance_cm", core.walkDistanceLimits.minDistance, undefined, "any"),
                    numeric("步幅（cm，0.1～7）", p, "step_cm", core.walkDistanceLimits.minStep, core.walkDistanceLimits.maxStep, "any"),
                    element("p", "field-note", "距离为 0 时不动作；距离必须是步幅的整数倍，不能整除时保存会报错。"));
            } else if (step.type === "gripper") {
                body.append(field("夹爪", select([["right", "右手"], ["left", "左手"], ["both", "双手"]], p.hand, hand => {
                    p.hand = hand;
                    rebuild();
                })));
                if (p.hand === "right" || p.hand === "both") body.append(angle("右手爪目标角度（19号，°）", 19, p, "right_deg"));
                if (p.hand === "left" || p.hand === "both") body.append(angle("左手爪目标角度（20号，°）", 20, p, "left_deg"));
                body.append(numeric("过渡时长（ms）", p, "duration_ms", 10, undefined, 10),
                    element("p", "field-note", "仅调整所选夹爪。右爪角度范围为 -35～0°，左爪为 0～35°；切换手时分别保留角度。"));
            } else if (step.type === "source_module") {
                sourceEditor(body, step, update, rebuild);
            } else if (step.type === "sdk_pose") {
                body.append(numeric("到达时长（ms）", p, "duration_ms", 0, undefined, 1),
                    numeric("停留时长（ms）", p, "hold_ms", 0, undefined, 1));
                const angles = element("div", "module-target module-angles");
                for (const id of jointIds) {
                    angles.append(angle(id + " · " + core.jointName(id) + "（°）", id, p.angles, id - 1));
                }
                body.append(angles);
            } else if (step.type === "track_keyframe") {
                const time = numeric("关键帧时间（ms）", p, "time_ms", 0, undefined, 10);
                time.classList.add("frame-time");
                time.addEventListener("input", () => { lastFrame = step; alert.textContent = ""; });
                body.append(time);
                const used = Object.keys(p.points).map(Number);
                for (const id of used) {
                    const point = p.points[id];
                    const group = element("fieldset", "module-target");
                    group.dataset.joint = id;
                    const legend = element("legend", "", id + " · " + core.jointName(id));
                    group.append(legend, angle("目标角度（°）", id, point, 0),
                        numeric("左控制点 Δt（ms）", point[1], 0), numeric("左控制点 Δ角度（°）", point[1], 1),
                        numeric("右控制点 Δt（ms）", point[2], 0), numeric("右控制点 Δ角度（°）", point[2], 1));
                    if (used.length > 1) group.append(button("移除关节", () => {
                        delete p.points[id];
                        rebuild(".module-add-joint select");
                    }));
                    body.append(group);
                }
                addJoint(used, id => { p.points[id] = [0, [0, 0], [0, 0]]; });
            } else if (step.type === "course_music") {
                const filename = element("input");
                filename.required = true;
                filename.maxLength = 255;
                filename.value = p.file;
                filename.placeholder = "例如：hello.wav";
                filename.oninput = () => { p.file = filename.value; update(); };
                body.append(field("机器人音频文件名", filename), numeric("播放后间隔（ms）", p, "delay_ms", 0));
            } else if (step.type === "call_action") {
                const availableActions = armOnly ? actionOptions.filter(action => postureReferences(insideLean, insideKnee).call_action.has(action.id)) : actionOptions;
                body.append(field("动作", select(availableActions.map(a => [a.id, a.name]), p.action_id, v => { p.action_id = v; update(); })));
            } else {
                if (step.type === "move_joint") targetRow(p, []);
                if (step.type === "pose") {
                    const used = p.targets.map(target => target.joint_id);
                    p.targets.forEach((target, index) => targetRow(target, used, () => p.targets.splice(index, 1)));
                    addJoint(used, id => p.targets.push({joint_id: id, target_deg: 0}));
                }
                const wait = step.type === "wait";
                body.append(numeric(wait ? "等待时长（ms）" : "过渡时长（ms）", p, "duration_ms", wait ? 0 : 10, undefined, wait ? 1 : 10));
            }
        }

        function stepRow(step, i, {sequence = steps, refresh = showStep, parentUpdate, loopCount, insideLean = false, insideKnee = false} = {}) {
            const armOnly = insideLean || insideKnee;
            const row = element("details", "module-step");
            const summary = element("summary");
            const number = element("span", "module-step-number", String(i + 1));
            const kind = element("span", "module-step-kind");
            const description = element("span", "module-step-description");
            summary.append(number, kind, description);
            row.append(summary);
            function update() {
                kind.textContent = stepTypes[step.type] || nestedTypes[step.type];
                description.textContent = stepText(step);
                summary.setAttribute("aria-label", "第 " + (i + 1) + " 步，" + kind.textContent + "，" + description.textContent);
                parentUpdate?.();
            }
            const editor = element("div", "module-step-editor");
            function rebuild(focusSelector) {
                update();
                editor.replaceChildren();
                const line = element("div", "module-step-head");
                const kinds = Object.entries({...(sequence === steps ? stepTypes : types), ...nestedTypes})
                    .filter(([key]) => (!armOnly || armTypes.has(key) || (key === "knee_bend" && insideLean && !insideKnee)) &&
                        (key !== "call_action" || (armOnly ? postureReferences(insideLean, insideKnee).call_action.size : actionOptions.length)) &&
                        (key !== "call_module" || (armOnly ? postureReferences(insideLean, insideKnee).call_module.size : firstCall || step.type === key)));
                const type = select(kinds, step.type, value => {
                    step.type = value;
                    delete step.sourceDraft;
                    step.params = defaults(value, i, loopCount, insideLean, insideKnee);
                    rebuild(".module-step-head select");
                });
                type.setAttribute("aria-label", "第 " + (i + 1) + " 步类型");
                function move(to) {
                    [sequence[to], sequence[i]] = [sequence[i], sequence[to]];
                    refresh(to);
                }
                const up = button("↑", () => move(i - 1));
                const down = button("↓", () => move(i + 1));
                up.disabled = i === 0;
                down.disabled = i + 1 === sequence.length;
                up.setAttribute("aria-label", "上移第 " + (i + 1) + " 步");
                down.setAttribute("aria-label", "下移第 " + (i + 1) + " 步");
                line.append(type, up, down, button("在下方插入", () => insert(i + 1, sequence, refresh)),
                    button("移除步骤", () => {
                        expanded.delete(step);
                        sequence.splice(i, 1);
                        refresh(Math.min(i, sequence.length - 1));
                    }));
                const body = element("div", "module-params");
                editParams(body, step, update, rebuild, loopCount, insideLean, insideKnee);
                editor.append(line, body);
                for (const key of core.branchKeys(step.type)) {
                    const items = step.params[key];
                    if (!items) continue; // Single module references have their own picker.
                    const section = element("section", "module-steps module-branch");
                    const head = element("div", "module-sequence-head");
                    const label = core.branchName(step.type, key);
                    function redraw() {
                        update();
                        const options = {sequence: items, refresh: redraw, parentUpdate: update,
                            insideLean: insideLean || step.type === "body_lean",
                            insideKnee: insideKnee || step.type === "knee_bend",
                            loopCount: step.type === "repeat" ? step.params.count : loopCount};
                        section.replaceChildren(head, ...items.map((child, index) => stepRow(child, index, options)));
                    }
                    head.append(element("strong", "", label), button("＋ 添加步骤", () => insert(items.length, items, redraw)));
                    redraw();
                    editor.append(section);
                }
                if (step.type === "body_lean") editor.append(element("p", "field-note",
                    "内部动作结束后固定等待 2 秒，再恢复前倾前 3、9 号关节角度；手臂和夹爪保持结束位置。"));
                if (step.type === "knee_bend") editor.append(element("p", "field-note", insideLean
                    ? "内部动作结束后恢复进入屈膝前的前倾腿姿；随后继续外层前倾动作。手臂和夹爪保持结束位置。"
                    : "内部动作结束后恢复屈膝前腿部姿态；手臂和夹爪保持结束位置。需要保持多久，可在内部添加等待。"));
                if (focusSelector) editor.querySelector(focusSelector)?.focus();
            }
            row.addEventListener("toggle", () => {
                if (row.open) {
                    expanded.add(step);
                    if (!editor.hasChildNodes()) rebuild();
                    if (!editor.parentNode) row.append(editor);
                } else {
                    expanded.delete(step);
                    editor.remove();
                    editor.replaceChildren();
                }
            });
            update();
            row.open = expanded.has(step);
            return row;
        }
        function showStep(index) {
            page = Math.floor(Math.max(0, index) / pageSize);
            draw();
            const row = stepList.children[index % pageSize];
            (row?.querySelector("summary") || add).focus();
            return row;
        }
        function locateFrame(index) {
            // Either side of the conflicting pair may have been edited.
            if (steps[index - 1] === lastFrame) index--;
            const limits = [];
            if (steps[index - 1]?.type === "track_keyframe") limits.push("晚于 " + steps[index - 1].params.time_ms + " ms");
            if (steps[index + 1]?.type === "track_keyframe") limits.push("早于 " + steps[index + 1].params.time_ms + " ms");
            alert.textContent = "第 " + (index + 1) + " 步必须" + limits.join("，") +
                "。当前 " + steps[index].params.time_ms + " ms。";
            const row = showStep(index);
            row.addEventListener("toggle", () => {
                const input = row.querySelector(".frame-time input");
                input?.focus();
                input?.scrollIntoView({block: "center"});
            }, {once: true});
            row.open = true;
        }
        function draw() {
            count.textContent = "执行步骤 · " + steps.length;
            updateSave();
            const totalPages = Math.max(1, Math.ceil(steps.length / pageSize));
            page = Math.min(page, totalPages - 1);
            const start = page * pageSize;
            stepList.replaceChildren(...steps.slice(start, start + pageSize).map((step, i) => stepRow(step, start + i)));
            navigation.replaceChildren();
            if (totalPages <= 1) return;
            const jump = select(Array.from({length: totalPages}, (_, n) =>
                [n, (n * pageSize + 1) + "–" + Math.min((n + 1) * pageSize, steps.length)]), page, n => showStep(Number(n) * pageSize));
            const previous = button("上一页", () => showStep((page - 1) * pageSize));
            const next = button("下一页", () => showStep((page + 1) * pageSize));
            previous.disabled = page === 0;
            next.disabled = page === totalPages - 1;
            navigation.append(field("显示步骤", jump), previous, next);
        }

        const add = button("＋ 添加步骤", () => insert(steps.length));
        const footer = element("div", "module-buttons");
        footer.append(button("取消", () => el.close()), save);
        const sequence = element("section", "module-sequence");
        const sequenceHead = element("div", "module-sequence-head");
        sequenceHead.append(count, add);
        sequence.append(sequenceHead, navigation, stepList);
        form.append(header, sequence, alert, footer);
        form.onsubmit = event => {
            event.preventDefault();
            if (!steps.length) { alert.textContent = "请至少添加一个步骤。"; return; }
            try { onSave(definition(name.value.trim(), steps)); el.close(); }
            catch (err) {
                if (Number.isInteger(err.frameIndex)) locateFrame(err.frameIndex);
                else alert.textContent = err.message;
            }
        };
        el.append(form);
        draw();
        el.showModal();
        name.focus();
    }

    window.RobanModules = {chooseRange, open, kindLabel, basicStepText};
})();
