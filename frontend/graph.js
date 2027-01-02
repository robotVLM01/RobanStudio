(function() {
    "use strict";

    const SVG_NS = "http://www.w3.org/2000/svg";
    const WIDTH = 154;
    const HEIGHT = 82;
    const PORT_Y = 43;
    const TYPES = {
        start: {title: "开始", icon: '<path d="m7 4 10 6-10 6z"/>'},
        move_joint: {title: "关节转到", icon: '<circle cx="5" cy="15" r="2"/><circle cx="10" cy="9" r="2"/><path d="m6.2 13.4 2.5-2.9m2.9-2.7 3.8-4.3 2.1 1.7-1.8 2.2M3 18h7"/>'},
        pose: {title: "同步姿态", icon: '<path d="M5 3v4m0 4v6m5-14v8m0 4v2m5-14v2m0 4v8"/><circle cx="5" cy="9" r="2"/><circle cx="10" cy="13" r="2"/><circle cx="15" cy="7" r="2"/>'},
        prepare_grasp: {title: "举手 · 取物准备", icon: '<path d="M5 3v4m0 4v6m5-14v8m0 4v2m5-14v2m0 4v8"/><circle cx="5" cy="9" r="2"/><circle cx="10" cy="13" r="2"/><circle cx="15" cy="7" r="2"/>'},
        head_yaw: {title: "摆头", icon: '<rect x="5" y="3" width="10" height="14" rx="5"/><path d="M1 10h4m10 0h4M3 8l-2 2 2 2m14-4 2 2-2 2"/>'},
        head_pitch: {title: "低头", icon: '<rect x="5" y="3" width="10" height="14" rx="5"/><path d="M10 6v8m-3-3 3 3 3-3"/>'},
        gripper: {title: "开闭夹爪", icon: '<path d="M6 2v5l-4 5 4 6m8-16v5l4 5-4 6M6 2h8M6 18l2-2m6 2-2-2"/>'},
        turn_left: {title: "左转", icon: '<path d="M8 4 3 9l5 5M3 9h7a5 5 0 0 1 5 5v2"/>'},
        walk_distance: {title: "可变距离行走", icon: '<path d="M4 12h13m-4-4 4 4-4 4M5 4h14M5 20h14"/>'},
        body_lean: {title: "身体前倾", icon: '<circle cx="12" cy="3" r="2"/><path d="m11 5-4 5 5 3-1 5M7 10l-4 6m5-8 6 2 3-2"/>'},
        knee_bend: {title: "屈膝", icon: '<circle cx="10" cy="3" r="2"/><path d="M10 5v5l5 3-5 4M10 10l-4 3 3 4M7 18h5m-1-1h5"/>'},
        wait: {title: "等待", icon: '<circle cx="10" cy="10" r="7"/><path d="M10 5.8v4.7l3 1.8"/>'},
        repeat: {title: "循环", icon: '<path d="M3 9a7 7 0 1 1 0 5M3 4v5h5"/>'},
        if_bool: {title: "如果…否则", icon: '<path d="m10 2 8 8-8 8-8-8zM10 6v5m0 3h.01"/>'},
        call_module: {title: "调用模块", icon: '<path d="M2 5h6v10H2zm10 0h6v10h-6zM8 10h4"/>'},
        call_action: {title: "调用动作", icon: '<path d="m10 2.8 7.4 4.3v6.1l-7.4 4-7.4-4V7.1zM2.9 7.1l7.1 4 7.1-4M10 11.1v6.1"/>'}
    };

    function html(tag, className) {
        const element = document.createElement(tag);
        element.className = className;
        return element;
    }

    function svg(tag, attrs) {
        const element = document.createElementNS(SVG_NS, tag);
        for (const [name, value] of Object.entries(attrs || {})) element.setAttribute(name, value);
        return element;
    }

    function icon(type) {
        const el = svg("svg", {class: "rg-icon", viewBox: "0 0 20 20", "aria-hidden": "true"});
        el.innerHTML = TYPES[type]?.icon || "";
        return el;
    }

    function number(value, fallback = 0) {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function seconds(ms) {
        return String(Math.round(number(ms)) / 1000) + " s";
    }

    function blockText(node, actions, modules) {
        const p = node.params || {};
        switch (node.type) {
            case "start": return ["程序入口"];
            case "move_joint": return ["#" + (p.joint_id ?? "—") + "  →  " + (p.target_deg ?? "—") + "°", seconds(p.duration_ms)];
            case "pose": return [(p.targets || []).length + " 个关节", seconds(p.duration_ms)];
            case "prepare_grasp": return [(p.arm === "right" ? "右手" : "左手") + " · 前后 " + p.pitch_deg + "°",
                "侧摆 " + p.roll_deg + "° · " + seconds(p.duration_ms)];
            case "head_yaw":
            case "head_pitch": return ["#" + (node.type === "head_yaw" ? 21 : 22) + "  →  " + p.target_deg + "°", seconds(p.duration_ms)];
            case "gripper": return [
                (p.hand === "both" ? "右 " + p.right_deg + "° · 左 " + p.left_deg + "°" :
                    p.hand === "right" ? "右爪 " + p.right_deg + "°" : "左爪 " + p.left_deg + "°"), seconds(p.duration_ms)];
            case "turn_left": return ["左转 " + (p.angle_deg ?? "—") + "°"];
            case "walk_distance": return ["行走 " + (p.distance_cm ?? "—") + " cm", "步幅 " + (p.step_cm ?? "—") + " cm"];
            case "wait": return [seconds(p.duration_ms)];
            case "call_module": return [window.RobanControls.resourceName(modules, modules.find(m => m.id === p.module_id))];
            case "call_action": {
                const action = actions.find(item => item.id === p.action_id);
                return [action ? window.RobanControls.resourceName(actions, action) : "选择动作"];
            }
            default: return [];
        }
    }

    function pathBetween(a, b) {
        const distance = Math.min(160, Math.max(30, Math.abs(b.x - a.x) / 2));
        if (b.x - a.x >= 0) {
            return "M " + a.x + " " + a.y + " C " + (a.x + distance) + " " + a.y + ", " + (b.x - distance) + " " + b.y + ", " + b.x + " " + b.y;
        }
        const middleY = Math.abs(a.y - b.y) < 92 ? Math.min(a.y, b.y) - 88 : (a.y + b.y) / 2;
        const middleX = (a.x + b.x) / 2;
        return "M " + a.x + " " + a.y + " C " + (a.x + distance) + " " + a.y + ", " + (a.x + distance) + " " + middleY + ", " + middleX + " " + middleY +
            " S " + (b.x - distance) + " " + b.y + ", " + b.x + " " + b.y;
    }

    // Short forward edges stay direct. For a skipped card or a return edge,
    // reserve a clear horizontal lane above or below the intervening cards.
    function route(a, b, boxes, lanes) {
        const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
        if (b.x >= a.x && right - left < WIDTH) return pathBetween(a, b);
        const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
        const across = boxes.filter(p => p.x < right && p.x + p.width > left);
        if (b.x >= a.x && !across.some(p => p.y < bottom + 8 && p.y + p.height > top - 8)) return pathBetween(a, b);
        const out = a.x + 10, into = b.x - 10;
        const occupied = lanes.filter(l => l.right > left && l.left < right);
        function clear(y) {
            return !across.some(p => y > p.y - 18 && y < p.y + p.height + 18) &&
                !occupied.some(l => Math.abs(y - l.y) < 20);
        }
        let lane = (a.y + b.y) / 2;
        if (bottom - top < HEIGHT + 40 || !clear(lane)) {
            // Adjacent ports in a narrow gap need to turn in opposite directions.
            const neighbor = occupied.find(l => Math.abs(l.into - out) < 16 || Math.abs(l.out - into) < 16);
            const candidates = [top - PORT_Y - 24, bottom + PORT_Y + 24];
            for (const p of across) candidates.push(p.y - 24, p.y + p.height + 24);
            for (const l of occupied) candidates.push(l.y - 24, l.y + 24);
            const score = y => Math.abs(y - lane) + (neighbor && (y < lane) === (neighbor.y < lane) ? 96 : 0);
            lane = candidates.filter(clear).sort((u, v) => score(u) - score(v))[0] ?? candidates[0];
        }
        lanes.push({left, right, out, into, y: lane});
        const direction = Math.sign(into - out);
        const rise = Math.sign(lane - a.y), fall = Math.sign(lane - b.y);
        return [
            "M", a.x, a.y, "Q", out, a.y, out, a.y + rise * 12,
            "V", lane - rise * 12, "Q", out, lane, out + direction * 12, lane,
            "H", into - direction * 12, "Q", into, lane, into, lane - fall * 12,
            "V", b.y + fall * 12, "Q", into, b.y, b.x, b.y
        ].join(" ");
    }

    // Saved coordinates describe the original uniform grid. Stretch each
    // occupied row/column once, and invert the same mapping for pointer drops.
    function axis(spans, size) {
        const extras = new Map();
        for (const [start, length] of spans) {
            if (length > size) extras.set(start, Math.max(extras.get(start) || 0, length - size));
        }
        function project(value) {
            let result = value;
            for (const [start, extra] of extras)
                result += extra * Math.min(1, Math.max(0, (value - start) / size));
            return result;
        }
        const points = [...extras.keys()].flatMap(start => [start, start + size]).sort((a, b) => a - b);
        const mapped = points.map(project);
        function invert(value) {
            if (!points.length || value <= mapped[0]) return value;
            const i = mapped.findIndex(p => p >= value);
            if (i < 0) return value - mapped.at(-1) + points.at(-1);
            const t = (value - mapped[i - 1]) / (mapped[i] - mapped[i - 1]);
            return points[i - 1] + t * (points[i] - points[i - 1]);
        }
        return {project, invert};
    }

    let instance = 0;

    function mount(container, callbacks) {
        const id = ++instance;
        const api = callbacks || {};
        const viewport = html("div", "rg-viewport");
        viewport.setAttribute("role", "group");
        viewport.setAttribute("aria-label", "积木编程画布");
        viewport.tabIndex = 0;
        const world = html("div", "rg-world");
        const lines = svg("svg", {class: "rg-lines", width: 1, height: 1});
        const defs = svg("defs");
        for (const [name, color] of [["wire", "var(--wire)"], ["active", "var(--accent)"]]) {
            const marker = svg("marker", {id: "rg-" + name + "-" + id, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: "auto"});
            marker.append(svg("path", {d: "M 0 0.7 L 7.2 4 L 0 7.3 Z", fill: color}));
            defs.append(marker);
        }
        lines.append(defs);
        const wires = svg("g");
        const draft = svg("path", {class: "rg-draft", "aria-hidden": "true"});
        draft.style.display = "none";
        lines.append(wires, draft);
        const cardLayer = html("div", "rg-cards");
        world.append(lines, cardLayer);
        const cut = html("button", "rg-cut");
        cut.type = "button";
        cut.hidden = true;
        viewport.append(world, cut);
        container.append(viewport);

        let project = {nodes: [], edges: [], actions: []};
        let selected = null;
        let executing = null;
        let nodesById = new Map();
        let cards = new Map();
        const collapsed = new Set(), layout = new Map();
        let selectionPath = [], draggingStep = null;
        let scale = 1, panX = 0, panY = 0, fitted = true, overview = 1;
        let fitOnRender = true;
        let connecting = null, lastPoint = null, gesture = null, chosenEdge = null;
        let frames = [];

        function toWorld(clientX, clientY) {
            const bounds = viewport.getBoundingClientRect();
            return {x: (clientX - bounds.left - panX) / scale, y: (clientY - bounds.top - panY) / scale};
        }

        function notifyZoom() {
            if (api.onZoom) api.onZoom(Math.round(scale * 100));
        }

        function applyView() {
            world.style.transform = "translate(" + panX + "px," + panY + "px) scale(" + scale + ")";
        }

        function fit(revealId) {
            const w = viewport.clientWidth, h = viewport.clientHeight;
            if (w < 2 || h < 2) { fitOnRender = true; return; }
            let minX = 0, maxX = WIDTH, minY = 0, maxY = HEIGHT;
            if (project.nodes.length) {
                const boxes = project.nodes.map(cardPosition);
                minX = Math.min(...boxes.map(b => b.x));
                minY = Math.min(...boxes.map(b => b.y));
                maxX = Math.max(...boxes.map(b => b.x + b.width));
                maxY = Math.max(...boxes.map(b => b.y + b.height));
            }
            if (project.edges.length) {
                const bounds = wires.getBBox();
                minX = Math.min(minX, bounds.x);
                minY = Math.min(minY, bounds.y);
                maxX = Math.max(maxX, bounds.x + bounds.width);
                maxY = Math.max(maxY, bounds.y + bounds.height);
            }
            const border = Math.min(42, w * .063, h * .12);
            overview = Math.min(1, (w - 2 * border) / (maxX - minX), (h - 2 * border) / (maxY - minY));
            if (revealId && overview < .65) return focusNode(revealId);
            scale = overview;
            panX = (w - (maxX - minX) * scale) / 2 - minX * scale;
            panY = (h - (maxY - minY) * scale) / 2 - minY * scale;
            fitted = true;
            fitOnRender = false;
            applyView();
            notifyZoom();
        }

        function zoomBy(factor, localX = viewport.clientWidth / 2, localY = viewport.clientHeight / 2) {
            const next = Math.min(2.5, Math.max(Math.min(.15, overview), scale * Number(factor)));
            if (!Number.isFinite(next) || next === scale) return;
            const ratio = next / scale;
            panX = localX - (localX - panX) * ratio;
            panY = localY - (localY - panY) * ratio;
            scale = next;
            fitted = false;
            applyView();
            notifyZoom();
        }

        function axes(excludeId) {
            const flows = project.nodes.filter(n => n.id !== excludeId && layout.get(n.id).width > WIDTH);
            return {
                x: axis(flows.map(n => [n.x, layout.get(n.id).width]), WIDTH),
                y: axis(flows.map(n => [n.y, layout.get(n.id).height]), HEIGHT)
            };
        }

        function placeCards() {
            layout.clear();
            for (const [id, card] of cards) {
                const width = card.offsetWidth, height = card.offsetHeight;
                layout.set(id, {width, height, port: PORT_Y + (height - HEIGHT) / 2});
            }
            const {x, y} = axes();
            for (const node of project.nodes) {
                const box = layout.get(node.id), card = cards.get(node.id);
                box.x = x.project(node.x);
                box.y = y.project(node.y + HEIGHT / 2) - box.height / 2;
                card.style.left = box.x + "px";
                card.style.top = box.y + "px";
                card.style.setProperty("--port-y", box.port - 1 + "px");
            }
        }

        function logicalPosition(point, excludeId) {
            const {x, y} = axes(excludeId);
            return {x: Math.round(x.invert(point.x)), y: Math.round(y.invert(point.y + HEIGHT / 2) - HEIGHT / 2)};
        }

        function cardPosition(node) {
            const box = layout.get(node.id);
            if (gesture?.type === "move" && gesture.nodeId === node.id && gesture.current) return {...box, ...gesture.current};
            return box;
        }

        function focusNode(id) {
            const node = nodesById.get(id);
            const w = viewport.clientWidth, h = viewport.clientHeight;
            if (!node || !w || !h) return;
            const box = cardPosition(node), card = cards.get(id);
            const inner = card.querySelector(".rg-inner-selected");
            const control = inner?.matches("button") ? inner : (inner || card).querySelector(".rg-card-body, .rg-flow-nested");
            const offset = (control.getBoundingClientRect().top - card.getBoundingClientRect().top) / scale;
            // A very tall loop should reveal the selected row at a readable
            // scale. Explicit Fit still gives an overview of the full program.
            const margin = Math.min(24, w * .06, h * .08);
            scale = Math.min(Math.max(scale, 1), (w - 2 * margin) / box.width, Math.max(1, (h - 2 * margin) / box.height));
            const half = Math.min(box.height / 2, (h / 2 - margin) / scale);
            const center = Math.max(half, Math.min(box.height - half, offset + control.offsetHeight / 2));
            panX = w / 2 - (box.x + box.width / 2) * scale;
            panY = h / 2 - (box.y + center) * scale;
            fitted = false;
            fitOnRender = false;
            applyView();
            notifyZoom();
            control.focus({preventScroll: true});
        }

        function anchor(connection) {
            const node = nodesById.get(connection.id);
            if (!node) return null;
            const p = cardPosition(node);
            return {x: p.x + (connection.side === "out" ? p.width + 4 : -5), y: p.y + p.port};
        }

        function updateDraft() {
            const a = connecting && anchor(connecting);
            if (!a || !lastPoint) { draft.style.display = "none"; return; }
            draft.style.display = "";
            draft.setAttribute("d", connecting.side === "out" ? pathBetween(a, lastPoint) : pathBetween(lastPoint, a));
        }

        function setConnection(port) {
            connecting = port;
            viewport.classList.toggle("rg-connecting", !!port);
            cardLayer.querySelectorAll(".rg-port").forEach(btn => {
                const n = btn.closest(".rg-card")._nodeId;
                btn.classList.toggle("rg-port-armed", !!port && port.id === n && port.side === btn.dataset.side);
            });
            updateDraft();
        }

        function usePort(port) {
            if (connecting && port.id !== connecting.id && port.side !== connecting.side) {
                const from = port.side === "out" ? port.id : connecting.id;
                const to = port.side === "in" ? port.id : connecting.id;
                setConnection(null);
                if (api.onConnect) api.onConnect(from, to);
            } else if (connecting && port.id === connecting.id && port.side === connecting.side) {
                setConnection(null);
            } else {
                lastPoint = anchor(port);
                setConnection(port);
            }
        }

        function drawEdges() {
            const fragment = document.createDocumentFragment();
            const boxes = project.nodes.map(cardPosition), lanes = [];
            cut.hidden = !chosenEdge;
            for (const [id, card] of cards)
                card.classList.toggle("rg-endpoint", id === chosenEdge?.from || id === chosenEdge?.to);
            // Give forward connections the inner lanes. Return paths then cross
            // near a port rather than through the middle of a selectable wire.
            const edges = project.edges.map(edge => ({edge,
                a: anchor({id: edge.from, side: "out"}), b: anchor({id: edge.to, side: "in"})
            }));
            edges.sort((u, v) => Number(u.a.x > u.b.x) - Number(v.a.x > v.b.x));
            for (const {edge, a, b} of edges) {
                const active = chosenEdge && chosenEdge.from === edge.from && chosenEdge.to === edge.to;
                const group = svg("g", {class: "rg-connection" + (active ? " rg-chosen" : "")});
                const d = route(a, b, boxes, lanes);
                const fromTitle = cards.get(edge.from).querySelector(".rg-card-body").title;
                const toTitle = cards.get(edge.to).querySelector(".rg-card-body").title;
                const hit = svg("path", {d, class: "rg-wire-hit", role: "button", tabindex: 0, "aria-label": "选择连线，从" + fromTitle + "到" + toTitle});
                const wire = svg("path", {d, class: "rg-wire", "marker-end": "url(#rg-" + (active ? "active" : "wire") + "-" + id + ")"});
                group.append(svg("path", {d, class: "rg-bridge"}), hit, wire);
                const selectEdge = event => {
                    event.stopPropagation();
                    setConnection(null);
                    chosenEdge = edge;
                    drawEdges();
                    cut.focus({preventScroll: true});
                };
                const disconnect = event => {
                    event.preventDefault();
                    event.stopPropagation();
                    chosenEdge = null;
                    if (api.onDisconnect) api.onDisconnect(edge.from, edge.to);
                    drawEdges();
                    cards.get(edge.from)?.querySelector(".rg-out")?.focus({preventScroll: true});
                };
                hit.addEventListener("click", selectEdge);
                hit.addEventListener("keydown", event => {
                    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectEdge(event); }
                    else if (event.key === "Delete") disconnect(event);
                });
                if (active) {
                    cut.textContent = "断开连接 · " + api.blockName(nodesById.get(edge.from)) + " → " + api.blockName(nodesById.get(edge.to));
                    cut.title = fromTitle + " → " + toTitle;
                    cut.onclick = disconnect;
                    cut.onkeydown = event => { if (event.key === "Delete") disconnect(event); };
                }
                fragment.append(group);
            }
            wires.replaceChildren(fragment);
            updateDraft();
        }

        function makePort(node, side, title) {
            const port = html("button", "rg-port rg-" + side);
            port.type = "button"; port.dataset.side = side;
            port.setAttribute("aria-label", title + (side === "in" ? "的输入端" : "的输出端"));
            port.title = side === "in" ? "连接上一步" : "连接下一步";
            port.addEventListener("click", event => {
                event.stopPropagation();
                if (event.detail === 0) usePort({id: node.id, side});
            });
            return port;
        }

        function ordinaryBlock(node) {
            const def = TYPES[node.type];
            const main = html("button", "rg-card-body");
            main.type = "button";
            const header = html("span", "rg-card-head");
            const label = html("span", "rg-label");
            const module = node.type === "call_module" && project.modules?.find(m => m.id === node.params.module_id);
            const course = module?.courseId && module.kind !== "python" ? module : null;
            const python = module?.kind === "python";
            label.textContent = course || python ? window.RobanControls.resourceName(project.modules, module) : def.title;
            header.append(icon(node.type), label);
            const meta = html("span", "rg-meta");
            const params = course ? ["动作组 · " + (course.nodes.length - 1) + " 步"] : python ? ["Python 函数"] :
                blockText(node, project.actions || [], project.modules || []);
            for (const param of params) {
                const el = html("span", "rg-param");
                el.textContent = param;
                meta.append(el);
            }
            main.title = [label.textContent, ...params].join(" · ");
            main.append(header, meta);
            main.addEventListener("click", event => {
                if (event.detail === 0 && api.onSelect) api.onSelect(node.id);
            });
            return main;
        }

        function toggle({id, path}) {
            if (!api.onSelect(id, path)) return;
            const key = JSON.stringify([id, path]);
            if (collapsed.has(key)) collapsed.delete(key);
            else collapsed.add(key);
            render(project, selected, selectionPath, true);
            fit(id);
            const owner = path.length ? cards.get(id).querySelector(".rg-inner-selected") : cards.get(id);
            owner?.querySelector(".rg-flow-fold")?.focus({preventScroll: true});
        }

        function makeCard(node) {
            const card = html("div", "rg-card rg-" + node.type);
            card._nodeId = node.id; card.dataset.nodeId = String(node.id);
            card.classList.toggle("rg-executing", node.id === executing);
            if (window.RobanCore.branchKeys(node.type).length) {
                card.classList.add("rg-container");
                const flow = window.RobanFlowCard.build(node, project, {api, icon, collapsed, toggle});
                card.append(flow.card);
                card._refresh = flow.refresh;
            } else card.append(ordinaryBlock(node));
            const main = card.querySelector(".rg-card-body");
            main.addEventListener("keydown", event => {
                if (event.key === "Enter" && event.shiftKey && api.onEdit) {
                    event.preventDefault(); api.onEdit(node.id);
                }
            });
            if (node.type !== "start") card.append(makePort(node, "in", main.title));
            card.append(makePort(node, "out", main.title));
            return card;
        }

        function markSelection() {
            for (const [id, card] of cards) {
                card.classList.toggle("rg-selected", id === selected);
                card.querySelector(".rg-card-body").setAttribute("aria-pressed", String(id === selected && !selectionPath.length));
                for (const row of card.querySelectorAll("[data-step]")) {
                    const active = id === selected && window.RobanFlow.samePath(row._location.path, selectionPath);
                    row.classList.toggle("rg-inner-selected", active);
                    const control = row.matches("button") ? row : row.querySelector(".rg-flow-nested");
                    control.setAttribute("aria-pressed", String(active));
                }
            }
        }

        // Committing a field can happen between pointerdown and click. Keep the
        // controls mounted until the structure of a branch actually changes.
        function updateValues(next) {
            project = next;
            for (const node of project.nodes) {
                const previous = nodesById.get(node.id);
                nodesById.set(node.id, node);
                if (JSON.stringify(previous.params) === JSON.stringify(node.params)) continue;
                const card = cards.get(node.id);
                if (card._refresh) {
                    card._refresh(next);
                    const title = card.querySelector(".rg-card-body").title;
                    for (const port of card.querySelectorAll(".rg-port"))
                        port.setAttribute("aria-label", title + (port.dataset.side === "in" ? "的输入端" : "的输出端"));
                } else {
                    const replacement = makeCard(node);
                    card.replaceWith(replacement);
                    cards.set(node.id, replacement);
                }
            }
            placeCards();
            markSelection();
            drawEdges();
            if (fitted) fit();
        }

        function render(next, selectedId, path = [], rebuild = false) {
            selected = selectedId;
            selectionPath = path;
            for (let i = 0; i < path.length; i += 2) {
                const unfolded = collapsed.delete(JSON.stringify([selected, path.slice(0, i)]));
                if (unfolded) rebuild = true;
            }
            if (next === project && !rebuild) { markSelection(); return; }
            if (next !== project) {
                if (gesture && viewport.hasPointerCapture(gesture.pointer)) viewport.releasePointerCapture(gesture.pointer);
                gesture = null;
                viewport.classList.remove("rg-panning");
                setConnection(null);
                chosenEdge = null;
                frames = [];
            }
            project = next || {nodes: [], edges: [], actions: []};
            nodesById = new Map(project.nodes.map(n => [n.id, n]));
            cards = new Map();
            const focused = document.activeElement;
            const focusData = focused && cardLayer.contains(focused) && {
                id: focused.closest(".rg-card")?._nodeId, side: focused.dataset.side,
                count: focused.matches(".rg-count"), row: focused.closest("[data-step]")?._location.path
            };
            const fragment = document.createDocumentFragment();
            for (const n of project.nodes) {
                const el = makeCard(n); cards.set(n.id, el); fragment.append(el);
            }
            cardLayer.replaceChildren(fragment);
            markSelection();
            placeCards();
            const restoreCount = focusData?.count && focusData.id === selected &&
                window.RobanFlow.samePath(focusData.row || [], selectionPath);
            if (focusData && cards.has(focusData.id) && (!focusData.count || restoreCount)) {
                const card = cards.get(focusData.id);
                const row = focusData.row && Array.from(card.querySelectorAll("[data-step]")).find(el =>
                    window.RobanFlow.samePath(el._location.path, focusData.row));
                const el = restoreCount ? (row || card).querySelector(".rg-count") :
                    row || card.querySelector(focusData.side ? ".rg-" + focusData.side : ".rg-card-body");
                if (el) el.focus({preventScroll: true});
            }
            if (chosenEdge && !project.edges.some(e => e.from === chosenEdge.from && e.to === chosenEdge.to)) chosenEdge = null;
            if (connecting) setConnection(nodesById.has(connecting.id) ? connecting : null);
            drawEdges();
            if ((fitOnRender || fitted) && project.nodes.length) fit(selectionPath.length ? selected : null);
        }

        function portInfo(el) {
            const port = el && el.closest && el.closest(".rg-port");
            if (!port || !viewport.contains(port)) return null;
            return {id: port.closest(".rg-card")._nodeId, side: port.dataset.side};
        }

        function capture(event) {
            try { viewport.setPointerCapture(event.pointerId); } catch (_) {}
        }

        viewport.addEventListener("pointerdown", event => {
            if (gesture || (event.button !== 0 && event.button !== 1)) return;
            if (event.target.closest(".rg-connection, .rg-cut, .rg-flow input, .rg-flow button:not(.rg-card-body), [data-step]") &&
                event.button !== 1) return;
            const port = portInfo(event.target);
            const card = event.target.closest(".rg-card");
            const common = {pointer: event.pointerId, x: event.clientX, y: event.clientY, dragged: false};
            if (port && event.button === 0) {
                event.preventDefault(); capture(event);
                gesture = {...common, type: "wire", port, armedBefore: connecting};
                lastPoint = toWorld(event.clientX, event.clientY);
                if (!connecting) setConnection(port);
            } else if (card && event.button === 0) {
                const node = nodesById.get(card._nodeId);
                chosenEdge = null; setConnection(null); drawEdges();
                if (api.onSelect && !api.onSelect(node.id)) return;
                gesture = {...common, type: "move", nodeId: node.id, start: cardPosition(node)};
                capture(event);
            } else {
                chosenEdge = null; setConnection(null); drawEdges();
                gesture = {...common, type: "pan", px: panX, py: panY};
                capture(event);
                viewport.focus({preventScroll: true});
            }
        });

        viewport.addEventListener("pointermove", event => {
            if (connecting) { lastPoint = toWorld(event.clientX, event.clientY); updateDraft(); }
            if (!gesture || event.pointerId !== gesture.pointer) return;
            const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
            if (!gesture.dragged && Math.hypot(dx, dy) < 4) return;
            gesture.dragged = true;
            if (gesture.type === "pan") {
                fitted = false; panX = gesture.px + dx; panY = gesture.py + dy;
                viewport.classList.add("rg-panning"); applyView();
            } else if (gesture.type === "move") {
                const pos = {x: Math.round(gesture.start.x + dx / scale), y: Math.round(gesture.start.y + dy / scale)};
                gesture.current = pos;
                const card = cards.get(gesture.nodeId);
                card.style.left = pos.x + "px"; card.style.top = pos.y + "px";
                card.classList.add("rg-moving");
                if (nodesById.get(gesture.nodeId).type !== "start")
                    dropTarget(document.elementFromPoint(event.clientX, event.clientY), event.clientY);
                drawEdges();
            }
        });

        viewport.addEventListener("pointerup", event => {
            if (!gesture || event.pointerId !== gesture.pointer) return;
            const previous = gesture;
            gesture = null;
            if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
            viewport.classList.remove("rg-panning");
            if (previous.type === "wire") {
                const target = portInfo(document.elementFromPoint(event.clientX, event.clientY));
                if (previous.dragged) {
                    if (target && connecting && target.side !== connecting.side && target.id !== connecting.id) usePort(target);
                    else setConnection(null);
                } else if (previous.armedBefore) {
                    usePort(previous.port);
                }
                return;
            }
            if (previous.type === "move") {
                if (previous.dragged && previous.current) {
                    fitted = false; frames = [];
                    const dest = dropTarget(document.elementFromPoint(event.clientX, event.clientY), event.clientY);
                    clearDrop();
                    if (dest && nodesById.get(previous.nodeId).type !== "start") {
                        if (!api.onMoveInto({id: previous.nodeId, path: []}, dest)) render(project, selected, selectionPath, true);
                    } else {
                        const point = logicalPosition(previous.current, previous.nodeId);
                        if (api.onMove) api.onMove(previous.nodeId, point.x, point.y);
                    }
                    cards.get(previous.nodeId)?.classList.remove("rg-moving");
                } else {
                    const last = frames[0], now = performance.now();
                    if (scale < .65 && cards.get(previous.nodeId).classList.contains("rg-container")) focusNode(previous.nodeId);
                    if (last && now - last.time < 450 && last.id === previous.nodeId &&
                        Math.hypot(event.clientX - last.x, event.clientY - last.y) < 10) {
                        frames = [];
                        if (api.onEdit) api.onEdit(previous.nodeId);
                    } else frames = [{id: previous.nodeId, time: now, x: event.clientX, y: event.clientY}];
                }
            }
        });

        viewport.addEventListener("pointercancel", event => {
            if (!gesture || event.pointerId !== gesture.pointer) return;
            gesture = null; setConnection(null); viewport.classList.remove("rg-panning");
            clearDrop();
            render(project, selected, selectionPath, true);
        });
        viewport.addEventListener("keydown", event => {
            if (event.key === "Escape") { setConnection(null); chosenEdge = null; drawEdges(); }
        });
        viewport.addEventListener("wheel", event => {
            event.preventDefault();
            const bounds = viewport.getBoundingClientRect();
            zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - bounds.left, event.clientY - bounds.top);
        }, {passive: false});
        function clearDrop() {
            for (const el of cardLayer.querySelectorAll(".rg-over, .rg-before, .rg-after"))
                el.classList.remove("rg-over", "rg-before", "rg-after");
        }
        function dropTarget(target, clientY) {
            clearDrop();
            const region = target?.closest(".rg-branch");
            if (!region || !cardLayer.contains(region)) return null;
            region.classList.add("rg-over");
            const row = target.closest("[data-step]");
            if (row?.parentElement !== region) return region._destination;
            const bounds = row.getBoundingClientRect();
            const after = clientY > bounds.top + bounds.height / 2;
            row.classList.add(after ? "rg-after" : "rg-before");
            return {...region._destination, index: Number(row.dataset.step) + Number(after)};
        }
        viewport.addEventListener("dragstart", event => {
            const row = event.target.closest("[data-step]");
            if (!row) return;
            draggingStep = row._location;
            event.dataTransfer.setData("application/x-roban-step", "move");
            event.dataTransfer.effectAllowed = "move";
        });
        viewport.addEventListener("dragend", () => { clearDrop(); draggingStep = null; });
        viewport.addEventListener("dragleave", event => {
            if (!viewport.contains(event.relatedTarget)) clearDrop();
        });
        viewport.addEventListener("dragover", event => {
            if (!draggingStep && !Array.from(event.dataTransfer.types).includes("application/x-roban-block")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = draggingStep ? "move" : "copy";
            dropTarget(event.target, event.clientY);
        });
        viewport.addEventListener("drop", event => {
            const dest = dropTarget(event.target, event.clientY);
            clearDrop();
            const pos = toWorld(event.clientX, event.clientY);
            const point = logicalPosition({x: pos.x - WIDTH / 2, y: pos.y - HEIGHT / 2});
            if (draggingStep) {
                event.preventDefault();
                const from = draggingStep;
                draggingStep = null;
                if (dest) api.onMoveInto(from, dest);
                else api.onLift(from, point);
                return;
            }
            const type = event.dataTransfer.getData("application/x-roban-block");
            if (!TYPES[type]) return;
            event.preventDefault();
            if (!dest) fitted = false;
            if (api.onAdd) api.onAdd(type, point.x, point.y, dest);
        });
        if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { if (fitted && project.nodes.length) fit(); }).observe(viewport);
        applyView();
        function setExecuting(id) {
            cards.get(executing)?.classList.remove("rg-executing");
            executing = id;
            cards.get(executing)?.classList.add("rg-executing");
        }
        return {render, updateValues, fit, focusNode, zoomBy, setExecuting,
            clearFolds() { collapsed.clear(); },
            resetZoom() { zoomBy(1 / scale); }};
    }

    window.RobanGraph = {mount, cardWidth: WIDTH};
})();
