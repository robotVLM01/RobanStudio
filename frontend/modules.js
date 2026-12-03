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

  function mountSettings(toggle, panel, localService) {
    const el = panel.querySelector("#model-settings-content");
    let refresh;
    const key = element("input");
    key.type = "password";
    key.autocomplete = "off";

    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) {
        refresh?.();
        panel.querySelector("h2").focus();
      } else {
        key.value = "";
        toggle.focus();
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
    if (!localService) {
      el.append(element("p", "", "在 RobanStudio 目录运行以下命令，然后打开终端显示的本机地址来设置 API Key。"),
        element("code", "", "python3 backend/server.py"), close);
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

    let pending = false;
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
        const response = await fetch("/api/model-settings", {
          method:body ? "POST" : "GET", cache:"no-store", redirect:"error",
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
        status.textContent = err instanceof SyntaxError ? "请从最新版本的本机工作台打开模型设置。" : err.message;
      } finally {
        pending = false;
        setBusy(false);
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      if (!save.disabled) update({baseUrl:base.value.trim(), model:selectedModel(), apiKey:key.value.trim()});
    };
    refresh = () => update();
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

  function open({id, original, steps:initial, capture, catalog, actionOptions, uid, onSave}) {
    const title = original ? "编辑程序模块" : capture ? "封装程序模块" : "新建程序模块";
    const el = dialog(title);
    const form = element("form");
    const name = element("input");
    name.required = true;
    name.value = original?.name ?? "";
    name.placeholder = "例如：点头致意";
    const description = element("textarea");
    description.rows = 2;
    description.value = original?.description ?? "";
    description.placeholder = "例如：先低头，等待 500 毫秒，再让头部回正。";
    const header = element("div", "module-metadata");
    header.append(field("模块名称", name), field("模块说明", description));

    const steps = structuredClone(initial ?? []);
    const stepList = element("div", "module-steps");
    const alert = element("p", "module-alert");
    alert.setAttribute("role", "status");
    const save = element("button", "module-primary", original ? "保存修改" : capture ? "封装并替换片段" : "保存并插入");
    save.type = "submit";

    function definition(draftName, sequence) {
      const start = original?.nodes?.find(n => n.type === "start") || {id:uid("start"), type:"start", params:{}, x:40, y:80};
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
    const footer = element("div", "module-buttons");
    footer.append(button("取消", () => el.close()), save);
    form.append(header, element("h3", "", "执行步骤"), stepList, add, alert, footer);
    form.onsubmit = event => {
      event.preventDefault();
      if (!steps.length) { alert.textContent = "请至少添加一个步骤。"; return; }
      try { onSave(definition(name.value.trim(), steps)); el.close(); }
      catch (err) { alert.textContent = err.message; }
    };
    el.append(form);
    draw();
    el.showModal();
    name.focus();
  }

  function robotReference(actions) {
    const details = element("details", "myblock-reference");
    details.append(element("summary", "", "机器人接口与动作 ID"));
    const methods = [
      ["robot.wait_ms(500)", "等待 500 毫秒"],
      ["robot.move_joint(22, 10, 800)", "22 号关节在 800 毫秒内转到 10°"],
      ["robot.pose({21: 0, 22: 10}, 800)", "多个关节同步转动"],
      ["rospy.wait_for_message(topic, Image, timeout=5)", "读取 ROS 相机话题的一帧图像"],
      ["CvBridge().imgmsg_to_cv2(msg, 'bgr8')", "将 ROS 图像转换为 OpenCV 彩色图像"],
      ["cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)", "把图像转为 HSV，可在模块内实现颜色识别"],
      ["robot.play_action('动作ID')", "调用下列动作"]
    ];
    const list = element("dl");
    for (const [example, meaning] of methods) {
      const term = element("dt");
      term.append(element("code", "", example));
      list.append(term, element("dd", "", meaning));
    }
    details.append(list, element("p", "", "相机话题默认为 /camera/color/image_raw。关节运动时长按 10 毫秒递增。"));
    if (actions.length) {
      const ids = element("ul");
      for (const action of actions) {
        const item = element("li");
        item.append(document.createTextNode(action.name + " "), element("code", "", action.id));
        ids.append(item);
      }
      details.append(element("h3", "", "可用动作 ID"), ids);
    }
    return details;
  }

  function openCode({host, original, id, actionOptions, localService, onSave, onClose, ai=false}) {
    const template = "def run(robot):\n    pass\n";
    const form = element("form", "myblock-form");
    const name = element("input");
    name.required = true;
    name.placeholder = "例如：识别红球后举手";
    name.value = original?.name ?? "";
    const description = element("textarea");
    description.rows = 2;
    description.value = original?.description ?? "";
    const source = element("textarea", "myblock-source");
    source.value = original?.source ?? template;
    source.rows = 10;
    source.required = true;
    source.id = "myblock-source";
    source.spellcheck = false;
    source.autocapitalize = "off";
    source.wrap = "off";
    source.setAttribute("autocorrect", "off");
    const initial = {name:name.value, description:description.value, source:source.value};
    source.addEventListener("beforeinput", event => {
      if (!event.cancelable || event.isComposing ||
          !["insertLineBreak","insertParagraph"].includes(event.inputType)) return;
      const start = source.selectionStart;
      const before = source.value.slice(0, start);
      const line = before.slice(before.lastIndexOf("\n") + 1);
      let indent = line.match(/^[ \t]*/)[0];
      if (!line.trimStart().startsWith("#") && /:\s*(?:#.*)?$/.test(line)) {
        indent += indent.includes("\t") ? "\t" : "    ";
      }
      if (!indent) return;
      event.preventDefault();
      const insertion = "\n" + indent;
      // Native text insertion keeps the newline and its indentation in one undo step.
      if (!document.execCommand("insertText", false, insertion)) {
        source.setRangeText(insertion, start, source.selectionEnd, "end");
        source.dispatchEvent(new Event("input", {bubbles:true}));
      }
    });
    const sourceBar = element("div", "myblock-source-bar");
    const sourceLabel = element("label", "", "Python 源码");
    sourceLabel.htmlFor = source.id;
    sourceBar.append(sourceLabel, button("复制源码", async () => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(source.value);
        else { source.select(); if (!document.execCommand("copy")) throw Error(); }
        status.textContent = "源码已复制。";
      } catch {
        source.focus();
        source.select();
        status.textContent = "已选中源码，可使用系统复制快捷键。";
      }
    }));

    const actions = element("div", "myblock-actions");
    const check = button("校验代码", () => validate(false));
    const save = element("button", "module-primary", original ? "保存修改" : "保存并插入");
    save.type = "submit";
    actions.append(button("取消", onClose), check, save);
    const offlineMessage = "校验与保存需要本机工作台。请在 RobanStudio 目录运行 python3 backend/server.py，再打开终端显示的地址。";
    const status = element("p", "myblock-status", localService ? "" : offlineMessage);
    status.setAttribute("role", "status");
    const author = element("details", "myblock-author");
    author.open = ai;
    const intent = element("textarea");
    intent.rows = 3;
    intent.maxLength = 4000;
    intent.placeholder = "描述感知、判断和动作，或说明如何修改当前代码…";
    const write = button("编写代码", generate);
    const stop = button("停止编写", () => {
      cancelRequest();
      generationStatus.textContent = "本次编写已取消。";
    });
    const generationStatus = element("p", "myblock-status", localService ? "" : offlineMessage);
    generationStatus.setAttribute("role", "status");
    const authorActions = element("div", "myblock-author-actions");
    authorActions.append(stop, write);
    const authorBody = element("div", "myblock-author-body");
    authorBody.append(field("任务要求", intent), authorActions, generationStatus);
    author.append(element("summary", "", "AI 编写"), authorBody);
    form.append(author, field("模块名称", name), sourceBar, source, field("模块说明（选填）", description),
      actions, status, robotReference(actionOptions));
    host.replaceChildren(form);

    let pending = null, generating = false, generatedName = "";
    function hasSource() {
      return Boolean(source.value.trim() && source.value.trim() !== template.trim());
    }
    function setPending(request, writing=false) {
      pending = request;
      generating = writing;
      check.disabled = save.disabled = Boolean(request) || !localService;
      stop.hidden = !writing;
      write.disabled = Boolean(request) || !localService || !intent.value.trim();
      write.textContent = hasSource() ? "修改代码" : "编写代码";
    }
    function cancelRequest() {
      pending?.abort();
      setPending(null);
    }
    setPending(null);
    form.addEventListener("input", () => {
      if (generating) generationStatus.textContent = "输入已更改，本次编写已取消。";
      cancelRequest();
      status.textContent = localService ? "" : offlineMessage;
    });
    async function generate() {
      const task = intent.value.trim();
      if (!localService || pending || !task) return;
      const payload = {description: task, actions: actionOptions};
      if (hasSource()) payload.currentSource = source.value;
      const request = new AbortController();
      setPending(request, true);
      generationStatus.textContent = payload.currentSource ? "正在修改当前源码…" : "正在编写模块源码…";
      status.textContent = "";
      try {
        const response = await fetch("/api/modules/generate", {
          method:"POST", signal:request.signal, headers:{"Content-Type":"application/json"},
          body:JSON.stringify(payload)
        });
        if (!response.headers.get("Content-Type")?.includes("application/json"))
          throw new Error("未收到编写结果，请检查 RobanStudio 本机服务。");
        const result = await response.json();
        if (pending !== request) return;
        if (!response.ok) throw new Error(result.error || "模块编写失败。");
        if (result.kind !== "python" || typeof result.source !== "string" || !result.source.trim()
            || typeof result.name !== "string" || !result.name.trim())
          throw new Error("模型未返回完整的 Python 模块。");
        source.value = result.source;
        if (!name.value.trim() || name.value === generatedName) {
          generatedName = name.value = result.name.trim();
        }
        if (!description.value.trim()) description.value = task;
        intent.value = "";
        generationStatus.textContent = "源码已更新，可编辑或继续提出修改要求。";
      } catch (error) {
        if (pending === request) generationStatus.textContent = error.message;
      } finally {
        if (pending === request) setPending(null);
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      validate(true);
    };
    form.addEventListener("keydown", event => {
      if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !event.isComposing && !save.disabled) form.requestSubmit(save);
      }
    });
    async function validate(commit) {
      if (pending || !localService) return;
      const title = name.value.trim();
      if (commit && !title) { name.focus(); status.textContent = "请输入模块名称。"; return; }
      const code = source.value;
      if (!code.trim()) { source.focus(); status.textContent = "请输入 Python 源码。"; return; }
      const request = new AbortController();
      setPending(request);
      status.textContent = "正在校验代码…";
      try {
        const response = await fetch("/api/modules/validate", {
          method:"POST", signal:request.signal, headers:{"Content-Type":"application/json"},
          body:JSON.stringify({source:code, actions:actionOptions})
        });
        if (!response.headers.get("Content-Type")?.includes("application/json"))
          throw new Error("未收到校验结果，请检查 RobanStudio 本机服务。");
        const result = await response.json();
        if (request !== pending) return;
        if (!response.ok) throw new Error(result.error || "代码校验失败。");
        if (!Array.isArray(result.actionIds) || !Array.isArray(result.uses))
          throw new Error("本机服务返回的模块依赖无效。");
        if (commit) {
          onSave({id, kind:"python", name:title, description:description.value.trim(),
            source:code, actionIds:result.actionIds, uses:result.uses});
          onClose();
        } else status.textContent = "代码校验通过。";
      } catch (error) {
        if (request === pending) status.textContent = error.message;
      } finally {
        if (request === pending) setPending(null);
      }
    }
    return {
      focus() { (original ? source : name).focus({preventScroll:true}); },
      focusAI() { author.open = true; intent.focus({preventScroll:true}); },
      isDirty() {
        return Boolean(intent.value.trim()) || name.value !== initial.name || description.value !== initial.description || source.value !== initial.source;
      },
      dispose() {
        pending?.abort();
        pending = null;
        form.remove();
      }
    };
  }

  window.RobanModules = {chooseRange, open, openCode, mountSettings};
})();
