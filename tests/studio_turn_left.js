// Run against the local workbench. Checks the adjustable native left-turn block.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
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
        assert(await button("插入左转").count() === 1, "积木库缺少左转积木");
        await button("插入左转").click();
        const turn = (await project()).nodes.find(node => node.type === "turn_left");
        assert(turn && same(turn.params, {angle_deg: 10}), "左转积木默认角度不正确");
        assert(await byId("field-angle").getAttribute("min") === "0" &&
            await byId("field-angle").getAttribute("max") === "90" &&
            await byId("angle-slider").count() === 1, "左转角度范围或滑块不正确");
        await edit("field-angle", 45);
        assert((await project()).nodes.find(node => node.type === "turn_left").params.angle_deg === 45,
            "修改左转角度未保存");
        await rejected("field-angle", 90.1, 45, "越界左转角度未阻止导出或污染工程");
        await rejected("field-angle", -0.1, 45, "负左转角度未阻止导出或污染工程");
        await byId("angle-slider").evaluate(input => {
            input.value = "30";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            input.dispatchEvent(new Event("change", {bubbles: true}));
        });
        assert(await byId("field-angle").inputValue() === "30" &&
            (await project()).nodes.find(node => node.type === "turn_left").params.angle_deg === 30,
            "左转滑块未同步角度与保存值");
        const [python] = await Promise.all([app.waitForEvent("download"), byId("export-python").click()]);
        const stream = await python.createReadStream(), chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const source = Buffer.concat(chunks).toString("utf8");
        assert(source.includes("walk_turn_left(30)") && source.includes("BodyhubClient") &&
            source.includes("SetBodyhubTo_setStatus(2)"), "导出 Python 缺少左转执行代码");

        await byId("tab-groups").click();
        const taskSection = app.locator(".shelf-group").filter({has: app.getByRole("heading", {name: "取放任务", exact: true})});
        assert(await taskSection.getByRole("button", {name: "插入左转", exact: true}).count() === 1,
            "取放任务中缺少可调角度的左转入口");

        await app.evaluate(() => {
            let serial = 0;
            delete window.turnLeftEditorSaved;
            window.RobanModules.open({id: "turn_left_editor_probe", scope: null, actionOptions: [], modules: [],
                original: {id: "turn_left_editor_probe", name: "左转编辑器回归"},
                steps: [{type: "turn_left", params: {angle_deg: 30}}],
                uid: prefix => prefix + "_test_" + (++serial),
                onSave: definition => { window.turnLeftEditorSaved = definition; }
            });
        });
        const editor = app.getByRole("dialog", {name: "编辑积木组合", exact: true});
        const rows = editor.locator(".module-step");
        await rows.nth(0).locator(":scope > summary").click();
        assert(await editor.getByLabel("第 1 步类型", {exact: true}).inputValue() === "turn_left",
            "模块编辑器不支持左转积木");
        await editor.getByLabel("左转角度（°，0～90）", {exact: true}).fill("60");
        await editor.getByRole("button", {name: "保存修改", exact: true}).click();
        assert(await app.evaluate(() => window.turnLeftEditorSaved?.nodes
            .filter(node => node.type !== "start")[0].params.angle_deg === 60), "模块编辑器保存未保留左转角度");
        assert(!errors.length, errors.join("\n"));
        return "可调左转积木、0～90° 校验、滑块、Python 导出与模块编辑器通过";
    } finally {
        await context.close();
    }
}
