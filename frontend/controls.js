(() => {
    "use strict";
    function element(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text !== undefined) el.textContent = text;
        return el;
    }
    function button(text, handler) {
        const btn = element("button", "", text);
        btn.type = "button";
        btn.onclick = handler;
        return btn;
    }
    function field(text, control, className = "module-field") {
        const label = element("label", className);
        label.append(element("span", "", text), control);
        return label;
    }
    function select(entries, value, change) {
        const input = element("select");
        for (const [id, title] of entries) input.add(new Option(title, id));
        input.value = value;
        input.onchange = () => change(input.value);
        return input;
    }
    // Older engines need a measured height when a field is revealed or its text wraps.
    function watchTextareaSize(root) {
        if (CSS.supports("field-sizing", "content")) return null;
        const measured = new WeakMap();
        function refresh() {
            for (const field of root.querySelectorAll("textarea")) {
                if (!field.clientWidth) continue;
                const prior = measured.get(field);
                const width = field.getBoundingClientRect().width;
                if (prior?.width === width && prior.value === field.value && prior.height === field.clientHeight) continue;
                const style = getComputedStyle(field);
                const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
                field.style.height = "0px";
                field.style.height = Math.ceil(field.scrollHeight + borders) + "px";
                measured.set(field, {width, value: field.value, height: field.clientHeight});
            }
        }
        const layout = new ResizeObserver(refresh);
        layout.observe(root);
        const shown = new MutationObserver(refresh);
        shown.observe(root, {subtree: true, childList: true, attributes: true, attributeFilter: ["open", "hidden"]});
        root.addEventListener("input", refresh);
        window.addEventListener("resize", refresh);
        refresh();
        return {refresh, disconnect() {
                root.removeEventListener("input", refresh);
                window.removeEventListener("resize", refresh);
                layout.disconnect();
                shown.disconnect();
            }};
    }
    function numberField(label, value, min, max, step, change) {
        const input = element("input");
        input.type = "number";
        input.value = value;
        if (min !== undefined) input.min = min;
        if (max !== undefined) input.max = max;
        input.step = step;
        input.required = true;
        input.oninput = () => change(input.valueAsNumber);
        return field(label, input);
    }

    function copySourceButton(source, status) {
        return button("复制源码", async () => {
            try {
                if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(source.value);
                else { source.select(); if (!document.execCommand("copy")) throw Error(); }
                status.textContent = "源码已复制。";
            } catch {
                source.focus();
                source.select();
                status.textContent = "已选中源码，可使用系统复制快捷键。";
            }
        });
    }
    // The inspector and the step editor share the same bindings, including per-call defaults.
    function flowFields({type, params: p}, modules, commit, edit) {
        const root = document.createDocumentFragment();
        const row = (title, input) => field(title, input, edit ? "field" : "module-field");
        const find = id => modules.find(m => m.id === id);
        const options = items => items.map(m => [m.id, m.name]);
        function picker(key, title) {
            const entries = options(modules.filter(m => m.id === p[key] || !window.RobanCore.isCondition(m)));
            if (type !== "call_module") entries.unshift(["", "跳过"]);
            const input = select(entries, p[key] ?? "", value => commit(q => {
                q[key] = value || null;
                if (type !== "if_bool") delete q.args;
            }));
            if (edit) input.id = key === "module_id" && type === "call_module" ? "field-module" : "flow-" + key;
            return row(title, input);
        }
        function number(key, title, value, max) {
            const input = element("input");
            input.type = "number";
            if (edit) input.id = "flow-" + (key === "timeout_ms" ? "timeout" : key);
            input.min = key === "samples" ? p.consecutive ?? 1 : 1;
            input.max = max;
            input.required = true;
            input.value = value;
            input.onchange = () => {
                if (!input.reportValidity()) return;
                commit(q => {
                    q[key] = input.valueAsNumber;
                    if (key === "consecutive" && q.consecutive > (q.samples ?? 1)) q.samples = q.consecutive;
                });
            };
            const unit = key === "timeout_ms" ? "ms" : "次";
            if (!edit) return row(title + "（" + unit + "）", input);
            const wrapper = element("span", "unit-input");
            wrapper.append(input, element("span", "", unit));
            return row(title, wrapper);
        }
        function argumentsFor(module) {
            if (!module?.inputs?.length) return;
            for (const {name, default: fallback} of module.inputs) {
                const value = p.args && Object.hasOwn(p.args, name) ? p.args[name] : fallback;
                const assign = next => commit(q => {
                    q.args = {...q.args, [name]: next};
                    if (next === fallback) delete q.args[name];
                    if (!Object.keys(q.args).length) delete q.args;
                });
                let input;
                if (typeof fallback === "boolean") {
                    input = select([["true", "是"], ["false", "否"]], value, v => assign(v === "true"));
                } else {
                    input = element("input");
                    input.type = typeof fallback === "number" ? "number" : "text";
                    input.step = "any";
                    input.maxLength = 256;
                    input.required = input.type === "number";
                    input.value = value;
                    input.onchange = () => {
                        if (input.reportValidity()) assign(input.type === "number" ? input.valueAsNumber : input.value);
                    };
                }
                input.title = name + " · 默认值 " + fallback;
                root.append(row(name, input));
            }
        }
        if (type !== "if_bool") {
            if (type === "repeat") root.append(number("count", "重复次数", p.count, 10000));
            root.append(picker("module_id", type === "repeat" ? "循环体" : "调用目标"));
            argumentsFor(find(p.module_id));
            if (!modules.length) root.append(element("p", "field-note", "可在「资源库 → 模块」新建分支或循环体。"));
            return root;
        }
        const conditions = modules.filter(window.RobanCore.isCondition);
        if (conditions.length) {
            const sources = [["", "ROS Bool 话题"], ...options(conditions)];
            root.append(row("判断依据", select(sources, p.condition_id || "", id => commit(q => {
                delete q.args;
                if (id) {
                    q.condition_id = id;
                    delete q.topic;
                    delete q.timeout_ms;
                } else {
                    delete q.condition_id;
                    q.topic = "/sensor_ready";
                    q.timeout_ms = 1000;
                }
            }))));
        }
        if (p.condition_id) {
            argumentsFor(find(p.condition_id));
            if (edit) {
                const open = button("编辑判断函数", () => edit(p.condition_id));
                open.className = "form-button";
                root.append(open);
            }
        } else {
            const topic = element("input");
            topic.value = p.topic;
            if (edit) topic.id = "flow-topic";
            topic.required = true;
            topic.onchange = () => commit(q => { q.topic = topic.value.trim(); });
            root.append(row("ROS Bool 话题", topic), number("timeout_ms", "等待消息超时", p.timeout_ms, Number.MAX_SAFE_INTEGER));
        }
        const sampling = p.condition_id || p.consecutive !== undefined || p.samples !== undefined;
        if (sampling) root.append(number("consecutive", "连续命中", p.consecutive ?? 1, 1000),
            number("samples", "最多采样", p.samples ?? 1, 1000));
        root.append(picker("module_id", "为真时执行"), picker("else_module_id", "为假时执行"));
        root.append(element("p", "field-note", sampling ? "连续命中后执行一次。采样用尽时执行假分支。" :
            "读取下一条 std_msgs/Bool 消息。超时会停止程序。"));
        if (!modules.length) root.append(element("p", "field-note", "可在「资源库 → 模块」新建分支或循环体。"));
        return root;
    }
    window.RobanControls = {copySourceButton, element, button, field, select, numberField, watchTextareaSize, flowFields};
})();
