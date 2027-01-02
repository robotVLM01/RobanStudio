// A path alternates branch names and step indices. Only the outer block has
// graph coordinates, ports and a robot progress ID.
(() => {
    "use strict";
    const {branchKeys, branchSteps} = window.RobanCore;

    function samePath(a, b) {
        return a.length === b.length && a.every((part, i) => part === b[i]);
    }

    function branch(owner, key, edit = false) {
        if (!owner || !branchKeys(owner.type).includes(key)) throw new Error("请选择循环、条件、身体前倾或屈膝中的区域");
        const p = owner.params;
        const steps = branchSteps(owner, key);
        if (edit && !p[key]) {
            p[key] = steps;
            if (key === "body") delete p.module_id;
            else delete p.else_module_id;
            if (owner.type === "repeat") delete p.args;
        }
        return steps;
    }

    function step(project, {id, path = []}, edit = false) {
        let item = project.nodes.find(n => n.id === id);
        for (let i = 0; i < path.length; i += 2) {
            item = branch(item, path[i], edit)[path[i + 1]];
        }
        if (!item) throw new Error("积木位置已改变，请重新选择");
        return item;
    }

    function parent({id, path}) {
        return {id, path: path.slice(0, -2), key: path.at(-2), index: path.at(-1)};
    }

    function enclosingCount(project, {id, path}) {
        let owner = step(project, {id});
        let count = owner.type === "repeat" ? owner.params.count : null;
        for (let i = 0; i < path.length; i += 2) {
            owner = branch(owner, path[i])[path[i + 1]];
            if (owner.type === "repeat") count = owner.params.count;
        }
        return count;
    }

    function sourceOf(p) {
        if (p.operand === "iteration") return "iteration";
        if (p.condition_id) return "python";
        return p.operator ? "number" : "bool";
    }

    // Each comparison divides a loop into at most three contiguous ranges.
    // Describe those ranges without expanding a 10,000-turn loop into rows.
    function turnLabels({operator, threshold: n}, count) {
        const before = [1, n - 1], same = [n, n], after = [n + 1, count];
        const ranges = {
            "==": [[same], [before, after]], "!=": [[before, after], [same]],
            "<": [[before], [[n, count]]], ">=": [[[n, count]], [before]],
            ">": [[after], [[1, n]]], "<=": [[[1, n]], [after]]
        };
        function describe(parts) {
            const labels = [];
            for (const [first, end] of parts) {
                const last = Math.min(count, end);
                if (first <= last) labels.push(first === last ? first : first + "–" + last);
            }
            return labels.length ? "第 " + labels.join("、") + " 轮" : "不会执行";
        }
        const [yes, no] = ranges[operator];
        return {body: describe(yes), otherwise: describe(no)};
    }

    function setSource(p, mode, conditionId) {
        const previous = sourceOf(p);
        const topic = p.topic, timeout = p.timeout_ms;
        for (const key of ["expected", "operator", "threshold", "operand", "args", "topic", "timeout_ms", "condition_id"])
            delete p[key];
        if (mode === "iteration") {
            delete p.samples;
            delete p.consecutive;
            Object.assign(p, {operand: "iteration", operator: "==", threshold: 1});
        } else if (mode === "python") {
            p.condition_id = conditionId;
        } else {
            const defaults = {bool: "/sensor_ready", number: "/distance"};
            p.topic = topic && topic !== defaults[previous] ? topic : defaults[mode];
            p.timeout_ms = timeout ?? 1000;
            if (mode === "number") Object.assign(p, {operator: "<", threshold: 0.5});
        }
    }

    function defaults(type, loopCount) {
        if (type === "repeat") return {count: 2, body: []};
        if (type === "body_lean") return {offset_deg: 1, body: []};
        if (type === "knee_bend") return {body: []};
        const params = {body: [], otherwise: []};
        setSource(params, loopCount ? "iteration" : "bool");
        return params;
    }

    function insert(project, {id, path, key, index}, item) {
        const steps = branch(step(project, {id, path}, true), key, true);
        const at = index ?? steps.length;
        steps.splice(at, 0, item);
        return {id, path: [...path, key, at]};
    }

    function remove(project, location) {
        const {id, path} = location;
        const item = step(project, location);
        if (item.type === "start") throw new Error("开始积木必须留在主程序");
        if (path.length) {
            const owner = parent(location);
            branch(step(project, owner, true), owner.key, true).splice(owner.index, 1);
        } else {
            const incoming = project.edges.find(e => e.to === id);
            const outgoing = project.edges.find(e => e.from === id);
            if (incoming && outgoing) closeRowGap(project, incoming.from, item, outgoing.to);
            project.nodes = project.nodes.filter(n => n.id !== id);
            project.edges = project.edges.filter(e => e.from !== id && e.to !== id);
            if (incoming && outgoing) project.edges.push({from: incoming.from, to: outgoing.to});
        }
        return {type: item.type, params: item.params};
    }

    // Only compact the automatically spaced part of a row. Free placements
    // and other rows keep their exact coordinates.
    function closeRowGap(project, previousId, item, nextId) {
        const nodes = new Map(project.nodes.map(n => [n.id, n]));
        const next = new Map(project.edges.map(e => [e.from, e.to]));
        const previous = nodes.get(previousId);
        const spacing = 196;
        if (previous.y !== item.y || previous.x + spacing !== item.x) return;
        let expected = item.x + spacing;
        for (let id = nextId; id; id = next.get(id)) {
            const node = nodes.get(id);
            if (node.y !== item.y || node.x !== expected) break;
            node.x -= spacing;
            expected += spacing;
        }
    }

    function move(project, from, to) {
        const dest = {...to, path: to.path.slice()};
        if (from.id === dest.id) {
            if (from.path.every((part, i) => dest.path[i] === part)) throw new Error("积木不能放进自己内部");
            // Removing an earlier sibling shifts both the drop index and any
            // destination nested under a later sibling.
            const prefix = from.path.slice(0, -1), at = from.path.at(-1);
            if (prefix.every((part, i) => dest.path[i] === part)) {
                if (dest.path[prefix.length] > at) dest.path[prefix.length]--;
            } else if (from.path.length === dest.path.length + 2 && from.path.at(-2) === dest.key &&
                dest.path.every((part, i) => from.path[i] === part) && dest.index > at) dest.index--;
        }
        return insert(project, dest, remove(project, from));
    }

    window.RobanFlow = {samePath, step, parent, insert, remove, move, enclosingCount, turnLabels,
        sourceOf, setSource, defaults};
})();
