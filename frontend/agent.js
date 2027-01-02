(() => {
    "use strict";
    const {element, button, field, select, watchTextareaSize, copySourceButton} = window.RobanControls;
    const model = window.RobanModel;
    const {modelChange, previewEntrypoint, generateDraft, browserDraft} = model;
    function robotReference(actions) {
        const details = element("details", "myblock-reference");
        details.append(element("summary", "", "机器人接口与动作 ID"));
        const methods = [
            ["def is_near(robot, limit_m=0.4):", "入口以 robot 为首个参数。其余参数需要数字、文本或布尔默认值。"],
            ["return distance < limit_m", "判断函数返回 True 或 False，不能调用 robot 的动作和等待方法。"],
            ["robot.wait_ms(500)", "等待 500 毫秒"],
            ["robot.move_joint(22, 10, 800)", "22 号关节在 800 毫秒内转到 10°"],
            ["robot.pose({21: 0, 22: 10}, 800)", "多个关节同步转动"],
            ["rospy.wait_for_message(topic, Image, timeout=5)", "读取 ROS 相机话题的一帧图像"],
            ["CvBridge().imgmsg_to_cv2(msg, 'bgr8')", "将 ROS 图像转换为 OpenCV 彩色图像"],
            ["cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)", "把图像转为 HSV，可在模块内实现颜色识别"],
            ["robot.play_action('动作ID')", "调用下列动作"]
        ];
        const list = element("dl");
        for (const [example, meaning] of methods) {
            const term = element("dt");
            term.append(element("code", "", example));
            const entry = element("div");
            entry.append(term, element("dd", "", meaning));
            list.append(entry);
        }
        details.append(list, element("p", "", "相机话题默认为 /camera/color/image_raw。关节运动时长按 10 毫秒递增。"));
        if (actions.length) {
            const ids = element("ul");
            for (const action of actions) {
                const item = element("li");
                item.append(document.createTextNode(action.name + " "), element("code", "", action.id));
                ids.append(item);
            }
            details.append(element("h3", "", "可用动作 ID"), ids);
        }
        return details;
    }

    function changeSummary(oldLines, newLines, unit) {
        const label = "变更" + unit;
        const rows = [];
        let start = 0, oldEnd = oldLines.length, newEnd = newLines.length;
        while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++;
        while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
            oldEnd--;
            newEnd--;
        }
        if (start === oldLines.length && start === newLines.length)
            return element("p", "agent-note", "未发现" + unit + "差异。");
        // Find a longest common subsequence in the changed region. A full rewrite can
        // contain thousands of lines, so cap the table and show complete versions then.
        const width = newEnd - start + 1;
        const cells = (oldEnd - start + 1) * width;
        if (cells > 1000000)
            return element("p", "agent-note", "变更范围较大，可展开下方完整版本进行对照。");
        const lengths = new Uint16Array(cells);
        for (let i = oldEnd - 1; i >= start; i--) {
            for (let j = newEnd - 1; j >= start; j--) {
                const k = (i - start) * width + j - start;
                lengths[k] = oldLines[i] === newLines[j] ? 1 + lengths[k + width + 1] :
                    Math.max(lengths[k + 1], lengths[k + width]);
            }
        }
        let i = start, j = start, added = 0, removed = 0, lastChange = -1;
        while (i < oldEnd || j < newEnd) {
            const k = (i - start) * width + j - start;
            if (i < oldEnd && j < newEnd && oldLines[i] === newLines[j]) {
                i++; j++;
                continue;
            }
            if (lastChange >= 0 && rows[lastChange].after < i) rows.push({gap: true});
            if (i < oldEnd && (j === newEnd || lengths[k + width] >= lengths[k + 1])) {
                rows.push({sign: "−", number: i + 1, text: oldLines[i++], after: i});
                removed++;
            } else {
                rows.push({sign: "+", number: j + 1, text: newLines[j++], after: i});
                added++;
            }
            lastChange = rows.length - 1;
        }
        const view = element("details", "agent-diff");
        view.open = true;
        const lines = element("div", "agent-diff-lines");
        lines.tabIndex = 0;
        lines.setAttribute("aria-label", label + "，减号指原版本，加号指新版本");
        for (const row of rows) {
            if (row.gap) { lines.append(element("div", "diff-gap", "…")); continue; }
            const line = element("div", row.sign === "+" ? "diff-add" : "diff-remove");
            line.append(element("span", "", row.sign + " " + row.number), element("code", "", row.text));
            lines.append(line);
        }
        view.append(element("summary", "", label + " · +" + added + " / −" + removed), lines);
        return view;
    }

    // Keep the last few saved conversations in this tab. Project JSON only carries
    // the module itself; a different source with the same ID starts a new session.
    const sessionKey = "robanstudio.myblock.agent.v1";
    let savedSessions;
    function moduleSessions() {
        if (savedSessions) return savedSessions;
        savedSessions = new Map();
        try {
            const stored = JSON.parse(sessionStorage.getItem(sessionKey));
            if (Array.isArray(stored)) {
                for (const entry of stored.slice(-6)) {
                    if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1]?.source === "string")
                        savedSessions.set(entry[0], entry[1]);
                }
            }
        } catch { /* Private browsing and file previews may block tab storage. */ }
        return savedSessions;
    }
    function rememberSession(id, session) {
        const sessions = moduleSessions();
        sessions.delete(id);
        sessions.set(id, session);
        if (sessions.size > 6) sessions.delete(sessions.keys().next().value);
        try { sessionStorage.setItem(sessionKey, JSON.stringify([...sessions])); }
        catch { /* The in-memory history is still available until reload. */ }
    }

    function conversation(transcript, welcome) {
        const records = [];
        let changed = false;
        function followingActivity() {
            return transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 48;
        }
        function addTurn(task, archived = false) {
            welcome.hidden = true;
            if (!archived) changed = true;
            const record = {task, steps: [], message: "", state: "", review: "", entrypoint: ""};
            records.push(record);
            if (records.length > 8) records.shift();
            const turn = element("article", "agent-turn");
            const prompt = element("p", "agent-question", task);
            prompt.setAttribute("aria-label", "你的任务");
            const activity = element("details", "agent-activity");
            activity.open = !archived;
            const heading = element("summary", "", "构建记录");
            const steps = element("ol");
            steps.setAttribute("aria-live", "polite");
            activity.append(heading, steps);
            const result = element("div", "agent-result");
            const note = element("p", "agent-note", "已发送构建请求。");
            note.setAttribute("role", "status");
            turn.append(prompt, activity, note, result);
            transcript.append(turn);
            transcript.scrollTop = transcript.scrollHeight;
            const items = new Map();
            const phaseNames = {context: "读取上下文", generate: "生成草稿", validate: "校验草稿", repair: "修订草稿"};
            function step(event) {
                if (!Object.hasOwn(phaseNames, event.phase) || !["running", "done", "error"].includes(event.state)) return;
                const following = followingActivity();
                const key = event.phase + (event.attempt ?? "");
                const label = phaseNames[event.phase];
                let item = items.get(key);
                if (!item) {
                    const row = element("li");
                    const title = element("strong");
                    const detail = element("span");
                    row.append(title, detail);
                    steps.append(row);
                    const saved = {phase: event.phase, attempt: event.attempt};
                    item = {row, title, detail, saved};
                    items.set(key, item);
                    record.steps.push(saved);
                }
                const states = {running: "进行中", done: "完成", error: "失败"};
                item.saved.state = event.state;
                item.saved.message = String(event.message || "").slice(0, 600);
                item.row.dataset.state = event.state;
                item.title.textContent = label + " · " + states[event.state];
                if (event.message) item.detail.textContent = event.message;
                note.textContent = "";
                if (following) transcript.scrollTop = transcript.scrollHeight;
            }
            function finish(message, state) {
                const following = followingActivity();
                for (const item of items.values()) {
                    if (item.row.dataset.state === "running") {
                        item.row.dataset.state = state;
                        const terminal = state === "error" ? "失败" : state === "stopped" ? "已中止" : "完成";
                        item.title.textContent = item.title.textContent.replace("进行中", terminal);
                    }
                }
                record.message = message;
                record.state = state;
                activity.hidden = !items.size;
                if (state === "done") activity.open = false;
                note.dataset.state = state;
                note.textContent = message;
                if (following) transcript.scrollTop = transcript.scrollHeight;
            }
            return {result, step, finish, record};
        }
        return {addTurn, records, followingActivity, hasTurns: () => changed};
    }

    function programPreview(plan, actions, modules, previous, revise) {
        const preview = element("section", "program-preview");
        const catalogue = [...modules, ...plan.modules];
        const names = {move_joint: "关节转到", pose: "同步姿态", prepare_grasp: "举手 · 取物准备", wait: "等待", if_bool: "如果…否则",
            head_yaw: "摆头", head_pitch: "低头", gripper: "开闭夹爪", turn_left: "左转", walk_distance: "可变距离行走",
            body_lean: "身体前倾", knee_bend: "屈膝", repeat: "循环", call_action: "轨迹", call_module: "模块"};
        const byId = new Map(catalogue.map(m => [m.id, m]));
        function inputDetails({type, params: p}) {
            const target = byId.get(type === "if_bool" ? p.condition_id : p.module_id);
            const inputs = target?.inputs?.map(({name, default: value}) =>
                name + " = " + JSON.stringify(p.args && Object.hasOwn(p.args, name) ? p.args[name] : value)) || [];
            if (type === "pose") {
                for (const t of p.targets) inputs.push(window.RobanCore.jointName(t.joint_id) + " " + t.target_deg + "°");
            }
            if (p.timeout_ms) inputs.push("单次超时 " + p.timeout_ms + " ms");
            return inputs.join(" · ");
        }
        function describe(step) {
            if (step.type === "start") return ["开始", "程序入口", ""];
            const target = step.type === "call_module" && byId.get(step.params.module_id);
            const type = target ? window.RobanModules.kindLabel(target) : names[step.type];
            // A revision can change only a nested parameter, leaving the step title unchanged.
            const inputs = Array.from(window.RobanCore.walkSteps([step]), inputDetails).filter(Boolean);
            return [type, window.RobanModules.basicStepText(step, actions, catalogue), inputs.join(" · ")];
        }
        function list(steps) {
            const rows = element("ol");
            for (const [type, title, inputs] of steps.map(describe)) {
                const row = element("li");
                row.append(element("span", "", type), element("strong", "", title));
                if (inputs) row.append(element("small", "", inputs));
                rows.append(row);
            }
            return rows;
        }
        const numbered = steps => revise ? [{type: "start"}, ...steps] : steps;
        const steps = numbered(plan.steps);
        if (previous) {
            const lines = steps => steps.map(step => describe(step).filter(Boolean).join(" · "));
            preview.append(changeSummary(lines(numbered(previous.steps)), lines(steps), "步骤"),
                element("h4", "", "修改后 · " + steps.length + " 步"));
        }
        preview.append(list(steps));
        for (const m of plan.modules) {
            const detail = element("details", "agent-comparison");
            detail.append(element("summary", "", m.name + (m.source ? " · Python" : " · 积木组合")),
                m.source ? element("pre", "", m.source) : list(m.nodes.slice(1)));
            preview.append(detail);
        }
        return preview;
    }

    function openCode({host, original, id, scope, actionOptions, initialProgram, programSnapshot, localService,
        draft, onDraftChange, onSave, onProgram, onClose, ai = true}) {
        const program = window.RobanProgram;
        let latest = initialProgram;
        const catalogue = modules => modules.map(({id, name, kind, inputs, returnsValue, uses}) => ({
            id, name, kind: kind === "python" ? "python" : "steps", returnsValue, uses,
            inputs: inputs?.map(({name, default: value}) => ({name, default: value}))
        }));
        const template = "def run(robot):\n    pass\n";
        const form = element("form", "myblock-form");
        const name = element("input");
        name.readOnly = true;
        name.placeholder = "从 Python 源码读取";
        const description = element("textarea");
        description.rows = 2;
        description.value = original?.description ?? "";
        const source = element("textarea", "myblock-source");
        source.value = original?.source ?? template;
        source.rows = 3;
        source.required = true;
        source.id = "myblock-source";
        source.spellcheck = false;
        source.wrap = "off";
        name.value = original?.entrypoint || previewEntrypoint(source.value);
        const initial = {description: description.value, source: source.value};
        if (draft) {
            description.value = draft.description;
            source.value = draft.source;
        }
        const hasDraft = () => description.value !== initial.description || source.value !== initial.source;
        function trackDraft() {
            onDraftChange(hasDraft() ? {moduleId: original?.id ?? null, source: source.value, description: description.value} : null);
        }
        source.addEventListener("beforeinput", event => {
            if (!event.cancelable || event.isComposing ||
                !["insertLineBreak", "insertParagraph"].includes(event.inputType)) return;
            const start = source.selectionStart;
            const before = source.value.slice(0, start);
            const line = before.slice(before.lastIndexOf("\n") + 1);
            let indent = line.match(/^[ \t]*/)[0];
            if (!line.trimStart().startsWith("#") && /:\s*(?:#.*)?$/.test(line)) {
                indent += indent.includes("\t") ? "\t" : "    ";
            }
            if (!indent) return;
            event.preventDefault();
            const insertion = "\n" + indent;
            // Native text insertion keeps the newline and its indentation in one undo step.
            if (!document.execCommand("insertText", false, insertion)) {
                source.setRangeText(insertion, start, source.selectionEnd, "end");
                source.dispatchEvent(new Event("input", {bubbles: true}));
            }
        });
        const usesBackend = () => localService && !model.staticHost;
        const status = element("p", "myblock-status");
        status.setAttribute("role", "status");
        const sourceBar = element("div", "myblock-source-bar");
        const sourceLabel = element("label", "", "Python 源码");
        sourceLabel.htmlFor = source.id;
        sourceBar.append(sourceLabel, copySourceButton(source, status));
        const sourceField = element("div", "myblock-source-field");
        sourceField.append(sourceBar, source);

        const check = button("校验源码", () => validate(false));
        const save = button(original ? "保存修改" : "保存并插入画布", () => validate(true));
        save.className = "module-primary";
        const actions = element("div", "myblock-actions");
        actions.append(check, save);
        const editor = element("section", "myblock-code-view");
        if (scope) editor.append(scope.control);
        const entryField = field("入口函数", name);
        editor.append(entryField, sourceField, field("模块说明（选填）", description),
            actions, status, robotReference(actionOptions));

        const agent = element("section", "myblock-agent");
        const agentTab = button("Agent 对话", () => showView(true));
        const sourceTab = button("模块源码", () => showView(false));
        const switcher = element("div", "myblock-switcher");
        switcher.setAttribute("role", "group");
        switcher.setAttribute("aria-label", "构建视图");
        switcher.append(agentTab, sourceTab);
        const transcript = element("div", "agent-transcript");
        transcript.setAttribute("aria-label", "构建对话");
        transcript.tabIndex = 0;
        const welcome = element("div", "agent-welcome");
        welcome.append(element("h3", "", original ? "想怎样修改这个模块？" : "想让 Roban 做什么？"),
            element("p", "", original ? "描述要改动的行为，生成后可以逐行对照。" : "描述任务，AI 会生成可编辑的积木流程或 Python 函数。"));
        if (!original) {
            for (const [label, mode, task] of [
                latest.current ? ["给当前主程序加一段收尾动作", "revise", "保留当前动作，在主程序最后停留 1 秒再鞠躬。"] :
                    ["点头两次，停留一秒再鞠躬", "program", "点头两次，等待 1 秒后鞠躬。"],
                ["看到蓝色圆形就举手", "program", "读取下巴相机 /chin_camera/image，连续两帧检测到蓝色圆形就举手一次，最多检查 6 帧。"],
                ["编写可调距离的判断函数", "python", "从 /range 读取测距，判断有效距离是否小于阈值。把阈值和话题做成输入参数，默认 0.4 米，输出布尔值。"]
            ]) {
                const pick = button(label, () => {
                    target.value = mode;
                    intent.value = task;
                    updateControls();
                    intent.focus();
                });
                pick.append(element("span", "", "↗"));
                welcome.append(pick);
            }
            const example = button("预览内置流程 · 红球互动", () => {
                target.value = "program";
                reviewProgram(addTurn("红球互动 · 内置示例"), window.RobanExamples.greeting(latest.presets), [], latest, true);
                updateControls();
            });
            example.className = "agent-example";
            welcome.append(example);
            const shapes = button("预览内置流程 · 红球与红方块验收", () => {
                target.value = "program";
                reviewProgram(addTurn("红球与红方块视觉验收 · 内置示例"), window.RobanExamples.redShapeTest(), [], latest, true);
                updateControls();
            });
            shapes.className = "agent-example";
            welcome.append(shapes);
            const sides = button("预览内置流程 · 红球与红方块左右验收", () => {
                target.value = "program";
                reviewProgram(addTurn("红球与红方块左右视觉验收 · 内置示例"), window.RobanExamples.redShapeSideTest(), [], latest, true);
                updateControls();
            });
            sides.className = "agent-example";
            welcome.append(sides);
        }
        transcript.append(welcome);

        const intent = element("textarea", "agent-intent");
        intent.rows = 2;
        intent.maxLength = 4000;
        intent.setAttribute("aria-label", "发给 AI 构建器的任务");
        intent.placeholder = "描述任务，或提出修改要求…";
        const send = button("发送", generate);
        send.className = "module-primary";
        const stop = button("停止", stopGeneration);
        stop.className = "agent-stop";
        const context = element("span", "agent-context");
        const modes = [["program", "插入新流程"]];
        modes.push(["revise", "修改主程序"]);
        modes.push(["python", "Python 模块"]);
        const target = select(modes, original ? "python" : "program", updateControls);
        target.setAttribute("aria-label", "生成内容");
        const openSettings = () => document.getElementById("toggle-model-settings").click();
        const provider = button("设置模型", openSettings);
        provider.className = "agent-provider";
        const basis = select([["draft", "上一版草稿"], ["source", "当前模块源码"]], "draft", updateControls);
        basis.setAttribute("aria-label", "本次修改的基础版本");
        context.title = "任务、动作清单、模块接口与本次选择的源码或草稿将发给配置的模型服务。";
        const composerBar = element("div", "agent-composer-bar");
        composerBar.append(target, basis, stop, send);
        const composer = element("div", "agent-composer");
        const connection = element("div", "agent-connection");
        connection.append(context, provider);
        composer.append(connection, intent, composerBar);
        agent.append(transcript, composer);

        const staticHelp = element("details", "myblock-reference");
        const serviceLink = element("a", "", "打开本机工作台");
        serviceLink.href = "http://127.0.0.1:8765/";
        serviceLink.target = "_blank";
        serviceLink.rel = "noopener";
        staticHelp.append(element("summary", "", "如何校验并插入画布"),
            element("p", "", "复制源码，在本机工作台的「AI 构建器 → 模块源码」里粘贴并保存。"),
            element("p", "", "在 RobanStudio 目录运行 python backend/server.py 可启动工作台。"), serviceLink);
        editor.insertBefore(staticHelp, actions);
        form.append(switcher, agent, editor);
        host.replaceChildren(form);
        const sizing = watchTextareaSize(form);
        let generation = null, validation = null, inspection = null, previewTimer;
        let candidate = null, sourceHistory = [];
        const {addTurn, records, followingActivity, hasTurns} = conversation(transcript, welcome);
        function showView(showAgent) {
            editor.hidden = showAgent;
            agent.hidden = !showAgent;
            agentTab.setAttribute("aria-pressed", String(showAgent));
            sourceTab.setAttribute("aria-pressed", String(!showAgent));
            if (!showAgent && !candidate && !generation) target.value = "python";
            updateControls();
        }
        function updateControls() {
            sizing?.refresh();
            const busy = Boolean(generation || validation);
            const service = usesBackend();
            const isProgram = target.value !== "python";
            const revise = target.value === "revise";
            const {current} = latest;
            target.querySelector('[value="revise"]').disabled = !current;
            provider.textContent = model.configured || "设置模型";
            provider.title = model.configured ? "设置模型 · " + model.configured : "填写模型 ID 和密钥";
            provider.classList.toggle("is-ready", !!model.configured);
            target.disabled = busy || Boolean(candidate);
            target.hidden = Boolean(original) || Boolean(candidate);
            intent.placeholder = candidate ? "继续修改这份草稿…" : revise ? "描述当前流程中需要改动的部分…" :
                isProgram ? "描述流程、条件和动作…" : "描述模块的输入、算法和输出…";
            send.disabled = busy || model.probing || !intent.value.trim() || (revise && !current);
            send.title = model.configured ? "发送任务（⌘ / Ctrl + Enter）" : "发送前请先设置模型，输入的内容会保留";
            stop.hidden = !generation;
            basis.hidden = !candidate || isProgram || !hasSource();
            basis.disabled = busy;
            context.textContent = candidate ? (basis.hidden || basis.value === "draft" ? "基于上一版草稿" : "基于当前源码") :
                revise ? (current ? "将发送主程序的 " + current.steps.length + " 步及参数" : "当前主程序为空或超出可修改长度") :
                isProgram ? latest.modules.length + " 个可用模块 · " + latest.actionOptions.length + " 个动作" :
                hasSource() ? "基于当前源码" : "新建 Python 模块";
            actions.hidden = !service;
            staticHelp.hidden = service;
            entryField.firstChild.textContent = service ? "入口函数" : "入口函数预览（待校验）";
            check.disabled = busy || !service || !source.value.trim();
            save.disabled = check.disabled || (!original && !hasSource());
            if (candidate) candidate.controls.querySelectorAll("button").forEach(btn => { btn.disabled = busy; });
            candidate?.refresh?.(busy);
        }
        function hasSource() {
            return Boolean(source.value.trim() && source.value.trim() !== template.trim());
        }
        function stopGeneration() {
            if (!generation) return;
            const {controller, finish, task} = generation;
            generation = null;
            controller.abort();
            finish("已停止接收本次构建。", "stopped");
            if (!intent.value) intent.value = task;
            updateControls();
        }

        function clearInspection() {
            clearTimeout(previewTimer);
            inspection?.controller.abort();
            inspection = null;
        }
        async function readMetadata(code, signal) {
            const response = await fetch("/api/modules/validate", {
                method: "POST", signal, headers: {"Content-Type": "application/json"},
                body: JSON.stringify({source: code, actions: actionOptions})
            });
            if (!response.headers.get("Content-Type")?.includes("application/json"))
                throw new Error("未收到校验结果，请检查 RobanStudio 本机服务。");
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "代码校验失败。");
            if (!result.entrypoint || typeof result.entrypoint !== "string" ||
                !Array.isArray(result.actionIds) || !Array.isArray(result.uses))
                throw new Error("本机服务未返回有效的入口函数和模块依赖。");
            return result;
        }
        function inspect() {
            if (!inspection || inspection.controller.signal.aborted) {
                const controller = new AbortController();
                inspection = {controller, result: readMetadata(source.value, controller.signal)};
            }
            return inspection;
        }
        function scheduleNamePreview() {
            clearInspection();
            name.value = "";
            if (!usesBackend()) { name.value = previewEntrypoint(source.value); return; }
            if (!source.value.trim() || model.probing) return;
            previewTimer = setTimeout(async () => {
                const job = inspect();
                try {
                    const result = await job.result;
                    if (inspection === job) name.value = result.entrypoint;
                } catch {
                    if (inspection === job) inspection = null;
                }
            }, 450);
        }
        source.addEventListener("input", () => {
            trackDraft();
            validation?.abort();
            validation = null;
            scheduleNamePreview();
            status.textContent = "";
            if (candidate?.source) basis.value = "source";
            updateControls();
        });
        description.addEventListener("input", () => { trackDraft(); status.textContent = ""; });
        intent.addEventListener("input", updateControls);
        if (usesBackend() && (original || draft) && source.value !== template) scheduleNamePreview();

        function retireCandidate(message) {
            if (!candidate) return;
            candidate.badge.textContent = candidate.record.review = message;
            candidate.controls.remove();
            candidate = null;
        }
        function reviewProgram(turn, plan, history, base, example = false) {
            const previous = candidate?.plan;
            retireCandidate("已有更新版本");
            const revise = target.value === "revise";
            const badge = element("span", "agent-draft-state", "待采用");
            const header = element("div", "agent-draft-heading");
            header.append(element("strong", "", plan.name), badge);
            const controls = element("div", "agent-draft-actions");
            const apply = button(revise ? "替换主程序" : "插入画布", () => {
                if ((hasSource() || intent.value.trim()) && !window.confirm("采用流程并关闭构建器？未保存的源码和输入将被清除。")) return;
                try {
                    onProgram(plan, revise, base);
                    onClose();
                } catch (err) { warning.textContent = err.message; warning.hidden = false; }
            });
            apply.className = "module-primary";
            const warning = element("p", "agent-stale", "草稿已过期，画布或引用已更改。");
            const rebuild = button("用当前画布重建", () => {
                const task = intent.value.trim() || turn.record.task;
                retireCandidate("已过期");
                intent.value = task;
                updateControls();
                generate();
            });
            function refresh(busy) {
                const stale = revise && base !== latest && !base.matches();
                apply.hidden = stale;
                warning.hidden = rebuild.hidden = !stale;
                rebuild.disabled = busy || !latest.current;
                badge.textContent = stale ? "已过期" : "待采用";
                if (stale) send.disabled = true;
            }
            controls.append(warning, button("放弃草稿", () => { retireCandidate("已放弃"); updateControls(); }), rebuild, apply);
            const compare = revise ? base.current : previous;
            turn.result.append(header, programPreview(plan, base.actionOptions, base.modules, compare, revise), controls);
            candidate = {plan, history, base, controls, badge, record: turn.record, refresh};
            refresh(false);
            basis.value = "draft";
            turn.finish(example ? "内置示例，未请求模型。可直接插入或让 Agent 修改。" :
                revise ? "采用后替换已连接的主程序，保留独立积木和模块库。可一次撤销。" :
                "已校验流程与依赖。插入后可逐块编辑。", "done");
            transcript.scrollTop = transcript.scrollHeight;
        }
        function reviewDraft(turn, draft, baseSource, workingSource, history, summary) {
            if (draft?.kind !== "python" || typeof draft.source !== "string" || !draft.source.trim() ||
                typeof draft.entrypoint !== "string" || usesBackend() && !draft.entrypoint)
                throw new Error("服务未返回完整的 Python 模块。");
            const following = followingActivity();
            retireCandidate("已有更新版本");
            const badge = element("span", "agent-draft-state", "待采用");
            const header = element("div", "agent-draft-heading");
            header.append(element("strong", "", draft.entrypoint || "Python 草稿"), badge);
            const comparison = element("details", "agent-comparison");
            comparison.append(element("summary", "", baseSource ? "查看两个完整版本" : "查看生成的源码"));
            if (baseSource) comparison.append(element("p", "", "修改前"), element("pre", "", baseSource));
            comparison.append(element("p", "", "Agent 草稿"), element("pre", "", draft.source));
            const controls = element("div", "agent-draft-actions");
            const apply = button("采用草稿", () => {
                if (source.value !== workingSource && !window.confirm("模块源码已手动修改。用这份草稿替换当前源码？")) return;
                clearInspection();
                source.value = draft.source;
                name.value = draft.entrypoint;
                if (!description.value.trim()) description.value = summary;
                trackDraft();
                sourceHistory = history;
                retireCandidate("已采用");
                status.textContent = usesBackend() ? "草稿已采用，可编辑后保存。" : "草稿已采用，可继续编辑或复制源码。";
                updateControls();
                showView(false);
                source.focus({preventScroll: true});
            });
            apply.className = "module-primary";
            controls.append(button("放弃草稿", () => { retireCandidate("已放弃"); updateControls(); }), apply);
            turn.result.append(header);
            if (baseSource) {
                const lines = code => code.replace(/\r\n/g, "\n").split("\n");
                turn.result.append(changeSummary(lines(baseSource), lines(draft.source), "行"));
            }
            turn.result.append(comparison, controls);
            turn.record.entrypoint = draft.entrypoint;
            turn.record.review = "待采用";
            candidate = {source: draft.source, summary, history, controls, badge, record: turn.record};
            basis.value = "draft";
            turn.finish(usesBackend() ? "已通过源码校验。" : "待本机校验 · 当前页面未进行 Python AST 校验。", "done");
            if (following) transcript.scrollTop = transcript.scrollHeight;
        }
        async function generate() {
            const task = intent.value.trim();
            if (!task || generation || validation || model.probing || send.disabled) return;
            if (!model.configured) return openSettings();
            const workingSource = source.value;
            const isProgram = target.value !== "python";
            const parent = basis.hidden || basis.value === "draft" ? candidate : null;
            const baseSource = parent?.source ?? (hasSource() ? workingSource : "");
            const history = parent?.history ?? (isProgram ? [] : sourceHistory);
            // Keep the request's canvas even if the user edits during generation.
            // A new thread starts from the live canvas, never the editor's opening state.
            const base = parent?.base ?? latest;
            const payload = {description: task, actions: isProgram ? base.actionOptions : actionOptions};
            if (isProgram) {
                payload.target = "program";
                payload.modules = catalogue(base.modules);
                if (parent?.plan) payload.currentProgram = program.describe(parent.plan);
                else if (target.value === "revise") payload.currentProgram = base.current;
            } else if (baseSource) payload.currentSource = baseSource;
            if (history.length) payload.history = history;
            const turn = addTurn(task);
            const controller = new AbortController();
            const run = {controller, finish: turn.finish, task};
            generation = run;
            intent.value = "";
            updateControls();
            try {
                const requestDraft = usesBackend() ? generateDraft : browserDraft;
                const draft = await requestDraft(payload, controller.signal, event => {
                    if (generation === run) turn.step(event);
                });
                if (generation !== run) return;
                const nextHistory = [...history, {request: Array.from(task).slice(0, 1000).join("")}].slice(-4);
                if (draft.kind === "program") reviewProgram(turn, draft, nextHistory, base);
                else reviewDraft(turn, draft, baseSource, workingSource, nextHistory, parent?.summary || description.value.trim() || task);
            } catch (error) {
                if (generation !== run) return;
                turn.finish(error instanceof SyntaxError ? "服务返回了无法读取的构建记录。" : error.message, "error");
                if (!intent.value) intent.value = task;
            } finally {
                if (generation === run) {
                    generation = null;
                    updateControls();
                }
            }
        }
        form.onsubmit = event => event.preventDefault();
        form.addEventListener("keydown", event => {
            if (event.isComposing || event.repeat || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
            if (event.key === "Enter" && event.target === intent) {
                event.preventDefault();
                generate();
            } else if (event.key.toLowerCase() === "s") {
                event.preventDefault();
                event.stopPropagation();
                if (!editor.hidden && !save.disabled) validate(true);
            }
        });
        async function validate(commit) {
            if (validation || generation || !usesBackend()) return;
            const code = source.value;
            if (!code.trim()) { source.focus(); status.textContent = "请输入 Python 源码。"; return; }
            if (commit && (candidate || intent.value.trim()) &&
                !window.confirm("保存当前模块源码？待采用的草稿和未发送的输入将被清除。")) return;
            clearTimeout(previewTimer);
            const job = inspect();
            validation = job.controller;
            updateControls();
            status.textContent = "正在校验源码…";
            try {
                const result = await job.result;
                if (validation !== job.controller) return;
                name.value = result.entrypoint;
                if (commit) {
                    const title = original && (original.entrypoint || previewEntrypoint(original.source)) === result.entrypoint
                        ? original.name : result.entrypoint;
                    onSave({id, kind: "python", name: title, description: description.value.trim(), source: code, ...result});
                    if (candidate) candidate.record.review = "保存时放弃";
                    if (records.length) rememberSession(id, {source: code, records, history: sourceHistory});
                    onClose();
                } else status.textContent = "校验通过" + (hasDraft() ? "，尚未保存到工程" : "") + " · " + (result.inputs?.length || 0) + " 个输入" +
                    (window.RobanCore.isCondition({kind: "python", ...result}) ? " · 可用于「如果…否则」，请返回布尔值" : "");
            } catch (error) {
                if (inspection === job) inspection = null;
                if (validation === job.controller) status.textContent = error.message;
            } finally {
                if (validation === job.controller) { validation = null; updateControls(); }
            }
        }
        const saved = original && moduleSessions().get(id);
        if (saved?.source === original?.source && Array.isArray(saved?.records)) {
            sourceHistory = (Array.isArray(saved.history) ? saved.history : []).filter(item =>
                typeof item?.request === "string" && item.request.trim() && item.request.length <= 2000).slice(-4);
            for (const item of saved.records.slice(-8)) {
                if (typeof item?.task !== "string" || !Array.isArray(item.steps)) continue;
                const turn = addTurn(item.task, true);
                for (const event of item.steps) if (event && typeof event === "object") turn.step(event);
                turn.finish(String(item.message || ""), String(item.state || ""));
                if (typeof item.entrypoint === "string" && item.entrypoint) {
                    const header = element("div", "agent-draft-heading");
                    turn.record.entrypoint = item.entrypoint;
                    turn.record.review = String(item.review || "");
                    header.append(element("strong", "", item.entrypoint), element("span", "agent-draft-state", turn.record.review));
                    turn.result.append(header);
                }
            }
        }
        document.addEventListener(modelChange, updateControls);
        showView(ai);
        updateControls();
        return {
            hasDraft,
            projectChanged() { latest = programSnapshot(); updateControls(); },
            focus() { (agent.hidden ? source : intent).focus({preventScroll: true}); },
            focusSource() { showView(false); source.focus(); },
            focusAI() { showView(true); intent.focus({preventScroll: true}); },
            isDirty() {
                return Boolean(hasTurns() || intent.value.trim()) || hasDraft();
            },
            dispose() {
                document.removeEventListener(modelChange, updateControls);
                sizing?.disconnect();
                clearInspection();
                generation?.controller.abort();
                generation = validation = null;
                form.remove();
            }
        };
    }

    window.RobanAgent = {openCode};
})();
