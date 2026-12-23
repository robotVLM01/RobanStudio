const test = require("node:test");
const assert = require("node:assert/strict");

global.window = {};
require("../frontend/project-session.js");
const {open} = window.RobanProjectSession;

function storage() {
    const data = new Map();
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key)
    };
}

test("stale tabs recover independently and cannot republish without an explicit choice", () => {
    const localStorage = storage();
    const a = {localStorage, sessionStorage: storage()};
    const b = {localStorage, sessionStorage: storage()};
    const first = open(a);
    first.save({name: "seed"});
    const second = open(b);
    second.save(JSON.parse(second.initial));
    first.save({name: "A"});
    // A second save can arrive before the browser has dispatched the storage event.
    second.save({name: "B"});
    assert.ok(second.conflict && second.recoverable && !second.sharedSaved);
    assert.deepEqual(JSON.parse(open(a).initial), {name: "A"});
    const restored = open(b);
    assert.deepEqual(JSON.parse(restored.initial), {name: "B"});
    restored.save(JSON.parse(restored.initial));
    assert.ok(restored.conflict);
    const fresh = () => JSON.parse(open({localStorage, sessionStorage: storage()}).initial);
    assert.deepEqual(fresh(), {name: "A"});
    restored.save({name: "B"}, true);
    assert.ok(restored.sharedSaved && !restored.conflict);
    first.sync({key: "robanstudio.project.v1", storageArea: localStorage});
    assert.ok(first.conflict && first.recoverable && !first.sharedSaved);
    first.save({name: "A2"});
    assert.deepEqual(fresh(), {name: "B"});
    assert.deepEqual(JSON.parse(open(a).initial), {name: "A2"});
});

test("source drafts are restored only in their tab and never change the shared project", () => {
    const browser = {localStorage: storage(), sessionStorage: storage()};
    const tab = open(browser);
    tab.save({name: "p"});
    const draft = {moduleId: "m", source: "def run(robot):\n    pass", description: "edit"};
    tab.saveDraft(draft);
    assert.deepEqual(open(browser).readDraft(), draft);
    const other = open({...browser, sessionStorage: storage()});
    assert.equal(other.readDraft(), null);
    assert.deepEqual(JSON.parse(other.initial), {name: "p"});
    tab.saveDraft(null);
    assert.equal(open(browser).readDraft(), null);
});

test("storage errors report which copy remains recoverable", () => {
    const blocked = {getItem() { throw Error("blocked"); }, setItem() { throw Error("full"); }};
    const local = open({localStorage: blocked, sessionStorage: storage()});
    local.save({name: "tab only"});
    assert.ok(local.recoverable && !local.sharedSaved);
    const shared = open({localStorage: storage(), sessionStorage: blocked});
    shared.save({name: "shared only"});
    assert.ok(shared.sharedSaved && shared.recoverable);
    shared.saveDraft({source: "new"});
    assert.equal(shared.recoverable, false);
    const neither = open({localStorage: blocked, sessionStorage: blocked});
    neither.save({name: "unsaved"});
    assert.equal(neither.recoverable, false);
});
