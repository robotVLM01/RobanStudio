(() => {
  "use strict";
  const core = window.RobanCore;
  const $ = id => document.getElementById(id);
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
    grip:'<path d="M8 5h.1m7 0h.1M8 12h.1m7 0h.1M8 19h.1m7 0h.1" stroke-width="3.2"/>',edit:'<path d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm10-10 4 4"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
    share:'<circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="m8.2 10.9 7.6-3.9m-7.6 6 7.6 3.9"/>',import:'<path d="M4 5h16v14H4z"/><path d="M12 7v7m-3-3 3 3 3-3"/>'
  };
  const TYPES = {start:"开始",move_joint:"关节转到",pose:"同步姿态",wait:"等待",call_action:"调用动作"};
  const icon = key => '<svg aria-hidden="true" class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (iconPaths[key] || "") + "</svg>";
  document.querySelectorAll("[data-icon]").forEach(el => el.outerHTML = icon(el.dataset.icon));
  const esc = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const badge = t => '<span class="studio-type t-'+t+'">'+icon(t)+'</span>';
  const copy = x => JSON.parse(JSON.stringify(x));
  const uid = prefix => prefix + "_" + (globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));
  const b64encode = s => { const bytes=new TextEncoder().encode(s); let bin=""; bytes.forEach(b=>bin+=String.fromCharCode(b)); return btoa(bin); };
  const b64decode = b64 => { const bin=atob(b64); const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0)); return new TextDecoder().decode(bytes); };
  const ACTION_PREFIX = "ROBAN:ACT:1:";
  function encodeAction(action){ return ACTION_PREFIX + b64encode(JSON.stringify({name:action.name, tracks:action.tracks})); }
  function decodeAction(code){ code=String(code||"").trim(); if(!code.startsWith(ACTION_PREFIX)) throw new Error("这不是有效的动作分享码"); return JSON.parse(b64decode(code.slice(ACTION_PREFIX.length))); }
  const blank = name => ({version:2,name,canvases:[{id:"c1",name:"画布 1",nodes:[{id:"s1",type:"start",x:50,y:115,params:{}}],edges:[]}],actions:[]});
  function example() {
    const p=blank("头部动作演示");
    const c=p.canvases[0];
    c.nodes.push({id:"m1",type:"move_joint",x:246,y:115,params:{joint_id:22,target_deg:12.9,duration_ms:1000}},
      {id:"w1",type:"wait",x:442,y:115,params:{duration_ms:500}},
      {id:"a1",type:"call_action",x:638,y:115,params:{action_id:"center_head"}});
    c.edges=[{from:"s1",to:"m1"},{from:"m1",to:"w1"},{from:"w1",to:"a1"}];
    p.actions=[{id:"center_head",name:"头部回正",tracks:{"22":[[[800,0],[0,0],[0,0]]]}}];
    return p;
  }
  const storageKey="robanstudio.project.v1";
  function normalize(p) {
    if(p && p.version===1){
      p={version:2,name:p.name,canvases:[{id:"c1",name:"画布 1",nodes:p.nodes||[],edges:p.edges||[]}],actions:p.actions||[]};
    }
    core.validateProject(p);
    return {...p,name:p.name?.trim()||"未命名工程", actions:p.actions||[], canvases:p.canvases.map(c=>({...c,name:c.name?.trim()||"画布"}))};
  }
  let project=example(), loadIssue="";
  try { const data=localStorage.getItem(storageKey); if(data)project=normalize(JSON.parse(data)); }
  catch {loadIssue="上次的本地工程未能读取，已打开示例。";}
  let activeCanvasId=project.canvases[0].id;
  let selected=project.canvases[0].nodes.find(n=>n.type==="move_joint")?.id || project.canvases[0].nodes[0].id;
  let shelfTab="blocks", outputTab="code", result=null, toastTimer, scrollCode=true, draggedAction=null;
  const past=[], future=[];
  const graph=window.RobanGraph.mount($("canvas"),{
    onSelect(id){ if(node(id)){selected=id; graph.render(graphData(),selected); inspector();} },
    onMove(id,x,y){change(p=>Object.assign(cur(p).nodes.find(n=>n.id===id),{x,y}),{fields:false});},
    onConnect(from,to){
      if(canvas().edges.some(e=>e.from===from&&e.to===to))return;
      change(p=>{const c=cur(p);c.edges=c.edges.filter(e=>e.from!==from && e.to!==to);c.edges.push({from,to});});
    },
    onDisconnect(from,to){change(p=>{const c=cur(p);c.edges=c.edges.filter(e=>!(e.from===from&&e.to===to));});},
    onAdd(type,x,y){add(type,x,y,type==="call_action"?draggedAction:null);},
    onEdit(id){const n=node(id);if(!n)return;selected=id;inspector();if(n.type==="call_action")openAction(n.params.action_id);else $("fields").querySelector("select,input")?.focus();},
    onZoom(percent){$("zoom-level").textContent=Math.round(percent)+"%";}
  });
  const cur = p => p.canvases.find(c=>c.id===activeCanvasId);
  function canvas(){ return cur(project) || project.canvases[0]; }
  function graphData(){ const c=canvas(); return {nodes:c.nodes, edges:c.edges, actions:project.actions}; }
  function node(id=selected){ return canvas().nodes.find(n=>n.id===id); }
  function toast(message,error=false){clearTimeout(toastTimer);const el=$("toast");el.hidden=false;el.classList.toggle("error",error);el.textContent=message;toastTimer=setTimeout(()=>{el.hidden=true;},3400);}
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(project));$("save-status").textContent="已保存在此浏览器";$("save-dot").classList.remove("error");}
    catch{$("save-status").textContent="浏览器未能保存 · 可另存工程";$("save-dot").classList.add("error");}
  }
  function saveHistory() {past.push({project,selected,activeCanvasId});if(past.length>50)past.shift();future.length=0;}
  function change(edit, options={}) {
    const next=copy(project);
    try {edit(next);core.validateProject(next);}catch(e){
      if(options.raise)throw e;
      toast(e.message,true);inspector();return false;
    }
    if(JSON.stringify(next)===JSON.stringify(project))return true;
    saveHistory();project=next;
    if(options.select)selected=options.select;
    if(!node())selected=canvas().nodes.find(n=>n.type==="start").id;
    persist();render(options.fields!==false);
    if(options.fit)graph.fit();
    return true;
  }
  function restore(from,to) {
    if(!from.length)return;to.push({project,selected,activeCanvasId});({project,selected,activeCanvasId}=from.pop());
    if(!project.canvases.some(c=>c.id===activeCanvasId))activeCanvasId=project.canvases[0].id;
    scrollCode=true;persist();render();graph.fit();
  }
  function replaceProject(next){
    next=normalize(next);saveHistory();project=next;activeCanvasId=next.canvases[0].id;
    selected=next.canvases[0].nodes.find(n=>n.type==="move_joint")?.id || next.canvases[0].nodes.find(n=>n.type==="start").id;
    scrollCode=true;persist();render();graph.fit();
  }
  function defaultParams(type,actionId){
    if(type==="move_joint")return {joint_id:22,target_deg:10,duration_ms:1000};
    if(type==="wait")return {duration_ms:500};
    if(type==="pose")return {targets:[{joint_id:21,target_deg:0},{joint_id:22,target_deg:10}],duration_ms:1000};
    if(type==="call_action")return {action_id:actionId || project.actions[0]?.id};
  }
  function add(type,x,y,actionId){
    if(type==="start" || !Object.hasOwn(TYPES,type))return;
    if(type==="call_action" && !project.actions.length){openAction(null,id=>add(type,x,y,id));return;}
    const params=defaultParams(type,actionId);
    const id=uid("block"), loose=Number.isFinite(x)&&Number.isFinite(y);
    const cr=result?(result.canvases.find(c=>c.id===activeCanvasId)||result.canvases[0]):null;
    const anchor=node() || (cr && cr.ordered[cr.ordered.length-1]);
    change(p=>{
      const c=cur(p);
      const item={id,type,x:loose?x:anchor.x+196,y:loose?y:anchor.y,params};
      if(!loose){
        const next=new Map(c.edges.map(e=>[e.from,e.to]));
        let after=next.get(anchor.id);
        if(after){
          c.edges.find(e=>e.from===anchor.id).to=id;
          c.edges.push({from:id,to:after});
          for(;after;after=next.get(after)){const other=c.nodes.find(n=>n.id===after);other.x+=196;}
        }else c.edges.push({from:anchor.id,to:id});
      }
      c.nodes.push(item);
    },{select:id,fit:!loose});
    if(loose)toast("已放置积木，连接端口即可加入程序");
  }
  function removeSelected(){
    const item=node();if(!item || item.type==="start")return;
    const c=canvas();
    const incoming=c.edges.find(e=>e.to===item.id),outgoing=c.edges.find(e=>e.from===item.id);
    change(p=>{const cc=cur(p);cc.nodes=cc.nodes.filter(n=>n.id!==item.id);cc.edges=cc.edges.filter(e=>e.from!==item.id&&e.to!==item.id);
      if(incoming&&outgoing)cc.edges.push({from:incoming.from,to:outgoing.to});
    },{select:incoming?.from||outgoing?.to||c.nodes.find(n=>n.type==="start").id,fit:true});
  }
  function openAction(id,after){
    const action=project.actions.find(a=>a.id===id);
    window.RobanActions.open({action:action?copy(action):null,onSave(saved){
      if(change(p=>{const index=p.actions.findIndex(a=>a.id===saved.id);if(index<0)p.actions.push(saved);else p.actions[index]=saved;},{raise:true})){
        if(after)after(saved.id);else toast("动作已保存");
      }
    }});
  }
  function showTextDialog(opts){
    const dialog=document.createElement("dialog");
    dialog.className="ra-dialog share-dialog";
    const closeDialog=()=>{ dialog.close(); dialog.remove(); };
    const heading=document.createElement("h2");heading.textContent=opts.title;
    const header=document.createElement("header");header.className="ra-header";
    const close=document.createElement("button");close.type="button";close.className="ra-quiet";close.textContent="关闭";close.onclick=closeDialog;
    header.append(heading,close);
    const body=document.createElement("div");body.className="share-body";
    const sub=document.createElement("p");sub.className="share-sub";sub.textContent=opts.subtitle||"";
    const ta=document.createElement("textarea");ta.className="share-text";ta.value=opts.value||"";ta.readOnly=!!opts.readOnly;ta.placeholder=opts.placeholder||"";ta.rows=5;ta.spellcheck=false;
    body.append(sub,ta);
    const footer=document.createElement("footer");footer.className="ra-footer";
    const btns=document.createElement("div");btns.className="ra-footer-buttons";
    const cancel=document.createElement("button");cancel.type="button";cancel.className="ra-quiet";cancel.textContent="取消";cancel.onclick=closeDialog;
    const confirm=document.createElement("button");confirm.type="button";confirm.className="ra-primary";confirm.textContent=opts.confirmText||"确定";
    confirm.onclick=async()=>{ let ok; try{ ok=opts.onConfirm?await opts.onConfirm(ta.value):true; }catch(e){ toast(e.message||"操作失败",true); return; } if(ok!==false)closeDialog(); };
    btns.append(cancel,confirm);footer.append(btns);
    dialog.append(header,body,footer);
    document.body.append(dialog);
    dialog.addEventListener("cancel",e=>{ e.preventDefault(); closeDialog(); });
    dialog.showModal();
    if(!opts.readOnly)ta.focus();
  }
  function shareAction(a){
    const code=encodeAction(a);
    showTextDialog({
      title:"分享动作「"+a.name+"」",
      subtitle:"把下面的分享码发给对方，对方在“动作库”里点“导入动作”并粘贴即可。",
      value:code,readOnly:true,confirmText:"复制码",
      onConfirm:async()=>{ try{ if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(code);
        else {const el=document.createElement("textarea");el.value=code;document.body.append(el);el.select();const ok=document.execCommand("copy");el.remove();if(!ok)throw Error();}
        toast("已复制分享码"); }catch{ toast("复制失败，请手动选择复制",true); } }
    });
  }
  function importAction(){
    showTextDialog({
      title:"导入动作",
      subtitle:"粘贴收到的动作分享码。",
      value:"",readOnly:false,placeholder:"粘贴分享码…",confirmText:"导入",
      onConfirm:(value)=>{
        const data=decodeAction(value);
        if(!data || typeof data.name!=="string" || !data.name.trim() || !data.tracks)throw new Error("分享码内容不完整");
        const base=data.name.trim();
        let name=base, n=2;
        while(project.actions.some(x=>x.name===name)){name=base+" ("+n+")";n++;}
        const action={id:uid("action"),name,tracks:data.tracks};
        core.validateAction(action);
        change(p=>{p.actions.push(action);});
        toast("已导入动作「"+name+"」");
      }
    });
  }
  function shelf() {
    const el=$("shelf");el.replaceChildren();
    $("tab-blocks").classList.toggle("active",shelfTab==="blocks");$("tab-actions").classList.toggle("active",shelfTab==="actions");
    $("tab-blocks").setAttribute("aria-pressed",shelfTab==="blocks");$("tab-actions").setAttribute("aria-pressed",shelfTab==="actions");
    function group(label){const g=document.createElement("div");g.className="shelf-group";g.innerHTML="<h3>"+esc(label)+"</h3>";el.append(g);return g;}
    function draggable(btn,type,actionId){btn.draggable=true;btn.addEventListener("dragstart",e=>{draggedAction=actionId||null;e.dataTransfer.setData("application/x-roban-block",type);e.dataTransfer.effectAllowed="copy";});btn.addEventListener("dragend",()=>{draggedAction=null;});}
    if(shelfTab==="blocks"){
      for(const [label,types] of [["运动",["move_joint","pose"]],["程序控制",["wait","call_action"]]]){
        const g=group(label);
        for(const type of types){const b=document.createElement("button");b.className="tool-item";b.innerHTML=badge(type)+TYPES[type]+'<span class="grip">'+icon("grip")+'</span>';
          b.setAttribute("aria-label","插入"+TYPES[type]);b.title="在选中积木之后插入，或拖到画布";b.onclick=()=>add(type);draggable(b,type);g.append(b);}
      }
      const tip=document.createElement("p");tip.className="hint";tip.textContent="点击插入到选中块之后，或拖到画布自由连接。";el.append(tip);
    }else{
      const g=group("工程动作");
      for(const a of project.actions){const row=document.createElement("div");row.className="library-row";
        const b=document.createElement("button");b.className="library-main";b.innerHTML=badge("call_action")+"<span>"+esc(a.name)+"</span>";b.title="插入动作调用";b.onclick=()=>add("call_action",undefined,undefined,a.id);draggable(b,"call_action",a.id);
        const edit=document.createElement("button");edit.className="iconbtn";edit.innerHTML=icon("edit");edit.title="编辑动作";edit.setAttribute("aria-label","编辑动作 "+a.name);edit.onclick=()=>openAction(a.id);
        const share=document.createElement("button");share.className="iconbtn";share.innerHTML=icon("share");share.title="生成分享码";share.setAttribute("aria-label","分享动作 "+a.name);share.onclick=()=>shareAction(a);
        row.append(b,edit,share);g.append(row);}
      if(!project.actions.length){const msg=document.createElement("p");msg.className="hint";msg.textContent="新建动作后，即可在多个积木中调用。";g.append(msg);}
      const b=document.createElement("button");b.className="fullbtn";b.innerHTML=icon("plus")+"新建动作";b.onclick=()=>openAction(null);el.append(b);
      const imp=document.createElement("button");imp.className="fullbtn";imp.innerHTML=icon("import")+"导入动作";imp.onclick=importAction;el.append(imp);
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
    const p=n.params, set=fn=>change(d=>fn(cur(d).nodes.find(x=>x.id===n.id).params));
    const setNode=fn=>change(d=>fn(cur(d).nodes.find(x=>x.id===n.id)));
    let markup=showSelection(n.type,n.name?.trim()||n.id);
    markup+=field("积木名称",'<input id="field-name" type="text" value="'+esc(n.name||"")+'" maxlength="40" placeholder="'+esc(TYPES[n.type])+'" aria-label="积木名称">');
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
      markup+=field("工程动作",'<select id="field-action">'+project.actions.map(a=>'<option value="'+esc(a.id)+'"'+(a.id===p.action_id?" selected":"")+'>'+esc(a.name)+'</option>').join("")+'</select>')+
      '<button id="edit-action" class="form-button">'+icon("edit")+'编辑动作轨迹</button>';
    }else markup+='<p class="field-note">程序从这里开始，沿右侧端口的连线依次执行。</p>';
    if(n.type!=="start")markup+='<div class="field-footer"><button class="danger" id="delete-block">'+icon("trash")+'移除积木</button></div>';
    el.innerHTML=markup;
    const nameInput=$("field-name");if(nameInput)nameInput.onchange=()=>{const v=nameInput.value.trim();setNode(q=>{if(v)q.name=v;else delete q.name;});};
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
      $("field-action").onchange=e=>set(q=>{q.action_id=e.target.value;});
      $("edit-action").onclick=()=>openAction(p.action_id);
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
    const current=result.canvases.find(c=>c.id===activeCanvasId)||result.canvases[0];
    const detail=n=>n.type==="call_action"?(project.actions.find(a=>a.id===n.params.action_id)?.name||"选择动作"):n.type==="move_joint"?core.jointName(n.params.joint_id)+" · "+n.params.target_deg+"°":n.type==="pose"?n.params.targets.length+" 个关节":n.type==="wait"?n.params.duration_ms+" ms":"";
    const row=(n,i,detached)=>'<div class="sequence-row'+(detached?" detached":"")+'"><b class="'+(detached?"dash":"")+'">'+(detached?"—":String(i+1).padStart(2,"0"))+'</b>'+esc(TYPES[n.type])+'<small>'+esc(detail(n))+'</small></div>';
    let rows=current.ordered.map((n,i)=>row(n,i,false)).join("");
    if(current.detached.length){rows+='<div class="sequence-detached">'+current.detached.length+' 个积木未接入主程序</div>'+current.detached.map(n=>row(n,0,true)).join("");}
    const seq=$("sequence-pane");seq.innerHTML=rows;
    $("program-status").textContent=current.detached.length?current.detached.length+" 个积木未接入主程序":"主程序已连接";
  }
  function render(fields=true){
    $("project-name").value=project.name;$("block-count").textContent=canvas().nodes.length+" 个积木";
    $("undo").disabled=!past.length;$("redo").disabled=!future.length;
    renderCanvasTabs();
    graph.render(graphData(),selected);if(fields){shelf();inspector();}output();
  }
  function addCanvas(){
    let n=1;while(project.canvases.some(c=>c.name==="画布 "+n))n++;
    const c={id:uid("canvas"),name:"画布 "+n,nodes:[{id:uid("block"),type:"start",x:50,y:115,params:{}}],edges:[]};
    change(p=>{p.canvases.push(c);});
    activeCanvasId=c.id;selected=c.nodes[0].id;
    scrollCode=true;persist();render();graph.fit();
    toast("已新建画布「"+c.name+"」");
  }
  function switchCanvas(id){
    const c=project.canvases.find(x=>x.id===id);
    if(!c || c.id===activeCanvasId)return;
    activeCanvasId=c.id;
    selected=c.nodes.find(n=>n.type==="move_joint")?.id||c.nodes.find(n=>n.type==="start").id;
    scrollCode=true;render();graph.fit();
  }
  function renameCanvas(c){
    const wrap=document.querySelector('#canvas-tabs .canvas-tab-wrap[data-id="'+c.id+'"]');
    if(!wrap)return;
    const nameBtn=wrap.querySelector(".canvas-tab-name");
    if(!nameBtn)return;
    const input=document.createElement("input");
    input.type="text";
    input.className="canvas-rename";
    input.value=c.name;
    input.maxLength=40;
    input.setAttribute("aria-label","画布名称");
    nameBtn.replaceWith(input);
    input.focus();input.select();
    let done=false;
    const finish=save=>{
      if(done)return;done=true;
      if(save){
        const v=input.value.trim();
        if(v && v!==c.name)change(p=>{const cc=p.canvases.find(x=>x.id===c.id);if(cc)cc.name=v;});
        else render();
      }else render();
    };
    input.onblur=()=>finish(true);
    input.onkeydown=e=>{
      if(e.key==="Enter"){e.preventDefault();input.blur();}
      else if(e.key==="Escape"){finish(false);}
    };
  }
  function removeCanvas(id){
    if(project.canvases.length<=1){toast("至少保留一个画布",true);return;}
    const idx=project.canvases.findIndex(c=>c.id===id);
    if(idx<0)return;
    const target=project.canvases[idx];
    const isActive=target.id===activeCanvasId;
    const remaining=project.canvases.filter(c=>c.id!==id);
    const nextActive=isActive?remaining[Math.max(0,idx-1)]:null;
    change(p=>{p.canvases=p.canvases.filter(c=>c.id!==id);});
    if(nextActive){
      activeCanvasId=nextActive.id;
      selected=nextActive.nodes.find(n=>n.type==="move_joint")?.id||nextActive.nodes.find(n=>n.type==="start").id;
      scrollCode=true;render();graph.fit();
    }else render();
    toast("已删除画布「"+target.name+"」");
  }
  function renderCanvasTabs(){
    const el=$("canvas-tabs");if(!el)return;
    el.replaceChildren();
    el.setAttribute("role","tablist");
    el.setAttribute("aria-label","画布列表");
    project.canvases.forEach(c=>{
      const wrap=document.createElement("div");
      wrap.className="canvas-tab-wrap"+(c.id===activeCanvasId?" active":"");
      wrap.dataset.id=c.id;
      const name=document.createElement("button");
      name.type="button";
      name.className="canvas-tab-name";
      name.textContent=c.name;
      name.setAttribute("aria-pressed",String(c.id===activeCanvasId));
      name.title="点击切换 · 双击重命名";
      name.onclick=()=>switchCanvas(c.id);
      name.ondblclick=()=>renameCanvas(c);
      wrap.append(name);
      if(project.canvases.length>1){
        const del=document.createElement("button");
        del.type="button";
        del.className="canvas-tab-del";
        del.textContent="×";
        del.title="删除画布";
        del.setAttribute("aria-label","删除画布 "+c.name);
        del.onclick=e=>{e.stopPropagation();removeCanvas(c.id);};
        wrap.append(del);
      }
      el.append(wrap);
    });
    const add=document.createElement("button");
    add.type="button";
    add.className="canvas-add";
    add.setAttribute("aria-label","新建画布");
    add.title="新建画布";
    add.innerHTML=icon("plus");
    add.onclick=addCanvas;
    el.append(add);
  }
  function download(content,filename,type){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  const filename = () => project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").replace(/[. ]+$/,"").slice(0,80)||"roban_program";
  function saveFile(){download(JSON.stringify(project,null,2)+"\n",filename()+".roban.json","application/json");toast("已导出工程 JSON");}
  function exportPython(){const {code,canvases}=core.compile(project);
    const detachedCount=canvases.reduce((s,c)=>s+c.detached.length,0);
    if(detachedCount&&!window.confirm("有 "+detachedCount+" 个积木未接入主程序。仅导出已连接的部分？"))return;
    download(code,filename()+".py","text/x-python;charset=utf-8");toast("已导出 Python 程序");}
  $("project-name").onchange=e=>{const name=e.target.value.trim()||"未命名工程";change(p=>{p.name=name;});e.target.value=name;};
  $("new-project").onclick=()=>{replaceProject(blank("未命名工程"));$("project-name").focus();$("project-name").select();toast("已新建工程，可用撤销返回");};
  $("open-project").onclick=()=>$("project-file").click();
  $("project-file").onchange=async e=>{const file=e.target.files[0];e.target.value="";if(!file)return;
    try {const data=JSON.parse((await file.text()).replace(/^\uFEFF/,""));replaceProject(data);toast("已打开工程");}
    catch(err){toast("打开失败："+err.message,true);}
  };
  $("save-project").onclick=saveFile;$("export-python").onclick=exportPython;
  $("undo").onclick=()=>restore(past,future);$("redo").onclick=()=>restore(future,past);
  $("zoom-out").onclick=()=>graph.zoomBy(1/1.2);$("zoom-in").onclick=()=>graph.zoomBy(1.2);$("fit").onclick=()=>graph.fit();$("zoom-level").onclick=()=>graph.resetZoom();
  $("tab-blocks").onclick=()=>{shelfTab="blocks";shelf();};$("tab-actions").onclick=()=>{shelfTab="actions";shelf();};
  $("tab-code").onclick=()=>{outputTab="code";scrollCode=true;output();};$("tab-sequence").onclick=()=>{outputTab="sequence";output();};
  $("copy-code").onclick=async()=>{try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(result.code);
    else {const el=document.createElement("textarea");el.value=result.code;document.body.append(el);el.select();const ok=document.execCommand("copy");el.remove();if(!ok)throw Error();}
    toast("已复制完整 Python 程序");}catch{toast("浏览器未允许复制，可使用“导出 Python”",true);}};
  document.addEventListener("keydown",e=>{
    if(document.querySelector("dialog[open]"))return;
    const editing=e.target.closest("input,textarea,select,[contenteditable=true]");
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();if(editing)e.target.blur();saveFile();return;}
    if(editing)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();if(e.shiftKey)restore(future,past);else restore(past,future);}
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();restore(future,past);}
    else if(e.key==="Delete"&&!e.defaultPrevented && !e.target.closest("button")){e.preventDefault();removeSelected();}
  });
  render();if(!loadIssue)persist();else toast(loadIssue,true);
})();
