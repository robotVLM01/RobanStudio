/* Classic Roban (ROS 1 / BodyHub). The teaching SDK's limits and units are
   documented alongside the source references in README.md. */
(() => {
  "use strict";

  const ranges = [
    [-160, 160], [-75, 30], [-75, 70], [-100, 0], [-43, 62], [-28, 28],
    [-160, 160], [-30, 75], [-70, 75], [0, 100], [-62, 43], [-28, 28],
    [-160, 90], [-85, 28], [-90, 0], [-90, 160], [-28, 85], [0, 90],
    [-35, 0], [0, 35], [-85, 85], [-20, 30],
  ];
  const limits = Object.freeze(Object.fromEntries(
    ranges.map((pair, index) => [index + 1, Object.freeze(pair)])
  ));

  const jointNames = new Map([
    // The recorder and the walking controller disagree on arm sides.
    // Keep these labels tied to the on-wire servo ID.
    [13, "肩俯仰（13 号）"], [14, "肩侧摆（14 号）"], [15, "肘部（15 号）"],
    [16, "肩俯仰（16 号）"], [17, "肩侧摆（17 号）"], [18, "肘部（18 号）"],
    [19, "右手爪"], [20, "左手爪"],
    [21, "头部转向"], [22, "头部俯仰"],
  ]);

  function jointName(id) {
    return jointNames.get(Number(id)) || "舵机 " + id;
  }

  function requireValue(condition, message) {
    if (!condition) throw new Error(message);
  }

  function record(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function nonemptyString(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function checkDuration(value, allowZero, label) {
    const minimum = allowZero ? 0 : 1;
    requireValue(Number.isSafeInteger(value) && value >= minimum,
      label + "必须是" + (allowZero ? "非负" : "正") + "整数毫秒");
  }

  function checkMotionTime(value, allowZero, label) {
    checkDuration(value, allowZero, label);
    requireValue(value % 10 === 0, label + "必须对齐 BodyHub 的 10 ms 刻度");
  }

  function timeIncreases(duration, rightOffset, leftOffset) {
    // The x derivative of a cubic is a quadratic Bézier. For endpoint
    // slopes a,c >= 0 and middle coefficient b it is nonnegative exactly
    // when b >= -sqrt(a*c). This also permits valid overlapping handles.
    const a = rightOffset / duration;
    const c = -leftOffset / duration;
    if (a < 0 || c < 0) return false;
    const difference = Math.sqrt(a) - Math.sqrt(c);
    return (a + c + difference * difference) / 2 <= 1 + 4 * Number.EPSILON;
  }

  function checkTarget(id, degree, label) {
    requireValue(Number.isInteger(id) && id >= 1 && id <= 22,
      label + "的舵机编号必须是 1 至 22 的整数");
    const [minimum, maximum] = limits[id];
    requireValue(Number.isFinite(degree) && degree >= minimum && degree <= maximum,
      label + "的 " + id + " 号目标角必须在 " + minimum + "° 至 " + maximum + "° 之间");
  }

  function validateTrackStructure(tracks, label = "动作文件") {
    requireValue(record(tracks) && Object.keys(tracks).length > 0,
      label + "至少需要一条舵机轨迹");
    for (const [key, frames] of Object.entries(tracks)) {
      const id = Number(key);
      requireValue(Number.isInteger(id) && id >= 1 && id <= 22 && String(id) === key,
        label + "的轨迹键必须是舵机编号 1 至 22");
      requireValue(Array.isArray(frames) && frames.length > 0,
        label + "的 " + key + " 号轨迹至少需要一个关键点");
      for (const frame of frames) {
        requireValue(Array.isArray(frame) && frame.length === 3 && frame.every(
          pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
        ), label + "的关键点必须包含目标、左控制点和右控制点三对数值");
      }
    }
  }

  function checkTracks(tracks, label) {
    validateTrackStructure(tracks, label);
    for (const [key, frames] of Object.entries(tracks)) {
      const id = Number(key);
      let previous;
      let previousRight = 0;
      for (const frame of frames) {
        const [time, degree] = frame[0];
        checkMotionTime(time, true, label + "的关键点时间");
        requireValue(previous === undefined || time > previous,
          label + "的 " + key + " 号轨迹时间必须严格递增");
        if (time > 0) {
          // For a delayed first key, play_tracks inserts a zero-time key
          // with zero offsets at the live starting angle.
          requireValue(timeIncreases(time - (previous || 0), previousRight, frame[1][0]),
            label + "的 " + key + " 号舵机在 " + time + " ms 前的控制点使时间轴倒退");
        }
        checkTarget(id, degree, label);
        previous = time;
        previousRight = frame[2][0];
      }
    }
  }

  function checkParams(node, actionIds, moduleIds) {
    const p = node.params;
    const label = "积木「" + node.id + "」";
    requireValue(record(p), label + "缺少参数对象");
    switch (node.type) {
      case "start":
        break;
      case "move_joint":
        checkTarget(p.joint_id, p.target_deg, label);
        checkMotionTime(p.duration_ms, false, label + "的运动时长");
        break;
      case "pose": {
        requireValue(Array.isArray(p.targets) && p.targets.length > 0, label + "至少要选择一个关节");
        const ids = new Set();
        for (const target of p.targets) {
          requireValue(record(target), label + "的目标项必须包含关节和角度");
          checkTarget(target.joint_id, target.target_deg, label);
          requireValue(!ids.has(target.joint_id), label + "同一姿态中出现了重复舵机 " + target.joint_id);
          ids.add(target.joint_id);
        }
        checkMotionTime(p.duration_ms, false, label + "的运动时长");
        break;
      }
      case "wait":
        checkDuration(p.duration_ms, true, label + "的等待时长");
        break;
      case "call_action":
        requireValue(actionIds.has(p.action_id), label + "引用的动作不存在");
        break;
      case "call_module":
        requireValue(moduleIds, "程序模块内部不能再调用程序模块");
        requireValue(moduleIds.has(p.module_id), label + "引用的程序模块不存在");
        break;
      default:
        throw new Error(label + "类型无法识别");
    }
  }

  function inspectChain(graph, actionIds, moduleIds) {
    requireValue(Array.isArray(graph.nodes) && Array.isArray(graph.edges), "需要节点和连线列表");
    const nodes = new Map();
    let start;
    for (const node of graph.nodes) {
      requireValue(record(node) && nonemptyString(node.id), "每块积木都需要文本 ID");
      requireValue(!nodes.has(node.id), "积木 ID 重复：" + node.id);
      requireValue(Number.isFinite(node.x) && Number.isFinite(node.y), "积木「" + node.id + "」缺少有效坐标");
      checkParams(node, actionIds, moduleIds);
      nodes.set(node.id, node);
      if (node.type === "start") {
        requireValue(!start, "一个工程只允许一个开始块");
        start = node;
      }
    }
    requireValue(start, "工程缺少开始块");
    const next = new Map();
    const incoming = new Set();
    for (const edge of graph.edges) {
      requireValue(record(edge) && nodes.has(edge.from) && nodes.has(edge.to), "连线指向了不存在的积木");
      requireValue(edge.to !== start.id, "开始块不能有输入连线");
      requireValue(!next.has(edge.from), "积木「" + edge.from + "」有多条输出连线");
      requireValue(!incoming.has(edge.to), "积木「" + edge.to + "」有多条输入连线");
      incoming.add(edge.to);
      next.set(edge.from, edge.to);
    }
    const visited = new Set();
    function follow(id, collect) {
      while (id !== undefined) {
        visited.add(id);
        if (collect) collect.push(nodes.get(id));
        id = next.get(id);
      }
    }
    const ordered = [];
    follow(start.id, ordered);
    const detached = graph.nodes.filter(node => !visited.has(node.id));
    for (const node of detached) {
      if (!incoming.has(node.id)) follow(node.id);
    }
    if (visited.size !== nodes.size) {
      const cyclic = graph.nodes.find(node => !visited.has(node.id));
      throw new Error("积木「" + cyclic.id + "」位于循环连线中");
    }
    return {ordered, detached};
  }

  function inspectModule(module, actionIds) {
    requireValue(record(module) && nonemptyString(module.id) && nonemptyString(module.name),
      "每个程序模块都需要有效的 ID 和名称");
    requireValue(module.description === undefined || typeof module.description === "string",
      "程序模块的描述必须是文本");
    if (module.kind === "python") {
      const label = "Python 模块「" + module.name + "」";
      requireValue(nonemptyString(module.source) && Array.from(module.source).length <= 16000,
        label + "需要 1 至 16000 字的函数源码");
      requireValue(module.nodes === undefined && module.edges === undefined, label + "同时包含节点和源码");
      requireValue(Array.isArray(module.actionIds) && new Set(module.actionIds).size === module.actionIds.length &&
        module.actionIds.every(id => actionIds.has(id)), label + "动作依赖重复或引用的动作不存在");
      requireValue(Array.isArray(module.uses) && new Set(module.uses).size === module.uses.length &&
        module.uses.every(method => window.RobanPythonRobot.methods.includes(method)), label + "使用了未知或重复的接口");
      return {ordered:[], detached:[]};
    }
    const sequence = inspectChain(module, actionIds);
    requireValue(!sequence.detached.length, "程序模块「" + module.name + "」内有未连接的积木");
    requireValue(sequence.ordered.length > 1, "程序模块「" + module.name + "」至少需要一个执行积木");
    return sequence;
  }

  function validateModule(module, actions = []) {
    return inspectModule(module, new Set(actions.map(action => action.id)));
  }

  function inspectGraph(project) {
    requireValue(record(project) && project.version === 1, "需要版本为 1 的 RobanStudio 工程");
    requireValue(project.name === undefined || typeof project.name === "string", "工程名称必须是文本");
    const actions = project.actions === undefined ? [] : project.actions;
    requireValue(Array.isArray(actions), "动作库必须是列表");
    const actionIds = new Set();
    for (const action of actions) {
      requireValue(record(action) && nonemptyString(action.id) && nonemptyString(action.name),
        "每个动作都需要有效的 ID 和名称");
      requireValue(!actionIds.has(action.id), "动作 ID 重复：" + action.id);
      checkTracks(action.tracks, "动作「" + action.name + "」");
      actionIds.add(action.id);
    }
    const modules = project.modules === undefined ? [] : project.modules;
    requireValue(Array.isArray(modules), "程序模块库必须是列表");
    const moduleChains = new Map();
    for (const module of modules) {
      const chain = inspectModule(module, actionIds);
      requireValue(!moduleChains.has(module.id), "程序模块 ID 重复：" + module.id);
      moduleChains.set(module.id, chain.ordered.slice(1));
    }
    return {...inspectChain(project, actionIds, moduleChains), moduleChains};
  }

  function validateProject(project) {
    inspectGraph(project);
  }

  // User-visible names used as comments must stay on a single line.
  function commentText(name) {
    return name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ");
  }

  function encodeTracks(tracks, indent) {
    const prefix = " ".repeat(indent);
    const rows = ["{"];
    for (const [key, frames] of Object.entries(tracks)) {
      rows.push(prefix + "    " + key + ": [");
      for (const frame of frames) {
        const pairs = frame.map(pair => "[" + pair.join(", ") + "]");
        rows.push(prefix + "        [" + pairs.join(", ") + "],");
      }
      rows.push(prefix + "    ],");
    }
    rows.push(prefix + "}");
    return rows.join("\n");
  }

  // Build a Python Unicode string literal; user-authored source is parsed by the
  // robot-side verifier, never inserted as statements into the surrounding script.
  function pythonString(value) {
    return "u" + JSON.stringify(value).replace(/[\u007f-\u{10ffff}]/gu, char => {
      const code = char.codePointAt(0);
      return code <= 65535 ? "\\u" + code.toString(16).padStart(4, "0")
        : "\\U" + code.toString(16).padStart(8, "0");
    });
  }

  function compile(project, {reportProgress = false} = {}) {
    const {ordered, detached, moduleChains} = inspectGraph(project);
    const usedModuleIds = new Set(ordered.filter(n => n.type === "call_module").map(n => n.params.module_id));
    const executable = ordered.concat(Array.from(usedModuleIds, id => moduleChains.get(id)).flat());
    const pythonModules = (project.modules || []).filter(m => m.kind === "python" && usedModuleIds.has(m.id));
    const pythonMethods = new Set(pythonModules.flatMap(m => m.uses));
    const needsMoveTo = pythonMethods.has("move_joint") || pythonMethods.has("pose") ||
      executable.some(n => n.type === "move_joint" || n.type === "pose");
    const usesMotion = needsMoveTo || pythonMethods.has("play_action") || executable.some(n => n.type === "call_action");
    const lines = ["#!/usr/bin/env python", "# -*- coding: utf-8 -*-", "# RobanStudio · 经典 Roban / ROS 1 BodyHub"];
    if (project.name) lines.push("# 工程：" + commentText(project.name));
    lines.push("", "import rospy");
    if (reportProgress) {
      lines.push("import signal", "import sys", "", "", "def report_node(index):",
        "    sys.stdout.write('@@ROBAN {\"event\":\"node\",\"index\":%d}\\n' % index)",
        "    sys.stdout.flush()");
    }
    if (usesMotion) {
      if (reportProgress) lines.push("from contextlib import contextmanager");
      lines.push("import math", "from motion.bezierPlan import BezierPlan, toKeyFrames",
        "from motion.motionControl import (GetJointAngle, ResetBodyhub, SendJointCommand,",
        "                                  SetBodyhubTo_setStatus, WaitTrajectoryExecute)",
        "", "", "JOINT_LIMITS = [");
      for (let i = 0; i < ranges.length; i += 6) {
        lines.push("    " + ranges.slice(i, i + 6).map(pair => "(" + pair.join(", ") + ")").join(", ") + ",");
      }
      lines.push("]", "", "", "def joint_samples(servo, frames):",
        "    low, high = JOINT_LIMITS[servo - 1]",
        "    plan = BezierPlan(10.0, toKeyFrames(frames), minData=low, maxData=high)",
        "    while plan.planing():",
        "        # 下一段从本段限速后的末点继续规划。",
        "        for point in plan.getTrajectory(plan.getTrajLen() - 1):",
        "            yield point.y",
        "    for point in plan.getTrajectory(plan.getTrajLen()):",
        "        yield point.y",
        "", "", "def play_tracks(tracks):",
        "    if rospy.is_shutdown():",
        "        raise rospy.ROSInterruptException('ROS shutdown')",
        "    prepared = dict(tracks)",
        "    late = [servo for servo in tracks if tracks[servo][0][0][0] > 0]",
        "    if late:",
        "        angles = GetJointAngle(list(range(1, 23)))",
        "        if angles is None or len(angles) != 22:",
        "            raise RuntimeError('Expected the 22-joint BodyHub state')",
        "        for servo in late:",
        "            angle = float(angles[servo - 1])",
        "            if math.isnan(angle) or math.isinf(angle):",
        "                raise ValueError('Invalid BodyHub angle for joint %d' % servo)",
        "            origin = [[0, angle], [0, 0], [0, 0]]",
        "            prepared[servo] = [origin] + tracks[servo]",
        "    ids = sorted(prepared)",
        "    samples = [joint_samples(servo, prepared[servo]) for servo in ids]",
        "    positions = [None] * len(ids)",
        "    # 每个刻度同步下发一次；短轨迹停在最后一个实际规划角。",
        "    while True:",
        "        if rospy.is_shutdown():",
        "            raise rospy.ROSInterruptException('ROS shutdown')",
        "        tick = [next(stream, None) for stream in samples]",
        "        if all(angle is None for angle in tick):",
        "            break",
        "        for index, angle in enumerate(tick):",
        "            if angle is not None:",
        "                positions[index] = angle",
        "        SendJointCommand(2, ids, list(positions))",
        "        WaitTrajectoryExecute()",
        "    WaitTrajectoryExecute(True)");
      if (reportProgress) {
        lines.push("", "", "@contextmanager", "def motion_control():",
          "    stopped = [False]",
          "    def defer_stop(signum, frame):",
          "        stopped[0] = True",
          "    # Finish the ownership transition even if Stop arrives during a ROS service call.",
          "    signal.signal(signal.SIGINT, defer_stop)",
          "    if SetBodyhubTo_setStatus(2) is not True:",
          "        raise RuntimeError('BodyHub is not ready for control ID 2')",
          "    try:",
          "        signal.signal(signal.SIGINT, signal.default_int_handler)",
          "        if stopped[0]:",
          "            raise KeyboardInterrupt",
          "        yield",
          "    except KeyboardInterrupt:",
          "        stopped[0] = True",
          "    finally:",
          "        signal.signal(signal.SIGINT, defer_stop)",
          "        if ResetBodyhub() is not True:",
          "            raise RuntimeError('Could not confirm BodyHub reset')",
          "    if stopped[0]:",
          "        sys.exit(130)");
      }
    }
    if (needsMoveTo) {
      lines.push("", "", "def move_to(targets, duration_ms):",
        "    tracks = {servo: [[[duration_ms, angle], [0, 0], [0, 0]]]",
        "              for servo, angle in targets.items()}",
        "    play_tracks(tracks)");
    }
    const used = new Set(executable.filter(n => n.type === "call_action").map(n => n.params.action_id));
    for (const module of pythonModules) {
      for (const id of module.actionIds) used.add(id);
    }
    const functions = new Map();
    for (const action of project.actions || []) {
      if (!used.has(action.id)) continue;
      const symbol = "action_" + (functions.size + 1);
      functions.set(action.id, {symbol, name: commentText(action.name)});
      lines.push("", "", "def " + symbol + "():", "    # " + commentText(action.name),
        "    play_tracks(" + encodeTracks(action.tracks, 4) + ")");
    }

    if (pythonModules.length) {
      lines.push("", "", window.RobanPython.guard, "", window.RobanPythonRobot.runtime(pythonMethods));
    }
    const moduleFunctions = new Map();
    function writeBlock(node, indent) {
      const p = node.params;
      if (node.type === "call_module") {
        const fn = moduleFunctions.get(p.module_id);
        lines.push(indent + fn.symbol + "()  # " + fn.name);
        return;
      }
      if (node.type === "call_action") {
        const action = functions.get(p.action_id);
        lines.push(indent + action.symbol + "()  # " + action.name);
      } else if (node.type === "wait") {
        lines.push(indent + "rospy.sleep(" + p.duration_ms + " / 1000.0)");
      } else {
        const targets = node.type === "pose" ? p.targets : [p];
        const pairs = targets.map(target => target.joint_id + ": " + target.target_deg);
        lines.push(indent + "move_to({" + pairs.join(", ") + "}, " + p.duration_ms + ")");
      }
    }

    for (const module of project.modules || []) {
      if (!usedModuleIds.has(module.id)) continue;
      const symbol = "module_" + (moduleFunctions.size + 1);
      const name = commentText(module.name);
      moduleFunctions.set(module.id, {symbol, name});
      if (module.kind === "python") {
        const source = symbol + "_source", actions = symbol + "_actions", methods = symbol + "_uses";
        lines.push("", "", source + " = " + pythonString(module.source),
          actions + " = [" + module.actionIds.map(pythonString).join(", ") + "]",
          methods + " = [" + module.uses.map(pythonString).join(", ") + "]",
          "if tuple(map(sorted, inspect_robot_source(" + source + "))) != (sorted(" + actions + "), sorted(" + methods + ")):",
          "    raise ValueError('Python module dependencies do not match its source')",
          "", "", "def " + symbol + "():", "    # " + name);
        const entries = module.actionIds.map(id => pythonString(id) + ": " + functions.get(id).symbol);
        lines.push("    robot = ModuleRobot({" + entries.join(", ") + "})");
        const call = "run_robot_module(" + source + ", robot, " + actions + ", " + methods + ")";
        if (module.uses.includes("wait_for_ball") || module.uses.includes("ball_visible")) {
          lines.push("    try:", "        " + call, "    finally:", "        robot.close()");
        } else lines.push("    " + call);
      } else {
        lines.push("", "", "def " + symbol + "():", "    # " + name);
        for (const node of moduleChains.get(module.id)) writeBlock(node, "    ");
      }
    }

    lines.push("", "", "def main():", reportProgress
      ? "    rospy.init_node('roban_studio', anonymous=True, disable_signals=True)"
      : "    rospy.init_node('roban_studio', anonymous=True)");
    if (usesMotion) {
      if (reportProgress) lines.push("    with motion_control():");
      else lines.push("    if SetBodyhubTo_setStatus(2) is not True:",
        "        raise RuntimeError('BodyHub is not ready for control ID 2')",
        "    try:");
    }
    const indent = usesMotion ? "        " : "    ";
    let step = 0;
    for (const node of ordered) {
      if (node.type === "start") continue;
      if (reportProgress) lines.push(indent + "report_node(" + step++ + ")");
      writeBlock(node, indent);
    }
    if (usesMotion && !reportProgress) lines.push("    finally:", "        ResetBodyhub()");
    lines.push("", "", "if __name__ == '__main__':");
    if (reportProgress) lines.push("    signal.signal(signal.SIGINT, signal.default_int_handler)",
      "    try:", "        main()", "    except KeyboardInterrupt:", usesMotion
        ? "        raise RuntimeError('Interrupted before BodyHub state could be confirmed')"
        : "        sys.exit(130)");
    else lines.push("    main()");
    lines.push("");
    return {code: lines.join("\n"), ordered, detached};
  }

  window.RobanCore = Object.freeze({validateProject, validateModule, validateTrackStructure, timeIncreases, compile, limits, jointName});
})();
