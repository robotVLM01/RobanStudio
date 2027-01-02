const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
for (const name of ["core", "flow", "controls", "modules", "flow-card"]) require("../frontend/" + name + ".js");

// Exercise the real card renderer without loading a browser, server or robot.
class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.dataset = {};
        this.attributes = {};
        this.style = {setProperty() {}};
        this._text = "";
    }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
}
const step = (type, params) => ({type, params});
const wait = ms => step("wait", {duration_ms: ms});
const loop = (...body) => step("repeat", {count: 2, body});
const lean = (...body) => step("body_lean", {body});
const knee = (...body) => step("knee_bend", {body});
const descendants = root => [root, ...root.children.flatMap(descendants)];
const hasClass = (el, name) => (el.className || "").split(" ").includes(name);

function render(root, folded = false) {
    global.document = {createElement: tag => new Element(tag)};
    const project = {nodes: [{id: "lean", ...root}], modules: [], actions: []};
    const destinations = [];
    const result = window.RobanFlowCard.build(project.nodes[0], project, {
        api: {onSelect() {}, onEdit() {}, bindCount() {}, onAddTo(dest) { destinations.push(dest); }},
        icon: () => new Element("svg"),
        collapsed: new Set(folded ? [JSON.stringify(["lean", []])] : []),
        toggle() {}
    });
    return {...result, project, destinations};
}

test("body lean shows a writable branch between preparation and fixed cleanup", () => {
    const {card, destinations, project, refresh} = render(lean(wait(250), loop(wait(100))));
    assert.equal(card.className, "rg-flow rg-body_lean");
    assert.equal(card.children[1].className, "rg-lean-stage");
    assert.match(card.children[1].textContent, /旧版固定目标 3=23° \/ 9=−23°/);
    const region = card.children[2];
    assert.equal(region.dataset.branch, "body");
    assert.deepEqual(region._destination, {id: "lean", path: [], key: "body"});
    assert.equal(region.attributes["aria-label"], "前倾后 · 2 步");
    const add = descendants(region).find(el => hasClass(el, "rg-flow-add"));
    add.onclick();
    assert.deepEqual(destinations, [{id: "lean", path: [], key: "body"}]);
    assert.equal(card.children[3].className, "rg-lean-finish");
    assert.match(card.children[3].textContent, /等待 2 秒.*恢复前倾前身体角度/);
    assert.deepEqual(region.children[1]._location, {id: "lean", path: ["body", 0]});
    assert.deepEqual(region.children[2]._location, {id: "lean", path: ["body", 1]});
    assert.equal(descendants(card).filter(el => hasClass(el, "rg-count")).length, 1,
        "只有内部循环提供次数输入");
    project.nodes[0].params.offset_deg = 2.5;
    refresh(project);
    assert.match(card.children[1].textContent, /关节相对增量 2.5°/);
    assert.doesNotMatch(card.children[1].textContent, /旧版固定目标/);
    assert.match(card.children[3].textContent, /等待 2 秒.*恢复前倾前身体角度/);
});

test("empty and folded lean cards retain the fixed return semantics", () => {
    const empty = render(lean()).card;
    assert.match(empty.textContent, /拖入或添加积木/);
    assert.match(empty.textContent, /等待 2 秒/);
    const folded = render(lean(wait(100)), true).card;
    assert.equal(folded.children.length, 3);
    assert.equal(descendants(folded).filter(el => hasClass(el, "rg-branch")).length, 0);
    assert.match(folded.textContent, /内部 1 步/);
    assert.match(folded.textContent, /先前倾身体.*等待 2 秒.*恢复前倾前身体角度/);
    const toggle = descendants(folded).find(el => hasClass(el, "rg-flow-fold"));
    assert.equal(toggle.title, "展开身体前倾");
    assert.equal(toggle.attributes["aria-expanded"], "false");
});

test("repeat and conditional cards preserve their count and separate drop branches", () => {
    const repeat = render(loop(wait(100))).card;
    assert.equal(descendants(repeat).filter(el => hasClass(el, "rg-count")).length, 1);
    assert.equal(descendants(repeat).filter(el => hasClass(el, "rg-flow-add")).length, 1);
    assert.doesNotMatch(repeat.textContent, /前倾|恢复/);
    const check = render(step("if_bool", {topic: "/ready", timeout_ms: 500, body: [wait(50)], otherwise: []})).card;
    const regions = check.children.filter(el => hasClass(el, "rg-branch"));
    assert.deepEqual(regions.map(region => region.dataset.branch), ["body", "otherwise"]);
    assert.deepEqual(regions.map(region => region._destination.key), ["body", "otherwise"]);
    assert.equal(descendants(check).filter(el => hasClass(el, "rg-count")).length, 0);
    assert.match(check.textContent, /满足时.*否则/);
});

test("knee exposes its ordered hand-action branch and keeps cleanup visible when folded", () => {
    const {card, destinations} = render(knee(wait(1500)));
    assert.equal(card.className, "rg-flow rg-knee_bend");
    assert.equal(card.children[1].className, "rg-knee-stage");
    const region = card.children[2];
    assert.equal(region.attributes["aria-label"], "屈膝后 · 1 步");
    const add = descendants(region).find(el => hasClass(el, "rg-flow-add"));
    add.onclick();
    assert.deepEqual(destinations, [{id: "lean", path: [], key: "body"}]);
    assert.equal(card.children[3].className, "rg-knee-finish");
    assert.match(card.textContent, /先屈膝并保持.*等待 1500 ms.*恢复屈膝前腿部姿态/);
    assert.doesNotMatch(card.textContent, /固定等待|等待 2 秒/);
    const folded = render(knee(wait(1500)), true).card;
    assert.equal(folded.children.length, 3);
    assert.match(folded.textContent, /内部 1 步.*先屈膝.*恢复屈膝前腿部姿态/);
    assert.equal(descendants(folded).find(el => hasClass(el, "rg-flow-fold")).title, "展开屈膝");
});

test("knee nested under a lean preserves nested drop paths and describes return to the leaning pose", () => {
    const {card, destinations} = render(lean(loop(knee(wait(500)))));
    const nested = descendants(card).find(el => el.className === "rg-flow rg-knee_bend");
    assert.ok(nested);
    assert.match(nested.textContent, /恢复进入屈膝前的前倾腿姿.*继续外层动作/);
    assert.doesNotMatch(nested.textContent, /等待 2 秒/);
    const region = nested.children[2];
    assert.deepEqual(region._destination, {id: "lean", path: ["body", 0, "body", 0], key: "body"});
    descendants(region).find(el => hasClass(el, "rg-flow-add")).onclick();
    assert.deepEqual(destinations, [region._destination]);
    assert.match(card.children.at(-1).textContent, /等待 2 秒.*恢复前倾前身体角度/);
});
