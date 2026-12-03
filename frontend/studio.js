(() => {
  "use strict";
  const core = window.RobanCore;
  const $ = id => document.getElementById(id);
  const localService = location.protocol === "http:" && ["127.0.0.1","localhost"].includes(location.hostname);
  const iconPaths = {
    blocks:'<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
    start:'<path d="m7 4 13 8-13 8z"/>', move_joint:'<circle cx="6" cy="16" r="2.8"/><circle cx="13" cy="8" r="2.4"/><path d="m8 14 3.6-4.2M15 7l4-3 2 3-3 2M3 21h10"/>',
    pose:'<path d="M4 3v8m0 4v6m8-18v3m0 4v11m8-18v10m0 4v4"/><circle cx="4" cy="13" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="20" cy="15" r="2"/>',
    call_action:'<path d="m12 2 9 5-9 5-9-5 9-5Zm-9 5v10l9 5 9-5V7m-9 5v10"/>',
    wait:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v6l4 2"/>',
    file:'<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>',new:'<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 6h6m-3-3v6"/>',folder:'<path d="M3 7V5h6l2 3h9v2M3 10h19l-3 9H3z"/>',save:'<path d="M4 3h13l3 4v14H4zM8 3v6h8V3M8 21v-8h8v8"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>', workflow:'<rect x="2" y="8" width="6" height="8" rx="1"/><rect x="16" y="8" width="6" height="8" rx="1"/><path d="M8 12h8"/>',
    cpu:'<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3"/>',
    undo:'<path d="m8 5-5 5 5 5M4 10h10a6 6 0 0 1 6 6v2"/>', redo:'<path d="m16 5 5 5-5 5m4-5H10a6 6 0 0 0-6 6v2"/>',
    minus:'<path d="M5 12h14"/>',plus:'<path d="M5 12h14m-7-7v14"/>',fit:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><rect x="9" y="9" width="6" height="6"/>',
    mouse:'<path d="M5 3v17l4.5-4.5 3.5 6 3-2-3.5-6H20z"/>',code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18"/>',list:'<path d="M8 6h13M8 12h13M8 18h13m-18-12h1m-1 6h1m-1 6h1"/>',
    copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',sliders:'<path d="M4 7h7m4 0h5M4 17h3m4 0h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    grip:'<path d="M8 5h.1m7 0h.1M8 12h.1m7 0h.1M8 19h.1m7 0h.1" stroke-width="3.2"/>',edit:'<path d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
  };
  iconPaths.call_module = iconPaths.workflow;
  const TYPES = {start:"开始",move_joint:"关节转到",pose:"同步姿态",wait:"等待",call_action:"调用动作",call_module:"调用模块"};
  const icon = key => '<svg aria-hidden="true" class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (iconPaths[key] || "") + "</svg>";
  document.querySelectorAll("[data-icon]").forEach(el => el.outerHTML = icon(el.dataset.icon));
  const esc = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const badge = t => '<span class="studio-type t-'+t+'">'+icon(t)+'</span>';
  const copy = x => JSON.parse(JSON.stringify(x));
  const uid = prefix => prefix + "_" + (globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
  const actionLibrary = window.RobanPresets;
  const defaultPreset = actionLibrary.presets.find(action=>action.id==="center_head");
  const blank = name => ({version:1,name,nodes:[{id:"s1",type:"start",x:50,y:115,params:{}}],edges:[],actions:[],modules:[]});
  function example() {
    const p=blank("头部动作演示");
    p.nodes.push({id:"m1",type:"move_joint",x:246,y:115,params:{joint_id:22,target_deg:12.9,duration_ms:1000}},
      {id:"w1",type:"wait",x:442,y:115,params:{duration_ms:500}},
      {id:"a1",type:"call_action",x:638,y:115,params:{action_id:"center_head"}});
    p.edges=[{from:"s1",to:"m1"},{from:"m1",to:"w1"},{from:"w1",to:"a1"}];
    p.actions=[{id:defaultPreset.id,name:defaultPreset.name,tracks:copy(defaultPreset.tracks)}];
    return p;
  }
  const storageKey="robanstudio.project.v1";
  function normalize(p) {
    core.validateProject(p);
    return {...p,name:p.name?.trim()||"未命名工程", actions:p.actions||[], modules:p.modules||[]};
  }
  let project=example(), loadIssue="";
  try { const data=localStorage.getItem(storageKey); if(data)project=normalize(JSON.parse(data)); }
  catch {loadIssue="上次的本地工程未能读取，已打开示例。";}
  let selected=project.nodes.find(n=>n.type==="move_joint")?.id || project.nodes[0].id;
  let shelfTab="blocks", outputTab="code", result=null, toastTimer, scrollCode=true, draggedAction=null;
  let codeEditor=null, projectIdentity=Symbol();
  const past=[], future=[];
  const graph=window.RobanGraph.mount($("canvas"),{
    onSelect(id){
      showCodePanel(false);
      if(id!==selected && node(id)){selected=id;graph.render(project,selected);inspector();}
    },
    onMove(id,x,y){change(p=>Object.assign(p.nodes.find(n=>n.id===id),{x,y}),{fields:false});},
    onConnect(from,to){
      if(project.edges.some(e=>e.from===from&&e.to===to))return;
      change(p=>{p.edges=p.edges.filter(e=>e.from!==from && e.to!==to);p.edges.push({from,to});});
    },
    onDisconnect(from,to){change(p=>{p.edges=p.edges.filter(e=>!(e.from===from&&e.to===to));});},
    onAdd(type,x,y){const source=draggedAction;draggedAction=null;add(type,x,y,source);},
    onEdit(id){const n=node(id);if(!n)return;selected=id;showCodePanel(false);inspector();if(n.type==="call_action")openAction(n.params.action_id);else if(n.type==="call_module")openModule(n.params.module_id);else $("fields").querySelector("select,input")?.focus();},
    onZoom(percent){$("zoom-level").textContent=Math.round(percent)+"%";}
  });
  function node(id=selected){return project.nodes.find(n=>n.id===id);}
  function toast(message,error=false){clearTimeout(toastTimer);const el=$("toast");el.hidden=false;el.classList.toggle("error",error);el.textContent=message;toastTimer=setTimeout(()=>{el.hidden=true;},3400);}
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(project));$("save-status").textContent="已保存在此浏览器";$("save-dot").classList.remove("error");}
    catch{$("save-status").textContent="浏览器未能保存 · 可另存工程";$("save-dot").classList.add("error");}
  }
  function saveHistory() {past.push({project,selected,projectIdentity});if(past.length>50)past.shift();future.length=0;}
  function change(edit, options={}) {
    const next=copy(project);
    try {edit(next);core.validateProject(next);}catch(e){
      if(options.raise)throw e;
      toast(e.message,true);inspector();return false;
    }
    if(JSON.stringify(next)===JSON.stringify(project))return true;
    saveHistory();project=next;
    if(options.select)selected=options.select;
    if(!node())selected=project.nodes.find(n=>n.type==="start").id;
    persist();render(options.fields!==false);
    if(options.fit)graph.fit();
    return true;
  }
  function restore(from,to) {
    if(!from.length)return;
    if(from[from.length-1].projectIdentity!==projectIdentity && !canDiscardCode())return;
    to.push({project,selected,projectIdentity});
    const previous=from.pop();
    if(previous.projectIdentity!==projectIdentity)closeCodeEditor();
    ({project,selected,projectIdentity}=previous);
    scrollCode=true;persist();render();graph.fit();
  }
  function replaceProject(next){
    next=normalize(next);
    if(!canDiscardCode())return false;
    saveHistory();closeCodeEditor();projectIdentity=Symbol();project=next;selected=next.nodes.find(n=>n.type==="move_joint")?.id || next.nodes.find(n=>n.type==="start").id;
    scrollCode=true;persist();render();graph.fit();
    return true;
  }
  function defaultParams(type,actionId){
    if(type==="move_joint")return {joint_id:22,target_deg:10,duration_ms:1000};
    if(type==="wait")return {duration_ms:500};
    if(type==="pose")return {targets:[{joint_id:21,target_deg:0},{joint_id:22,target_deg:10}],duration_ms:1000};
    if(type==="call_action")return {action_id:actionId};
  }
  function actionForCall(actions, choice){
    if(choice?.actionId) return choice.actionId;
    if(!choice && actions.length) return actions[0].id;
    const preset=choice?.action || defaultPreset;
    return actionLibrary.include(actions,preset,()=>uid("action"));
  }
  function add(type,x,y,source){
    if(type==="start" || !Object.hasOwn(TYPES,type))return;
    const id=uid("block"), loose=Number.isFinite(x)&&Number.isFinite(y);
    const added=change(p=>{
      const actionId=type==="call_action" ? actionForCall(p.actions,source) : undefined;
      const params=type==="call_module" ? {module_id:source?.moduleId} : defaultParams(type,actionId);
      insertBlock(p,id,type,params,loose?{x,y}:null);
    },{select:id,fit:!loose});
    if(added)showCodePanel(false);
    if(loose && added)toast("已放置积木，连接端口即可加入程序");
  }
  function insertBlock(p,id,type,params,position){
    const anchor=p.nodes.find(n=>n.id===selected);
    if(position){p.nodes.push({id,type,params,...position});return;}
    const outgoing = new Map(p.edges.map(e=>[e.from,e]));
    const successor = outgoing.get(anchor.id)?.to;
    const byId = new Map(p.nodes.map(n=>[n.id,n]));
    for(let next=successor;next;next=outgoing.get(next)?.to)byId.get(next).x+=196;
    if(successor){
      outgoing.get(anchor.id).to=id;
      p.edges.push({from:id,to:successor});
    }else p.edges.push({from:anchor.id,to:id});
    p.nodes.push({id,type,params,x:anchor.x+196,y:anchor.y});
  }
  function removeSelected(){
    const item=node();if(!item || item.type==="start")return;
    const incoming=project.edges.find(e=>e.to===item.id),outgoing=project.edges.find(e=>e.from===item.id);
    change(p=>{p.nodes=p.nodes.filter(n=>n.id!==item.id);p.edges=p.edges.filter(e=>e.from!==item.id&&e.to!==item.id);
      if(incoming&&outgoing)p.edges.push({from:incoming.from,to:outgoing.to});
    },{select:incoming?.from||outgoing?.to||project.nodes.find(n=>n.type==="start").id,fit:true});
  }
  function openAction(id){
    const action=project.actions.find(a=>a.id===id);
    editAction(action);
  }
  function editAction(action,after,imported=false){
    window.RobanActions.open({action,imported,onSave(saved){
      if(change(p=>{const index=p.actions.findIndex(a=>a.id===saved.id);if(index<0)p.actions.push(saved);else p.actions[index]=saved;},{raise:true})){
        if(after)after(saved.id);else toast("动作已保存");
      }
    }});
  }
  function showCodePanel(visible) {
    $("inspector").classList.toggle("is-code",visible);
    $("fields").hidden=visible;
    $("myblock-editor").hidden=!visible;
    $("back-to-properties").hidden=!visible;
    $("inspector-heading").textContent=visible?"MyBlock 代码":"积木属性";
    $("new-myblock")?.setAttribute("aria-expanded",String(visible && !codeEditor?.original));
  }
  function canDiscardCode() {
    return !codeEditor?.view.isDirty() || window.confirm("放弃当前 MyBlock 未保存的修改？");
  }
  function closeCodeEditor() {
    codeEditor?.view.dispose();
    codeEditor=null;
    showCodePanel(false);
  }
  function focusCodeEditor(ai=false) {
    showCodePanel(true);
    if(ai)codeEditor.view.focusAI();
    else codeEditor.view.focus();
    if(window.matchMedia("(max-width:820px)").matches)$("inspector").scrollIntoView({block:"start"});
  }
  $("back-to-properties").onclick=()=>{
    showCodePanel(false);
    $("inspector-heading").focus({preventScroll:true});
  };
  function openModule(moduleId, capture, mode="steps") {
    const original=project.modules.find(m=>m.id===moduleId);
    const ai=mode==="ai";
    const editCode=mode!=="steps" || original?.kind==="python";
    if(editCode && codeEditor){
      if((ai && !$("myblock-editor").hidden) || JSON.stringify(original)===JSON.stringify(codeEditor.original)){
        focusCodeEditor(ai);return;
      }
      if(!canDiscardCode())return;
      closeCodeEditor();
    }
    const catalog=project.actions.slice();
    const presetIds=new Set(actionLibrary.presets.map(a=>actionLibrary.include(catalog,a,()=>uid("action"))));
    const actionOptions=catalog.map(action=>{
      const duplicate=catalog.some(a=>a.id!==action.id && a.name===action.name);
      const label=duplicate ? action.name+"（"+(presetIds.has(action.id)?"预设":"工程")+" · "+action.id+"）" : action.name;
      return {id:action.id,name:label};
    });
    const initial=original && original.kind!=="python" ? core.validateModule(original,project.actions).ordered.slice(1) : capture;
    const callId=uid("block"), id=original?.id || uid("module");
    const options={id,original,steps:initial,capture,catalog,actionOptions,uid,localService,onSave(module){
      change(p=>{
        const refs=module.kind==="python" ? module.actionIds :
          module.nodes.filter(n=>n.type==="call_action").map(n=>n.params.action_id);
        for(const actionId of new Set(refs)){
          if(p.actions.some(a=>a.id===actionId))continue;
          const action=catalog.find(a=>a.id===actionId);
          if(!action)throw new Error("模块引用的动作不存在");
          p.actions.push(copy(action));
        }
        if(original){
          const index=p.modules.findIndex(m=>m.id===id);
          if(JSON.stringify(p.modules[index])!==JSON.stringify(original))
            throw new Error("原模块已更改或移除。请重新打开模块进行编辑。");
          p.modules[index]=module;
        }
        else {
          p.modules.push(module);
          const params={module_id:id};
          if(capture){
            const start=result.ordered.findIndex(n=>n.id===capture[0].id);
            if(start<0 || capture.some((n,i)=>{
              const current=result.ordered[start+i];
              return current?.id!==n.id || current.type!==n.type || JSON.stringify(current.params)!==JSON.stringify(n.params);
            }))throw new Error("要封装的片段已更改。请重新选择起止积木。");
            const ids=new Set(capture.map(n=>n.id));
            p.nodes=p.nodes.filter(n=>!ids.has(n.id));
            p.edges=p.edges.filter(e=>!(ids.has(e.from)&&ids.has(e.to)));
            for(const edge of p.edges){
              if(ids.has(edge.from))edge.from=callId;
              if(ids.has(edge.to))edge.to=callId;
            }
            const {x,y}=result.ordered[start];
            p.nodes.push({id:callId,type:"call_module",params,x,y});
          } else insertBlock(p,callId,"call_module",params);
        }
      },{raise:true,select:original?selected:callId,fit:!original});
      toast(original?"程序模块已更新":"程序模块已插入");
    }};
    if(editCode){
      const view=window.RobanModules.openCode({...options,ai,host:$("myblock-editor"),onClose(){
        closeCodeEditor();
        $("inspector-heading").focus({preventScroll:true});
      }});
      codeEditor={original,view};
      focusCodeEditor(ai);
    }else window.RobanModules.open(options);
  }
  function shelf() {
    const el=$("shelf");el.replaceChildren();
    for(const tab of ["blocks","actions","modules"]){
      $("tab-"+tab).classList.toggle("active",shelfTab===tab);
      $("tab-"+tab).setAttribute("aria-pressed",String(shelfTab===tab));
    }
    function group(label){const g=document.createElement("div");g.className="shelf-group";g.innerHTML="<h3>"+esc(label)+"</h3>";el.append(g);return g;}
    function draggable(btn,type,source){btn.draggable=true;btn.addEventListener("dragstart",e=>{draggedAction=source||null;e.dataTransfer.setData("application/x-roban-block",type);e.dataTransfer.effectAllowed="copy";});btn.addEventListener("dragend",()=>{draggedAction=null;});}
    if(shelfTab==="blocks"){
      for(const [label,types] of [["运动",["move_joint","pose"]],["程序控制",["wait","call_action"]]]){
        const g=group(label);
        for(const type of types){const b=document.createElement("button");b.className="tool-item";b.innerHTML=badge(type)+TYPES[type]+'<span class="grip">'+icon("grip")+'</span>';
          b.setAttribute("aria-label","插入"+TYPES[type]);b.title="在选中积木之后插入，或拖到画布";b.onclick=()=>add(type);draggable(b,type);g.append(b);}
      }
      const tip=document.createElement("p");tip.className="hint";tip.textContent="点击插入到选中块之后，或拖到画布自由连接。";el.append(tip);
    }else if(shelfTab==="actions"){
      for(const {label,entries} of actionLibrary.groups(project.actions)){
        const section=group(label);section.classList.add("action-group");
        for(const choice of entries){
          const {action,actionId}=choice, axes=Object.keys(action.tracks).length;
          const row=document.createElement("div");row.className="library-row";
          const insert=document.createElement("button");insert.className="library-main";
          insert.innerHTML=badge("call_action")+'<span class="library-caption"><span>'+esc(action.name)+'</span><small>'+axes+' 轴</small></span>';
          const builtin=actionLibrary.presets.includes(action);
          insert.title=builtin ? axes+" 个关节 · "+action.source : "插入动作调用";
          insert.setAttribute("aria-label",(builtin?"插入预设 ":"插入动作 ")+action.name+"（"+axes+" 个关节）");
          insert.onclick=()=>add("call_action",undefined,undefined,choice);
          draggable(insert,"call_action",choice);
          const edit=document.createElement("button");edit.className="iconbtn";edit.innerHTML=icon("edit");edit.title="编辑动作";edit.setAttribute("aria-label","编辑动作 "+action.name);
          edit.onclick=()=>{
            if(actionId)openAction(actionId);
            else editAction({id:uid("action"),name:action.name,tracks:action.tracks});
          };
          const save=document.createElement("button");save.className="iconbtn";save.innerHTML=icon("download");save.title="导出动作 JSON";save.setAttribute("aria-label","导出动作 "+action.name);
          save.onclick=()=>download(JSON.stringify(action.tracks,null,2)+"\n",filename(action.name)+".act.json","application/json");
          row.append(insert,edit,save);section.append(row);
        }
      }
      const b=document.createElement("button");b.className="fullbtn";b.innerHTML=icon("plus")+"新建动作";b.onclick=()=>openAction(null);el.append(b);
      const load=document.createElement("button");load.className="fullbtn";load.innerHTML=icon("folder")+(localService?"导入动作文件":"导入动作 JSON");load.onclick=()=>$("action-file").click();el.append(load);
      const note=document.createElement("p");note.className="field-note";
      note.textContent=localService?"支持动作 JSON 和课程 .py 文件。Python 文件只提取静态关节轨迹，脚本中的其他逻辑会被忽略。":"导入课程 .py 文件请通过本机服务打开。";
      el.append(note);
    }else{
      const section=group("工程模块");
      for(const m of project.modules){
        const row=document.createElement("div");row.className="library-row";
        const main=document.createElement("button");main.className="library-main";main.title="插入模块 "+m.name;
        main.innerHTML=badge("call_module")+"<span>"+esc(m.name)+"</span>";
        const source={moduleId:m.id};
        main.onclick=()=>add("call_module",undefined,undefined,source);draggable(main,"call_module",source);
        const edit=document.createElement("button");edit.className="iconbtn";edit.title="编辑模块 "+m.name;
        edit.setAttribute("aria-label",edit.title);edit.innerHTML=icon("edit");edit.onclick=()=>openModule(m.id);
        const remove=document.createElement("button");remove.className="iconbtn";remove.title="移除模块 "+m.name;
        remove.setAttribute("aria-label",remove.title);remove.innerHTML=icon("trash");
        remove.onclick=()=>{
          if(project.nodes.some(n=>n.type==="call_module" && n.params.module_id===m.id)){
            toast("请先移除画布上对此模块的所有调用（包括未连接的积木）",true);return;
          }
          change(p=>{p.modules=p.modules.filter(item=>item.id!==m.id);});
          toast("已移除模块，可用撤销恢复");
        };
        row.append(main,edit,remove);section.append(row);
      }
      const hasSteps=result.ordered.some(n=>n.type!=="start"&&n.type!=="call_module");
      const tools=[
        ["AI 编写 MyBlock",()=>openModule(null,null,"ai"),false],
        ["新建 MyBlock",()=>openModule(null,null,"code"),false],
        ["新建程序模块",()=>openModule(),false],
        ["封装主程序片段",()=>window.RobanModules.chooseRange({ordered:result.ordered,selected,actions:project.actions,onChoose:nodes=>openModule(null,nodes)}),!hasSteps]
      ];
      for(const [label,handler,disabled] of tools){
        const b=document.createElement("button");b.className="fullbtn";b.textContent=label;b.disabled=disabled;b.onclick=handler;
        if(label==="新建 MyBlock"){
          b.id="new-myblock";b.setAttribute("aria-controls","myblock-editor");
          b.setAttribute("aria-expanded",String(!$("myblock-editor").hidden && !codeEditor?.original));
        }
        if(label==="AI 编写 MyBlock"){
          b.id="ai-myblock";b.setAttribute("aria-controls","myblock-editor");
        }
        el.append(b);
      }
    }
  }
  function showSelection(t, name){return '<div class="selected-type">'+badge(t)+'<div><h3>'+TYPES[t]+'</h3><small>'+esc(name)+'</small></div></div>';}
  function field(label,child){return '<label class="field"><span>'+label+'</span>'+child+'</label>';}
  function asNumber(id,label,current,min,unit,step,max){
    const attrMax=max===undefined?"":' max="'+max+'"';
    return field(label,'<span class="unit-input"><input id="'+id+'" type="number" value="'+current+'" min="'+min+'" step="'+step+'"'+attrMax+' required><span>'+unit+'</span></span>');
  }
  function jointOptions(id,excluded=[]){
    return Array.from({length:22},(_,i)=>i+1).filter(j=>j===id||!excluded.includes(j)).map(j=>
      '<option value="'+j+'"'+(j===id?" selected":"")+'>'+String(j).padStart(2,"0")+' · '+esc(core.jointName(j))+'</option>').join("");
  }
  function inspector(){
    const el=$("fields"), n=node();if(!n){el.replaceChildren();return;}
    const p=n.params, set=fn=>change(d=>fn(d.nodes.find(x=>x.id===n.id).params));
    let markup=showSelection(n.type,n.type);
    const duration=(label)=>asNumber("field-duration",label,p.duration_ms,n.type==="wait"?0:10,"ms",n.type==="wait"?1:10)
      + (n.type==="wait"?"":'<p class="field-note">BodyHub 轨迹时间以 10 ms 为一格。</p>');
    if(n.type==="move_joint"){
      const [lo,hi]=core.limits[p.joint_id];
      markup+=field("目标关节",'<select id="field-joint">'+jointOptions(p.joint_id)+'</select>')+asNumber("field-angle","目标角度",p.target_deg,lo,"°","any",hi)+
        '<div class="angle-scale"><input aria-label="拖动调节目标角度" id="angle-slider" type="range" min="'+lo+'" max="'+hi+'" value="'+p.target_deg+'" step="0.1"><small><span>'+lo+'°</span><span>'+hi+'°</span></small></div>'+duration("过渡时长");
    }else if(n.type==="pose"){
      const used=p.targets.map(t=>t.joint_id);
      markup+='<div class="field-note">同一时间到达各关节的目标角度</div>';
      p.targets.forEach((t,i)=>{const [lo,hi]=core.limits[t.joint_id];markup+='<div class="compound"><div class="compound-head">目标 '+(i+1)+'<button type="button" class="iconbtn rm-target" data-i="'+i+'" title="移除此关节" aria-label="移除目标 '+(i+1)+'" '+(p.targets.length===1?"disabled":"")+'>'+icon("minus")+'</button></div>'+field("关节",'<select id="target-'+i+'">'+jointOptions(t.joint_id,used)+'</select>')+asNumber("deg-"+i,"角度",t.target_deg,lo,"°","any",hi)+'</div>';});
      markup+='<button id="add-target" class="form-button" '+(used.length===22?"disabled":"")+'>'+icon("plus")+'添加关节</button>'+duration("同步过渡时长");
    }else if(n.type==="wait")markup+=duration("等待时长");
    else if(n.type==="call_action"){
      markup+=field("选择动作",'<select id="field-action"></select>')+
      '<button id="edit-action" class="form-button">'+icon("edit")+'编辑动作轨迹</button>';
    }else if(n.type==="call_module"){
      const module=project.modules.find(m=>m.id===p.module_id);
      markup+=field("工程模块",'<select id="field-module">'+project.modules.map(m=>'<option value="'+esc(m.id)+'"'+
        (m.id===p.module_id?" selected":"")+'>'+esc(m.name)+'</option>').join("")+'</select>')+
        (module?.kind==="python" && module.description ? '<p class="field-note">'+esc(module.description)+'</p>' : '')+
        '<button id="edit-module" class="form-button">'+icon("edit")+(module?.kind==="python"?'编辑 MyBlock 代码':'编辑模块步骤')+'</button>';
    }else markup+='<p class="field-note">程序从这里开始，沿右侧端口的连线依次执行。</p>';
    if(n.type!=="start")markup+='<div class="field-footer"><button class="danger" id="delete-block">'+icon("trash")+'移除积木</button></div>';
    el.innerHTML=markup;
    function bindNum(id,fn){const input=$(id);if(input)input.onchange=()=>{if(!input.checkValidity()){
      toast(id==="field-duration"&&n.type!=="wait"?"运动时长须为 10 ms 的正整数倍":"输入值超出有效范围",true);inspector();return;
    }fn(input.valueAsNumber);};}
    bindNum("field-duration",v=>set(q=>{q.duration_ms=v;}));
    bindNum("field-angle",v=>set(q=>{q.target_deg=v;}));
    if(n.type==="move_joint"){
      $("field-joint").onchange=e=>set(q=>{q.joint_id=Number(e.target.value);const [lo,hi]=core.limits[q.joint_id];q.target_deg=Math.max(lo,Math.min(hi,q.target_deg));});
      $("angle-slider").oninput=e=>{$("field-angle").value=e.target.value;};
      $("angle-slider").onchange=e=>set(q=>{q.target_deg=Number(e.target.value);});
    }else if(n.type==="pose"){
      p.targets.forEach((t,i)=>{
        $("target-"+i).onchange=e=>set(q=>{const joint_id=Number(e.target.value),[lo,hi]=core.limits[joint_id];q.targets[i]={joint_id,target_deg:Math.max(lo,Math.min(hi,t.target_deg))};});
        bindNum("deg-"+i,v=>set(q=>{q.targets[i].target_deg=v;}));
      });
      el.querySelectorAll(".rm-target").forEach(b=>b.onclick=()=>set(q=>{q.targets.splice(Number(b.dataset.i),1);}));
      $("add-target").onclick=()=>set(q=>{const used=q.targets.map(t=>t.joint_id);const joint_id=Array.from({length:22},(_,i)=>i+1).find(i=>!used.includes(i));q.targets.push({joint_id,target_deg:0});});
    }else if(n.type==="call_action"){
      const picker=$("field-action"), choices=[];
      for(const {label,entries} of actionLibrary.groups(project.actions)){
        const group=document.createElement("optgroup");group.label=label;
        for(const choice of entries){
          const option=new Option(choice.action.name,String(choices.length));
          option.selected=choice.actionId===p.action_id;
          group.append(option);choices.push(choice);
        }
        picker.append(group);
      }
      picker.onchange=()=>{
        const choice=choices[picker.selectedIndex];
        change(draft=>{
          const actionId=actionForCall(draft.actions,choice);
          draft.nodes.find(item=>item.id===n.id).params.action_id=actionId;
        });
      };
      $("edit-action").onclick=()=>openAction(p.action_id);
    }
    if(n.type==="call_module"){
      $("field-module").onchange=e=>set(q=>{q.module_id=e.target.value;});
      $("edit-module").onclick=()=>openModule(p.module_id);
    }
    if($("delete-block"))$("delete-block").onclick=removeSelected;
  }
  function highlight(line){
    let s="",pos=0;
    const re=/(#.*$|'(?:\\.|[^'\\])*'|\b(?:def|import|from|if|is|not|raise|try|finally|for|in|or|return|True|False|None)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\())/g;
    for(const m of line.matchAll(re)){s+=esc(line.slice(pos,m.index));const tok=m[0];const cls=tok[0]==="#"?"comment":tok[0]==="'"?"string":/^\d/.test(tok)?"number":line[m.index+tok.length]==="("?"func":"key";s+='<span class="py-'+cls+'">'+esc(tok)+'</span>';pos=m.index+tok.length;}
    return s+esc(line.slice(pos));
  }
  let previousCode="";
  function output(){
    result=core.compile(project);const activeCode=outputTab==="code";
    $("tab-code").classList.toggle("active",activeCode);$("tab-sequence").classList.toggle("active",!activeCode);
    $("tab-code").setAttribute("aria-pressed",activeCode);$("tab-sequence").setAttribute("aria-pressed",!activeCode);
    $("code-pane").hidden=!activeCode;$("sequence-pane").hidden=activeCode;$("copy-code").hidden=!activeCode;
    if(result.code!==previousCode){
      previousCode=result.code;
      const pane=$("code-pane"),lines=result.code.trimEnd().split("\n"),top=pane.scrollTop;
      pane.innerHTML=lines.map((l,i)=>'<div class="codeline"'+(l==="def main():"?' data-main="1"':'')+'><span class="lineno">'+(i+1)+'</span><span class="source">'+highlight(l)+'</span></div>').join("");
      pane.scrollTop=top;
    }
    if(scrollCode && activeCode){const pane=$("code-pane"),main=pane.querySelector("[data-main]");if(main)pane.scrollTop=main.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop-6;scrollCode=false;}
    const seq=$("sequence-pane");seq.innerHTML=result.ordered.map((n,i)=>'<div class="sequence-row"><b>'+String(i+1).padStart(2,"0")+'</b>'+esc(TYPES[n.type])+'<small>'+esc(n.type==="call_module"?project.modules.find(m=>m.id===n.params.module_id).name:n.type==="call_action"?project.actions.find(a=>a.id===n.params.action_id).name:n.type==="move_joint"?core.jointName(n.params.joint_id)+" · "+n.params.target_deg+"°":n.type==="pose"?n.params.targets.length+" 个关节":n.type==="wait"?n.params.duration_ms+" ms":"")+'</small></div>').join("");
    $("program-status").textContent=result.detached.length?result.detached.length+" 个积木未接入主程序":"主程序已连接";
  }
  function render(fields=true){
    $("project-name").value=project.name;$("block-count").textContent=project.nodes.length+" 个积木";
    $("undo").disabled=!past.length;$("redo").disabled=!future.length;
    graph.render(project,selected);output();if(fields){shelf();inspector();}
    robotPanel.projectChanged();
  }
  function download(content,filename,type){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  const filename = (name=project.name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,80).replace(/[. ]+$/,"")||"roban_program";
  function saveFile(){download(JSON.stringify(project,null,2)+"\n",filename()+".roban.json","application/json");toast("已导出工程 JSON");}
  function exportPython(){const {code,detached}=core.compile(project);
    if(detached.length&&!window.confirm("有 "+detached.length+" 个积木未接入主程序。仅导出已连接的部分？"))return;
    download(code,filename()+".py","text/x-python;charset=utf-8");toast("已导出 Python 程序");}
  $("project-name").onchange=e=>{const name=e.target.value.trim()||"未命名工程";change(p=>{p.name=name;});e.target.value=name;};
  $("new-project").onclick=()=>{if(replaceProject(blank("未命名工程"))){$("project-name").focus();$("project-name").select();toast("已新建工程，可用撤销返回");}};
  $("open-project").onclick=()=>$("project-file").click();
  async function readFile(input,actionOnly){
    const file=input.files[0];input.value="";if(!file)return;
    try {
      let data;
      if(/\.py$/i.test(file.name)){
        if(!localService || !actionOnly)throw new Error("请在本机服务的动作库中导入课程 .py 文件");
        if(file.size>256*1024)throw new Error("Python 动作脚本大小上限为 256 KiB");
        const response=await fetch("/api/import-action",{method:"POST",headers:{"Content-Type":"application/json","X-RobanStudio":"1"},
          body:JSON.stringify({source:await file.text()}),signal:AbortSignal.timeout(10000)});
        if(!response.headers.get("Content-Type")?.includes("application/json"))throw new Error("请通过 RobanStudio 本机服务导入课程脚本");
        const parsed=await response.json();
        if(!response.ok)throw new Error(parsed.error || "脚本轨迹提取失败");
        data=parsed.tracks;
      }else{
        data=JSON.parse((await file.text()).replace(/^\uFEFF/,""));
      }
      if(!actionOnly && data && Object.hasOwn(data,"version")){
        if(replaceProject(data))toast("已打开工程");
        return;
      }
      if(data && Object.hasOwn(data,"tracks") && Object.hasOwn(data,"schema_version"))
        throw new Error("这是录制器时间线工程，请先在录制器中导出 .act.json");
      core.validateTrackStructure(data);
      const name=file.name.replace(/(?:\.(?:act|head))?\.json$|\.py$/i,"").trim() || "导入动作";
      editAction({id:uid("action"),name,tracks:data},()=>{
        shelfTab="actions";shelf();toast("已导入动作，点击动作名可插入画布");
      },true);
    } catch(err){toast("打开失败："+err.message,true);}
  }
  $("project-file").onchange=e=>readFile(e.target,false);
  if(localService)$("action-file").accept=".json,application/json,.py";
  $("action-file").onchange=e=>readFile(e.target,true);
  $("save-project").onclick=saveFile;$("export-python").onclick=exportPython;
  $("undo").onclick=()=>restore(past,future);$("redo").onclick=()=>restore(future,past);
  $("zoom-out").onclick=()=>graph.zoomBy(1/1.2);$("zoom-in").onclick=()=>graph.zoomBy(1.2);$("fit").onclick=()=>graph.fit();$("zoom-level").onclick=()=>graph.resetZoom();
  $("tab-blocks").onclick=()=>{shelfTab="blocks";shelf();};$("tab-actions").onclick=()=>{shelfTab="actions";shelf();};
  $("tab-modules").onclick=()=>{shelfTab="modules";shelf();};
  $("tab-code").onclick=()=>{outputTab="code";scrollCode=true;output();};$("tab-sequence").onclick=()=>{outputTab="sequence";output();};
  $("copy-code").onclick=async()=>{try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(result.code);
    else {const el=document.createElement("textarea");el.value=result.code;document.body.append(el);el.select();const ok=document.execCommand("copy");el.remove();if(!ok)throw Error();}
    toast("已复制完整 Python 程序");}catch{toast("浏览器未允许复制，可使用“导出 Python”",true);}};
  document.addEventListener("keydown",e=>{
    if(document.querySelector("dialog[open]") || e.target.closest("#myblock-editor, #model-settings-panel"))return;
    const editing=e.target.closest("input,textarea,select,[contenteditable=true]");
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();if(editing)e.target.blur();saveFile();return;}
    if(editing)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();if(e.shiftKey)restore(future,past);else restore(past,future);}
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();restore(future,past);}
    else if(e.key==="Delete"&&!e.defaultPrevented && !e.target.closest("button")){e.preventDefault();removeSelected();}
  });
  window.RobanModules.mountSettings($("toggle-model-settings"), $("model-settings-panel"), localService);
  const robotPanel=window.RobanRobotPanel.mount({
    getProject:()=>project,
    getProgram:()=>result,
    setExecuting:id=>graph.setExecuting(id)
  });
  render();if(!loadIssue)persist();else toast(loadIssue,true);
})();
