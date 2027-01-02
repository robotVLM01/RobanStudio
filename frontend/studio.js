(() => {
    "use strict";
    const core = window.RobanCore;
    const flow = window.RobanFlow;
    const {resourceName, editScope, bindSelect} = window.RobanControls;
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
    iconPaths.fullscreen = '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6"/>';
    iconPaths.restore = '<path d="M3 9h6V3m6 0v6h6M9 21v-6H3m18 0h-6v6"/>';
    iconPaths.prepare_grasp = iconPaths.pose;
    iconPaths.head_yaw = '<path d="M6 8a6 6 0 0 1 12 0v5a6 6 0 0 1-12 0zM2 11h4m12 0h4M4 9l-2 2 2 2m16-4 2 2-2 2"/>';
    iconPaths.head_pitch = '<path d="M6 8a6 6 0 0 1 12 0v5a6 6 0 0 1-12 0zM12 7v8m-3-3 3 3 3-3"/>';
    iconPaths.gripper = '<path d="M8 3v6l-4 5 4 6m8-17v6l4 5-4 6M8 3h8M8 20l2-2m6 2-2-2"/>';
    iconPaths.turn_left = '<path d="M9 5 4 10l5 5M4 10h8a6 6 0 0 1 6 6v2"/>';
    iconPaths.walk_distance = '<path d="M4 12h13m-4-4 4 4-4 4M5 4h14M5 20h14"/>';
    iconPaths.body_lean = '<circle cx="12" cy="3" r="2"/><path d="m11 5-4 5 5 3-1 5M7 10l-4 6m5-8 6 2 3-2"/>';
    iconPaths.knee_bend = '<circle cx="13" cy="3" r="2"/><path d="m12 5-2 6 5 3-6 4m1-7-6 3 3 6m3-11 7 2 3-3"/>';
    iconPaths.repeat = '<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5"/>';
    iconPaths.if_bool = '<path d="m12 2 10 10-10 10L2 12zM12 7v6m0 3h.01"/>';
    const TYPES = {start: "开始", move_joint: "关节转到", pose: "同步姿态", prepare_grasp: "举手 · 取物准备",
        head_yaw: "摆头", head_pitch: "低头", gripper: "开闭夹爪", turn_left: "左转", walk_distance: "可变距离行走",
        body_lean: "身体前倾", knee_bend: "屈膝", wait: "等待", repeat: "循环", if_bool: "如果…否则", call_action: "调用动作", call_module: "调用模块"};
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
    const session = window.RobanProjectSession.open(window);
    function normalize(p) {
        core.validateProject(p);
        return {...p, version: core.projectVersion(p), name: p.name?.trim() || "未命名工程",
            actions: p.actions || [], modules: p.modules || []};
    }
    let project = example(), loadIssue = "";
    try { if (session.initial) project = normalize(JSON.parse(session.initial)); }
    catch { loadIssue = "上次的本地工程未能读取，已打开示例。"; }
    let selected = project.nodes.find(n => ["move_joint", "call_module", "prepare_grasp", ...core.taskMotionTypes, "turn_left", "walk_distance"].includes(n.type))?.id || project.nodes[0].id;
    let innerPath = [], insertTarget = null;
    const selection = () => ({id: selected, path: innerPath});
    let shelfTab = "groups", outputTab = "code", result = null, toastTimer, scrollCode = true, draggedAction = null;
    let projectRevision = 0, pickupLoading = false;
    let codeEditor = null, projectIdentity = {file: session.initial ? "本页恢复的工程" : "内置示例"};
    const shelfQueries = {groups: "", actions: "", modules: ""};
    const past = [], future = [];
    const edits = window.RobanControls.editBuffer(saveStatus, (input, message) => {
        if ($("fields").contains(input)) showCodePanel(false);
        input.focus();
        input.scrollIntoView({block: "center", inline: "nearest"});
        input.reportValidity();
        toast(message + " · Esc 恢复原值", true);
    });
    const {bind: bindInput, commit: commitEdits} = edits;
    const workspace = document.querySelector(".workspace");
    // A delayed library response must not replace edits made after the click.
    for (const event of ["input", "change"]) document.addEventListener(event, () => { projectRevision++; }, true);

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
        blockName,
        onSelect: selectBlock,
        onMove(id, x, y) { change(p => Object.assign(p.nodes.find(n => n.id === id), {x, y}), {fields: false}); },
        onConnect(from, to) {
            if (project.edges.some(e => e.from === from && e.to === to)) return;
            const next = new Map(project.edges.map(edge => [edge.from, edge.to]));
            for (let id = to; id; id = next.get(id)) {
                if (id === from) {
                    toast(blockName(node(from)) + " → " + blockName(node(to)) + " 会形成循环，已保留原连线", true);
                    return;
                }
            }
            change(p => { p.edges = p.edges.filter(e => e.from !== from && e.to !== to); p.edges.push({from, to}); });
        },
        onDisconnect(from, to) { change(p => { p.edges = p.edges.filter(e => !(e.from === from && e.to === to)); }); },
        onAdd(type, x, y, dest) {
            const source = draggedAction;
            draggedAction = null;
            add(type, source, {x, y}, dest);
        },
        onAddTo: chooseDestination,
        onMoveInto: moveInto,
        onLift: lift,
        bindCount(input, location) {
            input.onfocus = () => {
                if (selected !== location.id || !flow.samePath(innerPath, location.path))
                    selectBlock(location.id, location.path);
            };
            bindInput(input, count => {
                change(p => { flow.step(p, location, true).params.count = count; }, {fields: false, raise: true});
                if ($("flow-count")) $("flow-count").defaultValue = $("flow-count").value = count;
            });
        },
        onEdit(id, path = []) {
            setCanvasFullscreen(false);
            if (!selectBlock(id, path)) return;
            const n = flow.step(project, {id, path});
            if (n.type === "call_action") openAction(n.params.action_id);
            else if (n.type === "call_module") openModule(n.params.module_id);
            else ($("fields").querySelector("select,input") || $("inspector-heading")).focus();
        },
        onZoom(percent) { $("zoom-level").textContent = Math.round(percent) + "%"; }
    });
    const canvasArea = $("program-canvas"), fullscreenButton = $("canvas-fullscreen");
    const canvasBackground = new Map();
    function setCanvasFullscreen(enabled) {
        if (enabled === canvasArea.classList.contains("is-fullscreen")) return;
        if (enabled && !commitEdits()) return;
        canvasArea.classList.toggle("is-fullscreen", enabled);
        if (enabled) {
            projectMenu.open = false;
            for (const panel of document.querySelectorAll(".appbar, .toolbox, .inspector, .output, .statusbar")) {
                canvasBackground.set(panel, panel.inert);
                panel.inert = true;
            }
        } else {
            for (const [panel, inert] of canvasBackground) panel.inert = inert;
            canvasBackground.clear();
        }
        const label = enabled ? "退出画布全屏" : "画布全屏";
        fullscreenButton.setAttribute("aria-pressed", String(enabled));
        fullscreenButton.setAttribute("aria-label", label);
        fullscreenButton.title = label + (enabled ? " (Esc)" : "");
        fullscreenButton.innerHTML = icon(enabled ? "restore" : "fullscreen") +
            "<span>" + (enabled ? "退出全屏" : "全屏") + "</span>";
        fullscreenButton.focus({preventScroll: true});
        // The graph's ResizeObserver adapts its existing viewport without rebuilding the project.
    }
    fullscreenButton.onclick = () => setCanvasFullscreen(!canvasArea.classList.contains("is-fullscreen"));
    function selectBlock(id, path = []) {
        if (!node(id) || !commitEdits()) return false;
        showCodePanel(false);
        insertTarget = null;
        renderDestination();
        if (selected === id && flow.samePath(innerPath, path)) return true;
        selected = id;
        innerPath = path;
        graph.render(project, selected, innerPath);
        inspector();
        $("fields").scrollTop = 0;
        highlightGroup();
        updateSequenceSelection();
        revealFlowCode();
        return true;
    }
    function node(id = selected) { return project.nodes.find(n => n.id === id); }
    function toast(message, error = false) { clearTimeout(toastTimer); const el = $("toast"); el.hidden = false; el.classList.toggle("error", error); el.textContent = message; toastTimer = setTimeout(() => { el.hidden = true; }, 3400); }
    function saveStatus() {
        const draft = codeEditor?.view.hasDraft();
        const notes = [];
        if (edits.dirty) notes.push("有未提交的输入");
        if (draft) notes.push("源码未保存到工程");
        if (loadIssue) notes.push(loadIssue);
        else if (!session.recoverable) notes.push("无法暂存，请及时保存");
        else if (session.conflict) notes.push("其他页已更新 · 本页仅保留到关页，请下载");
        else if (!session.sharedSaved) notes.push("仅保留到关页，请下载工程");
        else if (draft) notes.push("草稿仅本页可恢复");
        $("publish-project").hidden = !session.conflict;
        $("save-dot").classList.toggle("error", notes.length > 0);
        $("save-status").textContent = notes.join(" · ") || "已保存在此浏览器";
    }
    function persist(publish = false) {
        projectRevision++;
        loadIssue = "";
        session.save(project, publish);
        saveStatus();
    }
    window.addEventListener("storage", event => { session.sync(event); saveStatus(); });
    window.addEventListener("beforeunload", event => {
        if (!commitEdits(false) || !session.recoverable) {
            event.preventDefault();
            event.returnValue = true;
        }
    });
    window.addEventListener("pagehide", () => commitEdits(false));

    function saveHistory() {
        past.push({project, selected, innerPath, projectIdentity});
        if (past.length > 50) past.shift();
        future.length = 0;
    }
    // Compile the candidate before publishing it. The inspector, preview and
    // delivery actions all see the same validated version.
    function change(edit, {fields = true, raise, select, fit, allowUnresolved = true} = {}) {
        if (fields && !commitEdits()) {
            if (raise) throw new Error("请先修正积木属性中的输入。");
            return false;
        }
        const next = copy(project);
        let compiled;
        try {
            edit(next);
            if (JSON.stringify(next) === JSON.stringify(project)) return true;
            compiled = core.compile(next, {allowUnresolved});
            next.version = core.projectVersion(next);
        } catch (error) {
            if (raise) throw error;
            toast(error.message, true);
            return false;
        }
        saveHistory();
        project = next;
        if (select) {
            const nextSelection = typeof select === "function" ? select() : {id: select};
            selected = nextSelection.id;
            innerPath = nextSelection.path || [];
        }
        if (!node()) {
            selected = project.nodes.find(n => n.type === "start").id;
            innerPath = [];
        }
        if (fields) insertTarget = null;
        persist();
        render(compiled, fields);
        if (fit) graph.fit(selected);
        return true;
    }
    function switchProject(snapshot) {
        if (snapshot.projectIdentity !== projectIdentity) {
            closeCodeEditor();
            graph.clearFolds();
        }
        ({project, selected, innerPath = [], projectIdentity} = snapshot);
        insertTarget = null;
        scrollCode = true;
        persist();
        render();
        graph.fit(core.branchKeys(node().type).length ? selected : null);
    }
    function restore(from, to) {
        if (!commitEdits() || !from.length) return;
        const target = from.at(-1);
        if (target.projectIdentity !== projectIdentity) {
            const action = from === past ? "撤销" : "重做";
            const label = (p, identity) => "「" + p.name + "」 (" + identity.file + ")";
            if (!window.confirm(action + "将切换工程\n从 " + label(project, projectIdentity) +
                "\n到 " + label(target.project, target.projectIdentity) + "\n继续切换？") || !canDiscardCode()) return;
        }
        to.push({project, selected, innerPath, projectIdentity});
        switchProject(from.pop());
    }
    function replaceProject(next, file = "新建工程", {strict = false} = {}) {
        next = normalize(next);
        core.compile(next, {allowUnresolved: !strict});
        if (!commitEdits() || !canDiscardCode()) return false;
        saveHistory();
        const first = next.nodes.find(n => core.branchKeys(n.type).length) ??
            next.nodes.find(n => ["move_joint", "prepare_grasp", ...core.taskMotionTypes, "turn_left", "walk_distance"].includes(n.type)) ?? next.nodes.find(n => n.type === "start");
        switchProject({project: next, selected: first.id, projectIdentity: {file}});
        return true;
    }
    async function openPickupProject() {
        if (pickupLoading) return;
        if (!localService) {
            toast("请先启动 RobanStudio 本机服务，再从终端显示的 http://127.0.0.1 或 http://localhost 地址打开「取物」。", true);
            return;
        }
        if (!commitEdits()) return;
        const revision = projectRevision, editor = codeEditor, dirty = editor?.view.isDirty();
        pickupLoading = true;
        shelf();
        try {
            const response = await fetch("/api/builtin-projects/pickup", {cache: "no-store", signal: AbortSignal.timeout(10000)});
            if (!response.headers.get("Content-Type")?.includes("application/json"))
                throw new Error("服务未提供取物工程，请重启当前版本的 RobanStudio 本机服务");
            const next = await response.json();
            if (!response.ok) throw new Error(next.error || "内置取物工程读取失败");
            if (projectRevision !== revision || codeEditor !== editor || codeEditor?.view.isDirty() !== dirty)
                throw new Error("加载期间有新的编辑，已保留当前工程。请再次选择「取物」");
            if (replaceProject(next, "内置工程 · 取物/完整取物示范.roban.json", {strict: true}))
                toast("已打开完整取物示范，可编辑积木或下载工程；可用撤销返回");
        } catch (error) {
            const message = ["AbortError", "TimeoutError"].includes(error.name) ? "读取超时，请重试" : error.message;
            toast("打开取物失败：" + message, true);
        } finally {
            pickupLoading = false;
            shelf();
        }
    }
    function inArmBody(p, location, enter = false) {
        if (!location) return false;
        let owner = flow.step(p, {id: location.id});
        const path = location.path || [];
        for (let i = 0; i < path.length; i += 2) {
            if (["body_lean", "knee_bend"].includes(owner.type)) return true;
            owner = core.branchSteps(owner, path[i])[path[i + 1]];
        }
        return enter && ["body_lean", "knee_bend"].includes(owner.type);
    }
    function defaultParams(type, actionId, armOnly = false) {
        if (type === "move_joint") return {joint_id: armOnly ? 13 : 22, target_deg: armOnly ? 0 : 10, duration_ms: 1000};
        if (type === "wait") return {duration_ms: 500};
        if (type === "pose") return {targets: armOnly
            ? [{joint_id: 13, target_deg: 0}, {joint_id: 14, target_deg: 0}]
            : [{joint_id: 21, target_deg: 0}, {joint_id: 22, target_deg: 10}], duration_ms: 1000};
        if (type === "prepare_grasp") return {...core.graspPreparation};
        if (core.taskMotionTypes.includes(type)) return core.taskMotionDefaults(type);
        if (type === "turn_left") return {...core.turnLeftDefaults};
        if (type === "walk_distance") return {...core.walkDistanceDefaults};
        if (type === "call_action") return {action_id: actionId};
    }
    function actionChoiceName({action, actionId}) {
        const saved = project.actions.find(a => a.id === actionId);
        if (saved) return resourceName(project.actions, saved);
        return project.actions.some(a => a.name === action.name) ? action.name + "（预设）" : action.name;
    }
    function actionForCall(actions, choice) {
        if (choice?.actionId) return choice.actionId;
        if (!choice && actions.length) return actions[0].id;
        const preset = choice?.action || defaultPreset;
        return actionLibrary.include(actions, preset, () => uid("action"));
    }
    function add(type, source, position, dest = insertTarget) {
        if (type === "start" || !Object.hasOwn(TYPES, type)) return;
        const id = uid("block"), loose = !dest && !!position;
        let target = {id, path: []};
        const added = change(p => {
            const actionId = type === "call_action" ? actionForCall(p.actions, source) : undefined;
            let params;
            if (type === "call_module") {
                const moduleId = source?.courseGroup
                    ? window.RobanCourseGroups.include(p.modules, source.courseGroup, () => uid("module"))
                    : source?.moduleId;
                params = {module_id: moduleId};
            } else if (type === "if_bool" && source?.moduleId) {
                params = {condition_id: source.moduleId, body: [], otherwise: []};
            } else if (source?.firstTurn) {
                params = window.RobanExamples.firstTurn(p, () => uid("module"));
            } else if (core.branchKeys(type).length) {
                params = flow.defaults(type, dest && flow.enclosingCount(p, dest));
            } else params = defaultParams(type, actionId, dest && inArmBody(p, dest, true));
            if (dest) target = flow.insert(p, dest, {type, params});
            else insertBlock(p, id, type, params, position);
            if (source?.firstTurn) target.path.push("body", 0);
        }, {select: () => target, fit: !loose});
        if (added) {
            showCodePanel(false);
            $("fields").scrollTop = 0;
            const active = innerPath.length ? ".rg-inner-selected:is(button), .rg-inner-selected .rg-flow-nested" : ".rg-selected .rg-card-body";
            if (!loose) document.querySelector(active)?.focus({preventScroll: true});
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
    function insertProgram(p, plan, catalog, anchor, selectedId, before) {
        const {steps, modules, actionIds} = window.RobanProgram.instantiate(plan, uid);
        includeActions(p, actionIds, catalog);
        p.modules.push(...modules);
        agentModules.include(p, steps.concat(modules.flatMap(m => m.nodes || [])));
        const focus = before ? window.RobanProgram.firstChange(before, steps) : 0;
        steps.forEach((step, i) => { step.id = i === focus ? selectedId : uid("block"); });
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
    function chooseDestination(dest) {
        if (!selectBlock(dest.id, dest.path)) return;
        insertTarget = dest;
        renderDestination();
        $("shelf").querySelector("button[draggable=true]:not([hidden])")?.focus({preventScroll: true});
    }
    function renderDestination() {
        $("flow-destination")?.remove();
        for (const region of $("canvas").querySelectorAll(".rg-branch")) {
            const target = region._destination;
            region.classList.toggle("rg-target", !!insertTarget && target.id === insertTarget.id &&
                target.key === insertTarget.key && flow.samePath(target.path, insertTarget.path));
        }
        if (!insertTarget) return;
        const owner = flow.step(project, insertTarget);
        const {element, button} = window.RobanControls;
        const label = core.branchName(owner.type, insertTarget.key);
        const bar = element("div", "flow-destination");
        bar.id = "flow-destination";
        bar.append(element("span", "", "选一块添加到「" + label + "」" +
            (inArmBody(project, insertTarget, true) ? "，内部手臂和夹爪动作仅限 13～20 号" : "")),
            button("取消", () => selectBlock(selected, innerPath)));
        $("shelf").prepend(bar);
    }
    function moveInto(from, dest) {
        let target;
        return change(p => { target = flow.move(p, from, dest); }, {select: () => target, fit: true});
    }
    function lift(from, point) {
        const id = uid("block");
        const added = change(p => {
            const {type, params} = flow.remove(p, from);
            insertBlock(p, id, type, params, point, from.id);
        }, {select: id, fit: !point});
        if (added && point) toast("已移出，连接端口即可加入主程序");
    }
    function removeSelected() {
        const item = node();
        if (!item || item.type === "start") return;
        const incoming = project.edges.find(e => e.to === item.id), outgoing = project.edges.find(e => e.from === item.id);
        const target = innerPath.length ? flow.parent(selection()) :
            {id: incoming?.from || outgoing?.to || project.nodes.find(n => n.type === "start").id};
        change(p => { flow.remove(p, selection()); }, {select: () => target, fit: true});
    }
    function saveDefinition(p, collection, value, scope) {
        const items = p[collection];
        if (scope?.local) {
            const id = uid(collection === "actions" ? "action" : "module");
            items.push({...value, id});
            flow.step(p, scope.location, true).params[scope.key] = id;
            return id;
        }
        const index = items.findIndex(item => item.id === value.id);
        if (index < 0) items.push(value);
        else items[index] = value;
        return value.id;
    }
    function openAction(id) {
        const action = project.actions.find(a => a.id === id);
        editAction(action);
    }
    function editAction(action, destination, source) {
        if (!commitEdits()) return;
        const scope = editScope(project, result.ordered, selection(), action);
        window.RobanActions.open({action, scope, imported: !!destination, groupImport: destination === "groups", onSave(saved) {
                if (destination === "groups") {
                    const template = {...window.RobanCourseGroups.fromAction(saved), source};
                    saveImportedGroup(template);
                    return;
                }
                let savedId;
                change(p => { savedId = saveDefinition(p, "actions", saved, scope); }, {raise: true});
                if (shelfTab === "actions") {
                    if (!saved.name.toLowerCase().includes(shelfQueries.actions.trim().toLowerCase())) {
                        shelfQueries.actions = "";
                        shelf();
                    }
                    const row = Array.from($("shelf").querySelectorAll("[data-action-id]")).find(r => r.dataset.actionId === savedId);
                    row?.scrollIntoView({block: "nearest"});
                }
                    toast(scope?.local ? "已为当前步骤另存轨迹副本" : "轨迹已保存");
            }});
    }
    // Saved trajectories can be removed only after main-program steps, modules
    // and Python actionIds stop depending on them; `change` keeps this undoable.
    function removeAction(actionId, builtin) {
        const action = project.actions.find(item => item.id === actionId);
        if (!action) return;
        const {calls, moduleCalls, pythonModules} = core.actionReferences(project, actionId);
        const notes = [];
        if (calls.length) notes.push("画布上 " + calls.length + " 个积木正在调用");
        if (moduleCalls.length) notes.push("「" + [...new Set(moduleCalls.map(item => item.module.name))].join("」「") +
            "」内有 " + moduleCalls.length + " 处调用");
        if (pythonModules.length) notes.push("Python 模块「" + pythonModules.map(m => m.name).join("」「") + "」声明了该轨迹");
        if (notes.length) {
            toast("轨迹「" + action.name + "」仍在使用：" + notes.join("，") + "。请先移除调用或更换目标。", true);
            return;
        }
        if (!change(p => { p.actions = p.actions.filter(item => item.id !== actionId); })) return;
        toast(builtin ? "已从工程移除轨迹副本「" + action.name + "」，预设仍可使用，可用撤销恢复"
            : "已删除轨迹「" + action.name + "」，可用撤销恢复");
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
        session.saveDraft(null);
        saveStatus();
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
    function actionCatalog() {
        const catalog = project.actions.slice();
        const presets = new Map(actionLibrary.presets.map(a => [a.id, actionLibrary.include(catalog, a, () => uid("action"))]));
        const actionOptions = catalog.map(action => ({id: action.id, name: resourceName(catalog, action)}));
        return {catalog, presets, actionOptions};
    }
    function programSnapshot(library = actionCatalog()) {
        const {modules, actions} = project;
        const canvas = result.ordered;
        return {
            ...library, canvas, current: window.RobanProgram.fromCanvas(canvas),
            modules: agentModules.available(modules),
            matches() {
                return window.RobanProgram.sameChain(canvas, result.ordered) &&
                    JSON.stringify(modules) === JSON.stringify(project.modules) &&
                    JSON.stringify(actions) === JSON.stringify(project.actions);
            }
        };
    }
    function openModule(moduleId, capture, mode = "steps", draft = null) {
        if (!commitEdits()) return;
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
        const library = actionCatalog();
        const initial = original && original.kind !== "python" ? core.validateModule(original, project.actions, project.modules).ordered.slice(1) : capture;
        const callId = uid("block"), id = original?.id || uid("module");
        const scope = editScope(project, result.ordered, selection(), original);
        const options = {id, original, scope, steps: initial, capture, actionOptions: library.actionOptions, actions: library.catalog, uid, localService,
            modules: project.modules, draft, programSnapshot,
            onDraftChange(value) { projectRevision++; session.saveDraft(value); saveStatus(); },
            onProgram(plan, revise, base) {
                const focus = uid("block");
                change(p => {
                    if (revise && !base.matches()) throw new Error("草稿已过期，请用当前画布重建。");
                    insertProgram(p, plan, base.catalog, selected, focus, revise ? base.canvas.slice(1) : null);
                }, {raise: true, select: focus, fit: true, allowUnresolved: false});
                toast((revise ? "主程序已更新" : "已插入 " + plan.steps.length + " 个积木") + "，可一次撤销");
            },
            onSave(module) {
                change(p => {
                    const refs = module.kind === "python" ? module.actionIds :
                        Array.from(core.walkSteps(module.nodes)).filter(n => n.type === "call_action").map(n => n.params.action_id);
                    includeActions(p, refs, library.catalog);
                    if (original) {
                        const index = p.modules.findIndex(m => m.id === id);
                        if (JSON.stringify(p.modules[index]) !== JSON.stringify(original))
                            throw new Error("原模块已更改或移除。请重新打开模块进行编辑。");
                        saveDefinition(p, "modules", module, scope);
                    }
                    else {
                        p.modules.push(module);
                        const params = {module_id: id};
                        if (capture) {
                            window.RobanProgram.replaceRange(p, result.ordered, capture, [{id: callId, type: "call_module", params}]);
                        } else if (core.isCondition(module)) {
                            insertBlock(p, callId, "if_bool", {condition_id: id, body: [], otherwise: []});
                        } else insertBlock(p, callId, "call_module", params);
                    }
                }, {raise: true, select: original ? null : callId, fit: !original});
                toast(scope?.local ? "已为当前步骤另存副本" : original ? "程序模块已更新" : "程序模块已插入");
            }};
        if (editCode) {
            const view = window.RobanAgent.openCode({...options, ai, initialProgram: programSnapshot(library), host: $("myblock-editor"), onClose() {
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
    function shelfMatches(tab, query) {
        let names;
        if (tab === "groups") {
            names = window.RobanCourseGroups.catalogue(project.modules)
                .flatMap(group => group.entries.map(m => m.name + " " + (m.source || "")));
        } else if (tab === "actions") {
            names = actionLibrary.groups(project.actions, {showCourse: false})
                .flatMap(group => group.entries.map(actionChoiceName));
        } else {
            names = ["取物 打开完整取物示范", ...project.modules.filter(m => !m.courseId || m.kind === "python").map(m => m.name)];
        }
        return names.filter(name => name.toLowerCase().includes(query)).length;
    }
    function addShelfSearch(toolbar, controls, list, tab) {
        const names = {groups: "动作组", actions: "轨迹", modules: "模块"};
        const name = names[tab];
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
        const alternatives = document.createElement("div");
        alternatives.className = "shelf-alternatives";
        list.append(alternatives, clear);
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
            alternatives.replaceChildren();
            if (clear.hidden) return;
            for (const [other, label] of Object.entries(names)) {
                if (other === tab) continue;
                const count = shelfMatches(other, query);
                if (!count) continue;
                const link = window.RobanControls.button("前往" + label + " · " + count + " 项", () => {
                    shelfQueries[other] = field.value;
                    $("tab-" + other).click();
                    $("shelf").querySelector("input[type=search]")?.focus();
                });
                link.className = "clear-search";
                alternatives.append(link);
            }
        }
        field.oninput = () => { filter(); list.scrollTop = 0; };
        clear.onclick = () => { field.value = ""; filter(); list.scrollTop = 0; field.focus(); };
        filter();
    }
    function highlightGroup() {
        const selectedBlock = flow.step(project, selection());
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
            const sections = window.RobanCourseGroups.catalogue(project.modules);
            for (const {label, entries} of sections) {
                if (!entries.length) continue;
                const section = group(label); section.classList.add("action-group");
                for (const entry of entries) {
                    if (!entry.nodes && entry.nativeType) {
                        const type = entry.nativeType;
                        const details = {
                            prepare_grasp: ["左右手可选 · 两个肩关节 · 参数独立", "选择左手或右手，调节肩部角度与过渡时长"],
                            head_yaw: ["21 号 · 头部转向 · 角度可调", "调节 21 号舵机的绝对目标角度与过渡时长"],
                            head_pitch: ["22 号 · 头部俯仰 · 角度可调", "调节 22 号舵机的绝对目标角度与过渡时长"],
                            gripper: ["19 号右爪 · 20 号左爪 · 可选双手", "选择右手、左手或双手，分别调节夹爪目标角度"],
                            turn_left: ["原地左转 · 0～90° · 角度可调", "调节原地左转角度（0～90°）"],
                            walk_distance: ["输入距离与步幅 · 距离须为步幅整数倍", "输入行走距离和步幅（cm），距离不能整除步幅时报错"],
                            body_lean: ["关节前倾增量可调 · 等待 2 秒再回退", "默认关节增量 1 度，可在属性栏调整；内部执行左右手臂、夹爪或屈膝，全部完成后固定等待 2 秒，再恢复进入前的身体角度"],
                            knee_bend: ["自动限深 · 蹲住执行内部动作 · 结束后起身", "屈膝后执行手臂、夹爪和等待，全部完成后恢复屈膝前腿部姿态；支持放入身体前倾"]
                        }[type];
                        const button = document.createElement("button");
                        button.className = "tool-item grasp-tool";
                        button.setAttribute("aria-label", "插入" + TYPES[type]);
                        button.title = details[1];
                        button.innerHTML = badge(type) + '<span class="library-caption"><span>' + TYPES[type] + '</span><small>' + details[0] + '</small></span><span class="grip">' + icon("grip") + '</span>';
                        button.dataset.search = TYPES[type] + " 取放任务 " + details.join(" ") + (type === "prepare_grasp" ? " 高度" : "");
                        button.onclick = () => add(type);
                        draggable(button, type);
                        section.append(button);
                        continue;
                    }
                    const saved = entry.nodes ? entry : null;
                    const name = entry.name;
                    const displayName = saved ? resourceName(project.modules, saved) : name;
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
                    button.onclick = () => add("call_module", source);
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
            for (const [label, types] of [["运动", ["move_joint", "pose", "prepare_grasp", ...core.taskMotionTypes, "turn_left", "walk_distance", "body_lean", "knee_bend"]], ["流程控制", ["wait", "repeat", "if_bool"]]]) {
                const g = group(label);
                for (const type of types) {
                    const b = document.createElement("button");
                    b.className = "tool-item";
                    b.innerHTML = badge(type) + TYPES[type] + (type === "if_bool" ? '<small class="flow-keyword">if</small>' : "") +
                        '<span class="grip">' + icon("grip") + '</span>';
                    b.setAttribute("aria-label", "插入" + TYPES[type]);
                    b.title = "点击插入，或拖到画布、循环和条件分支内";
                    b.onclick = () => add(type);
                    draggable(b, type);
                    g.append(b);
                }
            }

            const returnGroup = group("任务收尾");
            const startupPose = window.RobanCourseGroups.startupPose;
            const returnSource = {courseGroup: startupPose};
            const returnButton = document.createElement("button");
            returnButton.className = "tool-item";
            returnButton.innerHTML = badge("call_module") + '<span class="library-caption"><span>' +
                esc(startupPose.name) + '</span><small>22 个关节 · 含双腿与夹爪</small></span>' +
                '<span class="grip">' + icon("grip") + '</span>';
            returnButton.title = "插入已保存的开机姿态动作组，可展开编辑角度和过渡时间";
            returnButton.setAttribute("aria-label", "插入" + startupPose.name);
            returnButton.onclick = () => add("call_module", returnSource);
            draggable(returnButton, "call_module", returnSource);
            returnGroup.append(returnButton);

            const sample = group("流程示例");
            const demo = window.RobanControls.button("", () => add("repeat", {firstTurn: true}));
            demo.className = "tool-item flow-example";
            demo.innerHTML = badge("repeat") + '<span class="library-caption">第一轮举手，之后点头<small>循环 3 次 · 如果…否则</small></span>';
            demo.title = "插入循环与条件示例";
            demo.setAttribute("aria-label", demo.title);
            draggable(demo, "repeat", {firstTurn: true});
            sample.append(demo);
        } else if (shelfTab === "actions") {
            for (const {label, entries} of actionLibrary.groups(project.actions, {showCourse: false})) {
                const section = group(label); section.classList.add("action-group");
                for (const choice of entries) {
                    const {action, actionId} = choice, axes = Object.keys(action.tracks).length;
                    const row = document.createElement("div"); row.className = actionId ? "library-row action-row" : "library-row";
                    if (actionId) row.dataset.actionId = actionId;
                    const name = actionChoiceName(choice);
                    row.dataset.search = name.toLowerCase();
                    const insert = document.createElement("button"); insert.className = "library-main";
                    insert.innerHTML = badge("call_action") + '<span class="library-caption"><span>' + esc(name) + '</span><small>' + axes + ' 轴</small></span>';
                    const builtin = actionLibrary.presets.includes(action);
                    insert.title = (builtin ? "插入预设轨迹 " : "插入轨迹 ") + name + " · " + axes + " 个关节" + (action.source ? " · " + action.source : "");
                    insert.setAttribute("aria-label", (builtin ? "插入预设轨迹 " : "插入轨迹 ") + name + "（" + axes + " 个关节）");
                    insert.onclick = () => add("call_action", choice);
                    draggable(insert, "call_action", choice);
                    const edit = document.createElement("button"); edit.className = "iconbtn"; edit.innerHTML = icon("edit"); edit.title = "编辑轨迹 " + name; edit.setAttribute("aria-label", edit.title);
                    edit.onclick = () => {
                        if (actionId) openAction(actionId);
                        else editAction({id: uid("action"), name: action.name, tracks: action.tracks});
                    };
                    const save = document.createElement("button"); save.className = "iconbtn"; save.innerHTML = icon("download"); save.title = "导出轨迹文件 " + action.name; save.setAttribute("aria-label", save.title);
                    save.onclick = () => download(JSON.stringify(action.tracks, null, 2) + "\n", filename(action.name) + ".act.json", "application/json");
                    row.append(insert, edit, save);
                    if (actionId) {
                        const remove = document.createElement("button"); remove.className = "iconbtn"; remove.innerHTML = icon("trash");
                        remove.title = (builtin ? "从工程移除轨迹副本 " : "删除轨迹 ") + name;
                        remove.setAttribute("aria-label", remove.title);
                        remove.onclick = () => removeAction(actionId, builtin);
                        row.append(remove);
                    }
                    section.append(row);
                }
            }
            const b = document.createElement("button"); b.className = "fullbtn"; b.innerHTML = icon("plus") + "新建轨迹"; b.onclick = () => openAction(null);
            const load = document.createElement("button"); load.className = "fullbtn"; load.innerHTML = icon("folder") + "导入轨迹"; load.onclick = () => chooseActionFile("actions");
            controls.classList.add("shelf-commands"); controls.append(b, load);
        } else {
            const hasSteps = result.ordered.length > 1;
            controls.classList.add("module-commands");
            const create = document.createElement("button"); create.className = "fullbtn"; create.innerHTML = icon("plus") + "新建积木组合";
            create.onclick = () => openModule(); controls.append(create);
            const capture = document.createElement("button"); capture.className = "fullbtn"; capture.innerHTML = icon("blocks") + "封装画布片段";
            capture.disabled = !hasSteps;
            capture.title = hasSteps ? "选择连续步骤，替换为一个可复用模块" : "主程序中需要至少一个执行积木";
            capture.onclick = () => window.RobanModules.chooseRange({ordered: result.ordered, selected,
                actions: project.actions, modules: project.modules, onChoose: nodes => openModule(null, nodes)});
            controls.append(capture);
            const builtins = group("内置工程");
            const pickup = document.createElement("button");
            pickup.type = "button";
            pickup.className = "tool-item";
            pickup.id = "open-pickup-project";
            pickup.dataset.search = "取物 打开完整取物示范";
            pickup.title = "打开完整取物示范，自动构建积木";
            pickup.setAttribute("aria-label", "取物 · 打开完整取物示范");
            pickup.setAttribute("aria-busy", String(pickupLoading));
            pickup.disabled = pickupLoading;
            pickup.innerHTML = badge("call_module") + '<span class="library-caption"><span>取物</span><small>' +
                (pickupLoading ? "正在打开完整取物示范…" : "打开完整取物示范") + "</small></span>";
            pickup.onclick = openPickupProject;
            builtins.append(pickup);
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
                    const name = resourceName(project.modules, module);
                    const main = document.createElement("button"); main.className = "library-main"; main.title = "插入 " + name;
                    main.setAttribute("aria-label", main.title);
                    main.innerHTML = badge(module.kind === "python" ? "code" : "call_module") + '<span class="library-caption">' + esc(name) + "</span>";
                    const source = {moduleId: module.id};
                    const type = core.isCondition(module) ? "if_bool" : "call_module";
                    main.onclick = () => add(type, source); draggable(main, type, source);
                    row.append(main, ...moduleControls(module, name)); section.append(row);
                }
            }
        }
        if (shelfTab !== "blocks" && list.querySelector("[data-search]")) addShelfSearch(toolbar, controls, list, shelfTab);
        if (shelfTab === "groups") highlightGroup();
        renderDestination();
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
        return module ? window.RobanModules.kindLabel(module)
            : n.type === "call_action" ? "关节轨迹" : TYPES[n.type];
    }
    function showSelection(n) {
        const index = result.ordered.findIndex(step => step.id === selected);
        let position = index < 0 ? "未接入主程序" : "主程序 · 第 " + (index + 1) + " 步";
        if (innerPath.length) {
            const parent = flow.parent(selection());
            position += " / " + core.branchName(flow.step(project, parent).type, parent.key) + "第 " + (parent.index + 1) + " 步";
        }
        return '<div class="selected-type">' + badge(n.type) + '<div><h3>' + esc(blockKind(n)) + '</h3><small>' + position + '</small></div></div>';
    }
    function field(label, child) { return '<label class="field"><span>' + label + '</span>' + child + '</label>'; }
    function asNumber(id, label, current, min, unit, step, max) {
        const attrMax = max === undefined ? "" : ' max="' + max + '"';
        return field(label, '<span class="unit-input"><input id="' + id + '" type="number" value="' + current + '" min="' + min + '" step="' + step + '"' + attrMax + ' required><span>' + unit + '</span></span>');
    }
    function jointOptions(id, excluded = [], armOnly = false) {
        return Array.from({length: 22}, (_, i) => i + 1).filter(j => (!armOnly || (j >= 13 && j <= 20)) &&
            (j === id || !excluded.includes(j))).map(j =>
            '<option value="' + j + '"' + (j === id ? " selected" : "") + '>' + String(j).padStart(2, "0") + ' · ' + esc(core.jointName(j)) + '</option>').join("");
    }
    function legacyHandsUp(step) {
        const item = step.type === "call_action" ? project.actions.find(a => a.id === step.params.action_id) :
            step.type === "call_module" ? project.modules.find(m => m.id === step.params.module_id) : null;
        return item && (item.id === "bodyhub_hands_up" || item.courseId === "track_bodyhub_hands_up" ||
            item.sourceVariable === "hands_up_frames" || /(?:^|[\\/])举手\.py$/.test(item.source || "") ||
            (item.tracks && JSON.stringify(item.tracks) === JSON.stringify(
                actionLibrary.presets.find(action => action.id === "bodyhub_hands_up").tracks)));
    }
    function legacyBodyLean(step) {
        return step.type === "call_module" && project.modules.find(m => m.id === step.params.module_id)?.courseId === "task_body_lean";
    }
    function groupOverview(module, steps) {
        const poses = steps.every(step => step.type === "sdk_pose");
        const keys = steps.every(step => step.type === "track_keyframe");
        let html = '<div class="group-overview"><div class="group-heading">组内步骤<span>' + steps.length + ' 步</span></div>';
        if (module.courseId === window.RobanCourseGroups.startupPose.courseId) {
            html += '<p class="field-note">此动作组保存了一份开机姿态配置，不会随机器人配置自动更新。' +
                '默认目标包含双腿弯曲和双爪收拢，运行前请确认回位路径与夹爪状态。</p>';
        }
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
    function stepNavigation(location) {
        const {element, button} = window.RobanControls;
        const parent = flow.parent(location);
        const owner = flow.step(project, parent);
        const total = core.branchSteps(owner, parent.key).length;
        const back = button("返回" + (owner.type === "body_lean" ? "身体前倾" : owner.type === "knee_bend" ? "屈膝" : owner.type === "repeat" ? "循环" : "条件"), () => {
            if (selectBlock(parent.id, parent.path)) graph.fit(parent.id);
        });
        const up = button("上移", () => moveInto(location, {...parent, index: parent.index - 1}));
        const down = button("下移", () => moveInto(location, {...parent, index: parent.index + 2}));
        up.disabled = parent.index === 0;
        down.disabled = parent.index + 1 === total;
        const nav = element("div", "flow-nav");
        nav.append(back, up, down, button("移到主程序", () => lift(location)));
        return nav;
    }
    function branchList(owner, {id, path}) {
        const {element, button} = window.RobanControls;
        const list = element("div", "flow-outline");
        for (const key of core.branchKeys(owner.type)) {
            const label = core.branchName(owner.type, key);
            const steps = core.branchSteps(owner, key);
            const head = element("div", "flow-outline-head");
            const add = button("＋ 添加", () => chooseDestination({id, path, key}));
            add.setAttribute("aria-label", "添加到" + label);
            head.append(element("strong", "", label), element("span", "", steps.length ? steps.length + " 步" : "跳过"), add);
            list.append(head);
            steps.forEach((child, index) => {
                const title = child.type === "call_module" || child.type === "call_action" ? stepDetail(child) :
                    TYPES[child.type] + " · " + stepDetail(child);
                const row = button((index + 1) + ". " + title, () => {
                    if (selectBlock(id, [...path, key, index])) graph.fit(id);
                });
                row.title = title;
                list.append(row);
            });
        }
        return list;
    }
    function inspector() {
        let trackDownload = null;
        const el = $("fields"), location = selection(), n = flow.step(project, location);
        const p = n.params;
        const armOnly = inArmBody(project, location);
        const editableJointIds = Array.from({length: 22}, (_, i) => i + 1).filter(id => !armOnly || (id >= 13 && id <= 20));
        const set = (fn, options) => change(d => fn(flow.step(d, location, true).params), options);
        const bind = (input, assign) => bindInput(input, value => set(q => assign(q, value), {fields: false, raise: true}));
        function changeJoint(joint, target) {
            const [lo, hi] = core.limits[joint];
            let adjustment;
            const updated = set(params => {
                const q = target(params), old = q.target_deg;
                q.joint_id = joint;
                q.target_deg = Math.max(lo, Math.min(hi, old));
                if (old !== q.target_deg) adjustment = old + "° → " + q.target_deg + "°";
            });
            if (updated && adjustment) toast(joint + " 号关节范围 " + lo + "° 至 " + hi + "°，已调整 " + adjustment + "，可撤销");
            return updated;
        }
        let markup = showSelection(n);
        const duration = (label) => asNumber("field-duration", label, p.duration_ms, n.type === "wait" ? 0 : 10, "ms", n.type === "wait" ? 1 : 10)
            + (n.type === "wait" ? "" : '<p class="field-note">BodyHub 轨迹时间以 10 ms 为一格。</p>');
        if (["repeat", "if_bool", "body_lean", "knee_bend"].includes(n.type)) {
            markup += '<div id="flow-controls"></div>';
        } else if (n.type === "move_joint") {
            const [lo, hi] = core.limits[p.joint_id];
            markup += field("目标关节", '<select id="field-joint">' + jointOptions(p.joint_id, [], armOnly) + '</select>') + asNumber("field-angle", "目标角度", p.target_deg, lo, "°", "any", hi) +
                '<div class="angle-scale"><input aria-label="拖动调节目标角度" id="angle-slider" type="range" min="' + lo + '" max="' + hi + '" value="' + p.target_deg + '" step="0.1"><small><span>' + lo + '°</span><span>' + hi + '°</span></small></div>' + duration("过渡时长");
        } else if (n.type === "head_yaw" || n.type === "head_pitch") {
            const joint = n.type === "head_yaw" ? 21 : 22, [lo, hi] = core.limits[joint];
            markup += '<p class="field-note">' + joint + ' 号 · ' + esc(core.jointName(joint)) + '</p>' +
                asNumber("field-angle", "绝对目标角度", p.target_deg, lo, "°", "any", hi) +
                '<div class="angle-scale"><input aria-label="拖动调节目标角度" id="angle-slider" type="range" min="' + lo + '" max="' + hi + '" value="' + p.target_deg + '" step="0.1"><small><span>' + lo + '°</span><span>' + hi + '°</span></small></div>' +
                duration("过渡时长");
        } else if (n.type === "turn_left") {
            const [lo, hi] = core.turnLeftLimits;
            markup += asNumber("field-angle", "左转角度", p.angle_deg, lo, "°", "0.1", hi) +
                '<div class="angle-scale"><input aria-label="拖动调节左转角度" id="angle-slider" type="range" min="' + lo + '" max="' + hi + '" value="' + p.angle_deg + '" step="0.1"><small><span>' + lo + '°</span><span>' + hi + '°</span></small></div>' +
                '<p class="field-note">原地左转；0° 不动作；转向由行走控制器按每步不超过 10° 执行，实际角度受地面和初姿影响，建议实测后调整。BodyHub 进入和退出走路状态时会短暂回到开机姿态，转完会自动恢复左转前的关节角度。</p>';
        } else if (n.type === "walk_distance") {
            const {minDistance, minStep, maxStep} = core.walkDistanceLimits;
            markup += asNumber("field-distance", "行走距离", p.distance_cm, minDistance, "cm", "any") +
                asNumber("field-step", "步幅", p.step_cm, minStep, "cm", "any", maxStep) +
                '<p class="field-note">距离为 0 时不动作；距离必须是步幅的整数倍（例如 22 ÷ 5.5 = 4 步），不能整除时会报错且不能保存到工程或导出。实际位移受地面和初姿影响，建议实测后调整。</p>';
        } else if (n.type === "gripper") {
            markup += field("控制夹爪", '<select id="gripper-hand">' + [["right", "右手（19 号）"], ["left", "左手（20 号）"], ["both", "双手（19 / 20 号）"]].map(([value, name]) =>
                '<option value="' + value + '"' + (p.hand === value ? ' selected' : '') + '>' + name + '</option>').join("") + '</select>');
            if (p.hand !== "left") markup += asNumber("gripper-right", "右夹爪目标角度（19 号）", p.right_deg, core.limits[19][0], "°", "any", core.limits[19][1]);
            if (p.hand !== "right") markup += asNumber("gripper-left", "左夹爪目标角度（20 号）", p.left_deg, core.limits[20][0], "°", "any", core.limits[20][1]);
            markup += duration("过渡时长") + '<p class="field-note">左右爪分别保存角度，只移动选中的夹爪。右爪已实测 0° 为收拢端、向负角度张开；实际夹持角度需按物体调节。</p>';
        } else if (n.type === "prepare_grasp") {
            const [pitch, roll] = core.shoulderTargets(p);
            const [pitchLow, pitchHigh] = core.limits[pitch.joint_id], [rollLow, rollHigh] = core.limits[roll.joint_id];
            const right = p.arm === "right";
            markup += field("取物手臂", '<select id="grasp-arm"><option value="right"' + (right ? ' selected' : '') + '>右手</option><option value="left"' + (!right ? ' selected' : '') + '>左手</option></select>') +
                asNumber("grasp-pitch", "肩前后摆目标角度（" + pitch.joint_id + " 号）", p.pitch_deg, pitchLow, "°", "any", pitchHigh) +
                '<p class="field-note">' + (right ? '角度减小向前，增大向后。' : '角度增大向前，减小向后。') + '</p>' +
                asNumber("grasp-roll", "肩侧摆目标角度（" + roll.joint_id + " 号）", p.roll_deg, rollLow, "°", "any", rollHigh) +
                '<p class="field-note">' + (right ? '角度减小向外，增大向内。' : '角度增大向外，减小向内。') + '</p>' +
                duration("过渡时长") + '<p class="field-note">两项均为绝对角度，只控制所选手臂的肩部。默认值用于小幅试动；取物高度和前伸距离需实测调节。</p>';
        } else if (n.type === "pose") {
            const used = p.targets.map(t => t.joint_id);
            markup += '<div class="field-note">同一时间到达各关节的目标角度</div>';
            p.targets.forEach((t, i) => { const [lo, hi] = core.limits[t.joint_id]; markup += '<div class="compound"><div class="compound-head">目标 ' + (i + 1) + '<button type="button" class="iconbtn rm-target" data-i="' + i + '" title="移除此关节" aria-label="移除目标 ' + (i + 1) + '" ' + (p.targets.length === 1 ? "disabled" : "") + '>' + icon("minus") + '</button></div>' + field("关节", '<select id="target-' + i + '">' + jointOptions(t.joint_id, used, armOnly) + '</select>') + asNumber("deg-" + i, "角度", t.target_deg, lo, "°", "any", hi) + '</div>'; });
            markup += '<button id="add-target" class="form-button" ' + (used.length === editableJointIds.length ? "disabled" : "") + '>' + icon("plus") + '添加关节</button>' + duration("同步过渡时长");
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
        if (legacyHandsUp(n)) markup += '<p class="field-note">当前是原课程全身举手。可将本次调用改为仅调肩部的取物准备，原动作定义继续保留。</p>' +
            '<button id="convert-grasp" class="form-button">改为取物准备</button>';
        if (legacyBodyLean(n)) markup += '<p class="field-note">当前是旧版前倾轨迹。可将本次调用替换为可放入手臂、夹爪动作的前倾积木，原动作组定义继续保留。</p>' +
            '<button id="convert-lean" class="form-button">改为前倾动作容器</button>';
        if (armOnly) markup += '<p class="field-note">当前处于身体前倾或屈膝内部，手臂和夹爪动作仅限 13～20 号。左右手可分别设置。</p>';
        if (n.type !== "start") markup += '<div class="field-footer"><button class="danger" id="delete-block">' + icon("trash") + '移除积木</button></div>';
        el.innerHTML = markup;
        if (innerPath.length) el.querySelector(".selected-type").after(stepNavigation(location));
        if ($("flow-controls")) $("flow-controls").replaceWith(window.RobanControls.flowFields(n, project.modules, set,
            {edit: openModule, bind, loopCount: flow.enclosingCount(project, location)}));
        if (core.branchKeys(n.type).length) el.querySelector(".field-footer").before(branchList(n, location));
        if ($("field-duration")) bind($("field-duration"), (q, v) => { q.duration_ms = v; });
        if (["move_joint", "head_yaw", "head_pitch"].includes(n.type)) {
            const angle = $("field-angle"), slider = $("angle-slider");
            bind(angle, (q, v) => { q.target_deg = v; slider.value = v; });
            if ($("field-joint")) bindSelect($("field-joint"), value => changeJoint(Number(value), q => q));
            slider.oninput = () => { angle.value = slider.value; angle.oninput(); };
            slider.onchange = () => angle.onchange();
        } else if (n.type === "turn_left") {
            const angle = $("field-angle"), slider = $("angle-slider");
            bind(angle, (q, v) => { q.angle_deg = v; slider.value = v; });
            slider.oninput = () => { angle.value = slider.value; angle.oninput(); };
            slider.onchange = () => angle.onchange();
        } else if (n.type === "walk_distance") {
            const distance = $("field-distance"), step = $("field-step");
            // Both fields commit as one pair. A non-divisible pair is rejected
            // without changing the project; a valid pair updates both baselines
            // so Esc restores exactly what is stored.
            const apply = source => value => {
                distance.setCustomValidity("");
                step.setCustomValidity("");
                const distance_cm = source === "distance" ? value : distance.valueAsNumber;
                const step_cm = source === "step" ? value : step.valueAsNumber;
                set(q => { q.distance_cm = distance_cm; q.step_cm = step_cm; }, {fields: false, raise: true});
                distance.defaultValue = distance.value;
                step.defaultValue = step.value;
            };
            bindInput(distance, apply("distance"));
            bindInput(step, apply("step"));
        } else if (n.type === "gripper") {
            bindSelect($("gripper-hand"), hand => set(q => { q.hand = hand; }));
            if ($("gripper-right")) bind($("gripper-right"), (q, v) => { q.right_deg = v; });
            if ($("gripper-left")) bind($("gripper-left"), (q, v) => { q.left_deg = v; });
        } else if (n.type === "prepare_grasp") {
            bind($("grasp-pitch"), (q, v) => { q.pitch_deg = v; });
            bind($("grasp-roll"), (q, v) => { q.roll_deg = v; });
            bindSelect($("grasp-arm"), arm => set(q => { core.switchGraspArm(q, arm); }));
        } else if (n.type === "pose") {
            p.targets.forEach((_, i) => {
                bindSelect($("target-" + i), value => changeJoint(Number(value), q => q.targets[i]));
                bind($("deg-" + i), (q, v) => { q.targets[i].target_deg = v; });
            });
            el.querySelectorAll(".rm-target").forEach(b => b.onclick = () => set(q => { q.targets.splice(Number(b.dataset.i), 1); }));
            $("add-target").onclick = () => set(q => { const used = q.targets.map(t => t.joint_id); const joint_id = editableJointIds.find(i => !used.includes(i)); q.targets.push({joint_id, target_deg: 0}); });
        } else if (n.type === "call_action") {
            const picker = $("field-action"), choices = [];
            for (const {label, entries} of actionLibrary.groups(project.actions)) {
                const group = document.createElement("optgroup"); group.label = label;
                for (const choice of entries) {
                    const option = new Option(actionChoiceName(choice), String(choices.length));
                    option.selected = choice.actionId === p.action_id;
                    group.append(option); choices.push(choice);
                }
                picker.append(group);
            }
            bindSelect(picker, value => change(draft => {
                const actionId = actionForCall(draft.actions, choices[Number(value)]);
                flow.step(draft, location, true).params.action_id = actionId;
            }));
            $("edit-action").onclick = () => openAction(p.action_id);
        }
        if (n.type === "call_module") {
            $("edit-module").onclick = () => openModule(p.module_id);
        }
        if (trackDownload) $("export-group-track").onclick = trackDownload;
        if ($("convert-grasp")) $("convert-grasp").onclick = () => change(draft => {
            const step = flow.step(draft, location, true);
            step.type = "prepare_grasp";
            step.params = {...core.graspPreparation};
        });
        if ($("convert-lean")) $("convert-lean").onclick = () => change(draft => {
            const step = flow.step(draft, location, true);
            step.type = "body_lean";
            step.params = {offset_deg: 1, body: []};
        }, {fit: true});
        if ($("delete-block")) $("delete-block").onclick = removeSelected;
    }
    function highlight(line) {
        let s = "", pos = 0;
        const re = /(#.*$|'(?:\\.|[^'\\])*'|u?"(?:\\.|[^"\\])*"|\b(?:def|import|from|if|else|is|not|raise|try|finally|for|in|or|return|True|False|None)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\())/g;
        for (const m of line.matchAll(re)) {
            s += esc(line.slice(pos, m.index));
            const tok = m[0];
            const cls = tok[0] === "#" ? "comment" : /^u?['"]/.test(tok) ? "string" : /^\d/.test(tok) ? "number" :
                line[m.index + tok.length] === "(" ? "func" : "key";
            s += '<span class="py-' + cls + '">' + esc(tok) + '</span>';
            pos = m.index + tok.length;
        }
        return s + esc(line.slice(pos));
    }
    let previousCode = "", mainLine = 0;
    const sequenceRows = new Map();

    function revealFlowCode() {
        const pane = $("code-pane");
        pane.querySelector(".flow-line")?.classList.remove("flow-line");
        if (!pane.clientHeight) return;
        const offset = result.flowLines.get(flow.step(project, selection()));
        if (offset === undefined) return;
        const line = pane.children[mainLine + offset];
        line.classList.add("flow-line");
        const bounds = pane.getBoundingClientRect(), rect = line.getBoundingClientRect();
        // Leave space for both branches and, when possible, the enclosing for.
        const context = Math.min(3, Math.max(0, Math.floor(pane.clientHeight / rect.height) - 4));
        if (rect.top < bounds.top + context * rect.height || rect.top + rect.height * 4 > bounds.bottom) {
            pane.scrollTop += rect.top - bounds.top - context * rect.height;
        }
    }

    function stepDetail(n) {
        if (n.type === "start") return "";
        const summary = window.RobanModules.basicStepText(n, project.actions, project.modules);
        if (n.type !== "pose") return summary;
        return summary + " · " + n.params.targets.map(t => "#" + t.joint_id + " " + t.target_deg + "°").join("，");
    }
    function blockName(n) {
        return n.type === "call_module" || n.type === "call_action" ? stepDetail(n) : TYPES[n.type];
    }
    function detachedNames() {
        const names = result.detached.map(blockName);
        return names.slice(0, 4).join("、") + (names.length > 4 ? "等 " + names.length + " 个积木" : "");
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
        const sameOrder = pane.children.length === result.ordered.length &&
            result.ordered.every((n, i) => pane.children[i].dataset.nodeId === n.id);
        if (!sameOrder) {
            const focused = pane.contains(document.activeElement) ? document.activeElement.dataset.nodeId : null;
            sequenceRows.clear();
            const fragment = document.createDocumentFragment();
            result.ordered.forEach((n, i) => {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "sequence-row";
                row.dataset.nodeId = n.id;
                row.title = "在画布中定位第 " + (i + 1) + " 步";
                row.innerHTML = '<b>' + String(i + 1).padStart(2, "0") + '</b><span></span><small></small>' + icon("fit");
                row.onclick = () => {
                    if (selectBlock(n.id)) graph.focusNode(n.id);
                };
                fragment.append(row);
                sequenceRows.set(n.id, row);
            });
            pane.replaceChildren(fragment);
            if (focused) (sequenceRows.get(focused) || pane).focus({preventScroll: true});
        }
        for (const n of result.ordered) {
            const row = sequenceRows.get(n.id);
            const label = blockKind(n), detail = stepDetail(n);
            row.setAttribute("aria-label", row.title + "，" + label + (detail ? "，" + detail : ""));
            row.querySelector("span").textContent = label;
            row.querySelector("small").textContent = detail;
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
        revealFlowCode();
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
        if (result.code !== previousCode) {
            previousCode = result.code;
            const pane = $("code-pane"), lines = result.code.trimEnd().split("\n"), top = pane.scrollTop;
            mainLine = lines.lastIndexOf("def main():");
            pane.innerHTML = lines.map((l, i) => '<div class="codeline"' + (l === "def main():" ? ' data-main="1"' : '') + '><span class="lineno">' + (i + 1) + '</span><span class="source">' + (lines.length > 1000 ? esc(l) : highlight(l)) + '</span></div>').join("");
            pane.scrollTop = top;
        }
        updateOutputView();
        renderSequence();
        const unbound = result.unresolved.length ? "未选择执行函数：" + result.unresolved.join("、") : "";
        const status = $("program-status");
        status.classList.toggle("needs-function", !!unbound || !!result.detached.length);
        const detached = result.detached.length ? detachedNames() + " 未接入主程序" : "";
        status.textContent = [unbound, detached].filter(Boolean).join(" · ") || "主程序连线完整";
        if (result.detached.length) {
            const locate = document.createElement("button");
            locate.textContent = "定位";
            locate.onclick = () => {
                const i = result.detached.findIndex(n => n.id === selected);
                const {id} = result.detached[(i + 1) % result.detached.length];
                if (selectBlock(id)) graph.focusNode(id);
            };
            status.append(locate);
        }
        for (const control of [$("copy-code"), $("export-python")]) {
            control.disabled = !!unbound;
            control.title = unbound || control.getAttribute("aria-label");
        }
    }
    function render(compiled = core.compile(project, {allowUnresolved: true}), fields = true) {
        result = compiled;
        $("project-name").value = project.name;
        $("block-count").textContent = Array.from(core.walkSteps(project.nodes)).length + " 个积木";
        $("undo").disabled = !past.length;
        $("redo").disabled = !future.length;
        if (fields) graph.render(project, selected, innerPath);
        else graph.updateValues(project);
        output();
        if (fields) { shelf(); inspector(); }
        robotPanel.projectChanged();
        codeEditor?.view.projectChanged();
    }
    function download(content, filename, type) { const blob = new Blob([content], {type}); const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
    const filename = (name = project.name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 80).replace(/[. ]+$/, "") || "roban_program";
    function readyToSave() {
        if (!commitEdits()) return false;
        if (!codeEditor?.view.hasDraft()) return true;
        if (window.confirm("Python 模块仍有未保存的修改。仅使用工程中已保存的版本？\n取消可返回编辑器保存源码。")) return true;
        showCodePanel(true);
        codeEditor.view.focusSource();
        return false;
    }
    function prepareProgram(action) {
        if (!readyToSave() || result.unresolved.length) return null;
        const notes = [];
        if (result.detached.length) notes.push("将跳过未接入主程序的积木：" + detachedNames());
        function checkSteps(nodes, owner) {
            nodes.forEach((step, i) => {
                const keys = core.branchKeys(step.type);
                if (!keys.length) return;
                const location = owner + "第 " + (i + 1) + " 步";
                if (!["body_lean", "knee_bend"].includes(step.type) && keys.every(key => !core.branchSteps(step, key).length))
                    notes.push(location + (step.type === "repeat" ? "为空循环" : "的两个分支均跳过"));
                for (const key of keys) {
                    if (step.params[key]) checkSteps(step.params[key], location + " / " + core.branchName(step.type, key));
                }
            });
        }
        checkSteps(result.ordered, "主程序");
        for (const m of result.usedModules) {
            if (!m.nodes?.some(n => n.type === "repeat" || n.type === "if_bool")) continue;
            const steps = core.validateModule(m, project.actions, project.modules).ordered.slice(1);
            checkSteps(steps, "「" + m.name + "」");
        }
        if (notes.length && !window.confirm(notes.join("\n") + "\n继续" + action + "主程序？")) return null;
        return {project, code: result.code, skipped: result.detached.length ? "，跳过 " + result.detached.length + " 个未连接积木" : ""};
    }
    function saveFile() {
        if (!readyToSave()) return;
        download(JSON.stringify(project, null, 2) + "\n", filename() + ".roban.json", "application/json");
        toast("已下载工程文件");
    }
    function exportPython() {
        const program = prepareProgram("导出");
        if (!program) return;
        download(program.code, filename() + ".py", "text/x-python;charset=utf-8");
        toast("已导出 Python 主程序" + program.skipped);
    }
    bindInput($("project-name"), value => {
        const name = value.trim() || "未命名工程";
        change(p => { p.name = name; }, {fields: false, raise: true});
        $("project-name").value = name;
    });
    $("publish-project").onclick = () => {
        if (readyToSave() && window.confirm("将本页设为此浏览器最近工程？其他标签页会保留各自的恢复副本。")) persist(true);
    };
    $("new-project").onclick = () => { if (replaceProject(blank("未命名工程"))) { $("project-name").focus(); $("project-name").select(); toast("已新建工程，可用撤销返回"); } };
    $("open-project").onclick = () => $("project-file").click();
    function chooseActionFile(destination) {
        const input = $("action-file");
        input.dataset.destination = destination;
        input.accept = destination === "actions" ? ".json,.tact,application/json" : ".py,.json,.tact,application/json";
        input.click();
    }
    function saveImportedGroup(template) {
        let imported;
        shelfQueries.groups = "";
        shelfTab = "groups";
        change(p => { imported = window.RobanCourseGroups.importGroup(p, template, () => uid("module")); }, {raise: true});
        if (!imported.added) shelf();
        const group = project.modules.find(m => m.id === imported.id);
        const pending = group.nodes.filter(needsFunction).length;
        const detail = pending ? " · " + (group.nodes.length - 1) + " 步，" + pending + " 步待绑定" : "";
        toast((imported.added ? "动作组已保存：" : "相同动作组已存在：") + group.name + detail);
        const row = Array.from($("shelf").querySelectorAll(".saved-group")).find(r => r.dataset.moduleId === imported.id);
        row?.scrollIntoView({block: "nearest"});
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
                if (replaceProject(data, file.name)) toast("已打开工程");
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
    $("copy-code").onclick = async () => {
        const program = prepareProgram("复制");
        if (!program) return;
        try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(program.code);
            else { const el = document.createElement("textarea"); el.value = program.code; document.body.append(el); el.select(); const ok = document.execCommand("copy"); el.remove(); if (!ok) throw Error(); }
            toast("已复制 Python 主程序" + program.skipped);
        } catch { toast("浏览器未允许复制，可使用“导出 Python”", true); }
    };
    document.addEventListener("keydown", e => {
        if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
        if (e.key === "Escape" && canvasArea.classList.contains("is-fullscreen")) {
            e.preventDefault(); setCanvasFullscreen(false); return;
        }
        if (e.key === "Escape" && !$("model-settings-panel").hidden) {
            e.preventDefault(); settingsView.close(); return;
        }
        if (e.target.closest("#myblock-editor, #model-settings-panel")) return;
        if (e.key === "Escape" && insertTarget) {
            e.preventDefault();
            selectBlock(selected, innerPath);
            return;
        }
        const editing = e.target.closest("input,textarea,select,[contenteditable=true]");
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveFile(); return; }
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
        prepareRun: () => prepareProgram("运行")?.project,
        setExecuting: id => graph.setExecuting(id)
    });
    render();
    if (loadIssue) { saveStatus(); toast(loadIssue, true); }
    else {
        persist();
        const draft = session.readDraft();
        if (typeof draft?.source === "string" && typeof draft.description === "string" &&
            (draft.moduleId === null || project.modules.some(m => m.id === draft.moduleId && m.kind === "python"))) {
            openModule(draft.moduleId, null, "python", draft);
            saveStatus();
            toast("已恢复本页未保存的源码，请核对后保存到工程");
        }
    }
})();
