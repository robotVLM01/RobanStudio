// The Agent can reference existing course groups and preview one draft without a provider.
(() => {
    "use strict";

    const redBall = `import cv2
import rospy
from cv_bridge import CvBridge
from sensor_msgs.msg import Image


def red_ball(robot, min_area=180, topic='/camera/color/image_raw', side='any', split_ratio=0.5):
    if side not in ('any', 'left', 'right') or not 0 < split_ratio < 1:
        return False
    image = rospy.wait_for_message(topic, Image, timeout=3)
    frame = CvBridge().imgmsg_to_cv2(image, 'bgr8')
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    low = cv2.inRange(hsv, (0, 95, 60), (10, 255, 255))
    high = cv2.inRange(hsv, (170, 95, 60), (179, 255, 255))
    mask = cv2.bitwise_or(low, high)
    contours = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[-2]
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < min_area:
            continue
        length = cv2.arcLength(contour, True)
        (cx, cy), radius = cv2.minEnclosingCircle(contour)
        if length > 0 and radius > 0:
            roundness = 12.56637 * area / (length * length)
            fill = area / (3.14159 * radius * radius)
            if roundness >= 0.82 and fill >= 0.8:
                if side == 'any' or (side == 'left' and cx < frame.shape[1] * split_ratio) or (side == 'right' and cx >= frame.shape[1] * split_ratio):
                    return True
    return False`;

    // Both new predicates require one significant contour in the selected side.
    // A 2-D silhouette is evidence for this controlled task, not proof of a 3-D cube.
    function shapeSource(kind) {
        const entry = kind === "square" ? "red_square" : "red_ball";
        return `import cv2
import rospy
from cv_bridge import CvBridge
from sensor_msgs.msg import Image


def _red_shape(frame, min_area, min_saturation, min_value, side, split_ratio):
    if min_area <= 0 or not 1 <= min_saturation <= 255 or not 1 <= min_value <= 255:
        return 'unknown'
    if side not in ('any', 'left', 'right') or not 0 < split_ratio < 1:
        return 'unknown'
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    low = cv2.inRange(hsv, (0, min_saturation, min_value), (10, 255, 255))
    high = cv2.inRange(hsv, (170, min_saturation, min_value), (179, 255, 255))
    mask = cv2.medianBlur(cv2.bitwise_or(low, high), 3)
    contours = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[-2]
    candidates = []
    for candidate in contours:
        if cv2.contourArea(candidate) < min_area:
            continue
        (cx, cy), radius = cv2.minEnclosingCircle(candidate)
        if side == 'any' or (side == 'left' and cx < frame.shape[1] * split_ratio) or (side == 'right' and cx >= frame.shape[1] * split_ratio):
            candidates.append(candidate)
    if len(candidates) != 1:
        return 'unknown'
    contour = candidates[0]
    area = cv2.contourArea(contour)
    perimeter = cv2.arcLength(contour, True)
    x, y, width, height = cv2.boundingRect(contour)
    if x <= 1 or y <= 1 or x + width >= frame.shape[1] - 1 or y + height >= frame.shape[0] - 1:
        return 'unknown'
    if perimeter <= 0 or cv2.countNonZero(mask[y:y + height, x:x + width]) < area * 0.85:
        return 'unknown'
    hull_area = cv2.contourArea(cv2.convexHull(contour))
    if hull_area <= 0 or area / hull_area < 0.95:
        return 'unknown'
    polygon = cv2.approxPolyDP(contour, 0.025 * perimeter, True)
    _, sides, _ = cv2.minAreaRect(contour)
    short_side = min(sides)
    long_side = max(sides)
    if short_side <= 0 or long_side <= 0:
        return 'unknown'
    aspect = short_side / long_side
    rectangle_fill = area / (short_side * long_side)
    _, radius = cv2.minEnclosingCircle(contour)
    circle_fill = area / (3.141592654 * radius * radius) if radius > 0 else 0
    corner_polygon = polygon
    # Small edge irregularities can add a vertex depending on traversal order.
    # Only try a convex-hull cube candidate for non-round, already convex shapes.
    if len(polygon) > 6 and circle_fill <= 0.78:
        hull = cv2.convexHull(contour)
        hull_polygon = cv2.approxPolyDP(hull, 0.025 * cv2.arcLength(hull, True), True)
        if len(hull_polygon) in (5, 6):
            corner_polygon = hull_polygon
    vertices = len(corner_polygon)
    right_angles = 0
    if 4 <= vertices <= 6:
        for index in range(vertices):
            point = corner_polygon[index][0]
            previous = corner_polygon[(index + vertices - 1) % vertices][0]
            following = corner_polygon[(index + 1) % vertices][0]
            ax = float(previous[0]) - float(point[0])
            ay = float(previous[1]) - float(point[1])
            bx = float(following[0]) - float(point[0])
            by = float(following[1]) - float(point[1])
            dot = ax * bx + ay * by
            lengths = (ax * ax + ay * ay) * (bx * bx + by * by)
            if lengths > 0 and dot * dot <= 0.12 * lengths:
                right_angles += 1
    if vertices == 4 and aspect >= 0.8 and rectangle_fill >= 0.9 and right_angles == 4:
        return 'square'
    # A front-facing cube can project to five or six corners. Keep a compact,
    # straight-sided silhouette with pronounced corners, rather than any hexagon.
    if vertices in (5, 6) and aspect >= 0.8 and rectangle_fill >= 0.8 and circle_fill <= 0.78 and right_angles >= 2 and cv2.contourArea(corner_polygon) >= area * 0.93:
        opposite_edges = True
        if vertices == 6:
            for index in range(3):
                first = corner_polygon[index][0]
                second = corner_polygon[index + 1][0]
                third = corner_polygon[index + 3][0]
                fourth = corner_polygon[(index + 4) % 6][0]
                ax = float(second[0]) - float(first[0])
                ay = float(second[1]) - float(first[1])
                bx = float(fourth[0]) - float(third[0])
                by = float(fourth[1]) - float(third[1])
                aa = ax * ax + ay * ay
                bb = bx * bx + by * by
                dot = ax * bx + ay * by
                if aa <= 0 or bb <= 0 or dot * dot < 0.81 * aa * bb or min(aa, bb) < 0.4225 * max(aa, bb):
                    opposite_edges = False
        if opposite_edges:
            return 'square'
    roundness = 12.566370614 * area / (perimeter * perimeter)
    if len(polygon) >= 7 and aspect >= 0.82 and roundness >= 0.82 and circle_fill >= 0.8:
        return 'ball'
    return 'unknown'


def ${entry}(robot, min_area=180, topic='/camera/color/image_raw', min_saturation=95, min_value=60, side='any', split_ratio=0.5):
    image = rospy.wait_for_message(topic, Image, timeout=3)
    frame = CvBridge().imgmsg_to_cv2(image, 'bgr8')
    return _red_shape(frame, min_area, min_saturation, min_value, side, split_ratio) == '${kind}'`;
    }

    function redShapeTest() {
        const inputs = [{name: "min_area", default: 180}, {name: "topic", default: "/camera/color/image_raw"},
            {name: "min_saturation", default: 95}, {name: "min_value", default: 60},
            {name: "side", default: "any"}, {name: "split_ratio", default: 0.5}];
        const specs = [["red_square", "识别红方块", "square", "red_square"],
            ["red_ball_single", "识别红球（单目标）", "ball", "red_ball"]];
        const wait = duration_ms => ({type: "wait", params: {duration_ms}});
        const draft = {
            kind: "program", name: "红球与红方块视觉验收",
            modules: specs.map(([id, name, kind]) => ({id, name, kind: "python", source: shapeSource(kind)})),
            steps: [wait(500), {type: "if_bool", params: {
                condition_id: "red_square", samples: 5, consecutive: 2,
                body: [wait(1000)], otherwise: [{type: "if_bool", params: {
                    condition_id: "red_ball_single", samples: 5, consecutive: 2,
                    body: [wait(2000)], otherwise: [wait(3000)]
                }}]
            }}]
        };
        return window.RobanProgram.prepare(draft, [], [], () => specs.map(([, , , entrypoint]) => ({
            entrypoint, inputs: structuredClone(inputs), actionIds: [], uses: [], returnsValue: true
        })));
    }

    function redShapeSideTest() {
        const plan = redShapeTest();
        const wait = duration_ms => ({type: "wait", params: {duration_ms}});
        let next = [wait(5000)];
        for (const [condition_id, side, duration] of [
            ["red_ball_single", "right", 4000], ["red_ball_single", "left", 3000],
            ["red_square", "right", 2000], ["red_square", "left", 1000]
        ]) {
            next = [{type: "if_bool", params: {condition_id, args: {side}, samples: 5, consecutive: 2,
                body: [wait(duration)], otherwise: next}}];
        }
        return {...plan, name: "红球与红方块左右视觉验收", steps: [wait(500), ...next]};
    }

    // Templates are immutable choices. Only a referenced option becomes a project definition.
    function library(groups) {
        const templates = [];
        for (const entry of groups.sections.filter(section => ["课程动作", "取放任务"].includes(section.label)).flatMap(section => section.entries)) {
            groups.include(templates, entry, () => "course." + entry.courseId);
        }
        function available(saved) {
            const extra = templates.filter(t => !saved.some(m => m.id === t.id || m.courseId === t.courseId));
            const all = saved.concat(extra);
            // Disambiguate names in the model context and its draft without renaming saved modules.
            const kind = m => m.courseId ? "动作组" : m.kind === "python" ? "Python" : "组合";
            return all.map(m => {
                const matches = all.filter(other => other.name === m.name);
                if (matches.length === 1) return m;
                const peers = matches.filter(other => kind(other) === kind(m));
                const suffix = peers.length > 1 ? " " + (peers.indexOf(m) + 1) : "";
                return {...m, name: m.name + " · " + kind(m) + suffix};
            });
        }
        function include(project, steps) {
            const ids = new Set(steps.flatMap(window.RobanCore.moduleReferences));
            for (const module of project.modules) ids.delete(module.id);
            if (!ids.size) return;
            for (const template of templates) {
                if (ids.has(template.id)) project.modules.push(structuredClone(template));
            }
        }
        return {available, include};
    }

    function greeting(presets) {
        const action = id => ({type: "call_action", params: {action_id: presets.get(id)}});
        const draft = {
            kind: "program", name: "红球互动",
            modules: [
                {kind: "python", id: "red_ball", name: "识别红球", source: redBall},
                {kind: "steps", id: "raise_hand", name: "举手", steps: [
                    {type: "prepare_grasp", params: {...window.RobanCore.graspPreparation}}]},
                {kind: "steps", id: "nod", name: "点头", steps: [action("bodyhub_nod")]}
            ],
            steps: [
                {type: "wait", params: {duration_ms: 500}},
                {type: "if_bool", params: {condition_id: "red_ball", samples: 5, consecutive: 2,
                    module_id: "raise_hand", else_module_id: "nod"}},
                action("center_head")
            ]
        };
        // Offline metadata for this fixed source is checked against the Python AST in tests.
        const inputs = [{name: "min_area", default: 180}, {name: "topic", default: "/camera/color/image_raw"},
            {name: "side", default: "any"}, {name: "split_ratio", default: 0.5}];
        return window.RobanProgram.prepare(draft, [...presets.values()].map(id => ({id})), [],
            () => [{entrypoint: "red_ball", inputs, actionIds: [], uses: [], returnsValue: true}]);
    }

    // This example needs no sensor topic. Reuse matching course movements
    // without replacing the user's own edited versions.
    function firstTurn(project, newId) {
        const groups = window.RobanCourseGroups;
        function action(courseId) {
            const template = groups.sections.flatMap(section => section.entries).find(entry => entry.courseId === courseId);
            const {id} = groups.importGroup(project, template, newId);
            return {type: "call_module", params: {module_id: id}};
        }
        const params = window.RobanFlow.defaults("if_bool", 3);
        params.body.push(action("shoulder_prepare"));
        params.otherwise.push(action("track_bodyhub_nod"));
        return {count: 3, body: [{type: "if_bool", params}]};
    }

    window.RobanExamples = {greeting, library, firstTurn, redShapeTest, redShapeSideTest};
})();
