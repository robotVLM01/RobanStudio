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
        const id = newId();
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
    const byId = new Map(tracks.map(g => [g.courseId, g]));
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
        {label: "课程动作", entries: [...poses.slice(0, 2), ...direct.filter(g => !music.includes(g) && g !== lectureBow)]},
        {label: "配乐与宣讲", entries: [lecture, ...music.filter(g => g !== lectureSpeech), lectureBow, lectureSpeech, ...examples.music]},
        {label: "搬箱动作文件", entries: boxes},
        {label: "演示姿态", entries: [...poses.slice(2), ...examples.poses]},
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
    function matchImport(template, modules, actions) {
        const layout = steps => JSON.stringify(steps.map(({type, params}) => [type, params]));
        const expected = layout(template.steps);
        const file = template.source?.split("/").pop();
        const builtin = sections.flatMap(s => s.entries).find(g => g.courseId === template.courseId ||
            (g.name === template.name && g.source.split("/").pop() === file && layout(g.steps) === expected));
        if (builtin) return builtin;
        const saved = modules.find(m => m.kind !== "python" && m.courseId && m.name === template.name &&
            m.source === template.source && layout(window.RobanCore.validateModule(m, actions).ordered.slice(1)) === expected);
        return saved ? {...template, courseId: saved.courseId} : template;
    }
    window.RobanCourseGroups = {sections, fromAction, include, matchImport};
})();
