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
    function bindSelect(input, change) {
        let saved = input.value;
        input.onchange = () => {
            if (change(input.value) === false) input.value = saved;
            else saved = input.value;
        };
    }
    function select(entries, value, change) {
        const input = element("select");
        for (const [id, title] of entries) input.add(new Option(title, id));
        input.value = value;
        bindSelect(input, change);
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
    function inputError(input) {
        const {validity, min, max, valueAsNumber} = input;
        if (validity.valueMissing || validity.badInput) return "请填写有效的" + (input.type === "number" ? "数值" : "内容");
        if (validity.rangeOverflow || validity.rangeUnderflow) {
            return min && max ? "请输入 " + min + " 至 " + max + " 之间的值" : "输入值不能小于 " + min;
        }
        if (validity.stepMismatch && input.step === "10") {
            const lower = Math.floor(valueAsNumber / 10) * 10;
            return "时长须为 10 ms 的整数倍，可改为 " + lower + " 或 " + (lower + 10) + " ms";
        }
        return input.validationMessage || "请检查输入值";
    }

    // Typing a number can involve incomplete values such as "-" or "1.".
    // Commit once per edit, keeping invalid text and native keyboard focus intact.
    function editBuffer(onChange, onError) {
        const pending = new Map();
        function bind(input, apply) {
            input.defaultValue = input.value;
            function finish() {
                input.setCustomValidity("");
                pending.delete(input);
                onChange();
            }
            function commit(report = true) {
                if (!pending.has(input)) return true;
                if (input.validity.valid) {
                    try {
                        apply(input.type === "number" ? input.valueAsNumber : input.value);
                        input.defaultValue = input.value;
                        finish();
                        return true;
                    } catch (error) { input.setCustomValidity(error.message); }
                }
                if (report) onError(input, inputError(input));
                return false;
            }
            input.oninput = () => {
                input.setCustomValidity("");
                pending.set(input, commit);
                onChange();
            };
            input.onchange = () => commit();
            input.onkeydown = event => {
                if (event.isComposing) return;
                if (event.key === "Enter") { event.preventDefault(); commit(); }
                if (event.key === "Escape" && pending.has(input)) {
                    event.preventDefault();
                    input.value = input.defaultValue;
                    finish();
                }
            };
        }
        function commit(report = true) {
            for (const submit of pending.values()) if (!submit(report)) return false;
            return true;
        }
        return {bind, commit, get dirty() { return pending.size > 0; }};
    }

    function resourceName(items, item) {
        const same = items.filter(other => other.name === item.name);
        return same.length > 1 ? item.name + "（" + (same.findIndex(other => other.id === item.id) + 1) + "）" : item.name;
    }

    // Count references, not iterations. A nested caller still shares the definition
    // even if it isn't currently connected to the main program.
    function editScope(project, ordered, location, resource) {
        if (!resource) return null;
        const {id, tracks} = resource;
        const references = n => tracks ? Array.from(window.RobanCore.walkSteps([n]))
            .filter(s => s.type === "call_action" && s.params.action_id === id).length :
            window.RobanCore.moduleReferences(n).filter(ref => ref === id).length;
        const countIn = nodes => nodes.reduce((sum, n) => sum + references(n), 0);
        const calls = countIn(project.nodes);
        const nested = new Set();
        let count = calls;
        for (const m of project.modules) {
            const uses = m.kind === "python" ? Number(!!tracks && m.actionIds.includes(id)) : countIn(m.nodes);
            if (uses) nested.add(m.name);
            count += uses;
        }
        if (count < 2) return null;
        const steps = ordered.flatMap((n, i) => references(n) ? [i + 1] : []);
        const detached = calls - countIn(ordered);
        const notes = ["共用 " + count + " 处"];
        if (steps.length) notes.push("主程序第 " + steps.join("、") + " 步");
        if (detached) notes.push("另有 " + detached + " 处未接入");
        if (nested.size) notes.push("模块内 " + [...nested].join("、"));
        const control = element("div", "edit-scope");
        control.append(element("span", "", notes.join(" · ")));
        const index = ordered.findIndex(n => n.id === location.id);
        const key = tracks ? "action_id" : "module_id";
        const local = index >= 0 && window.RobanFlow.step(project, location).params[key] === id && resource.kind !== "python";
        if (!local) return {control};
        const picker = element("select");
        picker.setAttribute("aria-label", "保存范围");
        picker.add(new Option("更新全部 " + count + " 处", "all"));
        picker.add(new Option(location.path.length ? "仅当前调用另存副本" : "仅第 " + (index + 1) + " 步另存副本", "one"));
        control.append(picker);
        return {control, get local() { return picker.value === "one"; }, location, key};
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
    function conditionParts(p, modules) {
        if (p.operand === "iteration") return {source: "当前轮次",
            test: window.RobanCore.iterationComparisons[p.operator] + " " + p.threshold, sampling: ""};
        const fn = modules.find(m => m.id === p.condition_id);
        const source = fn ? resourceName(modules, fn) : p.topic;
        const test = p.operator ? window.RobanCore.comparisons[p.operator] + " " + p.threshold :
            p.expected === false ? "为假" : "为真";
        const sampling = p.samples > 1 ? "连续 " + (p.consecutive ?? 1) + " 次 · 最多 " + p.samples + " 次" : "";
        return {source, test, sampling};
    }

    // The inspector and the step editor share the same bindings, including per-call defaults.
    function flowFields({type, params: p}, modules, commit, {edit, bind, loopCount}) {
        const root = document.createDocumentFragment();
        if (type === "body_lean") {
            if (Object.hasOwn(p, "offset_deg")) {
                const input = element("input");
                input.type = "number";
                input.id = "lean-offset";
                input.min = 0;
                input.max = 30;
                input.step = 0.1;
                input.required = true;
                input.value = p.offset_deg;
                bind(input, (q, value) => { q.offset_deg = value; });
                root.append(field("前倾增量（度）", input, edit ? "field" : "module-field"),
                    element("p", "field-note", "相对于进入姿态：3 号增加此角度、9 号减少此角度，软件输入范围 0 至 30 度。这是关节增量，不是机身真实倾角，也不保证平衡；0 度保持进入姿态。"));
            } else {
                const enable = button("启用相对调节（从 1 度开始）", () => commit(q => { q.offset_deg = 1; }));
                enable.id = "lean-relative-enable";
                enable.className = "form-button";
                root.append(element("p", "field-note", "旧版固定目标：3 号 23 度、9 号 −23 度。当前工程保持原执行方式；启用相对调节后可修改前倾增量。"), enable);
            }
            root.append(element("p", "field-note", "先前倾身体，保持前倾执行内部动作；可添加 13 至 20 号手臂和夹爪、等待，以及屈膝容器，可分别选择左右手。"),
                element("p", "field-note", "执行顺序：前倾 → 内部动作 → 固定等待 2 秒 → 恢复前倾前 3、9 号关节角度。"));
            return root;
        }
        if (type === "knee_bend") {
            root.append(element("p", "field-note", "先屈膝并保持，执行内部手臂、夹爪和等待动作；手臂与夹爪仅允许 13 至 20 号，可选择左右手。"),
                element("p", "field-note", "屈膝深度会根据当前腿姿和关节范围自动限制，实际深度见机器人输出。"),
                element("p", "field-note", "执行顺序：屈膝 → 内部动作 → 恢复屈膝前腿部姿态；保持时长可用内部等待积木调整。"),
                element("p", "field-note", "嵌在身体前倾中时，先恢复进入屈膝前的前倾腿姿，再继续外层动作。内部不能再次前倾或屈膝。"));
            return root;
        }
        const row = (title, input) => field(title, input, edit ? "field" : "module-field");
        const find = id => modules.find(m => m.id === id);
        const options = items => items.map(m => [m.id, resourceName(modules, m)]);
        let sampleLimit;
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
            if (key === "samples") sampleLimit = input;
            bind(input, (q, value) => {
                q[key] = value;
                if (key !== "consecutive") return;
                sampleLimit.min = value;
                if (value > (q.samples ?? 1)) {
                    q.samples = value;
                    sampleLimit.defaultValue = sampleLimit.value = value;
                }
            });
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
                const assign = (q, next) => {
                    q.args = {...q.args, [name]: next};
                    if (next === fallback) delete q.args[name];
                    if (!Object.keys(q.args).length) delete q.args;
                };
                let input;
                if (typeof fallback === "boolean") {
                    input = select([["true", "是"], ["false", "否"]], value, v => commit(q => assign(q, v === "true")));
                } else {
                    input = element("input");
                    input.type = typeof fallback === "number" ? "number" : "text";
                    input.step = "any";
                    input.maxLength = 256;
                    input.required = input.type === "number";
                    input.value = value;
                    bind(input, assign);
                }
                input.title = name + " · 默认值 " + fallback;
                root.append(row(name, input));
            }
        }
        if (type === "call_module") {
            root.append(picker("module_id", "调用目标"));
            argumentsFor(find(p.module_id));
            return root;
        }
        if (type === "repeat") {
            root.append(number("count", "循环次数", p.count, 10000));
            if (!edit && !p.body) {
                root.append(picker("module_id", "循环体"));
                argumentsFor(find(p.module_id));
            }
            return root;
        }
        const core = window.RobanCore;
        const flow = window.RobanFlow;
        const conditions = modules.filter(core.isCondition);
        const sources = [["bool", "开关信号 · ROS Bool"], ["number", "数值比较 · ROS Float32"]];
        if (loopCount) sources.unshift(["iteration", "当前轮次"]);
        if (conditions.length) sources.push(["python", "Python 判断函数"]);
        const iteration = p.operand === "iteration";
        const kind = select(sources, flow.sourceOf(p), next => commit(q => flow.setSource(q, next, conditions[0]?.id)));
        if (edit) kind.id = "flow-source";
        root.append(row("判断来源", kind));
        if (p.condition_id) {
            root.append(row("判断函数", select(options(conditions), p.condition_id, id => commit(q => {
                q.condition_id = id;
                delete q.args;
            }))));
            argumentsFor(find(p.condition_id));
            if (edit) {
                const open = button("编辑判断函数", () => edit(p.condition_id));
                open.className = "form-button";
                root.append(open);
            }
        } else if (!iteration) {
            const topic = element("input");
            topic.value = p.topic;
            if (edit) topic.id = "flow-topic";
            topic.required = true;
            bind(topic, (q, value) => {
                q.topic = value.trim();
                if (edit) topic.value = q.topic;
            });
            root.append(row("话题名称", topic));
        }
        if (p.operator) {
            const pair = element("div", "flow-pair");
            const operators = iteration ? core.iterationComparisons : core.comparisons;
            const operator = select(Object.entries(operators).map(([op, text]) => [op, text + " " + op]),
                p.operator, op => commit(q => { q.operator = op; }));
            const threshold = element("input");
            threshold.type = "number";
            threshold.required = true;
            if (iteration) { threshold.min = 1; threshold.max = 10000; }
            else threshold.step = "any";
            threshold.value = p.threshold;
            if (edit) { operator.id = "flow-operator"; threshold.id = "flow-threshold"; }
            bind(threshold, (q, value) => { q.threshold = value; });
            pair.append(row("比较方式", operator), row(iteration ? "第几轮" : "阈值", threshold));
            root.append(pair);
            if (iteration) root.append(element("p", "field-note", edit ?
                "所在循环共 " + loopCount + " 轮，从第 1 轮开始判断。" : "从第 1 轮开始，按最内层循环计数。"));
        } else {
            const expected = select([["true", "为真 · True"], ["false", "为假 · False"]], p.expected ?? true,
                value => commit(q => { q.expected = value === "true"; }));
            if (edit) expected.id = "flow-expected";
            root.append(row("满足条件的结果", expected));
        }
        if (!iteration) root.append(samplingFields());
        if (p.topic) root.append(element("p", "field-note", "读取下一条消息。超时会停止程序，不执行「否则」。"));
        if (!edit) {
            if (!p.body) root.append(picker("module_id", "满足时执行"));
            if (!p.otherwise) root.append(picker("else_module_id", "否则执行"));
        }
        return root;

        function samplingFields() {
            const details = element("details", "flow-sampling");
            details.open = p.samples > 1;
            details.append(element("summary", "", p.condition_id ? "连续判断" : "超时与连续判断"));
            if (!p.condition_id) details.append(number("timeout_ms", "单次等待超时", p.timeout_ms, Number.MAX_SAFE_INTEGER));
            const limits = element("div", "flow-pair");
            limits.append(number("consecutive", "连续满足", p.consecutive ?? 1, 1000),
                number("samples", "最多读取", p.samples ?? 1, 1000));
            details.append(limits, element("p", "field-note", "连续满足指定次数就执行一次，读完仍未达到则走「否则」。"));
            return details;
        }
    }
    window.RobanControls = {copySourceButton, element, button, field, select, numberField, watchTextareaSize,
        conditionParts, flowFields, bindSelect, editBuffer, resourceName, editScope};
})();
