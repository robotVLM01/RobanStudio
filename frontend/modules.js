(() => {
  "use strict";

  const types = {call_action:"调用动作", wait:"等待", move_joint:"关节转到", pose:"同步姿态"};
  const core = window.RobanCore;
  const modelChoices = new Map([
    ["https://api.openai.com", ["gpt-6.1-terra", "gpt-6.2-sol"]],
    ["https://api.deepseek.com", ["deepseek-flash", "deepseek-v4-pro"]],
  ]);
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
  function field(text, control) {
    const label = element("label", "module-field");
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
  function dialog(title) {
    const el = element("dialog", "module-dialog");
    el.setAttribute("aria-label", title);
    el.append(element("h2", "", title));
    el.addEventListener("close", () => el.remove(), {once:true});
    document.body.append(el);
    return el;
  }
  function numberField(label, value, min, max, step, change) {
    const input = element("input");
    input.type = "number";
    input.value = value;
    input.min = min;
    if (max !== undefined) input.max = max;
    input.step = step;
    input.required = true;
    input.oninput = () => change(input.valueAsNumber);
    return field(label, input);
  }

  function openSettings(localService) {
    const el = dialog("API Key 设置");
    el.classList.add("model-settings");
    const close = button("关闭", () => el.close());
    if (!localService) {
      el.append(element("p", "", "在 RobanStudio 目录运行以下命令，然后打开终端显示的本机地址来设置 API Key。"),
        element("code", "", "python3 backend/server.py"), close);
      el.showModal();
      return;
    }
    const form = element("form");
    form.autocomplete = "off";
    const base = element("input");
    base.type = "url";
    base.placeholder = "https://api.openai.com/v1";
    const model = element("select");
    const customModel = element("input");
    customModel.placeholder = "供应商提供的模型 ID";
    const customField = field("自定义模型 ID", customModel);
    customField.hidden = true;
    const key = element("input");
    key.type = "password";
    key.autocomplete = "off";
    for (const input of [base, customModel, key]) {
      input.spellcheck = false;
      input.autocapitalize = "none";
    }
    base.required = true;
    const fields = element("fieldset", "module-metadata");
    const source = element("p", "model-settings-source");
    const status = element("p", "module-alert", "正在读取模型设置…");
    status.setAttribute("role", "status");
    const save = element("button", "", "保存设置");
    save.type = "submit";
    const reset = button("清除页面设置", () => update({reset:true}));
    const footer = element("div", "module-buttons");
    footer.append(reset, close, save);
    fields.append(field("API 基址", base), field("模型名称", model), customField, field("API Key", key));
    form.append(source, fields, status, footer);
    el.append(form);

    const abort = new AbortController();
    let settings;
    const drafts = new Map();
    let visibleProvider;
    function selectedModel() {
      return model.value || customModel.value.trim();
    }
    function showCustomField() {
      const custom = model.value === "";
      customField.hidden = !custom;
      customModel.disabled = !custom;
      customModel.required = custom;
    }
    function refreshModels(saved) {
      let provider = "";
      try { provider = new URL(base.value).origin; } catch { /* URL is being edited. */ }
      if (saved === undefined && provider === visibleProvider) return;
      if (visibleProvider !== undefined) drafts.set(visibleProvider, selectedModel());
      visibleProvider = provider;
      const choices = modelChoices.get(provider) || [];
      const id = saved === undefined ? drafts.get(provider) ?? choices[0] : saved || choices[0];
      model.replaceChildren(...choices.map(id => new Option(id, id)), new Option("自定义模型 ID…", ""));
      model.value = choices.includes(id) ? id : "";
      customModel.value = model.value ? "" : id || "";
      showCustomField();
    }
    model.onchange = showCustomField;
    function requireKey() {
      const same = settings && base.value.trim().replace(/\/+$/, "") === settings.baseUrl.replace(/\/+$/, "");
      key.required = !(same && settings.hasKey);
      key.placeholder = key.required ? "输入此供应商的 API Key" : "留空可沿用已有密钥";
    }
    base.oninput = () => { refreshModels(); requireKey(); };
    function setBusy(busy) {
      fields.disabled = save.disabled = busy || !settings;
      reset.disabled = busy || settings?.source !== "page";
    }
    async function update(body) {
      setBusy(true);
      if (body) status.textContent = "正在更新设置…";
      try {
        const response = await fetch("/api/model-settings", {
          method:body ? "POST" : "GET", signal:abort.signal, cache:"no-store", redirect:"error",
          ...(body ? {headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)} : {})
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "无法更新模型设置。");
        if (typeof result.baseUrl !== "string" || typeof result.model !== "string" ||
            typeof result.hasKey !== "boolean" || !["none","environment","page"].includes(result.source))
          throw new Error("请从最新版本的本机工作台打开模型设置。");
        settings = result;
        base.value = settings.baseUrl;
        refreshModels(settings.model);
        key.value = "";
        requireKey();
        const sources = {page:"正在使用页面设置，重启本机服务后清除。", environment:"当前设置来自本机服务的启动环境。", none:"页面设置在本机服务重启后清除。"};
        source.textContent = sources[settings.source];
        status.textContent = body?.reset ? "已清除页面设置。" : body ? "设置已保存。" : "";
      } catch (err) {
        if (!abort.signal.aborted) status.textContent = err instanceof SyntaxError ? "请从最新版本的本机工作台打开模型设置。" : err.message;
      } finally {
        setBusy(false);
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      if (!save.disabled) update({baseUrl:base.value.trim(), model:selectedModel(), apiKey:key.value.trim()});
    };
    el.addEventListener("close", () => { key.value = ""; abort.abort(); }, {once:true});
    el.showModal();
    update();
  }

  function chooseRange({ordered, selected, actions, onChoose}) {
    const list = ordered.slice(1);
    const options = list.flatMap((node, i) => {
      if (!(node.type in types)) return [];
      const name = node.type === "call_action" ? actions.find(a => a.id === node.params.action_id)?.name : types[node.type];
      return [[String(i), (i + 1) + ". " + name]];
    });
    const el = dialog("封装主程序片段");
    const firstIndex = list.findIndex(n => n.id === selected);
    const first = select(options, options.find(([id]) => Number(id) === firstIndex)?.[0] ?? options[0][0], update);
    const last = element("select");
    function update() {
      const start = Number(first.value);
      last.replaceChildren();
      for (let i = start; i < list.length && list[i].type in types; i++) {
        last.add(new Option(options.find(([id]) => Number(id) === i)[1], String(i)));
      }
      last.selectedIndex = last.options.length - 1;
    }
    update();
    const fields = element("div", "module-range");
    fields.append(field("从积木", first),field("到积木", last));
    const buttons = element("div", "module-buttons");
    buttons.append(button("取消", () => el.close()), button("编辑片段", () => {
      const nodes = list.slice(Number(first.value), Number(last.value) + 1);
      el.close();
      onChoose(nodes);
    }));
    el.append(fields, buttons);
    el.showModal();
  }

  function revisionRequest(message, name, description, steps, lastIntent) {
    if (!name && !steps.length && !lastIntent && (!description || description === message)) return message;
    // Imported projects can carry additional metadata. Only share motion parameters.
    const sequence = steps.map(({type, params}) => {
      const {action_id, duration_ms, joint_id, target_deg, targets} = params;
      if (type === "call_action") return {type, params:{action_id}};
      if (type === "move_joint") return {type, params:{joint_id, target_deg, duration_ms}};
      if (type === "pose") return {type, params:{targets:targets.map(({joint_id, target_deg}) => ({joint_id, target_deg})), duration_ms}};
      return {type, params:{duration_ms}};
    });
    let context = "请根据本次要求修改草稿，返回完整步骤。\n当前草稿：" +
      JSON.stringify({name, steps:sequence}) + "\n本次要求：" + message;
    for (const [label, value] of [["上次意图", lastIntent], ["模块描述", description === lastIntent ? "" : description]]) {
      const prefix = "\n" + label + "：";
      const remaining = 4000 - Array.from(context + prefix).length;
      if (remaining > 0 && value && value !== message)
        context += prefix + Array.from(value).slice(0, remaining).join("");
    }
    return context;
  }

  function describeStep({type, params}, catalog) {
    if (type === "call_action") {
      const action = catalog.find(a => a.id === params.action_id);
      const duration = Math.max(...Object.values(action.tracks).map(frames => frames.at(-1)[0][0]));
      return action.name + " · " + duration + " ms";
    }
    let label = types[type];
    if (type === "move_joint") label = core.jointName(params.joint_id) + " → " + params.target_deg + "°";
    if (type === "pose") label += "（" + params.targets.length + " 个关节）";
    return label + " · " + params.duration_ms + " ms";
  }

  function open({id, original, steps:initial, capture, catalog, actionOptions, localService, uid, onSave,
                 chatHost, chatDraft, onChat, onClose}) {
    const title = original ? "编辑程序模块" : capture ? "封装程序模块" : "新建程序模块";
    const el = chatHost ? element("section", "module-chat") : dialog(title);
    const form = element("form", chatHost ? "module-chat-editor" : "");
    const name = element("input");
    name.required = true;
    name.value = chatDraft?.name ?? original?.name ?? "";
    name.placeholder = "例如：点头致意";
    const description = element("textarea");
    description.rows = 2;
    description.value = chatDraft?.description ?? original?.description ?? "";
    description.placeholder = "例如：先低头，等待 500 毫秒，再让头部回正。";
    const header = element("div", "module-metadata");
    header.append(field("模块名称", name), field("自然语言描述", description));

    let steps = structuredClone(chatDraft?.steps ?? initial ?? []);
    const stepList = element("div", "module-steps");
    const alert = element("p", "module-alert");
    alert.setAttribute("role", "status");
    const save = element("button", "module-primary", original ? "保存修改" : capture ? "封装并替换片段" : "保存并插入");
    save.type = "submit";
    const abort = new AbortController();
    let draftSummary;

    function definition(draftName, sequence) {
      const start = original?.nodes.find(n => n.type === "start") || {id:uid("start"), type:"start", params:{}, x:40, y:80};
      const nodes = [start, ...sequence.map((s,i) => ({
        id:s.id || uid("step"), type:s.type, params:s.params, x:start.x + (i + 1) * 196, y:start.y
      }))];
      return {id, name:draftName, description:description.value.trim(), nodes,
        edges:nodes.slice(1).map((n,i) => ({from:nodes[i].id, to:n.id}))};
    }

    function defaults(type) {
      if (type === "wait") return {duration_ms:500};
      if (type === "call_action") return {action_id:catalog[0].id};
      if (type === "move_joint") return {joint_id:22,target_deg:0,duration_ms:800};
      return {targets:[{joint_id:21,target_deg:0},{joint_id:22,target_deg:0}],duration_ms:800};
    }
    function draw() {
      stepList.replaceChildren();
      if (draftSummary) draftSummary.textContent = "编辑草稿 · " + steps.length + " 步";
      steps.forEach((step,i) => {
        const row = element("section", "module-step");
        const line = element("div", "module-step-head");
        const type = select(Object.entries(types), step.type, value => { step.type = value; step.params = defaults(value); draw(); });
        type.setAttribute("aria-label", "第 " + (i + 1) + " 步类型");
        const up = button("↑", () => { [steps[i-1],steps[i]] = [steps[i],steps[i-1]]; draw(); });
        const down = button("↓", () => { [steps[i],steps[i+1]] = [steps[i+1],steps[i]]; draw(); });
        up.disabled = i === 0; down.disabled = i + 1 === steps.length;
        up.setAttribute("aria-label","上移第 " + (i+1) + " 步");
        down.setAttribute("aria-label","下移第 " + (i+1) + " 步");
        line.append(element("span", "", String(i+1)), type, up, down, button("移除", () => { steps.splice(i,1); draw(); }));
        row.append(line);
        const body = element("div", "module-params");
        const p = step.params;
        function targetFields(target, used) {
          const ids = Array.from({length:22}, (_,n) => n+1).filter(n => n === target.joint_id || !used.includes(n));
          const joint = select(ids.map(n => [n,n+" · "+core.jointName(n)]), target.joint_id, value => {
            target.joint_id = Number(value);
            draw();
          });
          const [lo,hi] = core.limits[target.joint_id];
          return [field("关节",joint), numberField("目标角度（°）",target.target_deg,lo,hi,"any",v => { target.target_deg = v; })];
        }
        if (step.type === "call_action") {
          body.append(field("动作",select(actionOptions.map(a => [a.id,a.name]),p.action_id,v => { p.action_id=v; })));
        } else {
          if (step.type === "move_joint") body.append(...targetFields(p,[]));
          if (step.type === "pose") {
            const used = p.targets.map(t=>t.joint_id);
            p.targets.forEach((t,j) => {
              const group = element("div","module-target");
              const remove = button("移除关节", () => { p.targets.splice(j,1); draw(); });
              remove.disabled = used.length === 1;
              group.append(...targetFields(t,used), remove);
              body.append(group);
            });
            const add = button("添加关节", () => {
              const joint_id = Array.from({length:22},(_,n)=>n+1).find(n=>!used.includes(n));
              p.targets.push({joint_id,target_deg:0}); draw();
            });
            add.disabled = used.length === 22;
            body.append(add);
          }
          const wait = step.type === "wait";
          body.append(numberField(wait?"等待时长（ms）":"过渡时长（ms）",p.duration_ms,wait?0:10,undefined,wait?1:10,v=>{p.duration_ms=v;}));
        }
        row.append(body); stepList.append(row);
      });
    }

    const add = button("＋ 添加步骤", () => { steps.push({id:uid("step"),type:"wait",params:defaults("wait")}); draw(); });
    const close = chatHost ? onClose : () => el.close();
    const cancel = button("取消", close);
    const footer = element("div", "module-buttons");
    if (!chatHost) footer.append(cancel);
    footer.append(save);
    form.append(header);
    if (!chatHost && onChat) {
      const gen = element("div", "module-generate");
      gen.append(button("自然语言生成", () => {
        const draft = {name:name.value, description:description.value, steps:structuredClone(steps)};
        if (onChat(draft) !== false) el.close();
      }), button("API Key 设置", () => openSettings(localService)));
      form.append(gen);
    }
    form.append(element("h3","","执行步骤"),stepList,add,alert,footer);
    form.onsubmit = event => {
      event.preventDefault();
      if (!steps.length) { alert.textContent = "请至少添加一个步骤。"; return; }
      try { onSave(definition(name.value.trim(), steps)); close(); }
      catch (err) { alert.textContent = err.message; }
    };
    if (!chatHost) {
      el.append(form);
      draw();
      el.showModal();
      name.focus();
      return;
    }

    const tools = element("div", "module-chat-tools");
    tools.append(button("API Key 设置", () => openSettings(localService)), cancel);
    const log = element("div", "module-chat-log");
    log.setAttribute("role", "log");
    log.setAttribute("aria-label", "对话记录");
    function say(role, text) {
      const entry = element("div", "module-chat-message is-" + role);
      entry.append(element("span", "module-chat-role", role === "user" ? "你" : "助手"),
        element("p", "module-chat-text", text));
      log.append(entry);
      log.scrollTop = log.scrollHeight;
    }
    const draft = element("details", "module-chat-draft");
    draftSummary = element("summary");
    draft.append(draftSummary, form);
    draft.hidden = !steps.length && !name.value && !description.value;
    const composer = element("form", "module-chat-composer");
    const message = element("textarea");
    message.rows = 2;
    message.setAttribute("aria-label", "聊天消息");
    message.placeholder = "描述动作，或告诉我想怎样修改…";
    message.value = chatDraft && description.value !== original?.description ? description.value : "";
    const send = element("button", "module-primary", "发送");
    send.type = "submit";
    send.disabled = !localService;
    const status = element("p", "module-chat-status", localService ? "" : "请通过 RobanStudio 本机服务打开工作台。");
    status.setAttribute("role", "status");
    composer.append(message, send, status);
    el.append(tools, log, draft, composer);
    chatHost.replaceChildren(el);
    say("assistant", steps.length ? "可以继续修改当前草稿。告诉我想调整哪些动作或时长。" :
      "想让机器人做什么？例如：先低头，等待 500 毫秒，再让头部回正。");
    draw();

    let busy = false;
    let generatedName;
    let lastIntent = "";
    composer.onsubmit = async event => {
      event.preventDefault();
      if (busy || !localService || abort.signal.aborted) return;
      const intent = message.value.trim();
      if (!intent) { status.textContent = "请先输入动作或修改要求。"; message.focus(); return; }
      const request = revisionRequest(intent, name.value.trim(), description.value.trim(), steps, lastIntent);
      if (Array.from(request).length > 4000) {
        status.textContent = "当前草稿和消息合计超过 4000 字，请缩短消息或简化草稿后发送。";
        return;
      }
      busy = send.disabled = true;
      const controls = Array.from(form.elements).filter(control => !control.disabled);
      controls.forEach(control => { control.disabled = true; });
      say("user", intent);
      message.value = "";
      status.textContent = "正在生成步骤…";
      alert.textContent = "";
      try {
        const response = await fetch("/api/modules/generate", {method:"POST", signal:abort.signal,
          headers:{"Content-Type":"application/json","X-RobanStudio":"1"},
          body:JSON.stringify({description:request, actions:actionOptions})});
        if (!response.headers.get("Content-Type")?.includes("application/json"))
          throw new Error("请从 RobanStudio 本机服务打开工作台。");
        const data = await response.json();
        if (abort.signal.aborted) return;
        if (!response.ok) throw new Error(data.error || "生成失败，请重试。");
        if (!Array.isArray(data.steps) || !data.steps.length || typeof data.name !== "string" || !data.name.trim())
          throw new Error("模型返回的模块缺少名称或步骤。");
        const planned = data.steps.map(s => ({id:uid("step"), type:s.type, params:s.params}));
        const module = definition(data.name, planned);
        core.validateProject({version:1, nodes:[{id:"s",type:"start",params:{},x:0,y:0}], edges:[], actions:catalog, modules:[module]});
        const summary = planned.map((step, i) => (i + 1) + ". " + describeStep(step, catalog)).join("\n");
        if (!name.value.trim() || name.value === generatedName) {
          name.value = data.name.trim();
          generatedName = name.value;
        }
        if (!description.value.trim()) description.value = intent;
        lastIntent = intent;
        steps = planned;
        draw();
        draft.hidden = false;
        draft.open = true;
        say("assistant", "《" + name.value + "》草稿\n" + summary);
        status.textContent = "";
      } catch (err) {
        if (abort.signal.aborted) return;
        say("assistant", err.message);
        status.textContent = "生成失败，可修改消息后重试。";
        if (!message.value) message.value = intent;
      } finally {
        if (!abort.signal.aborted) {
          controls.forEach(control => { control.disabled = false; });
          busy = send.disabled = false;
        }
      }
    };
    message.onkeydown = event => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        composer.requestSubmit();
      }
    };
    return {
      focus() { message.focus({preventScroll:true}); },
      dispose() { abort.abort(); el.remove(); }
    };
  }

  window.RobanModules = {chooseRange, open, openSettings};
})();
