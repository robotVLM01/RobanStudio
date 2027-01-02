const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../frontend/studio.js"), "utf8");
const implementation = source.slice(source.indexOf("    function replaceProject("), source.indexOf("    function inArmBody("));
assert.ok(implementation.includes("async function openPickupProject()"));

const fixture = () => ({name: "完整取物示范", nodes: [
    {id: "start", type: "start", params: {}}, {id: "sense", type: "if_bool", params: {}}
]});
const response = (project = fixture(), overrides = {}) => ({
    ok: true, headers: {get: () => "application/json; charset=utf-8"},
    json: async () => project, ...overrides
});

// Run the actual loader and replacement functions against local stubs. They
// cannot access a browser, SSH, ROS or any HTTP endpoint.
function harness(overrides = {}) {
    const calls = {requests: [], toasts: [], compiled: [], switched: [], history: 0, shelves: 0};
    const context = {
        calls, localService: true, projectRevision: 0, pickupLoading: false, codeEditor: null,
        commitEdits: () => true, canDiscardCode: () => true,
        normalize: project => project,
        core: {
            branchKeys: type => type === "if_bool" ? ["body", "otherwise"] : [], taskMotionTypes: [],
            compile(project, options) {
                calls.compiled.push({project, options});
                if (project.invalid) throw new Error("模块依赖无效");
            }
        },
        saveHistory() { calls.history++; },
        switchProject(snapshot) { calls.switched.push(snapshot); },
        shelf() { calls.shelves++; },
        toast(message, error) { calls.toasts.push({message, error}); },
        AbortSignal,
        async fetch(url, options) { calls.requests.push({url, options}); return response(); },
        ...overrides
    };
    vm.createContext(context);
    vm.runInContext(implementation, context, {filename: "studio-pickup-loader.js"});
    return {context, calls};
}

test("pickup loads the whole project using only the fixed read-only route", async () => {
    const {context, calls} = harness();
    await context.openPickupProject();
    assert.equal(calls.requests.length, 1);
    assert.equal(calls.requests[0].url, "/api/builtin-projects/pickup");
    assert.equal(calls.requests[0].options.method, undefined);
    assert.equal(calls.requests[0].options.cache, "no-store");
    assert.ok(calls.requests[0].options.signal instanceof AbortSignal);
    assert.equal(calls.compiled[0].options.allowUnresolved, false);
    assert.equal(calls.history, 1);
    assert.equal(calls.switched.length, 1);
    assert.equal(calls.switched[0].project.name, "完整取物示范");
    assert.equal(calls.switched[0].selected, "sense");
    assert.equal(context.pickupLoading, false);
});

test("compiler failure leaves the previous project and undo history intact", async () => {
    const {context, calls} = harness({fetch: async () => response({...fixture(), invalid: true})});
    await context.openPickupProject();
    assert.equal(calls.history, 0);
    assert.equal(calls.switched.length, 0);
    assert.match(calls.toasts.at(-1).message, /模块依赖无效/);
    assert.equal(context.pickupLoading, false);
});

test("pending loading prevents duplicate requests and preserves later edits", async () => {
    let finish, requests = 0;
    const pending = new Promise(resolve => { finish = resolve; });
    const {context, calls} = harness({fetch: async () => { requests++; return pending; }});
    const first = context.openPickupProject();
    await context.openPickupProject();
    assert.equal(requests, 1);
    context.projectRevision++;
    finish(response());
    await first;
    assert.equal(calls.history, 0);
    assert.equal(calls.switched.length, 0);
    assert.match(calls.toasts.at(-1).message, /新的编辑.*保留当前工程/);
    assert.equal(context.pickupLoading, false);
});

test("opening a new code editor during loading preserves that editor", async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const {context, calls} = harness({fetch: async () => pending});
    const first = context.openPickupProject();
    context.codeEditor = {view: {isDirty: () => false}};
    finish(response());
    await first;
    assert.equal(calls.switched.length, 0);
    assert.match(calls.toasts.at(-1).message, /保留当前工程/);
});

test("file pages give local service instructions without making any request", async () => {
    const {context, calls} = harness({localService: false});
    await context.openPickupProject();
    assert.equal(calls.requests.length, 0);
    assert.equal(calls.switched.length, 0);
    assert.match(calls.toasts[0].message, /启动 RobanStudio 本机服务/);
});

test("timeouts, missing files and malformed responses leave the project intact", async () => {
    for (const [fetch, expected] of [
        [async () => { const error = new Error("timeout"); error.name = "TimeoutError"; throw error; }, /读取超时/],
        [async () => response({error: "未找到内置取物工程"}, {ok: false}), /未找到内置取物工程/],
        [async () => response(null, {headers: {get: () => "text/html"}}), /重启当前版本/],
        [async () => response(null, {json: async () => { throw new SyntaxError("Invalid JSON"); }}), /Invalid JSON/]
    ]) {
        const {context, calls} = harness({fetch});
        await context.openPickupProject();
        assert.equal(calls.history, 0);
        assert.equal(calls.switched.length, 0);
        assert.match(calls.toasts.at(-1).message, expected);
        assert.equal(context.pickupLoading, false);
    }
});

test("existing unresolved imports retain their supported editing behavior", () => {
    const {context, calls} = harness();
    assert.equal(context.replaceProject(fixture()), true);
    assert.equal(calls.compiled[0].options.allowUnresolved, true);
});
