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
        wait: {title: "等待", icon: '<circle cx="10" cy="10" r="7"/><path d="M10 5.8v4.7l3 1.8"/>'},
        repeat: {title: "重复模块", icon: '<path d="M3 9a7 7 0 1 1 0 5M3 4v5h5"/>'},
        if_bool: {title: "感知条件", icon: '<path d="m10 2 8 8-8 8-8-8zM10 6v5m0 3h.01"/>'},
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
            case "repeat": return [p.count + " 次", modules.find(m => m.id === p.module_id)?.name || "跳过"];
            case "if_bool": {
                const source = p.topic || modules.find(m => m.id === p.condition_id)?.name;
                return [source, p.condition_id || p.samples > 1
                    ? (p.consecutive ?? 1) + " / " + (p.samples ?? 1) + " 次"
                    : seconds(p.timeout_ms) + " 超时"];
            }
            case "wait": return [seconds(p.duration_ms)];
            case "call_module": return [modules.find(m => m.id === p.module_id)?.name || "选择模块"];
            case "call_action": {
                const action = actions.find(item => item.id === p.action_id);
                return [action ? action.name : "选择动作"];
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
        viewport.append(world);
        container.append(viewport);

        let project = {nodes: [], edges: [], actions: []};
        let selected = null;
        let executing = null;
        let nodesById = new Map();
        let cards = new Map();
        let scale = 1, panX = 0, panY = 0, fitted = true;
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

        function fit() {
            const w = viewport.clientWidth, h = viewport.clientHeight;
            if (w < 2 || h < 2) { fitOnRender = true; return; }
            let minX = 0, maxX = WIDTH, minY = 0, maxY = HEIGHT;
            if (project.nodes.length) {
                minX = Math.min(...project.nodes.map(n => number(n.x)));
                minY = Math.min(...project.nodes.map(n => number(n.y)));
                maxX = Math.max(...project.nodes.map(n => number(n.x) + WIDTH));
                maxY = Math.max(...project.nodes.map(n => number(n.y) + HEIGHT));
            }
            const border = Math.min(42, w * .063, h * .12);
            scale = Math.min(1, Math.max(.15, Math.min((w - 2 * border) / (maxX - minX), (h - 2 * border) / (maxY - minY))));
            panX = (w - (maxX - minX) * scale) / 2 - minX * scale;
            panY = (h - (maxY - minY) * scale) / 2 - minY * scale;
            fitted = true;
            fitOnRender = false;
            applyView();
            notifyZoom();
        }

        function zoomBy(factor, localX = viewport.clientWidth / 2, localY = viewport.clientHeight / 2) {
            const next = Math.min(2.5, Math.max(.15, scale * Number(factor)));
            if (!Number.isFinite(next) || next === scale) return;
            const ratio = next / scale;
            panX = localX - (localX - panX) * ratio;
            panY = localY - (localY - panY) * ratio;
            scale = next;
            fitted = false;
            applyView();
            notifyZoom();
        }

        function cardPosition(node) {
            if (gesture && gesture.type === "move" && gesture.nodeId === node.id && gesture.current) return gesture.current;
            return {x: number(node.x), y: number(node.y)};
        }

        function focusNode(id) {
            const node = nodesById.get(id);
            const w = viewport.clientWidth, h = viewport.clientHeight;
            if (!node || !w || !h) return;
            const position = cardPosition(node);
            // An overview can shrink a long program to 15%. Reveal one readable card.
            const margin = Math.min(24, w * .06, h * .08);
            scale = Math.min(Math.max(scale, 1), (w - 2 * margin) / WIDTH, (h - 2 * margin) / HEIGHT);
            panX = w / 2 - (position.x + WIDTH / 2) * scale;
            panY = h / 2 - (position.y + HEIGHT / 2) * scale;
            fitted = false;
            fitOnRender = false;
            applyView();
            notifyZoom();
            cards.get(id).querySelector(".rg-card-body").focus({preventScroll: true});
        }

        function anchor(connection) {
            const node = nodesById.get(connection.id);
            if (!node) return null;
            const p = cardPosition(node);
            return {x: p.x + (connection.side === "out" ? WIDTH + 4 : -5), y: p.y + PORT_Y};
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
            for (const edge of project.edges || []) {
                const a = anchor({id: edge.from, side: "out"}), b = anchor({id: edge.to, side: "in"});
                if (!a || !b) continue;
                const active = chosenEdge && chosenEdge.from === edge.from && chosenEdge.to === edge.to;
                const group = svg("g", {class: "rg-connection" + (active ? " rg-chosen" : "")});
                const d = pathBetween(a, b);
                const fromTitle = cards.get(edge.from).querySelector(".rg-card-body").title;
                const toTitle = cards.get(edge.to).querySelector(".rg-card-body").title;
                const hit = svg("path", {d, class: "rg-wire-hit", role: "button", tabindex: 0, "aria-label": "选择连线，从" + fromTitle + "到" + toTitle});
                const wire = svg("path", {d, class: "rg-wire", "marker-end": "url(#rg-" + (active ? "active" : "wire") + "-" + id + ")"});
                group.append(hit, wire);
                const selectEdge = event => {
                    event.stopPropagation();
                    setConnection(null);
                    chosenEdge = edge;
                    drawEdges();
                    const btn = wires.querySelector(".rg-cut");
                    if (btn) btn.focus({preventScroll: true});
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
                    const cut = svg("g", {class: "rg-cut", role: "button", tabindex: 0, "aria-label": "断开连接"});
                    const middle = b.x < a.x && Math.abs(b.y - a.y) < 92 ? Math.min(a.y, b.y) - 88 : (a.y + b.y) / 2;
                    cut.setAttribute("transform", "translate(" + (a.x + b.x) / 2 + " " + middle + ")");
                    cut.append(svg("circle", {r: 11}), svg("path", {d: "m-3.2 -3.2 6.4 6.4m0 -6.4 -6.4 6.4"}));
                    const title = svg("title"); title.textContent = "断开连接"; cut.append(title);
                    cut.addEventListener("click", disconnect);
                    cut.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " " || event.key === "Delete") disconnect(event); });
                    group.append(cut);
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

        function makeCard(node) {
            const def = TYPES[node.type] || {title: node.type, icon: ""};
            const card = html("div", "rg-card rg-" + (TYPES[node.type] ? node.type : "unknown"));
            card._nodeId = node.id; card.dataset.nodeId = String(node.id);
            card.classList.toggle("rg-selected", node.id === selected);
            card.classList.toggle("rg-executing", node.id === executing);
            const p = cardPosition(node);
            card.style.left = p.x + "px"; card.style.top = p.y + "px";
            const main = html("button", "rg-card-body");
            main.type = "button";
            main.setAttribute("aria-pressed", node.id === selected ? "true" : "false");
            const header = html("span", "rg-card-head");
            const icon = svg("svg", {class: "rg-icon", viewBox: "0 0 20 20", "aria-hidden": "true"});
            icon.innerHTML = def.icon;
            const label = html("span", "rg-label");
            const module = node.type === "call_module" && project.modules?.find(m => m.id === node.params.module_id);
            const course = module?.courseId && module.kind !== "python" ? module : null;
            const python = module?.kind === "python";
            label.textContent = course || python ? module.name : def.title;
            header.append(icon, label);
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
            main.addEventListener("keydown", event => {
                if (event.key === "Enter" && event.shiftKey && api.onEdit) {
                    event.preventDefault(); api.onEdit(node.id);
                }
            });
            card.append(main);
            if (node.type !== "start") card.append(makePort(node, "in", main.title));
            card.append(makePort(node, "out", main.title));
            return card;
        }

        function render(next, selectedId) {
            if (next !== project) {
                if (gesture && viewport.hasPointerCapture(gesture.pointer)) viewport.releasePointerCapture(gesture.pointer);
                gesture = null;
                viewport.classList.remove("rg-panning");
                setConnection(null);
                chosenEdge = null;
                frames = [];
            }
            project = next || {nodes: [], edges: [], actions: []};
            selected = selectedId;
            nodesById = new Map(project.nodes.map(n => [n.id, n]));
            cards = new Map();
            const focused = document.activeElement;
            const focusData = focused && cardLayer.contains(focused) && {
                id: focused.closest(".rg-card")?._nodeId, side: focused.dataset.side
            };
            const fragment = document.createDocumentFragment();
            for (const n of project.nodes) {
                const el = makeCard(n); cards.set(n.id, el); fragment.append(el);
            }
            cardLayer.replaceChildren(fragment);
            if (focusData && cards.has(focusData.id)) {
                const el = cards.get(focusData.id).querySelector(focusData.side ? ".rg-" + focusData.side : ".rg-card-body");
                if (el) el.focus({preventScroll: true});
            }
            if (chosenEdge && !project.edges.some(e => e.from === chosenEdge.from && e.to === chosenEdge.to)) chosenEdge = null;
            if (connecting) setConnection(nodesById.has(connecting.id) ? connecting : null);
            drawEdges();
            if (fitOnRender && project.nodes.length) fit();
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
            if (event.target.closest(".rg-connection") && event.button !== 1) return;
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
                gesture = {...common, type: "move", nodeId: node.id, start: cardPosition(node)};
                capture(event);
                if (api.onSelect) api.onSelect(node.id);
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
                    if (api.onMove) api.onMove(previous.nodeId, previous.current.x, previous.current.y);
                    cards.get(previous.nodeId)?.classList.remove("rg-moving");
                } else {
                    const last = frames[0], now = performance.now();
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
            render(project, selected);
        });
        viewport.addEventListener("keydown", event => {
            if (event.key === "Escape") { setConnection(null); chosenEdge = null; drawEdges(); }
        });
        viewport.addEventListener("wheel", event => {
            event.preventDefault();
            const bounds = viewport.getBoundingClientRect();
            zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - bounds.left, event.clientY - bounds.top);
        }, {passive: false});
        viewport.addEventListener("dragover", event => {
            if (!Array.from(event.dataTransfer.types).includes("application/x-roban-block")) return;
            event.preventDefault(); event.dataTransfer.dropEffect = "copy";
        });
        viewport.addEventListener("drop", event => {
            const type = event.dataTransfer.getData("application/x-roban-block");
            if (!TYPES[type]) return;
            event.preventDefault();
            const pos = toWorld(event.clientX, event.clientY);
            fitted = false;
            if (api.onAdd) api.onAdd(type, Math.round(pos.x - WIDTH / 2), Math.round(pos.y - HEIGHT / 2));
        });
        if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { if (fitted && project.nodes.length) fit(); }).observe(viewport);
        applyView();
        function setExecuting(id) {
            cards.get(executing)?.classList.remove("rg-executing");
            executing = id;
            cards.get(executing)?.classList.add("rg-executing");
        }
        return {render, fit, focusNode, zoomBy, setExecuting, resetZoom() { zoomBy(1 / scale); }};
    }

    window.RobanGraph = {mount, cardWidth: WIDTH};
})();
