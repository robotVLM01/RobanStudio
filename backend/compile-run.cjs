// Called by the local service. Only the shared, validated graph compiler emits Python.
const fs = require("node:fs");
const {createHash} = require("node:crypto");
const {isDeepStrictEqual} = require("node:util");
const inspectPython = require("./check-python.cjs");
global.window = {};
window.RobanPython = require("../frontend/python-guard.js");
require("../frontend/python-robot.js");
require("../frontend/course-sources.js");
require("../frontend/core.js");

try {
    const project = JSON.parse(fs.readFileSync(0, "utf8"));
    const {code, ordered} = window.RobanCore.compile(project, {reportProgress: true});
    const modules = (project.modules || []).filter(mod => mod.kind === "python");
    const metadata = inspectPython(modules.map(mod => mod.source));
    for (const [i, mod] of modules.entries()) {
        for (const key of ["actionIds", "uses"]) {
            if (JSON.stringify(mod[key].slice().sort()) !== JSON.stringify(metadata[i][key].slice().sort())) {
                throw new Error("模块「" + mod.name + "」的依赖与 Python 源码不一致");
            }
        }
        if (!isDeepStrictEqual(mod.inputs ?? [], metadata[i].inputs ?? []) ||
            (mod.returnsValue && !metadata[i].returnsValue)) {
            throw new Error("模块「" + mod.name + "」的输入输出与 Python 源码不一致，请重新校验并保存");
        }
    }
    const nodeIds = ordered.filter(node => node.type !== "start").map(node => node.id);
    if (!nodeIds.length) throw new Error("请先将动作或等待积木连接到开始块");
    const projectHash = createHash("sha256").update(JSON.stringify(project)).digest("hex");
    process.stdout.write(JSON.stringify({code, nodeIds, projectHash}));
} catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
}
