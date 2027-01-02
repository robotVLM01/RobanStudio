// Flow blocks have ordinary graph ports on the outside. The ordered rows
// inside are local to a branch and deliberately have no graph connections.
(() => {
    "use strict";
    const core = window.RobanCore;
    const {element, button, conditionParts} = window.RobanControls;
    const {branchName} = core;
    const {basicStepText} = window.RobanModules;

    function build(root, project, {api, icon, collapsed, toggle}) {
        const {actions, modules} = project;
        const id = root.id;
        let depth = 0;
        const bindings = [];
        function bind(path, update) {
            bindings.push(next => update(window.RobanFlow.step(next, {id, path}), next));
        }

        function header(step, path, folded) {
            const repeat = step.type === "repeat";
            const lean = step.type === "body_lean";
            const knee = step.type === "knee_bend";
            const row = element("div", "rg-flow-head");
            const main = button("", event => {
                if (path.length || !event.detail) api.onSelect(id, path);
            });
            main.className = path.length ? "rg-flow-nested" : "rg-card-body";
            main.draggable = !!path.length;
            const label = repeat ? "循环" : lean ? "身体前倾" : knee ? "屈膝" : "如果";
            main.append(icon(step.type), element("span", "rg-flow-label", label));
            bind(path, current => {
                main.title = label + " · " + basicStepText(current, actions, modules);
                main.setAttribute("aria-label", main.title);
            });
            row.append(main);
            if (repeat) {
                const input = element("input", "rg-count");
                input.type = "number";
                input.min = 1;
                input.max = 10000;
                input.required = true;
                input.setAttribute("aria-label", "画布循环次数");
                bind(path, current => {
                    input.defaultValue = input.value = current.params.count;
                });
                api.bindCount(input, {id, path});
                row.append(input, element("span", "rg-flow-label", "次"));
            }
            const sizes = core.branchKeys(step.type).map(key => core.branchSteps(step, key).length);
            const summary = repeat ? "每轮 " + sizes[0] + " 步" : lean || knee ? "内部 " + sizes[0] + " 步" :
                "满足 " + sizes[0] + " · 否则 " + sizes[1];
            if (repeat || lean || knee || folded) row.append(element("span", "rg-flow-size", summary));
            const fold = button("", () => toggle({id, path}));
            fold.className = "rg-flow-fold";
            fold.title = (folded ? "展开" : "收起") + (repeat ? "循环" : lean ? "身体前倾" : knee ? "屈膝" : "条件分支");
            fold.setAttribute("aria-label", fold.title);
            fold.setAttribute("aria-expanded", String(!folded));
            row.append(fold);
            return row;
        }

        function condition(path) {
            const expression = button("", () => api.onEdit(id, path));
            expression.className = "rg-condition";
            const name = element("span", "rg-source"), check = element("strong"), note = element("small");
            expression.append(name, check, note);
            bind(path, current => {
                const {source, test, sampling} = conditionParts(current.params, modules);
                name.textContent = source;
                check.textContent = test;
                note.textContent = sampling;
                note.hidden = !sampling;
                expression.title = "编辑条件 · " + [source, test, sampling].filter(Boolean).join(" ");
            });
            return expression;
        }

        function item(step, path, index) {
            const row = button("", () => api.onSelect(id, path));
            row.className = "rg-flow-item rg-" + step.type;
            row.draggable = true;
            const titles = {wait: "等待", move_joint: "关节转到", pose: "同步姿态", prepare_grasp: "举手 · 取物准备",
                head_yaw: "摆头", head_pitch: "低头", gripper: "开闭夹爪", turn_left: "左转",
                walk_distance: "可变距离行走"};
            const caption = element("span");
            row.append(element("span", "rg-step-index", index + 1), icon(step.type), caption);
            bind(path, current => {
                const p = current.params;
                const short = current.type === "move_joint" ? "#" + p.joint_id + " → " + p.target_deg +
                    "° · " + p.duration_ms + " ms" : basicStepText(current, actions, modules);
                caption.textContent = [titles[current.type], short].filter(Boolean).join(" ");
                row.title = "第 " + (index + 1) + " 步 · " + caption.textContent;
                row.setAttribute("aria-label", row.title);
            });
            return row;
        }

        function branch(step, path, key) {
            const steps = core.branchSteps(step, key);
            const title = branchName(step.type, key);
            const region = element("div", "rg-branch");
            region._destination = {id, path, key};
            region.dataset.branch = key;
            region.setAttribute("role", "group");
            region.setAttribute("aria-label", title + " · " + steps.length + " 步");
            const add = button("＋", () => api.onAddTo(region._destination));
            add.title = "在「" + title + "」添加步骤";
            add.setAttribute("aria-label", add.title);
            add.className = "rg-flow-add";
            const line = element("div", "rg-branch-head");
            if (step.type === "if_bool" || step.type === "body_lean" || step.type === "knee_bend") line.append(element("span", "", title));
            if (!steps.length) {
                add.append(element("span", "", "拖入或添加积木"));
                if (step.type === "if_bool") line.append(element("small", "", "留空跳过"));
            } else if (step.type === "if_bool" && step.params.operand === "iteration") {
                const turns = element("small");
                bind(path, (current, next) => {
                    const count = window.RobanFlow.enclosingCount(next, {id, path});
                    turns.textContent = window.RobanFlow.turnLabels(current.params, count)[key];
                });
                line.append(turns);
            }
            if (step.type === "if_bool" || step.type === "body_lean" || step.type === "knee_bend" || !steps.length) {
                line.append(add);
                region.append(line);
            }
            steps.forEach((child, i) => {
                const next = [...path, key, i];
                const row = core.branchKeys(child.type).length ? container(child, next) : item(child, next, i);
                row._location = {id, path: next};
                row.dataset.step = String(i);
                region.append(row);
            });
            if (step.type === "repeat" && steps.length) {
                add.append(element("span", "", "添加步骤"));
                region.append(add);
            }
            return region;
        }

        function container(step, path) {
            depth = Math.max(depth, path.length / 2);
            const wrap = element("div", "rg-flow rg-" + step.type);
            const folded = collapsed.has(JSON.stringify([id, path]));
            wrap.append(header(step, path, folded));
            if (step.type === "if_bool") wrap.append(condition(path));
            if (step.type === "body_lean") {
                const stage = element("div", "rg-lean-stage");
                bind(path, current => {
                    stage.textContent = Object.hasOwn(current.params, "offset_deg")
                        ? "先前倾身体 · 关节相对增量 " + current.params.offset_deg + "°"
                        : "先前倾身体 · 旧版固定目标 3=23° / 9=−23°";
                });
                wrap.append(stage);
            }
            if (step.type === "knee_bend") {
                wrap.append(element("div", "rg-knee-stage", "先屈膝并保持 · 内部可添加手臂、夹爪和等待"));
            }
            if (!folded) for (const key of core.branchKeys(step.type)) wrap.append(branch(step, path, key));
            if (step.type === "body_lean") {
                wrap.append(element("div", "rg-lean-finish", "动作结束 → 等待 2 秒 → 恢复前倾前身体角度"));
            }
            if (step.type === "knee_bend") {
                let ancestor = root, insideLean = false;
                for (let i = 0; i < path.length; i += 2) {
                    insideLean ||= ancestor.type === "body_lean";
                    ancestor = core.branchSteps(ancestor, path[i])[path[i + 1]];
                }
                wrap.append(element("div", "rg-knee-finish", insideLean
                    ? "动作结束 → 恢复进入屈膝前的前倾腿姿 → 继续外层动作"
                    : "动作结束 → 恢复屈膝前腿部姿态"));
            }
            return wrap;
        }
        const card = container(root, []);
        card.style.setProperty("--flow-depth", depth);
        function refresh(next) {
            for (const update of bindings) update(next);
        }
        refresh(project);
        return {card, refresh};
    }
    window.RobanFlowCard = {build};
})();
