// The Agent can reference existing course groups and preview one draft without a provider.
(() => {
    "use strict";

    const redBall = `import cv2
import rospy
from cv_bridge import CvBridge
from sensor_msgs.msg import Image


def red_ball(robot, min_area=180, topic='/camera/color/image_raw'):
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
        _, radius = cv2.minEnclosingCircle(contour)
        if length > 0 and radius > 0:
            roundness = 12.56637 * area / (length * length)
            fill = area / (3.14159 * radius * radius)
            if roundness >= 0.82 and fill >= 0.8:
                return True
    return False`;

    // Templates are immutable choices. Only a referenced option becomes a project definition.
    function library(groups) {
        const templates = [];
        for (const entry of groups.sections[0].entries) {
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
                {kind: "steps", id: "raise_hand", name: "举手", steps: [action("bodyhub_hands_up")]},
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
        const inputs = [{name: "min_area", default: 180}, {name: "topic", default: "/camera/color/image_raw"}];
        return window.RobanProgram.prepare(draft, [...presets.values()].map(id => ({id})), [],
            () => [{entrypoint: "red_ball", inputs, actionIds: [], uses: [], returnsValue: true}]);
    }

    // This example needs no sensor topic. Reuse matching course movements
    // without replacing the user's own edited versions.
    function firstTurn(project, newId) {
        const groups = window.RobanCourseGroups;
        function action(courseId) {
            const template = groups.sections[0].entries.find(entry => entry.courseId === courseId);
            const {id} = groups.importGroup(project, template, newId);
            return {type: "call_module", params: {module_id: id}};
        }
        const params = window.RobanFlow.defaults("if_bool", 3);
        params.body.push(action("track_bodyhub_hands_up"));
        params.otherwise.push(action("track_bodyhub_nod"));
        return {count: 3, body: [{type: "if_bool", params}]};
    }

    window.RobanExamples = {greeting, library, firstTurn};
})();
