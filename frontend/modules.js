(() => {
  "use strict";

  const types = {call_action:"调用动作", wait:"等待", move_joint:"关节转到", pose:"同步姿态"};
  const stepTypes = {...types, sdk_pose:"全身姿态帧", track_keyframe:"轨迹关键帧", course_music:"同步配乐", source_module:"模块"};
  const jointIds = Array.from({length:22}, (_, index) => index + 1);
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
    if (min !== undefined) input.min = min;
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

  function open({id, original, steps:initial, capture, actionOptions, pythonModules = [], uid, onSave}) {
    const title = original?.courseId ? "编辑动作组" : original ? "编辑程序模块" : capture ? "封装程序模块" : "新建程序模块";
    const el = dialog(title);
    const form = element("form", "module-step-form");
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

    if (original?.courseId && original.source) {
      const source = original.source + (original.sourceVariable ? " · " + original.sourceVariable : "");
      const origin = element("p", "field-note module-origin");
      origin.append(element("span", "", "来源"), element("span", "", source));
      header.append(origin);
    }
    const steps = structuredClone(initial ?? []);
    if (typeof original?.originalSource === "string" && original.originalSource &&
        !(steps.length === 1 && steps[0].params?.source === original.originalSource)) {
      const originalFile = element("details", "module-original");
      const pre = element("pre", "module-original-source", original.originalSource);
      pre.tabIndex = 0;
      originalFile.append(element("summary", "", "查看原始文件"), pre);
      header.append(originalFile);
    }
    const sourceDrafts = new WeakMap();
    const pythonById = new Map(pythonModules.map(module => [module.id, module]));
    function binding(p) {
      if (p.ref) return window.RobanSources?.get(p.ref);
      if (p.module_id) {
        const module = pythonById.get(p.module_id);
        if (module) return {name:module.name, source:module.source, entry:"run(robot)", origin:"工程模块库 · " + module.name};
      }
    }

    const stepList = element("div", "module-steps");
    const alert = element("p", "module-alert");
    alert.setAttribute("role", "status");
    const save = element("button", "module-primary", original ? "保存修改" : capture ? "封装并替换片段" : "保存并插入");
    save.type = "submit";

    const pageSize = 24;
    let page = 0;
    const expanded = new Set();
    const navigation = element("nav", "module-range");
    navigation.setAttribute("aria-label", "动作组步骤分页");

    function definition(draftName, sequence) {
      const start = original?.nodes?.find(n => n.type === "start") || {id:uid("start"), type:"start", params:{}, x:40, y:80};
      const nodes = [start, ...sequence.map((s,i) => ({
        ...s, id:s.id || uid("step"), x:start.x + (i + 1) * 196, y:start.y
      }))];
      const priorEdges = new Map(original?.edges?.map(edge => [edge.from, edge]));
      const edges = nodes.slice(1).map((n,i) => {
        const from = nodes[i].id;
        const prior = priorEdges.get(from);
        return prior?.to === n.id ? prior : {from, to:n.id};
      });
      return {...original, id, name:draftName, description:description.value.trim(), nodes, edges};
    }

    function defaults(type, index) {
      switch (type) {
        case "call_action": return {action_id:actionOptions[0]?.id ?? ""};
        case "move_joint": return {joint_id:22, target_deg:0, duration_ms:800};
        case "pose": return {targets:[{joint_id:21,target_deg:0},{joint_id:22,target_deg:0}], duration_ms:800};
        case "sdk_pose": return {angles:Array(22).fill(0), duration_ms:800, hold_ms:0};
        case "course_music": return {file:"", delay_ms:0};
        case "source_module": return {name:"自定义函数", entry:"custom_step", source:"def custom_step():\n    pass\n"};
        case "track_keyframe": {
          const previous = steps[index-1];
          const time = previous?.type === type ? previous.params.time_ms + 10 : 0;
          return {time_ms:time, points:{"22":[0,[0,0],[0,0]]}};
        }
        default: return {duration_ms:500};
      }
    }
    function insert(index) {
      const step = {id:uid("step"), type:"wait", params:defaults("wait", index)};
      steps.splice(index,0,step);
      expanded.add(step);
      page = Math.floor(index / pageSize);
      draw();
      stepList.querySelectorAll("details")[index % pageSize].scrollIntoView({block:"nearest"});
    }

    function stepText(step) {
      const p = step.params;
      switch (step.type) {
        case "sdk_pose": return "到达 " + p.duration_ms + " ms · 停留 " + p.hold_ms + " ms";
        case "track_keyframe": return p.time_ms + " ms · " + Object.keys(p.points).length + " 个关节";
        case "course_music": return (p.file || "填写文件名") + " · 间隔 " + p.delay_ms + " ms";
        case "source_module": {
          const implementation = binding(p);
          return implementation ? implementation.name : (p.name || p.ref || p.module_id || "源码") + " · 未选择执行函数";
        }
        case "call_action": return actionOptions.find(a => a.id === p.action_id)?.name || "";
        case "pose": return p.targets.length + " 个关节 · " + p.duration_ms + " ms";
        case "move_joint": return core.jointName(p.joint_id) + " · " + p.target_deg + "°";
        default: return p.duration_ms + " ms";
      }
    }
    function jointSelector(id, used, onChange) {
      const available = jointIds.filter(n => n === id || !used.includes(n));
      return select(available.map(n => [n, n + " · " + core.jointName(n)]), id, value => onChange(Number(value)));
    }

    function sourceEditor(body, step, update, rebuild) {
      const p = step.params;
      const implementation = binding(p);
      const bound = Boolean(p.ref || p.module_id);
      const panel = element("section", "module-source");
      panel.setAttribute("aria-label", "模块");
      const picker = element("select");
      picker.add(new Option("未选择执行函数", ""));
      function options(title, items, prefix) {
        if (!items.length) return;
        const group = element("optgroup");
        group.label = title;
        for (const item of items) group.append(new Option(item.name, prefix + item.id));
        picker.append(group);
      }
      options("课程函数", window.RobanSources?.entries || [], "course:");
      options("工程 MyBlock", pythonModules, "project:");
      const selected = p.ref ? "course:" + p.ref : p.module_id ? "project:" + p.module_id : "";
      if (bound && !implementation) picker.add(new Option("原执行函数已不可用", selected));
      picker.value = selected;
      picker.onchange = () => {
        if (!bound) sourceDrafts.set(step, p);
        if (picker.value.startsWith("course:")) step.params = {ref:picker.value.slice(7)};
        else if (picker.value.startsWith("project:")) step.params = {module_id:picker.value.slice(8)};
        else step.params = sourceDrafts.get(step) || (implementation ? {
          name:implementation.name, origin:implementation.origin, entry:implementation.entry, source:implementation.source
        } : defaults("source_module"));
        rebuild();
      };
      panel.append(field("模块实现", picker));
      if (bound && !implementation) {
        panel.append(element("p", "field-note", "原执行函数已不可用。请在「模块实现」重新选择课程函数或工程 MyBlock。"));
        body.append(panel);
        return;
      }

      const data = implementation || p;
      if (bound) {
        const meta = element("p", "field-note course-source");
        meta.textContent = [data.origin, data.entry && "入口 " + data.entry].filter(Boolean).join(" · ");
        panel.append(meta);
        if (p.module_id) panel.append(element("p", "field-note", "调用工程中的 MyBlock。在模块库编辑后，此处同步显示最新源码。"));
      } else {
        const info = element("div", "module-source-meta");
        for (const [key, label] of [["name","模块名称"], ["origin","来源文件"], ["entry","入口函数"]]) {
          const input = element("input");
          input.value = p[key] || "";
          input.required = key === "name";
          input.oninput = () => { p[key] = input.value; update(); };
          info.append(field(label, input));
        }
        panel.append(element("p", "field-note", "源码已保存。要导出或运行这一步，请在「模块实现」选择课程函数或工程 MyBlock，再保存。"), info);
      }
      const source = element("textarea", "module-step-source");
      source.value = data.source || "";
      source.rows = Math.min(15, Math.max(4, source.value.split("\n").length));
      source.wrap = "off";
      source.spellcheck = false;
      source.autocapitalize = "off";
      source.setAttribute("autocorrect", "off");
      source.readOnly = bound;
      source.required = !bound;
      if (!bound) source.oninput = () => { p.source = source.value; };
      const note = element("span", "field-note");
      note.setAttribute("role", "status");
      const actions = element("div", "module-source-actions");
      actions.append(copySourceButton(source, note), note);
      panel.append(field("Python 源码", source), actions);
      body.append(panel);
    }

    function editParams(body, step, update, rebuild) {
      const p = step.params;
      function numeric(label, object, key, min, max, increment = "any") {
        return numberField(label, object[key], min, max, increment, v => { object[key] = v; update(); });
      }
      function angle(label, id, object, key) {
        return numeric(label, object, key, ...core.limits[id]);
      }
      function addJoint(used, add) {
        const available = jointIds.filter(id => !used.includes(id));
        if (!available.length) return;
        const group = element("div", "module-target");
        const joint = select(available.map(id => [id, id+" · "+core.jointName(id)]), available[0], () => {});
        group.append(field("待添加关节", joint), button("添加关节", () => { add(Number(joint.value)); rebuild(); }));
        body.append(group);
      }
      function targetRow(target, used, remove) {
        const group = element("div", "module-target");
        group.append(field("关节", jointSelector(target.joint_id, used, id => { target.joint_id=id; rebuild(); })),
          angle("目标角度（°）", target.joint_id, target, "target_deg"));
        if (remove && used.length > 1) group.append(button("移除关节", () => { remove(); rebuild(); }));
        body.append(group);
      }
      if (step.type === "source_module") {
        sourceEditor(body, step, update, rebuild);
      } else if (step.type === "sdk_pose") {
        body.append(numeric("到达时长（ms）",p,"duration_ms",0,undefined,1),
          numeric("停留时长（ms）",p,"hold_ms",0,undefined,1));
        const angles = element("div","module-target module-angles");
        for (const id of jointIds) {
          angles.append(angle(id + " · " + core.jointName(id) + "（°）", id, p.angles, id-1));
        }
        body.append(angles);
      } else if (step.type === "track_keyframe") {
        body.append(numeric("关键帧时间（ms）",p,"time_ms",0,undefined,10));
        const used = Object.keys(p.points).map(Number);
        for (const id of used) {
          const point = p.points[id];
          const group = element("fieldset","module-target");
          const legend = element("legend", "", id + " · " + core.jointName(id));
          group.append(legend, angle("目标角度（°）",id,point,0),
            numeric("左控制点 Δt（ms）",point[1],0), numeric("左控制点 Δ角度（°）",point[1],1),
            numeric("右控制点 Δt（ms）",point[2],0), numeric("右控制点 Δ角度（°）",point[2],1));
          if (used.length > 1) group.append(button("移除关节", () => { delete p.points[id]; rebuild(); }));
          body.append(group);
        }
        addJoint(used, id => { p.points[id] = [0,[0,0],[0,0]]; });
      } else if (step.type === "course_music") {
        const filename = element("input");
        filename.required = true;
        filename.maxLength = 255;
        filename.value = p.file;
        filename.placeholder = "例如：hello.wav";
        filename.oninput = () => { p.file=filename.value; update(); };
        body.append(field("机器人音频文件名",filename), numeric("播放后间隔（ms）",p,"delay_ms",0));
      } else if (step.type === "call_action") {
        body.append(field("动作",select(actionOptions.map(a => [a.id,a.name]),p.action_id,v => { p.action_id=v; update(); })));
      } else {
        if (step.type === "move_joint") targetRow(p,[]);
        if (step.type === "pose") {
          const used = p.targets.map(target => target.joint_id);
          p.targets.forEach((target,index) => targetRow(target, used, () => p.targets.splice(index,1)));
          addJoint(used, id => p.targets.push({joint_id:id,target_deg:0}));
        }
        const wait = step.type === "wait";
        body.append(numeric(wait ? "等待时长（ms）" : "过渡时长（ms）",p,"duration_ms",wait ? 0 : 10,undefined,wait ? 1 : 10));
      }
    }

    function stepRow(step, i) {
      const row = element("details", "module-step");
      const summary = element("summary");
      const number = element("span", "module-step-number", String(i + 1));
      const kind = element("span", "module-step-kind");
      const description = element("span", "module-step-description");
      summary.append(number, kind, description);
      row.append(summary);
      function update() {
        kind.textContent = stepTypes[step.type];
        description.textContent = stepText(step);
        summary.setAttribute("aria-label", "第 " + (i + 1) + " 步，" + kind.textContent + "，" + description.textContent);
      }
      const editor = element("div", "module-step-editor");
      function rebuild() {
        update();
        editor.replaceChildren();
        const line = element("div", "module-step-head");
        const choices = Object.entries(stepTypes).filter(([key]) => key !== "call_action" || actionOptions.length);
        const type = select(choices, step.type, value => { step.type=value; step.params=defaults(value,i); rebuild(); });
        type.setAttribute("aria-label", "第 " + (i+1) + " 步类型");
        function move(to) {
          [steps[to],steps[i]] = [steps[i],steps[to]];
          page = Math.floor(to / pageSize);
          draw();
        }
        const up = button("↑", () => move(i - 1));
        const down = button("↓", () => move(i + 1));
        up.disabled = i === 0;
        down.disabled = i + 1 === steps.length;
        up.setAttribute("aria-label","上移第 " + (i+1) + " 步");
        down.setAttribute("aria-label","下移第 " + (i+1) + " 步");
        line.append(type, up, down, button("在下方插入", () => insert(i+1)),
          button("移除步骤", () => { expanded.delete(step); steps.splice(i,1); draw(); }));
        const body = element("div","module-params");
        editParams(body,step,update,rebuild);
        editor.append(line, body);
      }
      row.addEventListener("toggle", () => {
        if (row.open) {
          expanded.add(step);
          if (!editor.hasChildNodes()) rebuild();
          if (!editor.parentNode) row.append(editor);
        } else {
          expanded.delete(step);
          editor.remove();
          editor.replaceChildren();
        }
      });
      update();
      row.open = expanded.has(step);
      return row;
    }
    function draw() {
      const totalPages = Math.max(1, Math.ceil(steps.length/pageSize));
      page = Math.min(page,totalPages - 1);
      const start = page * pageSize;
      stepList.replaceChildren(...steps.slice(start,start+pageSize).map((step,i) => stepRow(step,start+i)));
      navigation.replaceChildren();
      if (totalPages <= 1) return;
      const jump = select(Array.from({length:totalPages}, (_,n) =>
        [n, (n*pageSize+1) + "–" + Math.min((n+1)*pageSize,steps.length)]), page, n => { page = Number(n); draw(); });
      const previous = button("上一页", () => { page--; draw(); });
      const next = button("下一页", () => { page++; draw(); });
      previous.disabled = page === 0;
      next.disabled = page === totalPages - 1;
      navigation.append(field("显示步骤",jump), previous, next);
    }

    const add = button("＋ 添加步骤", () => insert(steps.length));
    const footer = element("div", "module-buttons");
    footer.append(button("取消", () => el.close()), save);
    const sequence = element("section", "module-sequence");
    sequence.append(element("h3", "", "执行步骤"), navigation, stepList, add);
    form.append(header, sequence, alert, footer);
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
      const entry = element("div");
      entry.append(term, element("dd", "", meaning));
      list.append(entry);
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
    name.readOnly = true;
    name.placeholder = "从 Python 源码读取";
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
    name.value = source.value === template ? "run" : (original?.name ?? "");
    const initial = {description:description.value, source:source.value};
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
    const offlineMessage = "校验与保存需要本机工作台。请在 RobanStudio 目录运行 python3 backend/server.py，再打开终端显示的地址。";
    const status = element("p", "myblock-status", localService ? "" : offlineMessage);
    status.setAttribute("role", "status");
    const sourceBar = element("div", "myblock-source-bar");
    const sourceLabel = element("label", "", "Python 源码");
    sourceLabel.htmlFor = source.id;
    sourceBar.append(sourceLabel, copySourceButton(source, status));
    const sourceField = element("div", "myblock-source-field");
    sourceField.append(sourceBar, source);

    const actions = element("div", "myblock-actions");
    const check = button("校验代码", () => validate(false));
    const save = element("button", "module-primary", original ? "保存修改" : "保存并插入");
    save.type = "submit";
    actions.append(button("取消", onClose), check, save);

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
    form.append(author, field("模块名称（入口函数名）", name), sourceField, field("模块说明（选填）", description),
      actions, status, robotReference(actionOptions));
    host.replaceChildren(form);

    let pending = null, generating = false, inspection = null, previewTimer;
    function clearInspection() {
      clearTimeout(previewTimer);
      inspection?.controller.abort();
      inspection = null;
    }
    async function readMetadata(code, signal) {
      const response = await fetch("/api/modules/validate", {
        method:"POST", signal, headers:{"Content-Type":"application/json"},
        body:JSON.stringify({source:code, actions:actionOptions})
      });
      if (!response.headers.get("Content-Type")?.includes("application/json"))
        throw new Error("未收到校验结果，请检查 RobanStudio 本机服务。");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "代码校验失败。");
      if (!result.entrypoint || typeof result.entrypoint !== "string" ||
          !Array.isArray(result.actionIds) || !Array.isArray(result.uses))
        throw new Error("本机服务未返回有效的入口函数和模块依赖。");
      return result;
    }
    function inspect() {
      if (!inspection || inspection.controller.signal.aborted) {
        const controller = new AbortController();
        inspection = {controller, result:readMetadata(source.value, controller.signal)};
      }
      return inspection;
    }
    function scheduleNamePreview() {
      clearInspection();
      name.value = "";
      if (!localService || !source.value.trim()) return;
      previewTimer = setTimeout(async () => {
        const job = inspect();
        try {
          const result = await job.result;
          if (inspection === job) name.value = result.entrypoint;
        } catch {
          if (inspection === job) inspection = null;
        }
      }, 450);
    }
    source.addEventListener("input", scheduleNamePreview);
    if (localService && original && source.value !== template) scheduleNamePreview();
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
            || typeof result.entrypoint !== "string" || !result.entrypoint)
          throw new Error("模型未返回完整的 Python 模块。");
        clearInspection();
        source.value = result.source;
        name.value = result.entrypoint;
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
      const code = source.value;
      if (!code.trim()) { source.focus(); status.textContent = "请输入 Python 源码。"; return; }
      clearTimeout(previewTimer);
      const job = inspect();
      const request = job.controller;
      setPending(request);
      status.textContent = "正在校验代码…";
      try {
        const result = await job.result;
        if (request !== pending) return;
        name.value = result.entrypoint;
        if (commit) {
          onSave({id, kind:"python", name:result.entrypoint, description:description.value.trim(),
            source:code, actionIds:result.actionIds, uses:result.uses});
          onClose();
        } else status.textContent = "代码校验通过。";
      } catch (error) {
        if (inspection === job) inspection = null;
        if (request === pending) status.textContent = error.message;
      } finally {
        if (request === pending) setPending(null);
      }
    }
    return {
      focus() { source.focus({preventScroll:true}); },
      focusAI() { author.open = true; intent.focus({preventScroll:true}); },
      isDirty() {
        return Boolean(intent.value.trim()) || description.value !== initial.description || source.value !== initial.source;
      },
      dispose() {
        clearInspection();
        pending?.abort();
        pending = null;
        form.remove();
      }
    };
  }

  window.RobanModules = {chooseRange, open, openCode, mountSettings};
})();
