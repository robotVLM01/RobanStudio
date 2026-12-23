(function() {
    "use strict";

    const ids = Array.from({length: 22}, (_, i) => String(i + 1));
    const svgNS = "http://www.w3.org/2000/svg";
    let activeDialog = null;

    function element(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function button(text, cls, handler) {
        const node = element("button", cls, text);
        node.type = "button";
        node.addEventListener("click", handler);
        return node;
    }

    function label(text, control) {
        const field = element("label", "ra-field");
        field.append(element("span", "", text), control);
        return field;
    }

    function rangeFor(id) {
        const limits = window.RobanCore?.limits?.[id];
        if (!limits) return [-Infinity, Infinity];
        return [limits.min ?? limits[0] ?? -Infinity, limits.max ?? limits[1] ?? Infinity];
    }

    function jointName(id) {
        return window.RobanCore?.jointName?.(Number(id)) || ("关节 " + id);
    }

    function newId() {
        return "action_" + (globalThis.crypto?.randomUUID?.() ??
            (Date.now().toString(36) + "_" + Math.random().toString(36).slice(2)));
    }

    // In the course .tact format, keyframe and CP x coordinates use 10 ms ticks.
    // Each servo keeps its own two handles, including their original angle precision.
    function tactTracks(file) {
        if (!Array.isArray(file?.frames) || !file.frames.length) {
            throw new Error(".tact 文件缺少动作帧 frames");
        }
        if (file.musics !== undefined && (!Array.isArray(file.musics) || file.musics.length)) {
            throw new Error("当前动作组只保存关节轨迹，请先在原编辑器中导出无配乐的 .tact 文件");
        }
        const tracks = {};
        let previousTick = -1;
        for (const [index, frame] of file.frames.entries()) {
            const label = ".tact 第 " + (index + 1) + " 帧";
            if (!Number.isSafeInteger(frame?.keyframe) || frame.keyframe <= previousTick ||
                !Number.isSafeInteger(frame.keyframe * 10)) {
                throw new Error(label + "的 keyframe 必须是递增的非负整数");
            }
            previousTick = frame.keyframe;
            if (!Array.isArray(frame.servos) || !frame.servos.length || frame.servos.length > 22) {
                throw new Error(label + "的 servos 需要按编号排列 1 至 22 个关节位置");
            }
            frame.servos.forEach((angle, offset) => {
                if (angle === null) return;
                const id = String(offset + 1);
                const cp = frame.attribute?.[id]?.CP;
                if (!Number.isFinite(angle) || !Array.isArray(cp) || cp.length !== 2 ||
                    !cp.every(pair => Array.isArray(pair) && pair.length === 2 &&
                        pair.every(Number.isFinite) && Number.isFinite(pair[0] * 10))) {
                    throw new Error(label + "的 " + id + " 号舵机需要有限角度和两个 CP 控制点");
                }
                const [left, right] = cp;
                (tracks[id] ??= []).push([[frame.keyframe * 10, angle],
                [left[0] * 10, left[1]], [right[0] * 10, right[1]]]);
            });
        }
        if (!Object.keys(tracks).length) throw new Error(".tact 文件中没有设置任何舵机角度");
        return tracks;
    }

    function frameProblem(frame, previousTime, id) {
        if (!Array.isArray(frame) || frame.length !== 3 ||
            frame.some(pair => !Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite))) {
            return "请为时间、目标角度及曲线控制点填写有效数值。";
        }
        const [[time, angle]] = frame;
        if (!Number.isSafeInteger(time) || time < 0 || time % 10 !== 0) {
            return "关键帧时间请按 10 ms 刻度填写，例如 0、10 或 800 ms。";
        }
        if (time <= previousTime) return "同一关节的关键帧时间必须逐帧递增。";
        const [min, max] = rangeFor(id);
        if (angle < min || angle > max) return "目标角度超出该关节的范围（" + min + "° 至 " + max + "°）。";
        return "";
    }

    function open(options = {}) {
        if (activeDialog?.open) {
            activeDialog.focus();
            return;
        }
        const original = options.action;
        const draft = original ? JSON.parse(JSON.stringify(original)) :
            {id: newId(), name: "", tracks: {"22": [[[1000, 0], [0, 0], [0, 0]]]}};
        let joint = Object.keys(draft.tracks)[0] || "";
        let index = 0;
        let showHandles = false;
        let attempted = !!options.imported;
        const dialog = element("dialog", "ra-dialog");
        activeDialog = dialog;
        const titleId = "ra-dialog-title";
        dialog.setAttribute("aria-labelledby", titleId);
        const itemName = options.groupImport ? "动作组" : "轨迹";
        const heading = element("h2", "", (options.groupImport || options.imported ? "导入" : original ? "编辑" : "新建") + itemName);
        heading.id = titleId;
        const header = element("header", "ra-header");
        header.append(heading);
        const name = element("input", "ra-name");
        name.type = "text";
        name.placeholder = "例如：点头";
        name.value = draft.name;
        name.addEventListener("input", () => { draft.name = name.value; updateError(); });
        const nameRow = element("div", "ra-name-row");
        if (options.scope) nameRow.append(options.scope.control);
        nameRow.append(label(itemName + "名称", name));
        const layout = element("div", "ra-layout");
        const tracks = element("aside", "ra-tracks");
        const editor = element("section", "ra-editor");
        const alert = element("div", "ra-error");
        alert.setAttribute("role", "alert");
        const footer = element("footer", "ra-footer");
        const footerButtons = element("div", "ra-footer-buttons");
        const save = button("保存" + itemName, "ra-primary", () => {
            attempted = true;
            const issue = validate();
            if (issue) {
                selectIssue(issue);
                render();
                if (!draft.name.trim()) name.focus();
                return;
            }
            draft.name = draft.name.trim();
            try {
                options.onSave(draft);
                dialog.close();
            } catch (error) {
                alert.textContent = error?.message || itemName + "保存失败。";
            }
        });
        footerButtons.append(button("取消", "ra-quiet", () => dialog.close()), save);
        footer.append(alert, footerButtons);
        layout.append(tracks, editor);
        dialog.append(header, nameRow, layout, footer);
        document.body.append(dialog);
        function resizeCurve() {
            const graph = editor.querySelector(".ra-graph");
            if (graph && graph.clientWidth !== graph.querySelector("svg")?.viewBox.baseVal.width) {
                drawCurve(graph, draft.tracks[joint] || []);
            }
        }
        const curveSize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resizeCurve);
        curveSize?.observe(editor);
        dialog.addEventListener("close", () => {
            curveSize?.disconnect();
            dialog.remove();
            if (activeDialog === dialog) activeDialog = null;
        }, {once: true});

        function sortedIds() {
            return Object.keys(draft.tracks).sort((a, b) => Number(a) - Number(b));
        }

        function validate() {
            if (!draft.name.trim()) return {message: "请填写" + itemName + "名称。"};
            const used = sortedIds();
            if (!used.length) return {message: "请至少添加一个关节轨道。"};
            for (const id of used) {
                if (!ids.includes(id)) return {message: "关节 ID 不在 1 至 22 范围内。"};
                const frames = draft.tracks[id];
                if (!frames.length) return {message: jointName(id) + " 需要至少一帧。", id};
                let previousTime = -1;
                for (let i = 0; i < frames.length; i++) {
                    const issue = frameProblem(frames[i], previousTime, id);
                    if (issue) return {message: jointName(id) + " · 第 " + (i + 1) + " 帧：" + issue, id, index: i};
                    const time = frames[i][0][0];
                    const right = i ? frames[i - 1][2][0] : 0;
                    if (time > 0 && !window.RobanCore.timeIncreases(time - Math.max(previousTime, 0), right, frames[i][1][0])) {
                        const hint = i ? "请检查上一帧的右时间偏移和本帧的左时间偏移。" : "请检查本帧的左时间偏移。";
                        return {message: jointName(id) + " · 第 " + (i + 1) + " 帧之前的曲线时间倒退。" + hint,
                            id, index: i, handles: true};
                    }
                    previousTime = time;
                }
            }
            return null;
        }

        function updateError() {
            alert.textContent = attempted ? (validate()?.message || "") : "";
        }

        function selectIssue(issue) {
            if (!issue?.id) return;
            joint = issue.id;
            index = issue.index || 0;
            if (issue.handles) showHandles = true;
        }

        function addJoint(id) {
            if (!ids.includes(id) || Object.hasOwn(draft.tracks, id)) return;
            const [min, max] = rangeFor(id);
            draft.tracks[id] = [[[1000, Math.min(max, Math.max(min, 0))], [0, 0], [0, 0]]];
            joint = id;
            index = 0;
            render("track");
        }

        function renderTracks() {
            const previous = tracks.querySelector(".ra-track-list");
            const scrollTop = previous?.scrollTop || 0;
            tracks.replaceChildren();
            const title = element("h3", "", "关节轨道");
            tracks.append(title);
            const group = element("div", "ra-track-list");
            sortedIds().forEach(id => {
                const pick = button("", "ra-track", () => { joint = id; index = 0; render("track"); });
                pick.setAttribute("aria-pressed", String(id === joint));
                pick.append(element("span", "", jointName(id)), element("small", "", "ID " + id));
                group.append(pick);
            });
            tracks.append(group);
            group.scrollTop = scrollTop;
            const available = ids.filter(id => !Object.hasOwn(draft.tracks, id));
            if (!available.length) return;
            const picker = element("select");
            const preferred = ["21", "22", ...ids.filter(id => id !== "21" && id !== "22")];
            for (const id of preferred.filter(id => available.includes(id))) {
                picker.add(new Option(jointName(id) + " · ID " + id, id));
            }
            const add = button("＋ 添加轨道", "ra-secondary", () => addJoint(picker.value));
            const addRow = element("div", "ra-add-track");
            addRow.append(label("选择关节", picker), add);
            tracks.append(addRow);
        }

        function svgElement(tag, attrs) {
            const node = document.createElementNS(svgNS, tag);
            for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
            return node;
        }

        function drawCurve(graph, frames) {
            graph.replaceChildren();
            const [min, max] = rangeFor(joint);
            const points = frames.filter(frame => Array.isArray(frame) && frame.length === 3 &&
                frame.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)));
            if (!points.length) return;
            const controlAngles = points.flatMap(([[, angle], left, right]) =>
                [angle, angle + left[1], angle + right[1]]);
            const lower = Math.min(...controlAngles, 0);
            const upper = Math.max(...controlAngles, 0);
            const yMin = Math.min(lower - 2, -5);
            const yMax = Math.max(upper + 2, 5);
            const largestTime = Math.max(100, ...points.map(f => f[0][0]));
            const w = Math.max(160, graph.clientWidth || 400), h = 124, l = 44, r = 18, t = 13, b = 23;
            const x = n => l + (w - l - r) * n / largestTime;
            const y = n => t + (h - t - b) * (1 - (n - yMin) / (yMax - yMin));
            const svg = svgElement("svg", {viewBox: "0 0 " + w + " " + h, role: "img",
                "aria-label": jointName(joint) + "的目标角度与时间曲线"});
            function caption(text, xx, yy, align) {
                const node = svgElement("text", {x: xx, y: yy, "text-anchor": align || "end"});
                node.textContent = text; svg.append(node);
            }
            [yMax, 0, yMin].forEach(value => {
                svg.append(svgElement("line", {x1: l, x2: w - r, y1: y(value), y2: y(value), class: "ra-gridline"}));
                caption(Math.round(value * 10) / 10 + "°", l - 6, y(value) + 3);
            });
            caption("0 ms", l, h - 5, "start");
            caption(largestTime + " ms", w - r, h - 5);
            let path = "M " + x(points[0][0][0]) + " " + y(points[0][0][1]);
            for (let i = 1; i < points.length; i++) {
                const [before,, outgoing] = points[i - 1];
                const [now, incoming] = points[i];
                path += " C " + x(before[0] + outgoing[0]) + " " + y(before[1] + outgoing[1]) +
                    " " + x(now[0] + incoming[0]) + " " + y(now[1] + incoming[1]) + " " + x(now[0]) + " " + y(now[1]);
            }
            svg.append(svgElement("path", {d: path, class: "ra-trace"}));
            for (const frame of points) {
                const [time, angle] = frame[0];
                const selected = frame === frames[index];
                const circle = svgElement("circle", {cx: x(time), cy: y(angle), r: selected ? 5 : 3.2,
                    class: "ra-point" + (selected ? " ra-chosen" : "") + ((angle < min || angle > max) ? " ra-invalid" : "")});
                circle.addEventListener("click", () => { index = frames.indexOf(frame); render("frame"); });
                svg.append(circle);
            }
            graph.append(svg);
        }

        function numberField(text, pair, axis, step, min, max, onInput) {
            const input = element("input");
            input.type = "number";
            input.step = step;
            if (Number.isFinite(min)) input.min = min;
            if (Number.isFinite(max)) input.max = max;
            input.value = Number.isFinite(pair[axis]) ? pair[axis] : "";
            input.addEventListener("input", () => { pair[axis] = input.valueAsNumber; onInput(); });
            return label(text, input);
        }

        function renderEditor() {
            editor.replaceChildren();
            if (!joint) {
                editor.append(element("p", "ra-empty", "选择关节并添加轨道，开始设置关键帧。")); return;
            }
            const frames = draft.tracks[joint];
            const top = element("div", "ra-section-title");
            const [min, max] = rangeFor(joint);
            const jointTitle = element("div", "ra-joint-title");
            jointTitle.append(element("h3", "", jointName(joint)));
            if (Number.isFinite(min) && Number.isFinite(max)) jointTitle.append(element("small", "", min + "° 至 " + max + "°"));
            top.append(jointTitle, button("移除轨道", "ra-quiet ra-remove", () => {
                const position = sortedIds().indexOf(joint);
                delete draft.tracks[joint];
                const remaining = sortedIds();
                joint = remaining[position] || remaining[position - 1] || "";
                index = 0;
                render("track");
            }));
            const graph = element("div", "ra-graph");
            const title = element("div", "ra-section-title");
            title.append(element("h3", "", "关键帧"), button("＋ 添加帧", "ra-secondary ra-add-frame", () => {
                const prev = frames[frames.length - 1];
                const time = prev && Number.isFinite(prev[0][0]) ? prev[0][0] : 0;
                const pos = prev && Number.isFinite(prev[0][1]) ? prev[0][1] : Math.min(max, Math.max(min, 0));
                frames.push([[time + 500, pos], [0, 0], [0, 0]]);
                index = frames.length - 1; render("frame");
            }));
            const frameList = element("div", "ra-frames");
            frameList.setAttribute("aria-label", "选择要编辑的关键帧");
            function redrawTags() {
                frameList.replaceChildren();
                frames.forEach(([[time]], i) => {
                    const tag = button("", "ra-frame", () => { index = i; render("frame"); });
                    tag.setAttribute("aria-pressed", String(i === index));
                    tag.append(element("strong", "", String(i + 1).padStart(2, "0")),
                        element("span", "", (Number.isFinite(time) ? time : "—") + " ms"));
                    frameList.append(tag);
                });
            }
            function onInput() { drawCurve(graph, frames); redrawTags(); updateError(); }
            editor.append(top, graph, title, frameList);
            drawCurve(graph, frames);
            redrawTags();
            if (!frames.length) return;
            const frame = frames[index];
            const fields = element("div", "ra-frame-fields");
            fields.append(numberField("时间点（ms）", frame[0], 0, "10", 0, Infinity, onInput),
                numberField("目标角度（°）", frame[0], 1, "any", min, max, onInput),
                button("删除此帧", "ra-quiet ra-remove", () => {
                    frames.splice(index, 1); index = Math.max(0, Math.min(index, frames.length - 1)); render("frame");
                }));
            const details = element("details", "ra-handles");
            details.open = showHandles;
            details.addEventListener("toggle", () => { if (details.isConnected) showHandles = details.open; });
            details.append(element("summary", "", "贝塞尔控制点"));
            const handleFields = element("div", "ra-handle-fields");
            handleFields.append(numberField("左时间偏移（ms）", frame[1], 0, "any", -Infinity, Infinity, onInput),
                numberField("左角度偏移（°）", frame[1], 1, "any", -Infinity, Infinity, onInput),
                numberField("右时间偏移（ms）", frame[2], 0, "any", -Infinity, Infinity, onInput),
                numberField("右角度偏移（°）", frame[2], 1, "any", -Infinity, Infinity, onInput));
            details.append(handleFields);
            editor.append(fields, details);
        }

        function render(focusGroup) {
            renderTracks(); renderEditor(); updateError();
            // These controls are replaced above. Keep focus on the selection, or
            // on the control that can create one when the last item was removed.
            if (focusGroup === "track") {
                const target = tracks.querySelector('.ra-track[aria-pressed="true"]') || tracks.querySelector("select");
                target?.focus();
            } else if (focusGroup === "frame") {
                const target = editor.querySelector('.ra-frame[aria-pressed="true"]') || editor.querySelector(".ra-add-frame");
                target?.focus();
            }
        }
        if (options.imported) selectIssue(validate());
        dialog.showModal();
        render();
        if (!original) name.focus();
    }

    window.RobanActions = {open, tactTracks};
})();
