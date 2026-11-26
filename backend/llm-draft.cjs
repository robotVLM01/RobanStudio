// Validate model output with the same joint ranges and graph rules used by the editor.
const fs = require("node:fs");
global.window = {};
require("../frontend/core.js");
const core = window.RobanCore;

const fields = {
  move_joint: ["joint_id", "target_deg", "duration_ms"],
  pose: ["targets", "duration_ms"],
  wait: ["duration_ms"],
  call_action: ["action_id"],
};

function hasFields(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

function validate(draft, actions) {
  if (!hasFields(draft, ["name", "steps"]) || typeof draft.name !== "string"
      || !draft.name.trim() || draft.name.length > 120 || !Array.isArray(draft.steps)
      || draft.steps.length < 1 || draft.steps.length > 64) {
    throw new Error("模块需要名称和 1 至 64 个步骤");
  }
  const nodes = [{id: "start", type: "start", params: {}, x: 0, y: 0}];
  const edges = [];
  for (const [i, step] of draft.steps.entries()) {
    if (!hasFields(step, ["type", "params"]) || typeof step.type !== "string"
        || !Object.hasOwn(fields, step.type) || !hasFields(step.params, fields[step.type])) {
      throw new Error("第 " + (i + 1) + " 步的积木类型或字段无效");
    }
    if (step.type === "pose" && (!Array.isArray(step.params.targets)
        || !step.params.targets.every(t => hasFields(t, ["joint_id", "target_deg"])))) {
      throw new Error("第 " + (i + 1) + " 步的姿态目标需要关节编号和角度");
    }
    const id = "step" + (i + 1);
    edges.push({from: nodes[nodes.length - 1].id, to: id});
    nodes.push({id, type: step.type, params: step.params, x: (i + 1) * 180, y: 0});
  }
  core.validateModule({id: "draft", name: draft.name, nodes, edges}, actions);
}

try {
  if (process.argv[2] === "limits") {
    process.stdout.write(JSON.stringify(core.limits));
  } else {
    const {draft, actions} = JSON.parse(fs.readFileSync(0, "utf8"));
    validate(draft, actions);
  }
} catch (error) {
  process.stderr.write(error.message);
  process.exitCode = 1;
}
