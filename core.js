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
    [13, "左肩俯仰"], [14, "左肩侧摆"], [15, "左肘"],
    [16, "右肩俯仰"], [17, "右肩侧摆"], [18, "右肘"],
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

  function checkTracks(tracks, label) {
    requireValue(record(tracks) && Object.keys(tracks).length > 0,
      label + "至少需要一条舵机轨迹");
    for (const [key, frames] of Object.entries(tracks)) {
      const id = Number(key);
      requireValue(Number.isInteger(id) && id >= 1 && id <= 22 && String(id) === key,
        label + "的轨迹键必须是舵机编号 1 至 22");
      requireValue(Array.isArray(frames) && frames.length > 0,
        label + "的 " + key + " 号轨迹至少需要一个关键点");
      let previous;
      let previousRight = 0;
      for (const frame of frames) {
        requireValue(Array.isArray(frame) && frame.length === 3 && frame.every(
          pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
        ), label + "的关键点必须包含目标、左控制点和右控制点三对数值");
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

  function checkParams(node, actionIds) {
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
      default:
        throw new Error(label + "类型无法识别");
    }
  }

  function inspectGraph(nodes, edges, actionIds) {
    const nodesById = new Map();
    let start;
    for (const node of nodes) {
      requireValue(record(node) && nonemptyString(node.id), "每块积木都需要文本 ID");
      requireValue(!nodesById.has(node.id), "积木 ID 重复：" + node.id);
      requireValue(Number.isFinite(node.x) && Number.isFinite(node.y), "积木「" + node.id + "」缺少有效坐标");
      requireValue(node.name === undefined || typeof node.name === "string", "积木「" + node.id + "」的名称必须是文本");
      checkParams(node, actionIds);
      nodesById.set(node.id, node);
      if (node.type === "start") {
        requireValue(!start, "一个画布只允许一个开始块");
        start = node;
      }
    }
    requireValue(start, "画布缺少开始块");
    const next = new Map();
    const incoming = new Set();
    for (const edge of edges) {
      requireValue(record(edge) && nodesById.has(edge.from) && nodesById.has(edge.to), "连线指向了不存在的积木");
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
        if (collect) collect.push(nodesById.get(id));
        id = next.get(id);
      }
    }
    const ordered = [];
    follow(start.id, ordered);
    const detached = nodes.filter(node => !visited.has(node.id));
    for (const node of detached) {
      if (!incoming.has(node.id)) follow(node.id);
    }
    if (visited.size !== nodesById.size) {
      const cyclic = nodes.find(node => !visited.has(node.id));
      throw new Error("积木「" + cyclic.id + "」位于循环连线中");
    }
    return {ordered, detached};
  }

  function validateProject(project) {
    requireValue(record(project) && project.version === 2, "需要版本为 2 的 RobanStudio 工程");
    requireValue(project.name === undefined || typeof project.name === "string", "工程名称必须是文本");
    requireValue(Array.isArray(project.canvases) && project.canvases.length > 0, "工程至少需要一个画布");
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
    const canvasIds = new Set();
    for (const canvas of project.canvases) {
      requireValue(record(canvas) && nonemptyString(canvas.id), "每个画布都需要文本 ID");
      requireValue(!canvasIds.has(canvas.id), "画布 ID 重复：" + canvas.id);
      requireValue(typeof canvas.name === "string", "画布名称必须是文本");
      requireValue(Array.isArray(canvas.nodes) && Array.isArray(canvas.edges), "画布需要节点和连线列表");
      canvasIds.add(canvas.id);
      inspectGraph(canvas.nodes, canvas.edges, actionIds);
    }
  }

  function validateAction(action) {
    requireValue(record(action) && nonemptyString(action.name), "动作名称不能为空");
    checkTracks(action.tracks, "动作「" + action.name + "」");
  }

  // All user names go in one-line comments. Identifiers are generated locally,
  // and all operands in executable Python are validated numbers.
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

  function emitSteps(ordered, indent, functions) {
    const lines = [];
    for (const node of ordered) {
      const p = node.params;
      if (node.type === "start") continue;
      const tag = (node.name || "").trim() ? commentText(node.name.trim()) : "";
      if (node.type === "call_action") {
        const action = functions.get(p.action_id);
        lines.push(indent + action.symbol + "()  # " + (tag ? action.name + " · " + tag : action.name));
      } else if (node.type === "wait") {
        lines.push(indent + "rospy.sleep(" + p.duration_ms + " / 1000.0)" + (tag ? "  # " + tag : ""));
      } else {
        const targets = node.type === "pose" ? p.targets : [p];
        const pairs = targets.map(target => target.joint_id + ": " + target.target_deg);
        lines.push(indent + "move_to({" + pairs.join(", ") + "}, " + p.duration_ms + ")" + (tag ? "  # " + tag : ""));
      }
    }
    return lines;
  }

  function compile(project) {
    const canvases = project.canvases;
    const actions = project.actions || [];
    const actionIds = new Set(actions.map(a => a.id));
    const compiled = canvases.map(canvas => {
      const {ordered, detached} = inspectGraph(canvas.nodes, canvas.edges, actionIds);
      return {canvas, ordered, detached};
    });
    const usesMotion = compiled.some(({ordered}) => ordered.some(n => ["move_joint", "pose", "call_action"].includes(n.type)));
    const usesMove = compiled.some(({ordered}) => ordered.some(n => n.type === "move_joint" || n.type === "pose"));
    const lines = ["#!/usr/bin/env python", "# -*- coding: utf-8 -*-", "# RobanStudio · 经典 Roban / ROS 1 BodyHub"];
    if (project.name) lines.push("# 工程：" + commentText(project.name));
    lines.push("", "import rospy");
    if (usesMotion) {
      lines.push("import math", "from lejufunc.bezier import send_custom_bezier",
        "from motion.motionControl import GetJointAngle, ResetBodyhub, SetBodyhubTo_setStatus",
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
        "    # 等待由 SDK 完成，返回时该段已结束。",
        "    send_custom_bezier(prepared, need_first_frame=False)");
    }
    if (usesMove) {
      lines.push("", "", "def move_to(targets, duration_ms):",
        "    tracks = {servo: [[[duration_ms, angle], [0, 0], [0, 0]]]",
        "              for servo, angle in targets.items()}",
        "    play_tracks(tracks)");
    }
    const used = new Set();
    for (const {ordered} of compiled) {
      for (const n of ordered) if (n.type === "call_action") used.add(n.params.action_id);
    }
    const functions = new Map();
    for (const action of actions) {
      if (!used.has(action.id)) continue;
      const symbol = "action_" + (functions.size + 1);
      functions.set(action.id, {symbol, name: commentText(action.name)});
      lines.push("", "", "def " + symbol + "():", "    # " + commentText(action.name),
        "    play_tracks(" + encodeTracks(action.tracks, 4) + ")");
    }
    const canvasSymbols = [];
    compiled.forEach(({canvas, ordered}, i) => {
      const symbol = "canvas_" + (i + 1);
      canvasSymbols.push(symbol);
      lines.push("", "", "def " + symbol + "():", "    # " + commentText(canvas.name));
      lines.push(...emitSteps(ordered, "    ", functions));
    });
    lines.push("", "", "def main():", "    rospy.init_node('roban_studio', anonymous=True)");
    if (usesMotion) {
      lines.push("    if SetBodyhubTo_setStatus(2) is not True:",
        "        raise RuntimeError('BodyHub is not ready for control ID 2')",
        "    try:");
    }
    const indent = usesMotion ? "        " : "    ";
    compiled.forEach(({canvas}, i) => {
      lines.push(indent + canvasSymbols[i] + "()  # " + commentText(canvas.name));
    });
    if (usesMotion) lines.push("    finally:", "        ResetBodyhub()");
    lines.push("", "", "if __name__ == '__main__':", "    main()", "");
    return {code: lines.join("\n"), canvases: compiled.map(c => ({id: c.canvas.id, ordered: c.ordered, detached: c.detached}))};
  }

  window.RobanCore = Object.freeze({validateProject, compile, validateAction, limits, jointName});
})();
