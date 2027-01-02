// Run against the local workbench. Checks the editable variable-distance walk block.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const walkNode = async () => (await project()).nodes.find(node => node.type === "walk_distance");
    const errors = [], downloads = [];
    async function edit(id, value) {
        await byId(id).fill(String(value));
        await byId(id).press("Enter");
    }
    async function rejected(id, value, expected, message) {
        const before = await project(), count = downloads.length;
        await byId(id).fill(String(value));
        await byId("export-python").click();
        assert(same(await project(), before) && downloads.length === count &&
            await byId(id).inputValue() === String(value), message);
        await byId(id).press("Escape");
        assert(await byId(id).inputValue() === String(expected), "Esc 未恢复合法参数：" + id);
    }
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("download", item => downloads.push(item.suggestedFilename()));
        app.on("dialog", async dialog => { errors.push("unexpected dialog: " + dialog.message()); await dialog.dismiss(); });
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await button("新建工程").click();
        await byId("tab-blocks").click();
        assert(await button("插入可变距离行走").count() === 1, "积木库缺少可变距离行走积木");
        await button("插入可变距离行走").click();
        const node = await walkNode();
        assert(node && same(node.params, {distance_cm: 22, step_cm: 5.5}), "可变距离行走默认值不正确");
        assert(await byId("field-distance").getAttribute("min") === "0" &&
            await byId("field-step").getAttribute("min") === "0.1" &&
            await byId("field-step").getAttribute("max") === "7", "距离或步幅范围不正确");

        // A distance that does not divide by the step is rejected before saving/exporting.
        await edit("field-distance", 30);
        assert(same((await walkNode())?.params, {distance_cm: 22, step_cm: 5.5}), "不能整除的距离污染了工程");
        assert(await byId("field-distance").inputValue() === "30", "非法输入应保留在输入框中以便修改");
        // Changing the step to make 30 / 5 = 6 commits the waiting distance too.
        await edit("field-step", 5);
        assert(same((await walkNode())?.params, {distance_cm: 30, step_cm: 5}), "修正步幅后未同时提交距离和步幅");
        assert(await byId("field-distance").inputValue() === "30" &&
            await byId("field-step").inputValue() === "5", "两字段未同步保存值");
        await rejected("field-distance", 31, 30, "不能整除的距离未阻止导出或污染工程");
        await rejected("field-step", 5.5, 5, "不能整除的步幅未阻止导出或污染工程");
        await rejected("field-step", 8, 5, "超出上限的步幅未阻止导出或污染工程");
        await rejected("field-distance", -1, 30, "负距离未阻止导出或污染工程");

        const [python] = await Promise.all([app.waitForEvent("download"), byId("export-python").click()]);
        const stream = await python.createReadStream(), chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const source = Buffer.concat(chunks).toString("utf8");
        assert(source.includes("walk_forward(30, 5)") && source.includes("BodyhubClient") &&
            source.includes("SetBodyhubTo_setStatus(2)") && source.includes("save_joint_pose()") &&
            source.includes("restore_joint_pose(saved)"), "导出 Python 缺少可变距离行走执行或恢复代码");

        await byId("tab-groups").click();
        const taskSection = app.locator(".shelf-group").filter({has: app.getByRole("heading", {name: "取放任务", exact: true})});
        assert(await taskSection.getByRole("button", {name: "插入可变距离行走", exact: true}).count() === 1,
            "取放任务中缺少可变距离行走入口");

        await app.evaluate(() => {
            let serial = 0;
            delete window.walkDistanceEditorSaved;
            window.RobanModules.open({id: "walk_distance_editor_probe", scope: null, actionOptions: [], modules: [],
                original: {id: "walk_distance_editor_probe", name: "可变距离行走编辑器回归"},
                steps: [{type: "walk_distance", params: {distance_cm: 22, step_cm: 5.5}}],
                uid: prefix => prefix + "_test_" + (++serial),
                onSave: definition => {
                    const candidate = {version: 1, name: "行走编辑器测试", actions: [], modules: [definition],
                        nodes: [{type: "start", params: {}, id: "0", x: 0, y: 0},
                            {type: "call_module", params: {module_id: definition.id}, id: "1", x: 196, y: 0}],
                        edges: [{from: "0", to: "1"}]};
                    window.RobanCore.validateProject(candidate);
                    window.walkDistanceEditorSaved = definition;
                }
            });
        });
        const editor = app.getByRole("dialog", {name: "编辑积木组合", exact: true});
        await editor.locator(".module-step").nth(0).locator(":scope > summary").click();
        assert(await editor.getByLabel("第 1 步类型", {exact: true}).inputValue() === "walk_distance",
            "模块编辑器不支持可变距离行走积木");
        await editor.getByLabel("行走距离（cm）", {exact: true}).fill("30");
        await editor.getByLabel("步幅（cm，0.1～7）", {exact: true}).fill("5.5");
        await editor.getByRole("button", {name: "保存修改", exact: true}).click();
        assert(await app.evaluate(() => window.walkDistanceEditorSaved === undefined) &&
            /整除/.test(await editor.locator(".module-alert").textContent()), "模块编辑器未拒绝不能整除的距离");
        await editor.getByLabel("步幅（cm，0.1～7）", {exact: true}).fill("5");
        await editor.getByRole("button", {name: "保存修改", exact: true}).click();
        assert(await app.evaluate(() => {
            const saved = window.walkDistanceEditorSaved?.nodes.filter(node => node.type !== "start")[0];
            return saved?.type === "walk_distance" && saved.params.distance_cm === 30 &&
                saved.params.step_cm === 5;
        }), "模块编辑器保存未保留行走距离与步幅");
        assert(!errors.length, errors.join("\n"));
        return "可变距离行走积木、整除校验、字段联动、Python 导出与模块编辑器通过";
    } finally {
        await context.close();
    }
}
