const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../frontend/robot-panel.js"), "utf8");

// Exercise the real panel renderer with a minimal DOM and a fully local fetch
// stub. Timers are explicit, and no browser, server or robot is contacted.
async function renderStatus(overrides = {}) {
    const elements = new Map();
    const timers = new Map();
    const requests = [];
    let timerId = 0;
    const element = name => {
        const id = "robot-" + name;
        if (!elements.has(id)) elements.set(id, {
            textContent: "", dataset: {}, attributes: {}, open: false,
            setAttribute(key, value) { this.attributes[key] = value; },
            showModal() { this.open = true; },
            close() { this.open = false; }
        });
        return elements.get(id);
    };
    const status = {
        configured: true, targetLocked: false, state: "idle", connected: true,
        target: "lemon@10.29.48.150:22", host: "10.29.48.150", user: "lemon", port: 22,
        nodeId: null, logs: [], message: "已连接，等待运行", ...overrides
    };
    const sandbox = {
        window: {}, location: {protocol: "http:"},
        document: {getElementById: id => element(id.replace(/^robot-/, ""))},
        setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
        clearTimeout(id) { timers.delete(id); },
        async fetch(url, options) {
            requests.push({url, options});
            assert.equal(url, "/api/status", "renderer checks must only read the mocked status endpoint");
            assert.equal(options.method, undefined, "renderer checks must not submit commands");
            return {ok: true, json: async () => structuredClone(status)};
        },
        AbortSignal, TextEncoder
    };
    vm.runInNewContext(source, sandbox, {filename: "robot-panel.js"});
    sandbox.window.RobanRobotPanel.mount({
        getProject: () => ({nodes: [], actions: [], modules: []}),
        getProgram: () => ({ordered: [{type: "start"}, {type: "wait"}], unresolved: []}),
        prepareRun() { throw new Error("the renderer test must never prepare a robot run"); },
        setExecuting() {}
    });
    assert.equal(timers.size, 1);
    const [id, poll] = timers.entries().next().value;
    timers.delete(id);
    await poll();
    assert.equal(requests.length, 1);
    return {element, status, requests};
}

const failedJob = {
    state: "failed", message: "机器人执行失败", jobId: "old-job", runId: "old-job",
    projectHash: "a".repeat(64), codeHash: "b".repeat(64),
    progress: {event: "step", nodeId: "pick-block", path: ["module", "step_1"]},
    evidenceDir: "/home/lemon/.local/share/robanstudio/jobs/old-job",
    logPath: "/home/lemon/.local/share/robanstudio/jobs/old-job/output.log",
    eventsPath: "/home/lemon/.local/share/robanstudio/jobs/old-job/events.jsonl",
    codePath: "/home/lemon/.local/share/robanstudio/jobs/old-job/program.py",
    metadataPath: "/home/lemon/.local/share/robanstudio/jobs/old-job/metadata.json",
    evidenceComplete: true,
    logs: ["STEP pick-block pose", "Robot rebooted before the task reported its exit."]
};

test("a failed old job keeps its evidence while recovered SSH is shown as connected", async () => {
    const {element} = await renderStatus({...failedJob, connected: true});
    assert.equal(element("state").textContent, "已连接 · 上次任务失败");
    assert.equal(element("connection-status").textContent, "lemon@10.29.48.150:22 · 已通过 SSH 连接");
    assert.equal(element("run").disabled, false, "a terminal failed job must not block a new run");
    assert.equal(element("connect").disabled, false);
    assert.equal(element("connect").textContent, "重新连接");
    assert.equal(element("trace").hidden, false);
    assert.match(element("task").textContent, /任务 ID：old-job/);
    assert.match(element("task").textContent, /工程 SHA-256：a{64}/);
    assert.match(element("progress").textContent, /pick-block.*module \/ step_1/);
    for (const name of ["output.log", "events.jsonl", "program.py", "metadata.json"])
        assert.ok(element("evidence").textContent.includes("/old-job/" + name), name);
    assert.equal(element("log").hidden, false);
    assert.match(element("log-lines").textContent, /Robot rebooted before the task reported its exit\./);
});

test("an actual SSH failure disables running but leaves reconnection available", async () => {
    const message = "SSH 连接失败，请重新连接检查机器人状态。timeout";
    const {element} = await renderStatus({...failedJob, connected: false, message});
    assert.equal(element("state").textContent, "连接失败");
    assert.ok(element("connection-status").textContent.includes(message));
    assert.ok(!element("connection-status").textContent.includes("已通过 SSH 连接"));
    assert.equal(element("run").disabled, true);
    assert.equal(element("connect").disabled, false);
    assert.match(element("task").textContent, /任务 ID：old-job/);
});

test("a forced stop explains escalation and still allows a new run", async () => {
    const {element} = await renderStatus({...failedJob, connected: true, stopEscalated: "SIGKILL"});
    assert.equal(element("run").disabled, false);
    assert.match(element("detail").textContent, /没有退出.*SIGKILL.*BodyHub/);
    assert.equal(element("detail").title, element("detail").textContent);
});

test("an interrupted unknown job stays blocked until reconnection confirms its state", async () => {
    const {element} = await renderStatus({...failedJob, state: "unknown", connected: false,
        message: "SSH 连接失败，请重新连接检查机器人状态。timeout"});
    assert.equal(element("state").textContent, "状态未知");
    assert.equal(element("run").disabled, true);
    assert.equal(element("connect").disabled, false);
    assert.equal(element("connect").textContent, "重新连接");
    assert.match(element("detail").textContent, /重新连接/);
    assert.match(element("task").textContent, /任务 ID：old-job/);
});

test("an unconfigured first visit requests a connection and has no historical job", async () => {
    const {element} = await renderStatus({configured: false, connected: false, target: "", host: "", user: "", message: ""});
    assert.equal(element("state").textContent, "未连接");
    assert.equal(element("run").disabled, true);
    assert.equal(element("connect").disabled, false);
    assert.equal(element("connect").textContent, "连接机器人");
    assert.equal(element("trace").hidden, true);
    assert.equal(element("task").textContent, "");
    assert.equal(element("evidence").textContent, "");
    assert.ok(!element("connection-status").textContent.includes("已通过 SSH 连接"));
});

test("a completed job shows a working SSH connection and permits another run", async () => {
    const {element} = await renderStatus({state: "completed", connected: true, message: "程序已完成",
        jobId: "done-job", runId: "done-job", logs: ["finished"]});
    assert.equal(element("state").textContent, "已完成");
    assert.equal(element("connection-status").textContent, "lemon@10.29.48.150:22 · 已通过 SSH 连接");
    assert.equal(element("run").disabled, false);
    assert.equal(element("connect").disabled, false);
    assert.equal(element("connect").textContent, "重新连接");
    assert.match(element("task").textContent, /任务 ID：done-job/);
    assert.equal(element("log-lines").textContent, "finished");
});
