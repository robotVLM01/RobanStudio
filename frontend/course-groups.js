(() => {
    "use strict";

    function trackSteps(tracks) {
        const byTime = new Map();
        for (const [joint, frames] of Object.entries(tracks)) {
            let previous = -1;
            for (const [[time, angle], left, right] of frames) {
                if (time <= previous) throw new Error(joint + " 号关节的关键帧时间必须递增");
                previous = time;
                if (!byTime.has(time)) byTime.set(time, {});
                byTime.get(time)[joint] = [angle, left, right];
            }
        }
        return Array.from(byTime.keys()).sort((a, b) => a - b).map(time => ({
            type: "track_keyframe", params: {time_ms: time, points: byTime.get(time)}
        }));
    }

    function fromAction(action) {
        const steps = (action.sourceMusic || []).map(([file, delay_ms]) => ({
            type: "course_music", params: {file, delay_ms}
        }));
        return {
            courseId: "track_" + action.id,
            name: action.sourceMusic ? action.name.replace("（仅动作）", "") : action.name,
            source: action.source || action.name,
            sourceVariable: action.sourceVariable,
            steps: steps.concat(trackSteps(action.tracks))
        };
    }

    // Only a group's first insertion copies its template into the project. All
    // subsequent calls share that editable definition, including after a reload.
    function include(modules, template, newId) {
        const existing = modules.find(m => m.kind !== "python" && m.courseId === template.courseId);
        if (existing) return existing.id;
        return addGroup(modules, template, newId());
    }

    function addGroup(modules, template, id) {
        const sequence = [{type: "start", params: {}}, ...template.steps];
        const nodes = sequence.map(({type, params}, index) => ({
            id: "step_" + index, type, params: structuredClone(params), x: 40 + 196 * index, y: 80
        }));
        modules.push({
            id, courseId: template.courseId, name: template.name, source: template.source,
            sourceVariable: template.sourceVariable,
            ...(template.originalSource ? {originalSource: template.originalSource} : {}), nodes,
            edges: nodes.slice(1).map((n, i) => ({from: nodes[i].id, to: n.id}))
        });
        return id;
    }

    const {poseSequences, tactSequences} = window.RobanCourseData;
    const poses = poseSequences.map(({id, name, source, sourceVariable, poses}) => ({
        courseId: "pose_" + id, name, source, sourceVariable,
        steps: poses.map(([angles, duration_ms, hold_ms]) => ({
            type: "sdk_pose", params: {angles, duration_ms, hold_ms}
        }))
    }));
    const tracks = window.RobanPresets.presets.filter(a => a.sourceVariable).map(fromAction);
    const boxes = tactSequences.map(({id, name, source, frames}) => ({
        courseId: id, name, source, steps: frames.map(params => ({type: "track_keyframe", params}))
    }));
    // Snapshot read from this robot's /poseInitPath on 2026-12-30. It is an
    // explicit editable movement, never an implicit task/Stop cleanup action.
    const startupPose = {
        courseId: "startup_pose", name: "回到开机姿态",
        source: "/home/lemon/robot_ros_application/catkin_ws/src/bodyhub/config/dxlInitPose.yaml",
        steps: [{type: "pose", params: {
            duration_ms: 5000,
            targets: [0, -1.81067, 19.2848, -34.5006, -15.2158, -1.81067,
                0, 1.81067, -19.2848, 34.5006, 15.2158, 1.81067,
                0, -70, -15, 0, 70, 15, 0, 0, 0, 0].map((target_deg, index) => ({
                    joint_id: index + 1, target_deg
                }))
        }}]
    };
    const byId = new Map(tracks.map(g => [g.courseId, g]));
    const prepareGrasp = {
        courseId: "shoulder_prepare", name: "举手(可自由设定版)",
        nativeType: "prepare_grasp",
        source: "RobanStudio · 已实测的肩部关节映射",
        steps: [{type: "prepare_grasp", params: {...window.RobanCore.graspPreparation}}]
    };
    const originalHandsUp = byId.get("track_bodyhub_hands_up");
    originalHandsUp.name = "举手";
    const turnLeft = {
        courseId: "task_turn_left", name: "左转", nativeType: "turn_left",
        source: "RobanStudio · 取放任务",
        steps: [{type: "turn_left", params: {...window.RobanCore.turnLeftDefaults}}]
    };
    // Native forward walking: distance and step are both editable, and the
    // distance must divide evenly by the step. The legacy fixed 22 cm group was
    // converted to this native block; old saved projects still resolve the
    // registered course function of the same name.
    const walkDistance = {
        courseId: "task_walk_distance", name: "可变距离行走", nativeType: "walk_distance",
        source: "RobanStudio · 取放任务",
        steps: [{type: "walk_distance", params: {...window.RobanCore.walkDistanceDefaults}}]
    };
    // The lean is a scope: hold the hips while the enclosed arm/hand steps run,
    // then wait two seconds and restore the live entry angles of joints 3/9.
    // Existing saved track groups keep their own definitions.
    const bodyLean = {
        courseId: "task_body_lean", name: "身体前倾", nativeType: "body_lean",
        source: "身体前倾.act.json · 前倾后执行手臂与夹爪动作",
        steps: [{type: "body_lean", params: {offset_deg: 1, body: []}}]
    };
    const kneeBend = {
        courseId: "task_knee_bend", name: "屈膝", nativeType: "knee_bend",
        source: "ros_actions_node/scripts/下蹲.py · 屈膝后执行手臂、夹爪与等待",
        steps: [{type: "knee_bend", params: {body: []}}]
    };
    const taskMotions = [prepareGrasp, ...[
        ["head_yaw", "摆头"], ["head_pitch", "低头"], ["gripper", "开闭夹爪"]
    ].map(([type, name]) => ({
        courseId: "task_" + type, name, nativeType: type,
        source: "RobanStudio · 取放任务",
        steps: [{type, params: window.RobanCore.taskMotionDefaults(type)}]
    })), turnLeft, walkDistance, bodyLean, kneeBend];
    const lectureBow = byId.get("track_bodyhub_lecture_bow");
    const lectureSpeech = byId.get("track_bodyhub_lecture_gestures");
    const lecture = {
        courseId: "course_lecture", name: "高职招生宣讲", source: lectureBow.source,
        steps: [...lectureBow.steps, ...lectureSpeech.steps]
    };
    const direct = tracks.filter(g => !g.source.slice("ros_actions_node/scripts/".length).includes("/"));
    const music = direct.filter(g => g.steps[0].type === "course_music");
    const examples = window.RobanCourseExamples;
    const sections = [
        {label: "课程动作", entries: [...poses.slice(0, 2),
            ...direct.filter(g => !music.includes(g) && g !== lectureBow)]},
        {label: "取放任务", entries: taskMotions},
        {label: "配乐与宣讲", entries: [lecture, ...music.filter(g => g !== lectureSpeech), lectureBow, lectureSpeech, ...examples.music]},
        {label: "搬箱动作文件", entries: boxes},
        {label: "演示姿态", entries: [...poses.slice(2), ...examples.poses]},
        {label: "任务收尾", entries: [startupPose]},
        {label: "课程动作片段", entries: [...tracks.filter(g => !direct.includes(g)), ...examples.fragments]}
    ];
    for (const entry of window.RobanSources.groups) {
        let section = sections.find(s => s.label === entry.category);
        if (!section) {
            section = {label: entry.category, entries: []};
            sections.push(section);
        }
        section.entries.push(entry);
    }
    function catalogue(modules) {
        const projectGroups = modules.filter(m => m.courseId && m.kind !== "python");
        const byCourse = new Map();
        for (const module of projectGroups) {
            if (!byCourse.has(module.courseId)) byCourse.set(module.courseId, []);
            byCourse.get(module.courseId).push(module);
        }
        const builtins = new Set(sections.flatMap(section => section.entries.map(entry => entry.courseId)));
        const groups = [{label: "工程动作组", entries: projectGroups.filter(m => !builtins.has(m.courseId))}];
        for (const {label, entries} of sections) {
            groups.push({label, entries: entries.flatMap(template => template.nativeType
                ? [template, ...(byCourse.get(template.courseId) || [])] : byCourse.get(template.courseId) || [template])});
        }
        return groups;
    }

    // Insertion shares an edited definition. Import must preserve the actual file.
    function importGroup(project, template, newId) {
        const {modules, actions} = project;
        const layout = steps => JSON.stringify(steps.map(({type, params}) => [type, params]));
        const expected = layout(template.steps);
        const file = template.source?.split("/").pop();
        const builtin = sections.flatMap(s => s.entries).find(g => g.name === template.name &&
            (g.courseId === template.courseId || g.source?.split("/").pop() === file) && layout(g.steps) === expected);
        const group = builtin || template;
        const saved = modules.find(m => m.kind !== "python" && m.courseId && m.name === group.name &&
            (m.courseId === group.courseId || m.source === group.source) && m.originalSource === group.originalSource &&
            layout(window.RobanCore.validateModule(m, actions, modules).ordered.slice(1)) === expected);
        if (saved) return {id: saved.id, added: false};
        return {id: addGroup(modules, group, newId()), added: true};
    }
    window.RobanCourseGroups = {sections, catalogue, fromAction, include, importGroup, startupPose, prepareGrasp, taskMotions};
})();
