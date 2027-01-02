const test = require("node:test");
const assert = require("node:assert/strict");

// A small DOM double exercises the actual module editor, including callbacks;
// no browser, server, ROS connection or physical robot is used.
class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.dataset = {};
        this.attributes = {};
        this.events = {};
        this.className = "";
        this._text = "";
        this.value = "";
        this.classList = {add: name => { this.className += " " + name; }};
    }
    append(...children) {
        for (const child of children) {
            if (child.tagName === "fragment") this.append(...child.children);
            else { child.parentNode = this; this.children.push(child); }
        }
    }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    add(child) { this.append(child); }
    get options() { return this.children; }
    get value() { return this._value; }
    set value(value) { this._value = String(value); }
    get valueAsNumber() { return this.value === "" ? NaN : Number(this.value); }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
    set textContent(value) { this._text = String(value); this.children = []; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, handler) { (this.events[name] ??= []).push(handler); }
    emit(name) { for (const handler of this.events[name] || []) handler({target: this}); }
    set open(value) {
        if (value === this._open) return;
        this._open = value;
        this.emit("toggle");
    }
    get open() { return this._open; }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
    }
    querySelector() { return null; }
    hasChildNodes() { return this.children.length > 0; }
    focus() {}
    showModal() {}
    close() { this.emit("close"); }
}
global.window = {};
global.CSS = {supports: () => true};
global.Option = class extends Element {
    constructor(label, value) { super("option"); this.textContent = label; this.value = String(value); }
};
global.document = {
    body: new Element("body"), createElement: tag => new Element(tag),
    createDocumentFragment: () => new Element("fragment")
};
for (const name of ["python-guard", "python-robot", "core", "flow", "controls", "modules"])
    require("../frontend/" + name + ".js");
const descendants = root => [root, ...root.children.flatMap(descendants)];
const hasClass = (el, name) => el.className.split(" ").includes(name);
const find = (root, cls) => descendants(root).find(el => hasClass(el, cls));
const step = (type, params) => ({type, params});
const wait = () => step("wait", {duration_ms: 100});
const lean = (...body) => step("body_lean", {body});
const knee = (...body) => step("knee_bend", {body});
const arm = () => step("move_joint", {joint_id: 13, target_deg: 0, duration_ms: 500});
const moduleFor = (id, ...items) => ({id, name: id,
    nodes: [step("start", {}), ...items].map((node, i) => ({...node, id: String(i), x: i * 196, y: 0})),
    edges: items.map((_, i) => ({from: String(i), to: String(i + 1)}))});
const actionFor = (id, joint) => ({id, name: id, tracks: {[joint]: [[[1000, 0], [0, 0], [0, 0]]]}});
function open(items, options = {}) {
    document.body.replaceChildren();
    let n = 0, saved;
    window.RobanModules.open({id: "edited", original: {id: "edited", name: "取物"},
        steps: items, actionOptions: [], modules: [], uid: prefix => prefix + (++n),
        onSave: module => { saved = module; }, ...options});
    const dialog = document.body.children[0];
    const list = find(dialog, "module-steps");
    return {dialog, list, get saved() { return saved; }, save() {
        descendants(dialog).find(el => el.tagName === "form").onsubmit({preventDefault() {}});
    }};
}
const editor = row => row.children.find(el => hasClass(el, "module-step-editor"));
const typeSelect = row => editor(row).children[0].children[0];
function setType(row, value) {
    const select = typeSelect(row);
    assert.ok(select.options.some(option => option.value === value), value + " must be available");
    select.value = value;
    select.onchange();
}
function branchRows(row, index = 0) {
    return editor(row).children.filter(el => hasClass(el, "module-branch"))[index];
}
function addChild(row, index = 0) {
    const branch = branchRows(row, index);
    branch.children[0].children[1].onclick();
    return branch.children.at(-1);
}
const fieldControl = (root, label) => descendants(root).find(el => el.tagName === "label" &&
    el.children[0].textContent === label)?.children[1];
const values = select => select.options.map(option => option.value);

test("lean distinguishes legacy and relative summaries while retaining the fixed cleanup", () => {
    const fields = window.RobanControls.flowFields(lean(wait()), [], () => assert.fail("legacy mode must not change without clicking enable"), {});
    assert.match(fields.textContent, /前倾 → 内部动作 → 固定等待 2 秒 → 恢复前倾前 3、9 号/);
    assert.match(fields.textContent, /旧版固定目标.*3 号 23 度、9 号 −23 度/);
    assert.equal(descendants(fields).filter(el => el.tagName === "input" || el.tagName === "select").length, 0);
    const summary = window.RobanModules.basicStepText(lean(wait()), [], []);
    assert.match(summary, /旧版固定目标 3=23° \/ 9=−23° → 等待 100 ms → 固定等待 2 秒 → 恢复前倾前身体角度/);
    assert.doesNotMatch(summary, /undefined/);
    const relative = lean(wait());
    relative.params.offset_deg = 2.5;
    assert.equal(window.RobanModules.basicStepText(relative, [], []),
        "前倾增量 2.5° → 等待 100 ms → 固定等待 2 秒 → 恢复前倾前身体角度");
});

test("module editor offers lean at the top level and keeps safe joint defaults inside it", () => {
    const app = open([wait()]);
    const row = app.list.children[0];
    row.open = true;
    setType(row, "body_lean");
    assert.match(editor(row).textContent, /前倾后.*固定等待 2 秒/);
    let child = addChild(row);
    assert.deepEqual(values(typeSelect(child)), ["wait", "move_joint", "pose", "prepare_grasp", "gripper", "if_bool", "repeat", "knee_bend"]);
    setType(child, "move_joint");
    assert.equal(fieldControl(editor(child), "关节").value, "13");
    assert.deepEqual(values(fieldControl(editor(child), "关节")), [13,14,15,16,17,18,19,20].map(String));
    setType(child, "pose");
    assert.deepEqual(descendants(editor(child)).filter(el => el.tagName === "label" && el.children[0].textContent === "关节")
        .map(label => label.children[1].value), ["13", "14"]);
    assert.deepEqual(values(fieldControl(editor(child), "待添加关节")), [15,16,17,18,19,20].map(String));
    app.save();
    assert.deepEqual(app.saved.nodes[1].params.body[0].params.targets.map(target => target.joint_id), [13,14]);
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, [], []));
});

test("loops and both conditional branches inherit the arm-only type and joint choices", () => {
    const app = open([lean()]);
    const row = app.list.children[0]; row.open = true;
    const loop = addChild(row); setType(loop, "repeat");
    const condition = addChild(loop); setType(condition, "if_bool");
    for (const index of [0, 1]) {
        const child = addChild(condition, index);
        const options = values(typeSelect(child));
        for (const forbidden of ["head_yaw", "head_pitch", "turn_left", "walk_distance", "body_lean", "sdk_pose", "source_module"])
            assert.ok(!options.includes(forbidden), forbidden + " cannot be inserted inside nested lean branches");
        setType(child, "move_joint");
        assert.deepEqual(values(fieldControl(editor(child), "关节")), [13,14,15,16,17,18,19,20].map(String));
    }
    app.save();
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, [], []));
});

test("referenced choices exclude hidden head, leg, source and Python movements", () => {
    const modules = [moduleFor("arms", arm()),
        moduleFor("nested", step("call_module", {module_id: "arms"})),
        moduleFor("head", step("move_joint", {joint_id: 22, target_deg: 0, duration_ms: 500})),
        {id: "python", name: "python", kind: "python", source: "def run(robot):\n    pass", actionIds: [], uses: []}];
    const actions = [actionFor("arm-track", 13), actionFor("head-track", 21), actionFor("leg-track", 3)];
    const app = open([lean()], {modules, actionOptions: actions});
    const row = app.list.children[0]; row.open = true;
    const child = addChild(row);
    assert.ok(values(typeSelect(child)).includes("call_module"));
    assert.ok(values(typeSelect(child)).includes("call_action"));
    setType(child, "call_module");
    assert.deepEqual(values(fieldControl(editor(child), "调用目标")), ["arms", "nested"]);
    setType(child, "call_action");
    assert.deepEqual(values(fieldControl(editor(child), "动作")), ["arm-track"]);
    app.save();
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, actions, modules));
});

test("lean action choices use full tracks when the display catalog only has IDs and names", () => {
    const actions = [actionFor("hand-track", 19), actionFor("head-track", 21)];
    const actionOptions = actions.map(({id, name}) => ({id, name}));
    const modules = [moduleFor("hand-module", step("call_action", {action_id: "hand-track"})),
        moduleFor("head-module", step("call_action", {action_id: "head-track"}))];
    const app = open([lean()], {actionOptions, actions, modules});
    const row = app.list.children[0]; row.open = true;
    const child = addChild(row);
    setType(child, "call_action");
    assert.deepEqual(values(fieldControl(editor(child), "动作")), ["hand-track"]);
    setType(child, "call_module");
    assert.deepEqual(values(fieldControl(editor(child), "调用目标")), ["hand-module"]);
    app.save();
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, actions, modules));
});

test("prepare-grasp and claw editors retain independent hand selection during lean", () => {
    const app = open([lean()]);
    const row = app.list.children[0]; row.open = true;
    const child = addChild(row); setType(child, "prepare_grasp");
    const armSelect = fieldControl(editor(child), "取物手臂");
    assert.deepEqual(values(armSelect), ["right", "left"]);
    armSelect.value = "left"; armSelect.onchange();
    assert.match(editor(child).textContent, /16号.*17号/);
    setType(child, "gripper");
    const hand = fieldControl(editor(child), "夹爪");
    assert.deepEqual(values(hand), ["right", "left", "both"]);
    hand.value = "left"; hand.onchange();
    assert.match(editor(child).textContent, /左手爪目标角度（20号/);
    assert.doesNotMatch(editor(child).textContent, /右手爪目标角度（19号/);
    app.save();
    assert.equal(app.saved.nodes[1].params.body[0].params.hand, "left");
});

test("ordinary module joint choices keep all 22 joints", () => {
    const app = open([arm()]);
    const row = app.list.children[0]; row.open = true;
    assert.equal(values(fieldControl(editor(row), "关节")).length, 22);
    assert.ok(values(typeSelect(row)).includes("head_pitch"));
    assert.ok(values(typeSelect(row)).includes("body_lean"));
    assert.ok(values(typeSelect(row)).includes("knee_bend"));
});

test("knee fields and summary expose editable waits and restoration without a fixed hold", () => {
    const fields = window.RobanControls.flowFields(knee(wait()), [], () => assert.fail("no mutable knee parameters"), {});
    assert.match(fields.textContent, /屈膝 → 内部动作 → 恢复屈膝前腿部姿态/);
    assert.match(fields.textContent, /保持时长可用内部等待积木调整/);
    assert.match(fields.textContent, /前倾腿姿/);
    assert.equal(descendants(fields).filter(el => el.tagName === "input" || el.tagName === "select").length, 0);
    assert.equal(window.RobanModules.basicStepText(knee(wait()), [], []), "屈膝 → 等待 100 ms → 恢复屈膝前腿部姿态");
});

test("knee provides hand and wait steps but cannot contain another posture container at any branch depth", () => {
    const app = open([wait()]);
    const row = app.list.children[0]; row.open = true;
    setType(row, "knee_bend");
    assert.match(editor(row).textContent, /屈膝后.*恢复屈膝前腿部姿态/);
    const child = addChild(row);
    assert.deepEqual(values(typeSelect(child)), ["wait", "move_joint", "pose", "prepare_grasp", "gripper", "if_bool", "repeat"]);
    setType(child, "repeat");
    const condition = addChild(child); setType(condition, "if_bool");
    for (const index of [0, 1]) {
        const nested = addChild(condition, index);
        assert.ok(values(typeSelect(nested)).includes("wait"));
        for (const forbidden of ["knee_bend", "body_lean", "head_yaw", "head_pitch", "walk_distance", "sdk_pose"])
            assert.ok(!values(typeSelect(nested)).includes(forbidden), forbidden + " cannot be hidden in a knee branch");
        setType(nested, "move_joint");
        assert.deepEqual(values(fieldControl(editor(nested), "关节")), [13,14,15,16,17,18,19,20].map(String));
    }
    app.save();
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, [], []));
});

test("a knee inside lean keeps the full enclosing context when filtering module references", () => {
    const actions = [actionFor("hand-track", 19), actionFor("leg-track", 3)];
    const actionOptions = actions.map(({id, name}) => ({id, name}));
    const modules = [moduleFor("arms", arm()), moduleFor("knees", knee(arm(), wait())),
        moduleFor("hidden-knees", step("repeat", {count: 2, body: [step("call_module", {module_id: "knees"})]})),
        moduleFor("leaning", lean(arm())),
        moduleFor("hidden-leg", step("move_joint", {joint_id: 3, target_deg: 0, duration_ms: 500}))];
    const app = open([lean()], {actions, actionOptions, modules});
    const outer = app.list.children[0]; outer.open = true;
    const ref = addChild(outer); setType(ref, "call_module");
    assert.deepEqual(values(fieldControl(editor(ref), "调用目标")), ["arms", "knees", "hidden-knees"]);
    setType(ref, "knee_bend");
    assert.match(editor(ref).textContent, /恢复进入屈膝前的前倾腿姿/);
    const loop = addChild(ref); setType(loop, "repeat");
    const inner = addChild(loop);
    assert.ok(!values(typeSelect(inner)).includes("knee_bend"));
    assert.ok(!values(typeSelect(inner)).includes("body_lean"));
    setType(inner, "call_module");
    assert.deepEqual(values(fieldControl(editor(inner), "调用目标")), ["arms"]);
    setType(inner, "call_action");
    assert.deepEqual(values(fieldControl(editor(inner), "动作")), ["hand-track"]);
    const waitRow = addChild(ref);
    assert.equal(typeSelect(waitRow).value, "wait");
    app.save();
    assert.equal(app.saved.nodes[1].params.body[0].type, "knee_bend");
    assert.equal(app.saved.nodes[1].params.body[0].params.body[1].type, "wait");
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, actions, modules));
});

test("standalone knee reference choices also reject modules hiding a posture change", () => {
    const modules = [moduleFor("arms", arm()), moduleFor("knees", knee(wait())),
        moduleFor("leaning", lean(arm())),
        moduleFor("nested-knees", step("call_module", {module_id: "knees"}))];
    const app = open([knee()], {modules});
    const row = app.list.children[0]; row.open = true;
    const child = addChild(row); setType(child, "call_module");
    assert.deepEqual(values(fieldControl(editor(child), "调用目标")), ["arms"]);
    app.save();
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, [], modules));
});

test("knee hand controls select each shoulder and claw while preserving an explicit wait", () => {
    const app = open([knee()]);
    const row = app.list.children[0]; row.open = true;
    const shoulder = addChild(row); setType(shoulder, "prepare_grasp");
    const selectedArm = fieldControl(editor(shoulder), "取物手臂");
    selectedArm.value = "left"; selectedArm.onchange();
    assert.match(editor(shoulder).textContent, /16号.*17号/);
    const claw = addChild(row); setType(claw, "gripper");
    const selectedHand = fieldControl(editor(claw), "夹爪");
    selectedHand.value = "both"; selectedHand.onchange();
    assert.match(editor(claw).textContent, /右手爪目标角度（19号.*左手爪目标角度（20号/);
    const pause = addChild(row);
    const delay = fieldControl(editor(pause), "等待时长（ms）");
    delay.value = 3200; delay.oninput();
    app.save();
    assert.deepEqual(app.saved.nodes[1].params.body.map(child => child.type), ["prepare_grasp", "gripper", "wait"]);
    assert.equal(app.saved.nodes[1].params.body[0].params.arm, "left");
    assert.equal(app.saved.nodes[1].params.body[1].params.hand, "both");
    assert.equal(app.saved.nodes[1].params.body[2].params.duration_ms, 3200);
    assert.doesNotThrow(() => window.RobanCore.validateModule(app.saved, [], []));
});
