// Called by the local service. Only the shared, validated graph compiler emits Python.
const fs = require("node:fs");
const {createHash} = require("node:crypto");
global.window = {};
require("../frontend/core.js");

try {
  const project = JSON.parse(fs.readFileSync(0, "utf8"));
  const {code, ordered} = window.RobanCore.compile(project, {reportProgress: true});
  const nodeIds = ordered.filter(node => node.type !== "start").map(node => node.id);
  if (!nodeIds.length) throw new Error("请先将动作或等待积木连接到开始块");
  const projectHash = createHash("sha256").update(JSON.stringify(project)).digest("hex");
  process.stdout.write(JSON.stringify({code, nodeIds, projectHash}));
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
}
