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
  // Older engines need a measured height when a field is revealed or its text wraps.
  function watchTextareaSize(root) {
    if (CSS.supports("field-sizing", "content")) return null;
    const measured = new WeakMap();
    function refresh() {
      for (const field of root.querySelectorAll("textarea")) {
        if (!field.clientWidth) continue;
        const prior = measured.get(field);
        const width = field.getBoundingClientRect().width;
        if (prior?.width === width && prior.value === field.value && prior.height === field.clientHeight) continue;
        const style = getComputedStyle(field);
        const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
        field.style.height = "0px";
        field.style.height = Math.ceil(field.scrollHeight + borders) + "px";
        measured.set(field, {width, value:field.value, height:field.clientHeight});
      }
    }
    const layout = new ResizeObserver(refresh);
    layout.observe(root);
    const shown = new MutationObserver(refresh);
    shown.observe(root, {subtree:true, childList:true, attributes:true, attributeFilter:["open","hidden"]});
    root.addEventListener("input", refresh);
    window.addEventListener("resize", refresh);
    refresh();
    return {refresh, disconnect() {
      root.removeEventListener("input", refresh);
      window.removeEventListener("resize", refresh);
      layout.disconnect();
      shown.disconnect();
    }};
  }
  function dialog(title) {
    const el = element("dialog", "module-dialog");
    el.setAttribute("aria-label", title);
    el.append(element("h2", "", title));
    const sizing = watchTextareaSize(el);
    el.addEventListener("close", () => {
      sizing?.disconnect();
      el.remove();
    }, {once:true});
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

  let browserProvider = null;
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
          url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname)) ||
          url.username || url.password || url.port === "0" || /[^!-~]|[?#\\]/.test(baseUrl))
        throw new Error("请输入 HTTPS API 基址或本机 HTTP 地址，去掉用户信息、查询参数和片段。");
      const apiKey = body.apiKey || (browserProvider?.baseUrl === baseUrl ? browserProvider.apiKey : "");
      if (!/^[!-~]+$/.test(apiKey)) throw new Error("请为此 API 基址输入有效的 API Key。");
      if (!body.model || /[\u0000-\u001f\u007f]/.test(body.model)) throw new Error("请输入供应商提供的模型 ID。");
      browserProvider = {baseUrl, model:body.model, apiKey};
    }
    if (body) document.dispatchEvent(new Event(modelChange));
    return {baseUrl:browserProvider?.baseUrl || "https://api.openai.com/v1", model:browserProvider?.model || "",
      hasKey:Boolean(browserProvider), source:browserProvider ? "page" : "none"};
  }
  async function serviceSettings(body) {
    const response = await fetch("/api/model-settings", {
      method:body ? "POST" : "GET", cache:"no-store", redirect:"error",
      ...(body ? {headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)} : {})
    });
    if (!body && (response.status === 404 || response.ok && response.headers.get("Content-Type")?.includes("text/html"))) {
      staticHost = true;
      document.dispatchEvent(new Event(modelChange));
      return browserSettings();
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "无法更新模型设置。");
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

    function setOpen(open, restoreFocus=true) {
      if (panel.hidden === !open) return;
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      onOpenChange?.(open);
      if (open) {
        refresh?.();
        panel.querySelector("h2").focus({preventScroll:true});
      } else {
        key.value = "";
        if (restoreFocus) toggle.focus({preventScroll:true});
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
    for (const input of [base, model, key]) {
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
            typeof result.hasKey !== "boolean" || !["none","environment","page"].includes(result.source))
          throw new Error("请从最新版本的本机工作台打开模型设置。");
        settings = result;
        base.value = settings.baseUrl;
        refreshModels(settings.model);
        key.value = "";
        requireKey();
        const sources = {page:"正在使用页面设置，重启本机服务后清除。", environment:"当前设置来自本机服务的启动环境。", none:"页面设置在本机服务重启后清除。"};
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
      if (!save.disabled) update({baseUrl:base.value.trim(), model:model.value.trim(), apiKey:key.value.trim()});
    };
    refresh = () => update();
    return {close:(restoreFocus=true) => setOpen(false, restoreFocus)};
  }

  function basicStepText(step, actions) {
    const p = step.params;
    if (step.type === "call_action") return actions.find(a => a.id === p.action_id)?.name || "";
    if (step.type === "pose") return p.targets.length + " 个关节 · " + p.duration_ms + " ms";
    if (step.type === "move_joint") return core.jointName(p.joint_id) + " · " + p.target_deg + "°";
    return p.duration_ms + " ms";
  }

  function chooseRange({ordered, selected, actions, onChoose}) {
    const list = ordered.slice(1);
    const titles = list.map(node => types[node.type] || "");
    const options = titles.flatMap((title, i) => title ? [[String(i), (i + 1) + ". " + title]] : []);
    if (!options.length) return;
    const el = dialog("封装画布片段");
    el.classList.add("module-range-dialog");
    const firstIndex = list.findIndex(node => node.id === selected);
    const first = select(options, options.find(([id]) => Number(id) === firstIndex)?.[0] ?? options[0][0], update);
    const last = element("select");
    const preview = element("ol", "module-range-preview");
    const count = element("h3");
    count.setAttribute("aria-live", "polite");
    function previewRange() {
      const start = Number(first.value), end = Number(last.value);
      count.textContent = "选中步骤 · " + (end - start + 1);
      preview.start = start + 1;
      preview.replaceChildren(...list.slice(start, end + 1).map(node => {
        const item = element("li");
        item.append(element("strong", "", types[node.type]), element("span", "", basicStepText(node, actions)));
        return item;
      }));
    }
    function update() {
      const start = Number(first.value);
      last.replaceChildren();
      for (let i = start; i < list.length && titles[i]; i++) {
        last.add(new Option((i + 1) + ". " + titles[i], String(i)));
      }
      last.selectedIndex = last.options.length - 1;
      previewRange();
    }
    last.onchange = previewRange;
    update();
    const fields = element("div", "module-range-fields");
    fields.append(field("起始积木", first),field("结束积木", last));
    const group = element("section", "module-selected-range");
    group.append(count, preview);
    const buttons = element("div", "module-buttons");
    buttons.append(button("取消", () => el.close()), button("下一步", () => {
      const nodes = list.slice(Number(first.value), Number(last.value) + 1);
      el.close();
      onChoose(nodes);
    }));
    const body = element("div", "module-range-body");
    body.append(fields, group, buttons);
    el.append(body);
    el.showModal();
  }

  function open({id, original, steps:initial, capture, actionOptions, pythonModules = [], uid, onSave}) {
    const title = original?.courseId ? "编辑动作组" : original ? "编辑积木组合" : capture ? "封装积木组合" : "新建积木组合";
    const el = dialog(title);
    const form = element("form", "module-step-form");
    const name = element("input");
    name.required = true;
    name.className = "module-name";
    name.value = original?.name ?? "";
    name.placeholder = "例如：点头致意";
    const description = element("textarea");
    description.rows = 2;
    description.value = original?.description ?? "";
    description.placeholder = "这个组合完成什么动作？";
    const header = element("div", "module-metadata");
    header.append(field("模块名称", name), field("说明（选填）", description));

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
    const count = element("h3");
    const alert = element("p", "module-alert");
    alert.setAttribute("role", "status");
    const save = element("button", "module-primary", original ? "保存修改" : capture ? "封装并替换片段" : "保存并插入");
    save.type = "submit";
    function updateSave() {
      save.disabled = !name.value.trim() || !steps.length;
    }
    name.addEventListener("input", updateSave);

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
      showStep(index);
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
        default: return basicStepText(step, actionOptions);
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
        rebuild(".module-source select");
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
      source.rows = 3;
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
        group.classList.add("module-add-joint");
        group.append(field("待添加关节", joint), button("添加关节", () => {
          const id = Number(joint.value);
          add(id);
          rebuild('[data-joint="' + id + '"] input');
        }));
        body.append(group);
      }
      function targetRow(target, used, remove) {
        const group = element("div", "module-target");
        group.dataset.joint = target.joint_id;
        group.append(field("关节", jointSelector(target.joint_id, used, id => {
          target.joint_id = id;
          rebuild('[data-joint="' + id + '"] select');
        })), angle("目标角度（°）", target.joint_id, target, "target_deg"));
        if (remove && used.length > 1) group.append(button("移除关节", () => {
          remove();
          rebuild(".module-add-joint select");
        }));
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
          group.dataset.joint = id;
          const legend = element("legend", "", id + " · " + core.jointName(id));
          group.append(legend, angle("目标角度（°）",id,point,0),
            numeric("左控制点 Δt（ms）",point[1],0), numeric("左控制点 Δ角度（°）",point[1],1),
            numeric("右控制点 Δt（ms）",point[2],0), numeric("右控制点 Δ角度（°）",point[2],1));
          if (used.length > 1) group.append(button("移除关节", () => {
            delete p.points[id];
            rebuild(".module-add-joint select");
          }));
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
      function rebuild(focusSelector) {
        update();
        editor.replaceChildren();
        const line = element("div", "module-step-head");
        const choices = Object.entries(stepTypes).filter(([key]) => key !== "call_action" || actionOptions.length);
        const type = select(choices, step.type, value => {
          step.type = value;
          step.params = defaults(value, i);
          rebuild(".module-step-head select");
        });
        type.setAttribute("aria-label", "第 " + (i+1) + " 步类型");
        function move(to) {
          [steps[to],steps[i]] = [steps[i],steps[to]];
          showStep(to);
        }
        const up = button("↑", () => move(i - 1));
        const down = button("↓", () => move(i + 1));
        up.disabled = i === 0;
        down.disabled = i + 1 === steps.length;
        up.setAttribute("aria-label","上移第 " + (i+1) + " 步");
        down.setAttribute("aria-label","下移第 " + (i+1) + " 步");
        line.append(type, up, down, button("在下方插入", () => insert(i+1)),
          button("移除步骤", () => {
            expanded.delete(step);
            steps.splice(i,1);
            showStep(Math.min(i, steps.length - 1));
          }));
        const body = element("div","module-params");
        editParams(body,step,update,rebuild);
        editor.append(line, body);
        if (focusSelector) editor.querySelector(focusSelector)?.focus();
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
    function showStep(index) {
      page = Math.floor(Math.max(0, index) / pageSize);
      draw();
      const row = stepList.children[index % pageSize];
      (row?.querySelector("summary") || add).focus();
    }
    function draw() {
      count.textContent = "执行步骤 · " + steps.length;
      updateSave();
      const totalPages = Math.max(1, Math.ceil(steps.length/pageSize));
      page = Math.min(page,totalPages - 1);
      const start = page * pageSize;
      stepList.replaceChildren(...steps.slice(start,start+pageSize).map((step,i) => stepRow(step,start+i)));
      navigation.replaceChildren();
      if (totalPages <= 1) return;
      const jump = select(Array.from({length:totalPages}, (_,n) =>
        [n, (n*pageSize+1) + "–" + Math.min((n+1)*pageSize,steps.length)]), page, n => showStep(Number(n) * pageSize));
      const previous = button("上一页", () => showStep((page - 1) * pageSize));
      const next = button("下一页", () => showStep((page + 1) * pageSize));
      previous.disabled = page === 0;
      next.disabled = page === totalPages - 1;
      navigation.append(field("显示步骤",jump), previous, next);
    }

    const add = button("＋ 添加步骤", () => insert(steps.length));
    const footer = element("div", "module-buttons");
    footer.append(button("取消", () => el.close()), save);
    const sequence = element("section", "module-sequence");
    const sequenceHead = element("div", "module-sequence-head");
    sequenceHead.append(count, add);
    sequence.append(sequenceHead, navigation, stepList);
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

  function previewEntrypoint(code) {
    const names = [...code.matchAll(/^def ([A-Za-z][A-Za-z0-9_]*)\(\s*robot\s*\)\s*:/gm)].map(match => match[1]);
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
        text += decoder.decode(value, {stream:true});
      }
    } finally { reader.releaseLock(); }
    return JSON.parse(text + decoder.decode())?.choices?.[0];
  }

  async function browserDraft(payload, signal, onStep) {
    const provider = browserProvider;
    if (!provider) throw new Error("请先在模型设置中填写 API 基址、模型和密钥。");
    const author = window.RobanAuthoring;
    if (!author?.systemPrompt || !author.reference) throw new Error("模型编写参考未加载，请刷新工作台。");
    onStep({phase:"context", state:"done", message:"已读取可用动作目录、模型要求和机器人接口。"});
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, {once:true});
    if (signal.aborted) abort();
    const timeout = setTimeout(() => { timedOut = true; abort(); }, 45000);
    onStep({phase:"generate", state:"running", message:"正在请求 " + provider.model + "。"});
    try {
      const response = await fetch(provider.baseUrl + "/chat/completions", {
        method:"POST", signal:controller.signal, credentials:"omit", mode:"cors", redirect:"error", referrerPolicy:"no-referrer",
        headers:{"Authorization":"Bearer " + provider.apiKey, "Content-Type":"application/json"},
        body:JSON.stringify({model:provider.model, messages:[
          {role:"system", content:author.systemPrompt},
          {role:"user", content:JSON.stringify({...payload, ...author.reference})}
        ]})
      });
      if (!response.ok) {
        const hint = {401:"请核对 API Key", 403:"请核对账户权限", 404:"请核对 API 基址和模型 ID",
          429:"请检查请求频率和账户配额"}[response.status] || "请检查模型配置和供应商状态";
        throw new Error("模型服务返回 HTTP " + response.status + "，" + hint + "。");
      }
      const choice = await providerChoice(response);
      if (!choice || choice.finish_reason && choice.finish_reason !== "stop" || typeof choice.message?.content !== "string")
        throw new Error("模型服务未返回完整草稿。");
      let text = choice.message.content.trim();
      if (text.startsWith("```")) text = text.replace(/^```(?:json)?\s*\n/i, "").replace(/\n```$/, "");
      const draft = JSON.parse(text);
      if (typeof draft?.unsupported === "string") throw new Error("模型报告缺少所需能力：" + draft.unsupported.slice(0,240));
      if (draft?.kind !== "python" || typeof draft.source !== "string" || !draft.source.trim() || draft.source.length > 16000)
        throw new Error("模型须返回最多 16000 字的 Python 源码。");
      onStep({phase:"generate", state:"done", message:"已收到 " + provider.model + " 的 Python 草稿。"});
      return {kind:"python", source:draft.source, entrypoint:previewEntrypoint(draft.source)};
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
      method:"POST", signal, headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
    });
    const response = await post("/api/modules/generate/stream", payload);
    if (response.status === 404) {
      onStep({phase:"generate", state:"running",
        message:"等待已运行的服务返回草稿。重启 RobanStudio 服务可查看逐步校验记录。"});
      const {history, ...legacyBody} = payload;
      const legacy = await post("/api/modules/generate", legacyBody);
      const result = await legacy.json();
      if (!legacy.ok) throw new Error(result.error || "生成失败。");
      onStep({phase:"generate", state:"done", message:"已收到服务校验过的草稿。"});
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
        buffer += decoder.decode(value, {stream:!done});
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

  function sourceDiff(before, after) {
    const oldLines = before.replace(/\r\n/g, "\n").split("\n");
    const newLines = after.replace(/\r\n/g, "\n").split("\n");
    const rows = [];
    let start = 0, oldEnd = oldLines.length, newEnd = newLines.length;
    while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++;
    while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    if (start === oldLines.length && start === newLines.length)
      return element("p", "agent-note", "本次草稿与原源码相同。");
    // Find a longest common subsequence in the changed region. A full rewrite can
    // contain thousands of lines, so cap the table and show complete versions then.
    const width = newEnd - start + 1;
    const cells = (oldEnd - start + 1) * width;
    if (cells > 1000000)
      return element("p", "agent-note", "变更范围较大，可展开下方完整源码进行对照。");
    const lengths = new Uint16Array(cells);
    for (let i = oldEnd - 1; i >= start; i--) {
      for (let j = newEnd - 1; j >= start; j--) {
        const k = (i - start) * width + j - start;
        lengths[k] = oldLines[i] === newLines[j] ? 1 + lengths[k + width + 1] :
          Math.max(lengths[k + 1], lengths[k + width]);
      }
    }
    let i = start, j = start, added = 0, removed = 0, lastChange = -1;
    while (i < oldEnd || j < newEnd) {
      const k = (i - start) * width + j - start;
      if (i < oldEnd && j < newEnd && oldLines[i] === newLines[j]) {
        i++; j++;
        continue;
      }
      if (lastChange >= 0 && rows[lastChange].after < i) rows.push({gap:true});
      if (i < oldEnd && (j === newEnd || lengths[k + width] >= lengths[k + 1])) {
        rows.push({sign:"−", number:i + 1, text:oldLines[i++], after:i});
        removed++;
      } else {
        rows.push({sign:"+", number:j + 1, text:newLines[j++], after:i});
        added++;
      }
      lastChange = rows.length - 1;
    }
    const view = element("details", "agent-diff");
    view.open = true;
    const lines = element("div", "agent-diff-lines");
    lines.tabIndex = 0;
    lines.setAttribute("aria-label", "变更行，删除行使用原行号，新增行使用新行号");
    for (const row of rows) {
      if (row.gap) { lines.append(element("div", "diff-gap", "…")); continue; }
      const line = element("div", row.sign === "+" ? "diff-add" : "diff-remove");
      line.append(element("span", "", row.sign + " " + row.number), element("code", "", row.text));
      lines.append(line);
    }
    view.append(element("summary", "", "变更行 · +" + added + " / −" + removed), lines);
    return view;
  }

  // Keep the last few saved conversations in this tab. Project JSON only carries
  // the module itself; a different source with the same ID starts a new session.
  const sessionKey = "robanstudio.myblock.agent.v1";
  let savedSessions;
  function moduleSessions() {
    if (savedSessions) return savedSessions;
    savedSessions = new Map();
    try {
      const stored = JSON.parse(sessionStorage.getItem(sessionKey));
      if (Array.isArray(stored)) {
        for (const entry of stored.slice(-6)) {
          if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1]?.source === "string")
            savedSessions.set(entry[0], entry[1]);
        }
      }
    } catch { /* Private browsing and file previews may block tab storage. */ }
    return savedSessions;
  }
  function rememberSession(id, session) {
    const sessions = moduleSessions();
    sessions.delete(id);
    sessions.set(id, session);
    if (sessions.size > 6) sessions.delete(sessions.keys().next().value);
    try { sessionStorage.setItem(sessionKey, JSON.stringify([...sessions])); }
    catch { /* The in-memory history is still available until reload. */ }
  }

  function openCode({host, original, id, actionOptions, localService, onSave, onClose, ai=true}) {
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
    source.rows = 3;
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
    const usesBackend = () => localService && !staticHost;
    const status = element("p", "myblock-status");
    status.setAttribute("role", "status");
    const sourceBar = element("div", "myblock-source-bar");
    const sourceLabel = element("label", "", "Python 源码");
    sourceLabel.htmlFor = source.id;
    sourceBar.append(sourceLabel, copySourceButton(source, status));
    const sourceField = element("div", "myblock-source-field");
    sourceField.append(sourceBar, source);

    const check = button("校验源码", () => validate(false));
    const save = button(original ? "保存修改" : "保存并插入画布", () => validate(true));
    save.className = "module-primary";
    const actions = element("div", "myblock-actions");
    actions.append(check, save);
    const editor = element("section", "myblock-code-view");
    const entryField = field("入口函数", name);
    editor.append(entryField, sourceField, field("模块说明（选填）", description),
      actions, status, robotReference(actionOptions));

    const agent = element("section", "myblock-agent");
    const agentTab = button("Agent 对话", () => showView(true));
    const sourceTab = button("模块源码", () => showView(false));
    const switcher = element("div", "myblock-switcher");
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "构建视图");
    switcher.append(agentTab, sourceTab);
    const transcript = element("div", "agent-transcript");
    transcript.setAttribute("aria-label", "构建对话");
    transcript.tabIndex = 0;
    const welcome = element("div", "agent-welcome");
    const mark = element("span", "agent-mark", "✦");
    mark.setAttribute("aria-hidden", "true");
    const example = button("让机器人点头两次", () => {
      intent.value = "编写一个让机器人点头两次，再回到初始姿态的模块。";
      updateControls();
      intent.focus();
    });
    welcome.append(mark, element("h3", "", original ? "想怎样修改这个模块？" : "这个模块要完成什么？"),
      element("p", "", "描述动作和触发条件，Agent 会生成可审阅的 Python 草稿。"));
    if (!original) welcome.append(example);
    transcript.append(welcome);

    const intent = element("textarea", "agent-intent");
    intent.rows = 2;
    intent.maxLength = 4000;
    intent.setAttribute("aria-label", "发给 MyBlock Agent 的任务");
    intent.placeholder = "描述任务，或提出修改要求…";
    const send = button("发送", generate);
    send.className = "module-primary";
    send.title = "发送任务（⌘ / Ctrl + Enter）";
    const stop = button("停止", stopGeneration);
    stop.className = "agent-stop";
    const context = element("span", "agent-context");
    const basis = select([["draft","上一版草稿"], ["source","当前模块源码"]], "draft", () => {});
    basis.setAttribute("aria-label", "本次修改的基础版本");
    context.title = "任务要求、可用动作目录和选定的源码将发送给已配置的模型服务。";
    const composerBar = element("div", "agent-composer-bar");
    composerBar.append(context, basis, stop, send);
    const composer = element("div", "agent-composer");
    composer.append(intent, composerBar);
    agent.append(transcript, composer);

    const staticHelp = element("details", "myblock-reference");
    const serviceLink = element("a", "", "打开本机工作台");
    serviceLink.href = "http://127.0.0.1:8765/";
    serviceLink.target = "_blank";
    serviceLink.rel = "noopener";
    staticHelp.append(element("summary", "", "如何校验并插入画布"),
      element("p", "", "复制源码，在本机工作台的 MyBlock 构建器中粘贴并保存。"),
      element("p", "", "在 RobanStudio 目录运行 python3 backend/server.py 可启动工作台。"), serviceLink);
    editor.insertBefore(staticHelp, actions);
    form.append(switcher, agent, editor);
    host.replaceChildren(form);
    const sizing = watchTextareaSize(form);
    let generation = null, validation = null, inspection = null, previewTimer;
    let candidate = null, sourceHistory = [], turnCount = 0;
    const records = [];
    function showView(showAgent) {
      editor.hidden = showAgent;
      agent.hidden = !showAgent;
      agentTab.setAttribute("aria-pressed", String(showAgent));
      sourceTab.setAttribute("aria-pressed", String(!showAgent));
    }
    function updateControls() {
      sizing?.refresh();
      const busy = Boolean(generation || validation);
      const service = usesBackend();
      const needsSettings = !service && !browserProvider;
      send.textContent = needsSettings ? "设置模型" : "发送";
      send.disabled = busy || Boolean(serviceProbe) || (!needsSettings && !intent.value.trim());
      send.title = needsSettings ? "配置此页面使用的模型" : "发送任务（⌘ / Ctrl + Enter）";
      send.hidden = Boolean(generation);
      stop.hidden = !generation;
      basis.hidden = !candidate;
      basis.disabled = busy;
      context.textContent = candidate ? "基于" : hasSource() ? "基于当前模块" : "新模块";
      actions.hidden = !service;
      staticHelp.hidden = service;
      entryField.firstChild.textContent = service ? "入口函数" : "入口函数预览（待校验）";
      check.disabled = busy || !service || !source.value.trim();
      save.disabled = check.disabled || (!original && !hasSource());
      if (candidate) candidate.controls.querySelectorAll("button").forEach(btn => { btn.disabled = busy; });
    }
    function hasSource() {
      return Boolean(source.value.trim() && source.value.trim() !== template.trim());
    }
    function stopGeneration() {
      if (!generation) return;
      const {controller, finish, task} = generation;
      generation = null;
      controller.abort();
      finish("已停止接收本次构建。", "stopped");
      if (!intent.value) intent.value = task;
      updateControls();
    }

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
      if (!usesBackend()) { name.value = previewEntrypoint(source.value); return; }
      if (!source.value.trim() || serviceProbe) return;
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
    source.addEventListener("input", () => {
      validation?.abort();
      validation = null;
      scheduleNamePreview();
      status.textContent = "";
      if (candidate) basis.value = "source";
      updateControls();
    });
    description.addEventListener("input", () => { status.textContent = ""; });
    intent.addEventListener("input", updateControls);
    if (usesBackend() && original && source.value !== template) scheduleNamePreview();

    function followingActivity() {
      return transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 48;
    }
    function addTurn(task, archived=false) {
      welcome.hidden = true;
      if (!archived) turnCount++;
      const record = {task, steps:[], message:"", state:"", review:"", entrypoint:""};
      records.push(record);
      if (records.length > 8) records.shift();
      const turn = element("article", "agent-turn");
      const prompt = element("p", "agent-question", task);
      prompt.setAttribute("aria-label", "你的任务");
      const activity = element("details", "agent-activity");
      activity.open = !archived;
      const heading = element("summary", "", "构建记录");
      const steps = element("ol");
      steps.setAttribute("aria-live", "polite");
      activity.append(heading, steps);
      const result = element("div", "agent-result");
      const note = element("p", "agent-note", "已发送构建请求。");
      note.setAttribute("role", "status");
      turn.append(prompt, activity, note, result);
      transcript.append(turn);
      transcript.scrollTop = transcript.scrollHeight;
      const items = new Map();
      const phaseNames = {context:"读取上下文", generate:"生成源码", validate:"校验源码", repair:"修订源码"};
      function step(event) {
        if (!Object.hasOwn(phaseNames, event.phase) || !["running","done","error"].includes(event.state)) return;
        const following = followingActivity();
        const key = event.phase + (event.attempt ?? "");
        const label = phaseNames[event.phase];
        let item = items.get(key);
        if (!item) {
          const row = element("li");
          const title = element("strong");
          const detail = element("span");
          row.append(title, detail);
          steps.append(row);
          const saved = {phase:event.phase, attempt:event.attempt};
          item = {row, title, detail, saved};
          items.set(key, item);
          record.steps.push(saved);
        }
        const states = {running:"进行中", done:"完成", error:"失败"};
        item.saved.state = event.state;
        item.saved.message = String(event.message || "").slice(0, 600);
        item.row.dataset.state = event.state;
        item.title.textContent = label + " · " + states[event.state];
        if (event.message) item.detail.textContent = event.message;
        note.textContent = "";
        if (following) transcript.scrollTop = transcript.scrollHeight;
      }
      function finish(message, state) {
        const following = followingActivity();
        for (const item of items.values()) {
          if (item.row.dataset.state === "running") {
            item.row.dataset.state = state;
            const terminal = state === "error" ? "失败" : state === "stopped" ? "已中止" : "完成";
            item.title.textContent = item.title.textContent.replace("进行中", terminal);
          }
        }
        record.message = message;
        record.state = state;
        activity.hidden = !items.size;
        note.dataset.state = state;
        note.textContent = message;
        if (following) transcript.scrollTop = transcript.scrollHeight;
      }
      return {result, step, finish, record};
    }
    function retireCandidate(message) {
      if (!candidate) return;
      candidate.badge.textContent = candidate.record.review = message;
      candidate.controls.remove();
      candidate = null;
    }
    function reviewDraft(turn, draft, baseSource, workingSource, history, summary) {
      if (draft?.kind !== "python" || typeof draft.source !== "string" || !draft.source.trim() ||
          typeof draft.entrypoint !== "string" || usesBackend() && !draft.entrypoint)
        throw new Error("服务未返回完整的 Python 模块。");
      const following = followingActivity();
      retireCandidate("已有更新版本");
      const badge = element("span", "agent-draft-state", "待采用");
      const header = element("div", "agent-draft-heading");
      header.append(element("strong", "", draft.entrypoint || "Python 草稿"), badge);
      const comparison = element("details", "agent-comparison");
      comparison.append(element("summary", "", baseSource ? "查看两个完整版本" : "查看生成的源码"));
      if (baseSource) comparison.append(element("p", "", "修改前"), element("pre", "", baseSource));
      comparison.append(element("p", "", "Agent 草稿"), element("pre", "", draft.source));
      const controls = element("div", "agent-draft-actions");
      const apply = button("采用草稿", () => {
        if (source.value !== workingSource && !window.confirm("模块源码已手动修改。用这份草稿替换当前源码？")) return;
        clearInspection();
        source.value = draft.source;
        name.value = draft.entrypoint;
        if (!description.value.trim()) description.value = summary;
        sourceHistory = history;
        retireCandidate("已采用");
        status.textContent = usesBackend() ? "草稿已采用，可编辑后保存。" : "草稿已采用，可继续编辑或复制源码。";
        updateControls();
        showView(false);
        source.focus({preventScroll:true});
      });
      apply.className = "module-primary";
      controls.append(button("放弃草稿", () => { retireCandidate("已放弃"); updateControls(); }), apply);
      turn.result.append(header);
      if (baseSource) turn.result.append(sourceDiff(baseSource, draft.source));
      turn.result.append(comparison, controls);
      turn.record.entrypoint = draft.entrypoint;
      turn.record.review = "待采用";
      candidate = {source:draft.source, summary, history, controls, badge, record:turn.record};
      basis.value = "draft";
      turn.finish(usesBackend() ? "已通过源码校验。" : "待本机校验 · 当前页面未进行 Python AST 校验。", "done");
      if (following) transcript.scrollTop = transcript.scrollHeight;
    }
    async function generate() {
      const task = intent.value.trim();
      if (generation || validation || serviceProbe) return;
      if (!usesBackend() && !browserProvider) {
        document.getElementById("toggle-model-settings")?.click();
        return;
      }
      if (!task) return;
      const workingSource = source.value;
      const parent = basis.value === "draft" ? candidate : null;
      const baseSource = parent?.source ?? (hasSource() ? workingSource : "");
      const history = parent?.history ?? sourceHistory;
      const payload = {description:task, actions:actionOptions};
      if (baseSource) payload.currentSource = baseSource;
      if (history.length) payload.history = history;
      const turn = addTurn(task);
      const controller = new AbortController();
      const run = {controller, finish:turn.finish, task};
      generation = run;
      intent.value = "";
      updateControls();
      try {
        const requestDraft = usesBackend() ? generateDraft : browserDraft;
        const draft = await requestDraft(payload, controller.signal, event => {
          if (generation === run) turn.step(event);
        });
        if (generation !== run) return;
        const nextHistory = [...history, {request:Array.from(task).slice(0, 1000).join("")}].slice(-4);
        reviewDraft(turn, draft, baseSource, workingSource, nextHistory, parent?.summary || description.value.trim() || task);
      } catch (error) {
        if (generation !== run) return;
        turn.finish(error instanceof SyntaxError ? "服务返回了无法读取的构建记录。" : error.message, "error");
        if (!intent.value) intent.value = task;
      } finally {
        if (generation === run) {
          generation = null;
          updateControls();
        }
      }
    }
    form.onsubmit = event => event.preventDefault();
    form.addEventListener("keydown", event => {
      if (event.isComposing || event.repeat || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key === "Enter" && event.target === intent) {
        event.preventDefault();
        generate();
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        if (!editor.hidden && !save.disabled) validate(true);
      }
    });
    async function validate(commit) {
      if (validation || generation || !usesBackend()) return;
      const code = source.value;
      if (!code.trim()) { source.focus(); status.textContent = "请输入 Python 源码。"; return; }
      if (commit && (candidate || intent.value.trim()) &&
          !window.confirm("保存当前模块源码？待采用的草稿和未发送的输入将被清除。")) return;
      clearTimeout(previewTimer);
      const job = inspect();
      validation = job.controller;
      updateControls();
      status.textContent = "正在校验源码…";
      try {
        const result = await job.result;
        if (validation !== job.controller) return;
        name.value = result.entrypoint;
        if (commit) {
          onSave({id, kind:"python", name:result.entrypoint, description:description.value.trim(),
            source:code, actionIds:result.actionIds, uses:result.uses});
          if (candidate) candidate.record.review = "保存时放弃";
          if (records.length) rememberSession(id, {source:code, records, history:sourceHistory});
          onClose();
        } else status.textContent = "源码校验通过。";
      } catch (error) {
        if (inspection === job) inspection = null;
        if (validation === job.controller) status.textContent = error.message;
      } finally {
        if (validation === job.controller) { validation = null; updateControls(); }
      }
    }
    const saved = original && moduleSessions().get(id);
    if (saved?.source === original?.source && Array.isArray(saved?.records)) {
      sourceHistory = (Array.isArray(saved.history) ? saved.history : []).filter(item =>
        typeof item?.request === "string" && item.request.trim() && item.request.length <= 2000).slice(-4);
      for (const item of saved.records.slice(-8)) {
        if (typeof item?.task !== "string" || !Array.isArray(item.steps)) continue;
        const turn = addTurn(item.task, true);
        for (const event of item.steps) if (event && typeof event === "object") turn.step(event);
        turn.finish(String(item.message || ""), String(item.state || ""));
        if (typeof item.entrypoint === "string" && item.entrypoint) {
          const header = element("div", "agent-draft-heading");
          turn.record.entrypoint = item.entrypoint;
          turn.record.review = String(item.review || "");
          header.append(element("strong", "", item.entrypoint), element("span", "agent-draft-state", turn.record.review));
          turn.result.append(header);
        }
      }
    }
    document.addEventListener(modelChange, updateControls);
    showView(ai);
    updateControls();
    return {
      focus() { (agent.hidden ? source : intent).focus({preventScroll:true}); },
      focusAI() { showView(true); intent.focus({preventScroll:true}); },
      isDirty() {
        return Boolean(turnCount || intent.value.trim()) || description.value !== initial.description || source.value !== initial.source;
      },
      dispose() {
        sizing?.disconnect();
        clearInspection();
        generation?.controller.abort();
        generation = validation = null;
        form.remove();
      }
    };
  }

  window.RobanModules = {chooseRange, open, openCode, mountSettings};
})();
