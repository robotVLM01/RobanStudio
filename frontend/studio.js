(() => {
    "use strict";
    const core = window.RobanCore;
    const $ = id => document.getElementById(id);
    const localService = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
    const iconPaths = {
        blocks: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
        start: '<path d="m7 4 13 8-13 8z"/>', move_joint: '<circle cx="6" cy="16" r="2.8"/><circle cx="13" cy="8" r="2.4"/><path d="m8 14 3.6-4.2M15 7l4-3 2 3-3 2M3 21h10"/>',
        pose: '<path d="M4 3v8m0 4v6m8-18v3m0 4v11m8-18v10m0 4v4"/><circle cx="4" cy="13" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="20" cy="15" r="2"/>',
        call_action: '<path d="m12 2 9 5-9 5-9-5 9-5Zm-9 5v10l9 5 9-5V7m-9 5v10"/>',
        wait: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v6l4 2"/>',
        file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>', new: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 6h6m-3-3v6"/>', folder: '<path d="M3 7V5h6l2 3h9v2M3 10h19l-3 9H3z"/>', save: '<path d="M4 3h13l3 4v14H4zM8 3v6h8V3M8 21v-8h8v8"/>',
        download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>', workflow: '<rect x="2" y="8" width="6" height="8" rx="1"/><rect x="16" y="8" width="6" height="8" rx="1"/><path d="M8 12h8"/>',
        cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3"/>',
        undo: '<path d="m8 5-5 5 5 5M4 10h10a6 6 0 0 1 6 6v2"/>', redo: '<path d="m16 5 5 5-5 5m4-5H10a6 6 0 0 0-6 6v2"/>',
        minus: '<path d="M5 12h14"/>', plus: '<path d="M5 12h14m-7-7v14"/>', fit: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><rect x="9" y="9" width="6" height="6"/>',
        mouse: '<path d="M5 3v17l4.5-4.5 3.5 6 3-2-3.5-6H20z"/>', code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18"/>', list: '<path d="M8 6h13M8 12h13M8 18h13m-18-12h1m-1 6h1m-1 6h1"/>',
        copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>', sliders: '<path d="M4 7h7m4 0h5M4 17h3m4 0h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
        grip: '<path d="M8 5h.1m7 0h.1M8 12h.1m7 0h.1M8 19h.1m7 0h.1" stroke-width="3.2"/>', edit: '<path d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4"/>', trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
    };
    iconPaths.search = '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/>';
    iconPaths.chevron = '<path d="m7 10 5 5 5-5"/>';
    iconPaths.spark = '<path d="m11 3 2.1 5.9L19 11l-5.9 2.1L11 19l-2.1-5.9L3 11l5.9-2.1zM19 2v4m-2-2h4"/>';
    iconPaths.stop = '<rect x="6" y="6" width="12" height="12" rx="2"/>';
    iconPaths.collapse = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16m-7-11 3 3-3 3"/>';
    iconPaths.call_module = iconPaths.workflow;
    iconPaths.repeat = '<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5"/>';
    iconPaths.if_bool = iconPaths.sliders;
    const TYPES = {start: "开始", move_joint: "关节转到", pose: "同步姿态", wait: "等待", repeat: "重复模块", if_bool: "感知条件", call_action: "调用动作", call_module: "调用模块"};
    const icon = key => '<svg aria-hidden="true" class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (iconPaths[key] || "") + "</svg>";
    document.querySelectorAll("[data-icon]").forEach(el => el.outerHTML = icon(el.dataset.icon));
    const esc = value => String(value).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
    const badge = t => '<span class="studio-type t-' + t + '">' + icon(t) + '</span>';
    const copy = x => JSON.parse(JSON.stringify(x));
    const uid = prefix => prefix + "_" + (globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
    const actionLibrary = window.RobanPresets;
    const agentModules = window.RobanExamples.library(window.RobanCourseGroups);
    const defaultPreset = actionLibrary.presets.find(action => action.id === "center_head");
    const blank = name => ({version: 1, name, nodes: [{id: "s1", type: "start", x: 50, y: 115, params: {}}], edges: [], actions: [], modules: []});
    function example() {
        const p = blank("摇头动作组示例");
        const template = window.RobanCourseGroups.sections[0].entries.find(g => g.courseId === "pose_shake_head");
        const moduleId = window.RobanCourseGroups.include(p.modules, template, () => "shake_head_demo");
        p.nodes.push({id: "g1", type: "call_module", x: 246, y: 115, params: {module_id: moduleId}});
        p.edges.push({from: "s1", to: "g1"});
        return p;
    }
    const storageKey = "robanstudio.project.v1";
    function normalize(p) {
        core.validateProject(p);
        return {...p, name: p.name?.trim() || "未命名工程", actions: p.actions || [], modules: p.modules || []};
    }
    let project = example(), loadIssue = "";
    try { const data = localStorage.getItem(storageKey); if (data) project = normalize(JSON.parse(data)); }
    catch { loadIssue = "上次的本地工程未能读取，已打开示例。"; }
    let selected = project.nodes.find(n => n.type === "move_joint" || n.type === "call_module")?.id || project.nodes[0].id;
    let shelfTab = "groups", outputTab = "code", result = null, toastTimer, scrollCode = true, draggedAction = null;
    let codeEditor = null, projectIdentity = Symbol();
    const shelfQueries = {groups: "", actions: "", modules: ""};
    const past = [], future = [];
    const workspace = document.querySelector(".workspace");

    // Tab lists share arrow-key navigation and keep a single tab stop per list.
    for (const list of document.querySelectorAll('[role="tablist"]')) {
        list.addEventListener("keydown", event => {
            const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
            const index = tabs.indexOf(event.target);
            if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
            const targets = {ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1};
            if (!Object.hasOwn(targets, event.key)) return;
            event.preventDefault();
            const target = tabs[targets[event.key]];
            target.click();
            target.focus();
        });
    }
    function markTab(tab, active) {
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
    }
    const projectMenu = $("project-menu");
    document.addEventListener("click", event => {
        if (projectMenu.open && (!projectMenu.contains(event.target) || event.target.closest(".project-menu-list button"))) projectMenu.open = false;
    });
    projectMenu.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !projectMenu.open) return;
        event.preventDefault();
        projectMenu.open = false;
        projectMenu.querySelector("summary").focus();
    });
    const graph = window.RobanGraph.mount($("canvas"), {
        onSelect: selectBlock,
        onMove(id, x, y) { change(p => Object.assign(p.nodes.find(n => n.id === id), {x, y}), {fields: false}); },
        onConnect(from, to) {
            if (project.edges.some(e => e.from === from && e.to === to)) return;
            change(p => { p.edges = p.edges.filter(e => e.from !== from && e.to !== to); p.edges.push({from, to}); });
        },
        onDisconnect(from, to) { change(p => { p.edges = p.edges.filter(e => !(e.from === from && e.to === to)); }); },
        onAdd(type, x, y) { const source = draggedAction; draggedAction = null; add(type, x, y, source); },
        onEdit(id) {
            const n = node(id);
            if (!n) return;
            selectBlock(id);
            if (n.type === "call_action") openAction(n.params.action_id);
            else if (n.type === "call_module") openModule(n.params.module_id);
            else ($("fields").querySelector("select,input") || $("inspector-heading")).focus();
        },
        onZoom(percent) { $("zoom-level").textContent = Math.round(percent) + "%"; }
    });
    function selectBlock(id) {
        if (!node(id)) return;
        showCodePanel(false);
        if (selected === id) return;
        selected = id;
        graph.render(project, selected);
        inspector();
        highlightGroup();
        updateSequenceSelection();
    }
    function node(id = selected) { return project.nodes.find(n => n.id === id); }
    function toast(message, error = false) { clearTimeout(toastTimer); const el = $("toast"); el.hidden = false; el.classList.toggle("error", error); el.textContent = message; toastTimer = setTimeout(() => { el.hidden = true; }, 3400); }
    function persist() {
        try { localStorage.setItem(storageKey, JSON.stringify(project)); $("save-status").textContent = "已保存在此浏览器"; $("save-dot").classList.remove("error"); }
        catch { $("save-status").textContent = "浏览器未能保存 · 请下载工程文件"; $("save-dot").classList.add("error"); }
    }
    function saveHistory() { past.push({project, selected, projectIdentity}); if (past.length > 50) past.shift(); future.length = 0; }
    function change(edit, options = {}) {
        const next = copy(project);
        try { edit(next); core.validateProject(next); } catch (e) {
            if (options.raise) throw e;
            toast(e.message, true); inspector(); return false;
        }
        if (JSON.stringify(next) === JSON.stringify(project)) return true;
        saveHistory(); project = next;
        if (options.select) selected = options.select;
        if (!node()) selected = project.nodes.find(n => n.type === "start").id;
        persist(); render(options.fields !== false);
        if (options.fit) graph.fit();
        return true;
    }
    function restore(from, to) {
        if (!from.length) return;
        if (from[from.length - 1].projectIdentity !== projectIdentity && !canDiscardCode()) return;
        to.push({project, selected, projectIdentity});
        const previous = from.pop();
        if (previous.projectIdentity !== projectIdentity) closeCodeEditor();
        ({project, selected, projectIdentity} = previous);
        scrollCode = true; persist(); render(); graph.fit();
    }
    function replaceProject(next) {
        next = normalize(next);
        if (!canDiscardCode()) return false;
        saveHistory(); closeCodeEditor(); projectIdentity = Symbol(); project = next; selected = next.nodes.find(n => n.type === "move_joint")?.id || next.nodes.find(n => n.type === "start").id;
        scrollCode = true; persist(); render(); graph.fit();
        return true;
    }
    function defaultParams(type, actionId) {
        if (type === "move_joint") return {joint_id: 22, target_deg: 10, duration_ms: 1000};
        if (type === "repeat") return {count: 2, module_id: null};
        if (type === "if_bool") return {topic: "/sensor_ready", timeout_ms: 1000, module_id: null, else_module_id: null};
        if (type === "wait") return {duration_ms: 500};
        if (type === "pose") return {targets: [{joint_id: 21, target_deg: 0}, {joint_id: 22, target_deg: 10}], duration_ms: 1000};
        if (type === "call_action") return {action_id: actionId};
    }
    function actionForCall(actions, choice) {
        if (choice?.actionId) return choice.actionId;
        if (!choice && actions.length) return actions[0].id;
        const preset = choice?.action || defaultPreset;
        return actionLibrary.include(actions, preset, () => uid("action"));
    }
    function add(type, x, y, source) {
        if (type === "start" || !Object.hasOwn(TYPES, type)) return;
        const id = uid("block"), loose = Number.isFinite(x) && Number.isFinite(y);
        const added = change(p => {
            const actionId = type === "call_action" ? actionForCall(p.actions, source) : undefined;
            let params;
            if (type === "call_module") {
                const moduleId = source?.courseGroup
                    ? window.RobanCourseGroups.include(p.modules, source.courseGroup, () => uid("module"))
                    : source?.moduleId;
                params = {module_id: moduleId};
            } else if (type === "if_bool" && source?.moduleId) {
                params = {condition_id: source.moduleId, module_id: null, else_module_id: null};
            } else params = defaultParams(type, actionId);
            insertBlock(p, id, type, params, loose ? {x, y} : null);
        }, {select: id, fit: !loose});
        if (added) {
            showCodePanel(false);
            if (!loose) document.querySelector(".rg-selected .rg-card-body")?.focus({preventScroll: true});
        }
        if (loose && added) toast("已放置积木，连接端口即可加入程序");
    }
    function insertBlock(p, id, type, params, position, after = selected) {
        const anchor = p.nodes.find(n => n.id === after);
        if (position) { p.nodes.push({id, type, params, ...position}); return; }
        const outgoing = new Map(p.edges.map(e => [e.from, e]));
        const successor = outgoing.get(anchor.id)?.to;
        const byId = new Map(p.nodes.map(n => [n.id, n]));
        const nextOrPrevious = successor || p.edges.find(e => e.to === anchor.id)?.from;
        const neighbor = byId.get(nextOrPrevious);
        let step = 196;
        if (neighbor && neighbor.y === anchor.y) {
            const dx = successor ? neighbor.x - anchor.x : anchor.x - neighbor.x;
            const width = window.RobanGraph.cardWidth;
            // Reuse a row's spacing when there is up to one card width of empty space.
            if (dx > width && dx <= 2 * width) step = dx;
        }
        for (let next = successor; next; next = outgoing.get(next)?.to) byId.get(next).x += step;
        if (successor) {
            outgoing.get(anchor.id).to = id;
            p.edges.push({from: id, to: successor});
        } else p.edges.push({from: anchor.id, to: id});
        p.nodes.push({id, type, params, x: anchor.x + step, y: anchor.y});
    }
    function includeActions(p, ids, catalog) {
        for (const id of new Set(ids)) {
            if (p.actions.some(a => a.id === id)) continue;
            const action = catalog.find(a => a.id === id);
            if (!action) throw new Error("模块引用的动作不存在");
            p.actions.push(copy(action));
        }
    }
    function insertProgram(p, plan, catalog, anchor, first, before) {
        const {steps, modules, actionIds} = window.RobanProgram.instantiate(plan, uid);
        includeActions(p, actionIds, catalog);
        p.modules.push(...modules);
        agentModules.include(p, steps.concat(modules.flatMap(m => m.nodes || [])));
        steps.forEach((step, i) => { step.id = i === 0 ? first : uid("block"); });
        if (before) {
            if (before.length !== result.ordered.length - 1) throw new Error("主程序长度已更改，请基于最新画布重新构建。");
            window.RobanProgram.replaceRange(p, result.ordered, before, steps);
            return;
        }
        for (const {id, type, params} of steps) {
            insertBlock(p, id, type, params, null, anchor);
            anchor = id;
        }
    }
    function removeSelected() {
        const item = node(); if (!item || item.type === "start") return;
        const incoming = project.edges.find(e => e.to === item.id), outgoing = project.edges.find(e => e.from === item.id);
        change(p => { p.nodes = p.nodes.filter(n => n.id !== item.id); p.edges = p.edges.filter(e => e.from !== item.id && e.to !== item.id);
            if (incoming && outgoing) p.edges.push({from: incoming.from, to: outgoing.to});
        }, {select: incoming?.from || outgoing?.to || project.nodes.find(n => n.type === "start").id, fit: true});
    }
    function openAction(id) {
        const action = project.actions.find(a => a.id === id);
        editAction(action);
    }
    function editAction(action, destination, source) {
        window.RobanActions.open({action, imported: !!destination, groupImport: destination === "groups", onSave(saved) {
                if (destination === "groups") {
                    const template = {...window.RobanCourseGroups.fromAction(saved), source};
                    saveImportedGroup(template);
                    return;
                }
                change(p => {
                    const index = p.actions.findIndex(a => a.id === saved.id);
                    if (index < 0) p.actions.push(saved); else p.actions[index] = saved;
                }, {raise: true});
                toast("轨迹已保存");
            }});
    }
    function showCodePanel(visible) {
        workspace.classList.toggle("is-authoring", visible);
        if (!$("model-settings-panel").hidden) settingsView.close(false);
        $("fields").hidden = visible;
        $("myblock-editor").hidden = !visible;
        document.querySelector(".inspector-actions").hidden = !visible;
        $("inspector-heading").textContent = visible ? "AI 构建器" : "积木属性";
        $("new-myblock").setAttribute("aria-expanded", String(visible));
    }
    function canDiscardCode() {
        return !codeEditor?.view.isDirty() || window.confirm("放弃 AI 构建器中未保存的内容？");
    }
    function closeCodeEditor() {
        codeEditor?.view.dispose();
        codeEditor = null;
        showCodePanel(false);
    }
    function focusCodeEditor(ai = false) {
        showCodePanel(true);
        if (ai) codeEditor.view.focusAI();
        else codeEditor.view.focus();
    }
    $("back-to-properties").onclick = () => {
        showCodePanel(false);
        $("new-myblock").focus({preventScroll: true});
    };
    function openModule(moduleId, capture, mode = "steps") {
        const original = project.modules.find(m => m.id === moduleId);
        const ai = mode === "ai";
        const editCode = mode !== "steps" || original?.kind === "python";
        if (editCode && codeEditor) {
            if (JSON.stringify(original) === JSON.stringify(codeEditor.original)) {
                focusCodeEditor(ai); return;
            }
            if (!canDiscardCode()) return;
            closeCodeEditor();
        }
        const catalog = project.actions.slice();
        const presets = new Map(actionLibrary.presets.map(a => [a.id, actionLibrary.include(catalog, a, () => uid("action"))]));
        const presetIds = new Set(presets.values());
        const actionOptions = catalog.map(action => {
            const duplicate = catalog.some(a => a.id !== action.id && a.name === action.name);
            const label = duplicate ? action.name + "（" + (presetIds.has(action.id) ? "预设" : "工程") + " · " + action.id + "）" : action.name;
            return {id: action.id, name: label};
        });
        const initial = original && original.kind !== "python" ? core.validateModule(original, project.actions, project.modules).ordered.slice(1) : capture;
        const callId = uid("block"), id = original?.id || uid("module");
        const canvas = result.ordered;
        const {modules, actions} = project;
        const options = {id, original, steps: initial, capture, actionOptions, uid, localService, presets, canvas,
            modules: editCode ? agentModules.available(modules) : modules,
            onProgram(plan, revise) {
                if (revise && (JSON.stringify(project.modules) !== JSON.stringify(modules) ||
                    JSON.stringify(project.actions) !== JSON.stringify(actions))) {
                    throw new Error("模块或轨迹已经修改，请新建构建任务，读取最新主程序。");
                }
                const first = uid("block");
                change(p => {
                    insertProgram(p, plan, catalog, selected, first, revise ? canvas.slice(1) : null);
                    core.compile(p);
                }, {raise: true, select: first, fit: true});
                toast((revise ? "主程序已更新" : "已插入 " + plan.steps.length + " 个积木") + "，可一次撤销");
            },
            onSave(module) {
                change(p => {
                    const refs = module.kind === "python" ? module.actionIds :
                        module.nodes.filter(n => n.type === "call_action").map(n => n.params.action_id);
                    includeActions(p, refs, catalog);
                    if (original) {
                        const index = p.modules.findIndex(m => m.id === id);
                        if (JSON.stringify(p.modules[index]) !== JSON.stringify(original))
                            throw new Error("原模块已更改或移除。请重新打开模块进行编辑。");
                        p.modules[index] = module;
                    }
                    else {
                        p.modules.push(module);
                        const params = {module_id: id};
                        if (capture) {
                            window.RobanProgram.replaceRange(p, result.ordered, capture, [{id: callId, type: "call_module", params}]);
                        } else if (core.isCondition(module)) {
                            insertBlock(p, callId, "if_bool", {condition_id: id, module_id: null, else_module_id: null});
                        } else insertBlock(p, callId, "call_module", params);
                    }
                }, {raise: true, select: original ? selected : callId, fit: !original});
                toast(original ? "程序模块已更新" : "程序模块已插入");
            }};
        if (editCode) {
            const view = window.RobanAgent.openCode({...options, ai, host: $("myblock-editor"), onClose() {
                    closeCodeEditor();
                    $("inspector-heading").focus({preventScroll: true});
                }});
            codeEditor = {project, original, view};
            focusCodeEditor(ai);
        } else window.RobanModules.open(options);
    }
    $("new-myblock").onclick = () => {
        if (codeEditor && codeEditor.project !== project && !codeEditor.view.isDirty()) closeCodeEditor();
        if (codeEditor) focusCodeEditor();
        else openModule(null, null, "ai");
    };
    $("fresh-myblock").onclick = () => {
        if (!canDiscardCode()) return;
        closeCodeEditor();
        openModule(null, null, "ai");
    };
    function needsFunction(step) {
        return step.type === "source_module" && !step.params.module_id && !window.RobanSources.get(step.params.ref);
    }
    function addShelfSearch(toolbar, controls, list, tab) {
        const name = {groups: "动作组", actions: "轨迹", modules: "模块"}[tab];
        const field = document.createElement("input");
        field.type = "search"; field.className = "course-search"; field.placeholder = "搜索" + name;
        field.setAttribute("aria-label", tab === "groups" ? "按名称或源文件搜索动作组" : "按名称搜索" + name);
        field.value = shelfQueries[tab];
        const search = document.createElement("div");
        search.className = "shelf-search";
        search.innerHTML = icon("search");
        search.append(field);
        if (tab === "groups") controls.prepend(search); else toolbar.prepend(search);

        const status = document.createElement("p");
        status.className = "search-count"; status.setAttribute("role", "status"); toolbar.append(status);
        const clear = document.createElement("button");
        clear.type = "button"; clear.className = "clear-search"; clear.textContent = "清除搜索";
        list.append(clear);
        function filter() {
            shelfQueries[tab] = field.value;
            const query = field.value.trim().toLowerCase();
            let matches = 0;
            for (const section of list.querySelectorAll(".shelf-group")) {
                let visible = 0;
                for (const entry of section.querySelectorAll("[data-search]")) {
                    entry.hidden = !entry.dataset.search.includes(query);
                    if (!entry.hidden) visible++;
                }
                section.hidden = visible === 0;
                matches += visible;
            }
            status.textContent = !query ? "" : matches ? "找到 " + matches + " 项" : "没有匹配的" + name;
            clear.hidden = !query || matches > 0;
        }
        field.oninput = () => { filter(); list.scrollTop = 0; };
        clear.onclick = () => { field.value = ""; filter(); list.scrollTop = 0; field.focus(); };
        filter();
    }
    function highlightGroup() {
        const selectedBlock = node();
        const id = selectedBlock?.type === "call_module" ? selectedBlock.params.module_id : null;
        for (const row of $("shelf").querySelectorAll(".saved-group")) {
            row.classList.toggle("current", row.dataset.moduleId === id);
        }
    }
    function shelf() {
        const el = $("shelf");
        const previousList = el.querySelector(".shelf-results");
        const scroll = el.dataset.tab === shelfTab ? previousList?.scrollTop || 0 : 0;
        el.dataset.tab = shelfTab;
        const list = document.createElement("div"); list.className = "shelf-results";
        const toolbar = document.createElement("div"); toolbar.className = "shelf-tools";
        const controls = document.createElement("div"); controls.className = "shelf-controls";
        toolbar.append(controls);
        el.replaceChildren(list);
        if (shelfTab !== "blocks") el.prepend(toolbar);
        for (const tab of ["groups", "blocks", "actions", "modules"]) {
            markTab($("tab-" + tab), shelfTab === tab);
        }
        el.setAttribute("aria-labelledby", "tab-" + shelfTab);
        function group(label) { const g = document.createElement("div"); g.className = "shelf-group"; g.innerHTML = "<h3>" + esc(label) + "</h3>"; list.append(g); return g; }
        function draggable(btn, type, source) { btn.draggable = true; btn.addEventListener("dragstart", e => { draggedAction = source || null; e.dataTransfer.setData("application/x-roban-block", type); e.dataTransfer.effectAllowed = "copy"; }); btn.addEventListener("dragend", () => { draggedAction = null; }); }
        if (shelfTab === "groups") {
            controls.classList.add("group-filter-bar");
            const load = document.createElement("button");
            load.className = "fullbtn"; load.innerHTML = icon("folder") + "导入";
            load.title = "导入动作组"; load.setAttribute("aria-label", load.title);
            load.onclick = () => chooseActionFile("groups"); controls.append(load);
            const projectGroups = project.modules.filter(m => m.courseId && m.kind !== "python");
            const byCourse = new Map();
            for (const module of projectGroups) {
                if (!byCourse.has(module.courseId)) byCourse.set(module.courseId, []);
                byCourse.get(module.courseId).push(module);
            }
            const courses = window.RobanCourseGroups.sections;
            const builtins = new Set(courses.flatMap(section => section.entries.map(entry => entry.courseId)));
            const sections = [{label: "工程动作组", entries: projectGroups.filter(m => !builtins.has(m.courseId))}];
            for (const {label, entries} of courses) {
                sections.push({label, entries: entries.flatMap(template => byCourse.get(template.courseId) || [template])});
            }
            for (const {label, entries} of sections) {
                if (!entries.length) continue;
                const section = group(label); section.classList.add("action-group");
                for (const entry of entries) {
                    const saved = entry.nodes ? entry : null;
                    const name = entry.name;
                    const sameName = saved && byCourse.get(entry.courseId).some(m => m !== saved && m.name === name);
                    const displayName = sameName ? name + "（" + saved.id + "）" : name;
                    const steps = saved ? saved.nodes.filter(n => n.type !== "start") : entry.steps;
                    const modules = steps.filter(n => n.type === "source_module");
                    const pending = modules.some(needsFunction);
                    const count = steps.length;
                    const detail = pending ? "未选择执行函数" : modules.length ? count + " 步 · " + modules.length + " 个模块" : count + " 步";
                    const source = saved ? {moduleId: saved.id} : {courseGroup: entry};
                    const button = document.createElement("button");
                    button.className = "tool-item";
                    button.setAttribute("aria-label", "插入动作组 " + displayName);
                    button.title = (saved?.source || entry.source || name) + " · " + count + " 步" + (pending ? "。源码已保存，可在「模块实现」中选择执行函数。" : "");
                    button.innerHTML = badge("call_module") + '<span class="library-caption"><span>' + esc(displayName) +
                        '</span><small' + (pending ? ' class="needs-function"' : '') + '>' + detail + '</small></span><span class="grip">' + icon("grip") + '</span>';
                    button.dataset.search = (displayName + " " + (saved?.source || entry.source || "")).toLowerCase();
                    button.onclick = () => add("call_module", undefined, undefined, source);
                    draggable(button, "call_module", source);
                    if (saved) {
                        const row = document.createElement("div"); row.className = "library-row saved-group";
                        row.dataset.moduleId = saved.id;
                        row.dataset.search = button.dataset.search; delete button.dataset.search;
                        button.className = "library-main";
                        button.querySelector(".grip").remove();
                        row.append(button, ...moduleControls(saved, displayName)); section.append(row);
                    } else section.append(button);
                }
            }
        } else if (shelfTab === "blocks") {
            for (const [label, types] of [["运动", ["move_joint", "pose"]], ["流程控制", ["wait", "repeat"]], ["感知", ["if_bool"]]]) {
                const g = group(label);
                for (const type of types) { const b = document.createElement("button"); b.className = "tool-item"; b.innerHTML = badge(type) + TYPES[type] + '<span class="grip">' + icon("grip") + '</span>';
                    b.setAttribute("aria-label", "插入" + TYPES[type]); b.title = "在选中积木之后插入，或拖到画布"; b.onclick = () => add(type); draggable(b, type); g.append(b); }
            }

        } else if (shelfTab === "actions") {
            for (const {label, entries} of actionLibrary.groups(project.actions, {showCourse: false})) {
                const section = group(label); section.classList.add("action-group");
                for (const choice of entries) {
                    const {action, actionId} = choice, axes = Object.keys(action.tracks).length;
                    const row = document.createElement("div"); row.className = "library-row";
                    row.dataset.search = action.name.toLowerCase();
                    const insert = document.createElement("button"); insert.className = "library-main";
                    insert.innerHTML = badge("call_action") + '<span class="library-caption"><span>' + esc(action.name) + '</span><small>' + axes + ' 轴</small></span>';
                    const builtin = actionLibrary.presets.includes(action);
                    insert.title = (builtin ? "插入预设轨迹 " : "插入轨迹 ") + action.name + " · " + axes + " 个关节" + (action.source ? " · " + action.source : "");
                    insert.setAttribute("aria-label", (builtin ? "插入预设轨迹 " : "插入轨迹 ") + action.name + "（" + axes + " 个关节）");
                    insert.onclick = () => add("call_action", undefined, undefined, choice);
                    draggable(insert, "call_action", choice);
                    const edit = document.createElement("button"); edit.className = "iconbtn"; edit.innerHTML = icon("edit"); edit.title = "编辑轨迹 " + action.name; edit.setAttribute("aria-label", edit.title);
                    edit.onclick = () => {
                        if (actionId) openAction(actionId);
                        else editAction({id: uid("action"), name: action.name, tracks: action.tracks});
                    };
                    const save = document.createElement("button"); save.className = "iconbtn"; save.innerHTML = icon("download"); save.title = "导出轨迹文件 " + action.name; save.setAttribute("aria-label", save.title);
                    save.onclick = () => download(JSON.stringify(action.tracks, null, 2) + "\n", filename(action.name) + ".act.json", "application/json");
                    row.append(insert, edit, save); section.append(row);
                }
            }
            const b = document.createElement("button"); b.className = "fullbtn"; b.innerHTML = icon("plus") + "新建轨迹"; b.onclick = () => openAction(null);
            const load = document.createElement("button"); load.className = "fullbtn"; load.innerHTML = icon("folder") + "导入轨迹"; load.onclick = () => chooseActionFile("actions");
            controls.classList.add("shelf-commands"); controls.append(b, load);
        } else {
            const hasSteps = result.ordered.some(n => ["wait", "move_joint", "pose", "call_action"].includes(n.type));
            controls.classList.add("module-commands");
            const create = document.createElement("button"); create.className = "fullbtn"; create.innerHTML = icon("plus") + "新建积木组合";
            create.onclick = () => openModule(); controls.append(create);
            const capture = document.createElement("button"); capture.className = "fullbtn"; capture.innerHTML = icon("blocks") + "封装画布片段";
            capture.disabled = !hasSteps;
            capture.title = hasSteps ? "选择连续步骤，替换为一个可复用模块" : "主程序中需要至少一个可封装的运动、等待或轨迹积木";
            capture.onclick = () => window.RobanModules.chooseRange({ordered: result.ordered, selected, actions: project.actions, onChoose: nodes => openModule(null, nodes)});
            controls.append(capture);
            // Course groups are managed at their original entries in the action-group library.
            const modules = project.modules.filter(module => !module.courseId || module.kind === "python");
            if (!modules.length) {
                const empty = document.createElement("p"); empty.className = "field-note";
                empty.textContent = "此工程还没有自定义模块。可新建积木组合，或使用顶部的 AI 构建器编写 Python 函数。";
                list.append(empty);
            }
            for (const [title, entries] of [["MyBlock", modules.filter(m => m.kind === "python")], ["积木组合", modules.filter(m => m.kind !== "python")]]) {
                if (!entries.length) continue;
                const section = group(title);
                for (const module of entries) {
                    const row = document.createElement("div"); row.className = "library-row";
                    row.dataset.search = module.name.toLowerCase();
                    const main = document.createElement("button"); main.className = "library-main"; main.title = "插入 " + module.name;
                    main.setAttribute("aria-label", main.title);
                    main.innerHTML = badge(module.kind === "python" ? "code" : "call_module") + '<span class="library-caption">' + esc(module.name) + "</span>";
                    const source = {moduleId: module.id};
                    const type = core.isCondition(module) ? "if_bool" : "call_module";
                    main.onclick = () => add(type, undefined, undefined, source); draggable(main, type, source);
                    row.append(main, ...moduleControls(module)); section.append(row);
                }
            }
        }
        if (shelfTab !== "blocks" && list.querySelector("[data-search]")) addShelfSearch(toolbar, controls, list, shelfTab);
        if (shelfTab === "groups") highlightGroup();
        list.scrollTop = scroll;
    }
    function moduleControls(module, label = module.name) {
        const edit = document.createElement("button"); edit.className = "iconbtn"; edit.title = "编辑 " + label;
        edit.setAttribute("aria-label", edit.title); edit.innerHTML = icon("edit"); edit.onclick = () => openModule(module.id);
        const remove = document.createElement("button"); remove.className = "iconbtn"; remove.title = "从工程移除 " + label;
        remove.setAttribute("aria-label", remove.title); remove.innerHTML = icon("trash");
        remove.onclick = () => {
            const callers = project.nodes.filter(n => core.moduleReferences(n).includes(module.id));
            if (callers.length) {
                toast("画布上有 " + callers.length + " 个积木正在使用「" + module.name + "」。请先移除调用或更换目标。", true);
                return;
            }
            const owner = project.modules.find(group => group.nodes?.some(n => core.moduleReferences(n).includes(module.id)));
            if (owner) { toast("「" + owner.name + "」仍在调用此模块", true); return; }
            if (!change(p => { p.modules = p.modules.filter(item => item.id !== module.id); })) return;
            toast("已从工程移除，可用撤销恢复");
        };
        return [edit, remove];
    }
    function blockKind(n) {
        const module = n.type === "call_module" && project.modules.find(m => m.id === n.params.module_id);
        return module ? (module.kind === "python" ? "MyBlock" : module.courseId ? "动作组" : "积木组合")
            : n.type === "call_action" ? "关节轨迹" : TYPES[n.type];
    }
    function showSelection(n) {
        const index = result.ordered.findIndex(step => step.id === n.id);
        const position = index < 0 ? "未接入主程序" : "主程序 · 第 " + (index + 1) + " 步";
        return '<div class="selected-type">' + badge(n.type) + '<div><h3>' + esc(blockKind(n)) + '</h3><small>' + position + '</small></div></div>';
    }
    function field(label, child) { return '<label class="field"><span>' + label + '</span>' + child + '</label>'; }
    function asNumber(id, label, current, min, unit, step, max) {
        const attrMax = max === undefined ? "" : ' max="' + max + '"';
        return field(label, '<span class="unit-input"><input id="' + id + '" type="number" value="' + current + '" min="' + min + '" step="' + step + '"' + attrMax + ' required><span>' + unit + '</span></span>');
    }
    function jointOptions(id, excluded = []) {
        return Array.from({length: 22}, (_, i) => i + 1).filter(j => j === id || !excluded.includes(j)).map(j =>
            '<option value="' + j + '"' + (j === id ? " selected" : "") + '>' + String(j).padStart(2, "0") + ' · ' + esc(core.jointName(j)) + '</option>').join("");
    }
    function groupOverview(module, steps) {
        const poses = steps.every(step => step.type === "sdk_pose");
        const keys = steps.every(step => step.type === "track_keyframe");
        let html = '<div class="group-overview"><div class="group-heading">组内步骤<span>' + steps.length + ' 步</span></div>';
        if (steps.length && (poses || keys)) {
            const headings = poses ? ["姿态", "到达 (ms)", "停留 (ms)"] : ["关键帧", "时刻 (ms)", "关节数"];
            const rows = steps.map(({params}, index) => {
                const values = poses ? [params.duration_ms, params.hold_ms] : [params.time_ms, Object.keys(params.points).length];
                return '<tr><th scope="row">' + String(index + 1).padStart(2, "0") + '</th>' +
                    values.map(value => '<td>' + esc(value) + '</td>').join("") + '</tr>';
            });
            html += '<div class="step-list"><table aria-label="组内步骤"><thead><tr>' +
                headings.map(title => '<th scope="col">' + title + '</th>').join("") +
                '</tr></thead><tbody>' + rows.join("") + '</tbody></table></div>';
        }
        if (module.source) {
            const file = module.source.split(/[\\/]/).pop();
            html += '<details class="course-source"><summary>源文件<span>' + esc(file) + '</span>' + icon("chevron") +
                '</summary><div class="origin">' + esc(module.source) + '</div></details>';
        }
        return html + '</div>';
    }
    function inspector() {
        let trackDownload = null;
        const el = $("fields"), n = node(); if (!n) { el.replaceChildren(); return; }
        const p = n.params, set = fn => change(d => fn(d.nodes.find(x => x.id === n.id).params));
        let markup = showSelection(n);
        const duration = (label) => asNumber("field-duration", label, p.duration_ms, n.type === "wait" ? 0 : 10, "ms", n.type === "wait" ? 1 : 10)
            + (n.type === "wait" ? "" : '<p class="field-note">BodyHub 轨迹时间以 10 ms 为一格。</p>');
        if (n.type === "repeat" || n.type === "if_bool") {
            markup += '<div id="flow-controls"></div>';
        } else if (n.type === "move_joint") {
            const [lo, hi] = core.limits[p.joint_id];
            markup += field("目标关节", '<select id="field-joint">' + jointOptions(p.joint_id) + '</select>') + asNumber("field-angle", "目标角度", p.target_deg, lo, "°", "any", hi) +
                '<div class="angle-scale"><input aria-label="拖动调节目标角度" id="angle-slider" type="range" min="' + lo + '" max="' + hi + '" value="' + p.target_deg + '" step="0.1"><small><span>' + lo + '°</span><span>' + hi + '°</span></small></div>' + duration("过渡时长");
        } else if (n.type === "pose") {
            const used = p.targets.map(t => t.joint_id);
            markup += '<div class="field-note">同一时间到达各关节的目标角度</div>';
            p.targets.forEach((t, i) => { const [lo, hi] = core.limits[t.joint_id]; markup += '<div class="compound"><div class="compound-head">目标 ' + (i + 1) + '<button type="button" class="iconbtn rm-target" data-i="' + i + '" title="移除此关节" aria-label="移除目标 ' + (i + 1) + '" ' + (p.targets.length === 1 ? "disabled" : "") + '>' + icon("minus") + '</button></div>' + field("关节", '<select id="target-' + i + '">' + jointOptions(t.joint_id, used) + '</select>') + asNumber("deg-" + i, "角度", t.target_deg, lo, "°", "any", hi) + '</div>'; });
            markup += '<button id="add-target" class="form-button" ' + (used.length === 22 ? "disabled" : "") + '>' + icon("plus") + '添加关节</button>' + duration("同步过渡时长");
        } else if (n.type === "wait") markup += duration("等待时长");
        else if (n.type === "call_action") {
            markup += field("调用轨迹", '<select id="field-action"></select>') +
                '<button id="edit-action" class="form-button">' + icon("edit") + '编辑动作轨迹</button>';
        } else if (n.type === "call_module") {
            const module = project.modules.find(m => m.id === p.module_id);
            const group = module?.courseId && module.kind !== "python" ? core.validateModule(module, project.actions, project.modules) : null;
            markup += '<div id="flow-controls"></div>' +
                (group ? groupOverview(module, group.ordered.slice(1)) : '') +
                (module?.kind === "python" && module.description ? '<p class="field-note">' + esc(module.description) + '</p>' : '') +
                '<button id="edit-module" class="form-button">' + icon("edit") + (module?.kind === "python" ? '编辑 MyBlock 代码' : module?.courseId ? '展开动作组' : '编辑模块步骤') + '</button>';
            if (group) {
                if (module.nodes.some(needsFunction))
                    markup += '<p class="field-note">源码已保存。展开动作组，在「模块实现」中选择执行函数后即可导出和运行。</p>';
                const runs = group.steps;
                if (runs.length === 1 && runs[0].type === "course_tracks") {
                    trackDownload = () => download(JSON.stringify(runs[0].params.tracks, null, 2) + "\n", filename(module.name) + ".act.json", "application/json");
                    markup += '<button class="form-button" id="export-group-track">' + icon("download") + '导出关节轨迹</button>';
                }
            }
        } else markup += '<p class="field-note">程序从这里开始，沿右侧端口的连线依次执行。</p>';
        if (n.type !== "start") markup += '<div class="field-footer"><button class="danger" id="delete-block">' + icon("trash") + '移除积木</button></div>';
        el.innerHTML = markup;
        function bindNum(id, fn) { const input = $(id); if (input) input.onchange = () => { if (!input.checkValidity()) {
                    toast(id === "field-duration" && n.type !== "wait" ? "运动时长须为 10 ms 的正整数倍" : "输入值超出有效范围", true); inspector(); return;
                } fn(input.valueAsNumber); }; }
        if ($("flow-controls")) $("flow-controls").replaceWith(window.RobanControls.flowFields(n, project.modules, set, openModule));
        bindNum("field-duration", v => set(q => { q.duration_ms = v; }));
        bindNum("field-angle", v => set(q => { q.target_deg = v; }));
        if (n.type === "move_joint") {
            $("field-joint").onchange = e => set(q => { q.joint_id = Number(e.target.value); const [lo, hi] = core.limits[q.joint_id]; q.target_deg = Math.max(lo, Math.min(hi, q.target_deg)); });
            $("angle-slider").oninput = e => { $("field-angle").value = e.target.value; };
            $("angle-slider").onchange = e => set(q => { q.target_deg = Number(e.target.value); });
        } else if (n.type === "pose") {
            p.targets.forEach((t, i) => {
                $("target-" + i).onchange = e => set(q => { const joint_id = Number(e.target.value), [lo, hi] = core.limits[joint_id]; q.targets[i] = {joint_id, target_deg: Math.max(lo, Math.min(hi, t.target_deg))}; });
                bindNum("deg-" + i, v => set(q => { q.targets[i].target_deg = v; }));
            });
            el.querySelectorAll(".rm-target").forEach(b => b.onclick = () => set(q => { q.targets.splice(Number(b.dataset.i), 1); }));
            $("add-target").onclick = () => set(q => { const used = q.targets.map(t => t.joint_id); const joint_id = Array.from({length: 22}, (_, i) => i + 1).find(i => !used.includes(i)); q.targets.push({joint_id, target_deg: 0}); });
        } else if (n.type === "call_action") {
            const picker = $("field-action"), choices = [];
            for (const {label, entries} of actionLibrary.groups(project.actions)) {
                const group = document.createElement("optgroup"); group.label = label;
                for (const choice of entries) {
                    const option = new Option(choice.action.name, String(choices.length));
                    option.selected = choice.actionId === p.action_id;
                    group.append(option); choices.push(choice);
                }
                picker.append(group);
            }
            picker.onchange = () => {
                const choice = choices[picker.selectedIndex];
                change(draft => {
                    const actionId = actionForCall(draft.actions, choice);
                    draft.nodes.find(item => item.id === n.id).params.action_id = actionId;
                });
            };
            $("edit-action").onclick = () => openAction(p.action_id);
        }
        if (n.type === "call_module") {
            $("edit-module").onclick = () => openModule(p.module_id);
        }
        if (trackDownload) $("export-group-track").onclick = trackDownload;
        if ($("delete-block")) $("delete-block").onclick = removeSelected;
    }
    function highlight(line) {
        let s = "", pos = 0;
        const re = /(#.*$|'(?:\\.|[^'\\])*'|\b(?:def|import|from|if|is|not|raise|try|finally|for|in|or|return|True|False|None)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\())/g;
        for (const m of line.matchAll(re)) { s += esc(line.slice(pos, m.index)); const tok = m[0]; const cls = tok[0] === "#" ? "comment" : tok[0] === "'" ? "string" : /^\d/.test(tok) ? "number" : line[m.index + tok.length] === "(" ? "func" : "key"; s += '<span class="py-' + cls + '">' + esc(tok) + '</span>'; pos = m.index + tok.length; }
        return s + esc(line.slice(pos));
    }
    let previousCode = "", sequenceProject = null;
    const sequenceRows = new Map();

    function stepDetail(n) {
        const p = n.params;
        switch (n.type) {
            case "call_module": return project.modules.find(m => m.id === p.module_id).name;
            case "call_action": return project.actions.find(a => a.id === p.action_id).name;
            case "move_joint": return core.jointName(p.joint_id) + " · " + p.target_deg + "°";
            case "pose": return p.targets.length + " 个关节";
            case "wait": return p.duration_ms + " ms";
            case "repeat": return p.count + " 次";
            case "if_bool": return p.condition_id || p.samples > 1 ? window.RobanModules.basicStepText(n, project.actions, project.modules) : p.topic;
            default: return "";
        }
    }
    function updateSequenceSelection() {
        const pane = $("sequence-pane");
        pane.querySelector("[aria-current]")?.removeAttribute("aria-current");
        const current = sequenceRows.get(selected);
        if (!current) return;
        current.setAttribute("aria-current", "true");
        if (!pane.clientHeight) return;
        const rowBounds = current.getBoundingClientRect(), bounds = pane.getBoundingClientRect();
        if (rowBounds.top < bounds.top) pane.scrollTop += rowBounds.top - bounds.top;
        else if (rowBounds.bottom > bounds.bottom) pane.scrollTop += rowBounds.bottom - bounds.bottom;
    }
    function renderSequence() {
        const pane = $("sequence-pane");
        if (sequenceProject !== project) {
            const focused = pane.contains(document.activeElement) ? document.activeElement.dataset.nodeId : null;
            sequenceProject = project;
            sequenceRows.clear();
            const fragment = document.createDocumentFragment();
            result.ordered.forEach((n, i) => {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "sequence-row";
                row.dataset.nodeId = n.id;
                const label = blockKind(n), detail = stepDetail(n);
                row.title = "在画布中定位第 " + (i + 1) + " 步";
                row.setAttribute("aria-label", row.title + "，" + label + (detail ? "，" + detail : ""));
                row.innerHTML = '<b>' + String(i + 1).padStart(2, "0") + '</b><span>' + esc(label) + '</span><small>' + esc(detail) + '</small>' + icon("fit");
                row.onclick = () => {
                    selectBlock(n.id);
                    graph.focusNode(n.id);
                };
                fragment.append(row);
                sequenceRows.set(n.id, row);
            });
            pane.replaceChildren(fragment);
            if (focused) (sequenceRows.get(focused) || pane).focus({preventScroll: true});
        }
        updateSequenceSelection();
    }
    const outputPreference = "robanstudio.output.collapsed";
    let outputCollapsed = false;
    try {
        const saved = localStorage.getItem(outputPreference);
        if (saved !== null) outputCollapsed = saved === "true";
    } catch { /* The current view still works when storage is unavailable. */ }
    function updateOutputView() {
        const activeCode = outputTab === "code";
        markTab($("tab-code"), activeCode); markTab($("tab-sequence"), !activeCode);
        $("code-pane").hidden = !activeCode; $("sequence-pane").hidden = activeCode;
        $("copy-code").hidden = outputCollapsed || !activeCode;
        $("output-content").hidden = outputCollapsed;
        const toggle = $("toggle-output");
        toggle.setAttribute("aria-expanded", String(!outputCollapsed));
        toggle.title = outputCollapsed ? "展开程序输出" : "收起程序输出";
        toggle.setAttribute("aria-label", toggle.title);
        const pane = $("code-pane");
        if (scrollCode && activeCode && pane.clientHeight) {
            const main = pane.querySelector("[data-main]");
            if (main) pane.scrollTop += main.getBoundingClientRect().top - pane.getBoundingClientRect().top - 6;
            scrollCode = false;
        }
    }
    function setOutputCollapsed(collapsed) {
        if (outputCollapsed !== collapsed) {
            outputCollapsed = collapsed;
            try { localStorage.setItem(outputPreference, String(collapsed)); } catch { /* Session only. */ }
        }
        updateOutputView();
        if (!collapsed && outputTab === "sequence") updateSequenceSelection();
    }
    function output() {
        result = core.compile(project, {allowUnresolved: true});
        if (result.code !== previousCode) {
            previousCode = result.code;
            const pane = $("code-pane"), lines = result.code.trimEnd().split("\n"), top = pane.scrollTop;
            pane.innerHTML = lines.map((l, i) => '<div class="codeline"' + (l === "def main():" ? ' data-main="1"' : '') + '><span class="lineno">' + (i + 1) + '</span><span class="source">' + (lines.length > 1000 ? esc(l) : highlight(l)) + '</span></div>').join("");
            pane.scrollTop = top;
        }
        updateOutputView();
        renderSequence();
        const unbound = result.unresolved.length ? "未选择执行函数：" + result.unresolved.join("、") : "";
        $("program-status").classList.toggle("needs-function", !!unbound);
        $("program-status").textContent = unbound || (result.detached.length ? result.detached.length + " 个积木未接入主程序" : "主程序已连接");
        for (const control of [$("copy-code"), $("export-python")]) {
            control.disabled = !!unbound;
            control.title = unbound || control.getAttribute("aria-label");
        }

    }
    function render(fields = true) {
        $("project-name").value = project.name; $("block-count").textContent = project.nodes.length + " 个积木";
        $("undo").disabled = !past.length; $("redo").disabled = !future.length;
        graph.render(project, selected); output(); if (fields) { shelf(); inspector(); }
        robotPanel.projectChanged();
    }
    function download(content, filename, type) { const blob = new Blob([content], {type}); const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
    const filename = (name = project.name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 80).replace(/[. ]+$/, "") || "roban_program";
    function saveFile() { download(JSON.stringify(project, null, 2) + "\n", filename() + ".roban.json", "application/json"); toast("已下载工程文件"); }
    function exportPython() {
        let program;
        try { program = core.compile(project); } catch (error) { toast(error.message, true); return; }
        const {code, detached} = program;
        if (detached.length && !window.confirm("有 " + detached.length + " 个积木未接入主程序。仅导出已连接的部分？")) return;
        download(code, filename() + ".py", "text/x-python;charset=utf-8"); toast("已导出 Python 程序"); }
    $("project-name").onchange = e => { const name = e.target.value.trim() || "未命名工程"; change(p => { p.name = name; }); e.target.value = name; };
    $("new-project").onclick = () => { if (replaceProject(blank("未命名工程"))) { $("project-name").focus(); $("project-name").select(); toast("已新建工程，可用撤销返回"); } };
    $("open-project").onclick = () => $("project-file").click();
    function chooseActionFile(destination) {
        const input = $("action-file");
        input.dataset.destination = destination;
        input.accept = destination === "actions" ? ".json,.tact,application/json" : ".py,.json,.tact,application/json";
        input.click();
    }
    function saveImportedGroup(template) {
        change(p => {
            const group = window.RobanCourseGroups.matchImport(template, p.modules, p.actions);
            window.RobanCourseGroups.include(p.modules, group, () => uid("module"));
        }, {raise: true});
        shelfQueries.groups = ""; shelfTab = "groups"; shelf();
        toast("动作组已保存：" + template.name);
    }
    function importTrackData(tracks, name, source, destination) {
        core.validateTrackStructure(tracks);
        editAction({id: uid("action"), name, tracks}, destination, source);
    }
    function importCourseGroup(segments, name, source, originalSource) {
        const steps = [];
        for (const segment of segments) {
            const cues = (segment.music || []).map(([file, delay_ms]) => ({type: "course_music", params: {file, delay_ms}}));
            const motion = segment.steps || window.RobanCourseGroups.fromAction({name, tracks: segment.tracks}).steps;
            // End the first SDK call before the next sequence reads the robot's pose.
            if (!cues.length && ["sdk_pose", "track_keyframe"].includes(motion[0].type) && steps.at(-1)?.type === motion[0].type)
                steps.push({type: "wait", params: {duration_ms: 0}});
            steps.push(...cues, ...motion);
        }
        saveImportedGroup({courseId: uid("import"), name, source, steps, originalSource});
    }
    async function readFile(input, actionOnly) {
        const file = input.files[0], destination = input.dataset.destination || "groups"; input.value = ""; if (!file) return;
        try {
            let data;
            const name = file.name.replace(/(?:\.(?:act|head))?\.json$|\.(?:py|tact)$/i, "").trim() || "导入动作";
            if (/\.py$/i.test(file.name)) {
                if (!actionOnly || destination !== "groups") throw new Error("请从「动作组 → 导入动作组」选择课程 .py 文件");
                if (file.size > 256 * 1024) throw new Error("Python 动作脚本大小上限为 256 KiB");
                const bytes = await file.arrayBuffer();
                const source = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
                const digest = await crypto.subtle.digest("SHA-256", bytes);
                const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
                const known = window.RobanSources.fromDigest(hex);
                if (known) { saveImportedGroup(known); return; }
                if (!source.trim() || source.includes("\0")) throw new Error("请选择 UTF-8 Python 源文件");
                if (!localService) {
                    saveImportedGroup({courseId: "source_" + hex, name, source: file.name, steps: [
                            {type: "source_module", params: {name, source, origin: file.name}}]});
                    return;
                }
                const response = await fetch("/api/import-action", {method: "POST", headers: {"Content-Type": "application/json", "X-RobanStudio": "1"},
                    body: JSON.stringify({source, filename: file.name}), signal: AbortSignal.timeout(10000)});
                if (!response.headers.get("Content-Type")?.includes("application/json")) throw new Error("请通过 RobanStudio 本机服务导入课程脚本");
                const parsed = await response.json();
                if (!response.ok) throw new Error(parsed.error || "课程文件读取失败");
                if (parsed.steps || parsed.segments) {
                    importCourseGroup(parsed.segments || [parsed], name, file.name, parsed.keepOriginal ? source : undefined);
                    return;
                }
                data = parsed.tracks;
            } else {
                data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
                if (/\.tact$/i.test(file.name)) data = window.RobanActions.tactTracks(data);
            }
            if (!actionOnly) {
                if (!data || !Object.hasOwn(data, "version")) throw new Error("请选择 .roban.json 工程文件。动作文件可从资源库导入。");
                if (replaceProject(data)) toast("已打开工程");
                return;
            }
            if (data && Object.hasOwn(data, "tracks") && Object.hasOwn(data, "schema_version"))
                throw new Error("这是录制器时间线工程，请先在录制器中导出 .act.json");
            importTrackData(data, name, file.name, destination);
        } catch (err) { toast("打开失败：" + err.message, true); }
    }
    $("project-file").onchange = e => readFile(e.target, false);
    $("action-file").accept = ".tact,.py,.json,application/json";
    $("action-file").onchange = e => readFile(e.target, true);
    $("save-project").onclick = saveFile; $("export-python").onclick = exportPython;
    $("undo").onclick = () => restore(past, future); $("redo").onclick = () => restore(future, past);
    $("zoom-out").onclick = () => graph.zoomBy(1 / 1.2); $("zoom-in").onclick = () => graph.zoomBy(1.2); $("fit").onclick = () => graph.fit(); $("zoom-level").onclick = () => graph.resetZoom();
    $("tab-groups").onclick = () => { shelfTab = "groups"; shelf(); };
    $("tab-blocks").onclick = () => { shelfTab = "blocks"; shelf(); }; $("tab-actions").onclick = () => { shelfTab = "actions"; shelf(); };
    $("tab-modules").onclick = () => { shelfTab = "modules"; shelf(); };
    for (const tab of ["code", "sequence"]) {
        $("tab-" + tab).onclick = () => {
            outputTab = tab;
            setOutputCollapsed(false);
        };
    }
    $("toggle-output").onclick = () => setOutputCollapsed(!outputCollapsed);
    $("copy-code").onclick = async () => { try { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(result.code);
            else { const el = document.createElement("textarea"); el.value = result.code; document.body.append(el); el.select(); const ok = document.execCommand("copy"); el.remove(); if (!ok) throw Error(); }
            toast("已复制完整 Python 程序"); } catch { toast("浏览器未允许复制，可使用“导出 Python”", true); } };
    document.addEventListener("keydown", e => {
        if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
        if (e.key === "Escape" && !$("model-settings-panel").hidden) {
            e.preventDefault(); settingsView.close(); return;
        }
        if (e.target.closest("#myblock-editor, #model-settings-panel")) return;
        const editing = e.target.closest("input,textarea,select,[contenteditable=true]");
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (editing) e.target.blur(); saveFile(); return; }
        if (editing) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) restore(future, past); else restore(past, future); }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); restore(future, past); }
        else if (e.key === "Delete" && !e.defaultPrevented && !e.target.closest("button")) { e.preventDefault(); removeSelected(); }
    });
    const settingsView = window.RobanModel.mountSettings($("toggle-model-settings"), $("model-settings-panel"), localService, open => {
        workspace.classList.toggle("is-settings", open);
        $("inspector").setAttribute("aria-labelledby", open ? "model-settings-heading" : "inspector-heading");
        const codeVisible = !$("myblock-editor").hidden;
        $("new-myblock").setAttribute("aria-expanded", String(codeVisible && !open));
    });
    const robotPanel = window.RobanRobotPanel.mount({
        getProject: () => project,
        getProgram: () => result,
        setExecuting: id => graph.setExecuting(id)
    });
    render(); if (!loadIssue) persist(); else toast(loadIssue, true);
})();
