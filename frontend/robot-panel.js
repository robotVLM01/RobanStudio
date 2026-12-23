(() => {
    "use strict";

    const labels = {
        idle: "已连接", connecting: "正在连接", uploading: "正在上传", running: "执行中",
        stopping: "正在停止", stopped: "已停止", completed: "已完成", failed: "执行失败", unknown: "状态未知"
    };
    const activeStates = new Set(["uploading", "running", "stopping", "unknown"]);

    function mount({getProject, getProgram, prepareRun, setExecuting}) {
        const el = name => document.getElementById("robot-" + name);
        const offline = location.protocol === "file:";
        const dialog = el("dialog");
        const stops = [el("stop"), el("dialog-stop")];
        const host = el("host"), user = el("user"), port = el("port"), password = el("password");
        let status = null, pending = "", available = false, actionError = "", requestId = 0;
        let projectRef = null, projectHash = null, pollTimer;
        let targetEdited = false;

        function display(element, value) {
            if (element.textContent !== value) element.textContent = value;
        }

        function render() {
            const state = status?.state || "idle";
            const active = activeStates.has(state);
            const locked = !!status?.targetLocked || active || state === "connecting" || !!pending;
            const sameProject = !!projectHash && projectHash === status?.projectHash;
            const nodeId = available && sameProject && state === "running" ? status.nodeId : null;
            setExecuting(nodeId || null);

            let title, detail = "";
            if (offline) {
                title = "离线编辑";
            } else if (!available) {
                title = status && active ? "执行状态未知" : "服务未连接";
                detail = "打开机器人连接设置查看启动方式";
            } else {
                title = labels[state] || "状态未知";
                if (state === "idle" && !status.connected) title = "未连接";
                if (state === "failed" && !status.connected) title = "连接失败";
                const node = nodeId && getProject().nodes.find(n => n.id === nodeId);
                if (node) {
                    let name;
                    if (node.type === "call_action")
                        name = getProject().actions.find(a => a.id === node.params.action_id)?.name;
                    if (node.type === "call_module")
                        name = getProject().modules?.find(m => m.id === node.params.module_id)?.name;
                    const types = {move_joint: "关节转到", pose: "同步姿态", wait: "等待", repeat: "循环", if_bool: "如果…否则"};
                    detail = (name || types[node.type] || node.type) + " · " + nodeId;
                } else if (state === "unknown") {
                    detail = "连接中断，请在连接设置中重新连接，确认任务状态";
                } else if (state === "failed") {
                    detail = status.message || "";
                } else {
                    detail = status.target || "";
                }
            }
            if (pending === "connect") title = "正在连接";
            if (pending === "run") title = "正在提交";
            if (pending === "stop") title = "正在请求停止";
            display(el("state"), title);
            const message = state === "unknown" || !available ? detail : actionError || detail;
            display(el("detail"), message);
            el("detail").title = message;
            display(el("snapshot"), active && status.projectHash && projectHash && !sameProject ? "画布已更改，与提交版本不同" : "");
            el("state").dataset.state = offline || !available ? "offline" : state === "idle" && !status?.connected ? "disconnected" : state;
            el("settings").setAttribute("aria-label", "经典 Roban，" + title + "，打开机器人连接设置");
            const needsHelp = offline || !available;
            el("form").hidden = needsHelp;
            el("service-help").hidden = !needsHelp;
            host.disabled = user.disabled = port.disabled = password.disabled = locked;
            const canConnect = available && !pending && (!active || state === "unknown") && state !== "connecting";
            el("connect").disabled = !canConnect;
            display(el("connect"), status?.connected || state === "unknown" ? "重新连接" : "连接机器人");
            display(el("connection-status"), [status?.target, status?.message, actionError].filter(Boolean).join(" · "));
            const log = Array.isArray(status?.logs) ? status.logs.join("\n") : "";
            el("log").hidden = !log;
            display(el("log-lines"), log);
            const program = getProgram();
            el("run").disabled = !available || !status?.connected || !!pending || active || state === "connecting" || !(program?.ordered.length > 1) || !!program?.unresolved?.length;
            el("run").title = program?.unresolved?.length ? "未选择执行函数：" + program.unresolved.join("、") : status?.target ? "在 " + status.target + " 上运行当前主程序" : "先连接机器人";
            for (const stop of stops) {
                stop.disabled = !available || !!pending || !status?.runId || !["uploading", "running", "unknown"].includes(state);
                stop.title = "停止当前机器人任务";
                stop.hidden = !active && pending !== "run";
            }
            display(el("dialog-stop"), pending === "stop" || state === "stopping" ? "正在停止…" : "停止当前任务");
        }

        function projectChanged() {
            const project = getProject();
            if (projectRef === project) { render(); return; }
            projectRef = project;
            projectHash = null;
            render();
            if (offline || !window.crypto?.subtle) return;
            const bytes = new TextEncoder().encode(JSON.stringify(project));
            crypto.subtle.digest("SHA-256", bytes).then(buffer => {
                if (project !== projectRef) return;
                projectHash = Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
                render();
            }).catch(() => {}); // Running without a digest leaves node highlighting disabled.
        }

        function accept(next) {
            if (!next || typeof next.configured !== "boolean" || !Object.hasOwn(labels, next.state))
                throw new Error("本机服务返回了无效的运行状态");
            status = next;
            available = true;
            if (!targetEdited || next.targetLocked) {
                host.value = next.host || ""; user.value = next.user || ""; port.value = String(next.port || 22);
            }
        }

        async function request(path, body) {
            const response = await fetch("/api/" + path, body === undefined
                ? {cache: "no-store", signal: AbortSignal.timeout(5000)}
                : {method: "POST", headers: {"Content-Type": "application/json", "X-RobanStudio": "1"},
                    body: JSON.stringify(body), signal: AbortSignal.timeout(30000)});
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "服务返回 HTTP " + response.status);
            return data;
        }

        function schedule(delay) {
            clearTimeout(pollTimer);
            pollTimer = setTimeout(poll, delay);
        }

        async function poll() {
            if (offline || pending) return;
            const id = ++requestId;
            try {
                const data = await request("status");
                if (id !== requestId) return;
                accept(data);
            } catch {
                if (id !== requestId) return;
                available = false;
            }
            render();
            schedule(available && (activeStates.has(status.state) || status.state === "connecting") ? 350 : 1800);
        }

        async function command(name, body) {
            if (pending) return;
            ++requestId;
            clearTimeout(pollTimer);
            pending = name;
            actionError = "";
            render();
            try {
                const data = await request(name, body);
                if (name === "connect") targetEdited = false;
                accept(data);
                if (name === "connect" && status.connected && dialog.open) dialog.close();
            } catch (error) {
                actionError = error.message || "请求失败，请查看机器人连接状态";
            } finally {
                pending = "";
                render();
                schedule(0);
            }
        }

        el("settings").onclick = () => {
            dialog.showModal();
            if (!offline && !pending) { clearTimeout(pollTimer); poll(); }
        };
        el("close").onclick = () => dialog.close();
        el("form").oninput = () => { targetEdited = true; };
        el("form").onsubmit = event => {
            event.preventDefault();
            if (el("connect").disabled) return;
            command("connect", status.targetLocked || status.state === "unknown" ? {} : {host: host.value.trim(), user: user.value.trim(), port: Number(port.value), password: password.value});
        };
        el("run").onclick = () => {
            if (el("run").disabled) return;
            const project = prepareRun();
            if (project) command("run", {project});
        };
        for (const stop of stops) stop.onclick = () => { if (!stop.disabled) command("stop", {runId: status.runId}); };
        if (!offline) schedule(0);
        return {projectChanged};
    }

    window.RobanRobotPanel = {mount};
})();
