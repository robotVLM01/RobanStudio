// Parse source without importing it or executing a user function on this computer.
const {spawnSync} = require("node:child_process");
const {guard, systemPrompt} = require("../frontend/python-guard.js");

const inspect = guard + `
import json, sys
try:
    items = json.load(sys.stdin)
    if items is None:
        print(json.dumps({
            'libraries': {module: sorted(names) for module, names in _ROBOT_LIBRARIES.items()},
            'data_attributes': sorted(_ROBOT_DATA_ATTRS),
            'data_methods': sorted(_ROBOT_DATA_METHODS),
            'builtins': sorted(set(_ROBOT_FUNCTIONS) | {'range'}),
        }))
        sys.exit(0)
    result = [inspect_robot_source(source) for source in items]
    print(json.dumps(result))
except (ValueError, SyntaxError, TypeError, OverflowError, RecursionError) as error:
    message = ('Python 语法错误（第 %s 行）：%s' % (error.lineno, error.msg)
               if isinstance(error, SyntaxError) else str(error))
    print(message[:250], file=sys.stderr)
    sys.exit(1)
`;

function inspectPython(sources) {
  if (sources && !sources.length) return [];
  const result = spawnSync(process.env.ROBAN_STUDIO_PYTHON || "python3", ["-I", "-X", "utf8", "-c", inspect], {
    input: JSON.stringify(sources), encoding:"utf8", timeout:8000, maxBuffer:4 * 1024 * 1024
  });
  if (result.error || result.signal) throw new Error("无法完成 Python 源码检查，请检查本机 Python 3");
  if (result.status !== 0) throw new Error(result.stderr.trim() || "Python 模块源码无效");
  return JSON.parse(result.stdout);
}

module.exports = inspectPython;

if (require.main === module) {
  const fs = require("node:fs");
  try {
    if (process.argv[2] === "--authoring" || process.argv[2] === "--capabilities") {
      global.window = {};
      require("../frontend/core.js");
      const reference = {...inspectPython(null), joint_degree_ranges: window.RobanCore.limits};
      const result = process.argv[2] === "--authoring" ? {systemPrompt, reference} : reference;
      process.stdout.write(JSON.stringify(result));
    } else {
      const source = JSON.parse(fs.readFileSync(0, "utf8"));
      const [metadata] = inspectPython([source]);
      process.stdout.write(JSON.stringify(metadata));
    }
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
