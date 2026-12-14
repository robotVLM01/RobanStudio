(() => {
    "use strict";
    const {element, button, field} = window.RobanControls;
    const modelChoices = new Map([
        ["https://api.openai.com", ["gpt-6.1-terra", "gpt-6.2-sol"]],
        ["https://api.deepseek.com", ["deepseek-flash", "deepseek-v4-pro"]],
    ]);
    let browserProvider = null;
    let serviceModel = "";
    let staticHost = false;
    let serviceProbe = null;
    const modelChange = "roban-model-settings";
    function browserSettings(body) {
        if (body?.reset) browserProvider = null;
        else if (body) {
            const baseUrl = body.baseUrl.replace(/\/+$/, "");
            let url;
            try { url = new URL(baseUrl); } catch { /* Handled with the other invalid endpoint forms. */ }
            if (!url || !/^https?:\/\//i.test(baseUrl) || !(url.protocol === "https:" ||
                url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) ||
                url.username || url.password || url.port === "0" || /[^!-~]|[?#\\]/.test(baseUrl))
                throw new Error("请输入 HTTPS API 基址或本机 HTTP 地址，去掉用户信息、查询参数和片段。");
            const apiKey = body.apiKey || (browserProvider?.baseUrl === baseUrl ? browserProvider.apiKey : "");
            if (!/^[!-~]+$/.test(apiKey)) throw new Error("请为此 API 基址输入有效的 API Key。");
            if (!body.model || /[\u0000-\u001f\u007f]/.test(body.model)) throw new Error("请输入供应商提供的模型 ID。");
            browserProvider = {baseUrl, model: body.model, apiKey};
        }
        if (body) document.dispatchEvent(new Event(modelChange));
        return {baseUrl: browserProvider?.baseUrl || "https://api.openai.com/v1", model: browserProvider?.model || "",
            hasKey: Boolean(browserProvider), source: browserProvider ? "page" : "none"};
    }
    async function serviceSettings(body) {
        const response = await fetch("/api/model-settings", {
            method: body ? "POST" : "GET", cache: "no-store", redirect: "error",
            ...(body ? {headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)} : {})
        });
        if (!body && (response.status === 404 || response.ok && response.headers.get("Content-Type")?.includes("text/html"))) {
            staticHost = true;
            document.dispatchEvent(new Event(modelChange));
            return browserSettings();
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "无法更新模型设置。");
        serviceModel = result.hasKey ? result.model : "";
        if (body) document.dispatchEvent(new Event(modelChange));
        return result;
    }

    function mountSettings(toggle, panel, localService, onOpenChange) {
        const el = panel.querySelector("#model-settings-content");
        // A loopback URL can serve either Studio's API or an ordinary static site.
        if (localService) {
            serviceProbe = serviceSettings().catch(() => {}).finally(() => {
                serviceProbe = null;
                document.dispatchEvent(new Event(modelChange));
            });
        }
        let refresh;
        const key = element("input");
        key.type = "password";
        key.autocomplete = "off";

        function setOpen(open, restoreFocus = true) {
            if (panel.hidden === !open) return;
            panel.hidden = !open;
            toggle.setAttribute("aria-expanded", String(open));
            onOpenChange?.(open);
            if (open) {
                refresh?.();
                panel.querySelector("h2").focus({preventScroll: true});
            } else {
                key.value = "";
                if (restoreFocus) toggle.focus({preventScroll: true});
            }
        }
        toggle.onclick = () => setOpen(panel.hidden);
        panel.addEventListener("keydown", event => {
            if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) {
                event.preventDefault();
                setOpen(false);
            }
        });
        const close = button("关闭", () => setOpen(false));
        const form = element("form");
        form.autocomplete = "off";
        const base = element("input");
        base.type = "url";
        base.placeholder = "https://api.openai.com/v1";
        const model = element("input");
        model.placeholder = "供应商提供的模型 ID";
        model.required = true;
        const suggestions = element("datalist");
        suggestions.id = "provider-model-choices";
        model.setAttribute("list", suggestions.id);
        for (const input of [base, model, key]) input.spellcheck = false;
        base.required = true;
        const fields = element("fieldset", "module-metadata");
        const source = element("p", "model-settings-source");
        const status = element("p", "module-alert", "正在读取模型设置…");
        status.setAttribute("role", "status");
        const save = element("button", "", "保存设置");
        save.type = "submit";
        const reset = button("清除页面设置", () => update({reset: true}));
        const footer = element("div", "module-buttons");
        footer.append(reset, close, save);
        fields.append(field("API 基址", base), field("模型 ID", model), suggestions, field("API Key", key));
        form.append(source, fields, status, footer);
        el.append(form);

        let pending = false;
        let settings;
        const drafts = new Map();
        let visibleProvider;
        function refreshModels(saved) {
            let provider = "";
            try { provider = new URL(base.value).origin; } catch { /* URL is being edited. */ }
            if (saved === undefined && provider === visibleProvider) return;
            if (visibleProvider !== undefined) drafts.set(visibleProvider, model.value);
            visibleProvider = provider;
            const choices = modelChoices.get(provider) || [];
            suggestions.replaceChildren(...choices.map(id => new Option(id, id)));
            model.value = saved ?? drafts.get(provider) ?? "";
        }
        function requireKey() {
            const same = settings && base.value.trim().replace(/\/+$/, "") === settings.baseUrl.replace(/\/+$/, "");
            key.required = !(same && settings.hasKey);
            key.placeholder = key.required ? "输入此供应商的 API Key" : "留空可沿用已有密钥";
        }
        base.oninput = () => { key.value = ""; refreshModels(); requireKey(); };
        function setBusy(busy) {
            fields.disabled = save.disabled = busy;
            reset.disabled = busy || settings?.source !== "page";
        }
        async function update(body) {
            if (pending) return;
            pending = true;
            if (!body) {
                settings = undefined;
                visibleProvider = undefined;
                drafts.clear();
                source.textContent = "";
            }
            setBusy(true);
            status.textContent = body ? "正在更新设置…" : "正在读取模型设置…";
            try {
                if (serviceProbe) await serviceProbe;
                const result = localService && !staticHost ? await serviceSettings(body) : browserSettings(body);
                if (typeof result.baseUrl !== "string" || typeof result.model !== "string" ||
                    typeof result.hasKey !== "boolean" || !["none", "environment", "page"].includes(result.source))
                    throw new Error("请从最新版本的本机工作台打开模型设置。");
                settings = result;
                base.value = settings.baseUrl;
                refreshModels(settings.model);
                key.value = "";
                requireKey();
                const sources = {page: "正在使用页面设置，重启本机服务后清除。", environment: "当前设置来自本机服务的启动环境。", none: "页面设置在本机服务重启后清除。"};
                source.textContent = localService && !staticHost ? sources[settings.source] :
                    "此页面直接向所选供应商发送请求，服务需允许浏览器跨域访问。密钥在刷新或关闭页面时清除。";
                status.textContent = body?.reset ? "已清除页面设置。" :
                    body ? (localService && !staticHost ? "设置已在本机服务中生效。" : "设置已在当前页面生效。") : "";
            } catch (err) {
                if (!settings) {
                    base.value ||= "https://api.openai.com/v1";
                    refreshModels();
                    requireKey();
                }
                status.textContent = err instanceof SyntaxError ? "无法读取本机服务的模型设置。" : err.message;
            } finally {
                pending = false;
                setBusy(false);
            }
        }
        form.onsubmit = event => {
            event.preventDefault();
            if (!save.disabled) update({baseUrl: base.value.trim(), model: model.value.trim(), apiKey: key.value.trim()});
        };
        refresh = () => update();
        return {close: (restoreFocus = true) => setOpen(false, restoreFocus)};
    }

    function previewEntrypoint(code) {
        const names = [...code.matchAll(/^def ([A-Za-z][A-Za-z0-9_]*)\(\s*robot\s*(?:,.*)?\)\s*:/gm)].map(match => match[1]);
        return names.includes("run") ? "run" : names.length === 1 ? names[0] : "";
    }

    async function providerChoice(response) {
        if (!response.body) throw new Error("模型服务返回了空回复。");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let size = 0, text = "";
        try {
            while (true) {
                const {done, value} = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > 512 * 1024) {
                    await reader.cancel();
                    throw new Error("模型响应过长，请缩短描述。");
                }
                text += decoder.decode(value, {stream: true});
            }
        } finally { reader.releaseLock(); }
        return JSON.parse(text + decoder.decode())?.choices?.[0];
    }

    async function browserDraft(payload, signal, onStep) {
        const provider = browserProvider;
        if (!provider) throw new Error("请先在模型设置中填写 API 基址、模型和密钥。");
        const author = window.RobanAuthoring;
        if (!author?.systemPrompt || !author.reference) throw new Error("模型编写参考未加载，请刷新工作台。");
        onStep({phase: "context", state: "done", message: "已读取可用动作目录、模型要求和机器人接口。"});
        const controller = new AbortController();
        let timedOut = false;
        const abort = () => controller.abort();
        signal.addEventListener("abort", abort, {once: true});
        if (signal.aborted) abort();
        const timeout = setTimeout(() => { timedOut = true; abort(); }, 45000);
        onStep({phase: "generate", state: "running", message: "正在请求 " + provider.model + "。"});
        try {
            const system = payload.target === "program" ? [author.systemPrompt, window.RobanProgram.prompt,
                "当前为离线编辑器。只使用目录中的现有 Python 模块，可以创建新的积木组合。确需新写算法时返回 unsupported，并提示用户切换到 Python 模块或本机工作台。"
            ].join("\n") : author.systemPrompt;
            const response = await fetch(provider.baseUrl + "/chat/completions", {
                method: "POST", signal: controller.signal, credentials: "omit", mode: "cors", redirect: "error", referrerPolicy: "no-referrer",
                headers: {"Authorization": "Bearer " + provider.apiKey, "Content-Type": "application/json"},
                body: JSON.stringify({model: provider.model, messages: [
                        {role: "system", content: system},
                        {role: "user", content: JSON.stringify({...payload, ...author.reference})}
                    ]})
            });
            if (!response.ok) {
                const hint = {401: "请核对 API Key", 403: "请核对账户权限", 404: "请核对 API 基址和模型 ID",
                    429: "请检查请求频率和账户配额"}[response.status] || "请检查模型配置和供应商状态";
                throw new Error("模型服务返回 HTTP " + response.status + "，" + hint + "。");
            }
            const choice = await providerChoice(response);
            if (!choice || choice.finish_reason && choice.finish_reason !== "stop" || typeof choice.message?.content !== "string")
                throw new Error("模型服务未返回完整草稿。");
            let text = choice.message.content.trim();
            if (text.startsWith("```")) text = text.replace(/^```(?:json)?\s*\n/i, "").replace(/\n```$/, "");
            const draft = JSON.parse(text);
            if (typeof draft?.unsupported === "string") throw new Error("模型报告缺少所需能力：" + draft.unsupported.slice(0, 240));
            if (payload.target === "program") {
                onStep({phase: "generate", state: "done", message: "已收到流程草稿。"});
                return window.RobanProgram.prepare(draft, payload.actions, payload.modules);
            }
            if (draft?.kind !== "python" || typeof draft.source !== "string" || !draft.source.trim() || draft.source.length > 16000)
                throw new Error("模型须返回最多 16000 字的 Python 源码。");
            onStep({phase: "generate", state: "done", message: "已收到 " + provider.model + " 的 Python 草稿。"});
            return {kind: "python", source: draft.source, entrypoint: previewEntrypoint(draft.source)};
        } catch (error) {
            if (timedOut) throw new Error("等待模型服务超时，请稍后重试。");
            if (error instanceof TypeError)
                throw new Error("浏览器无法访问该模型服务。请检查地址、网络和供应商的跨域访问设置，或使用本机工作台连接。");
            if (error instanceof SyntaxError) throw new Error("模型服务返回了无法读取的草稿，请再次生成。");
            throw error;
        } finally {
            clearTimeout(timeout);
            signal.removeEventListener("abort", abort);
        }
    }

    async function generateDraft(payload, signal, onStep) {
        const post = (url, body) => fetch(url, {
            method: "POST", signal, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
        });
        const response = await post("/api/modules/generate/stream", payload);
        if (response.status === 404) {
            onStep({phase: "generate", state: "running",
                message: "等待已运行的服务返回草稿。重启 RobanStudio 服务可查看逐步校验记录。"});
            const {history, ...legacyBody} = payload;
            const legacy = await post("/api/modules/generate", legacyBody);
            const result = await legacy.json();
            if (!legacy.ok) throw new Error(result.error || "生成失败。");
            onStep({phase: "generate", state: "done", message: "已收到服务校验过的草稿。"});
            return result;
        }
        if (!response.ok) {
            const details = await response.json().catch(() => ({}));
            throw new Error(details.error || "无法启动构建，请检查本机工作台。");
        }
        if (!response.body || !response.headers.get("Content-Type")?.includes("ndjson"))
            throw new Error("本机工作台返回了无法识别的构建记录。");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        try {
            while (true) {
                const {value, done} = await reader.read();
                buffer += decoder.decode(value, {stream: !done});
                const lines = buffer.split("\n");
                buffer = done ? "" : lines.pop();
                for (const line of lines) {
                    if (!line.trim()) continue;
                    const event = JSON.parse(line);
                    if (event.type === "step") onStep(event);
                    else if (event.type === "error") throw new Error(event.message || "构建失败。");
                    else if (event.type === "result") return event.draft;
                }
                if (done) throw new Error("构建连接已断开，尚未收到完整草稿。");
            }
        } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    window.RobanModel = {
        mountSettings, modelChange, previewEntrypoint, generateDraft, browserDraft,
        get probing() { return Boolean(serviceProbe); },
        get staticHost() { return staticHost; },
        get configured() { return browserProvider?.model || serviceModel; }
    };
})();
