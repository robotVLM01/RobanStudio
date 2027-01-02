// Run with playwright-cli against an isolated local workbench. No robot is used.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1440, height: 900}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const cards = id => app.locator('.rg-card[data-node-id="' + id + '"] .rg-card-body');
    const shelfGroup = name => app.locator(".shelf-group").filter({has: app.getByRole("heading", {name, exact: true})});
    const errors = [], downloads = [], robotCommands = [];
    async function edit(id, value) {
        await byId(id).fill(String(value));
        await byId(id).press("Enter");
    }
    async function freshProject() {
        await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        await byId("tab-groups").click();
    }
    async function importProject(value, filename) {
        await byId("project-file").setInputFiles({
            name: filename, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value), "utf8")
        });
        await app.waitForFunction(name => JSON.parse(sessionStorage.getItem("robanstudio.project.v1"))?.name === name,
            value.name);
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
        // Intercept every robot-command POST even if an assertion or selector fails.
        await app.route("**/api/**", async route => {
            const request = route.request();
            if (request.method() === "POST" && /\/api\/(?:run|connect|stop)(?:\?|$)/.test(request.url())) {
                robotCommands.push(request.url());
                await route.fulfill({status: 403, contentType: "application/json", body: '{"error":"UI test blocks robot commands"}'});
            } else await route.continue();
        });
        await app.goto(page.url());
        await freshProject();
        const tasks = shelfGroup("取放任务"), courses = shelfGroup("课程动作");
        const names = ["插入举手 · 取物准备", "插入摆头", "插入低头", "插入开闭夹爪"];
        assert(await tasks.count() === 1, "动作组缺少取放任务分组");
        for (const name of names) {
            assert(await tasks.getByRole("button", {name, exact: true}).count() === 1,
                "取放任务入口缺失或重复：" + name);
            assert(!await courses.getByRole("button", {name, exact: true}).count(),
                "可调取放入口仍在课程动作中：" + name);
        }
        assert(await courses.getByRole("button", {name: "插入动作组 举手", exact: true}).count() === 1,
            "原课程举手未恢复");
        await courses.getByRole("button", {name: "插入动作组 举手", exact: true}).click();
        assert(await app.evaluate(() => {
            const p = JSON.parse(sessionStorage.getItem("robanstudio.project.v1"));
            const call = p.nodes.find(node => node.type === "call_module");
            const group = p.modules.find(module => module.id === call?.params.module_id);
            const template = window.RobanCourseGroups.sections.flatMap(section => section.entries)
                .find(entry => entry.courseId === "track_bodyhub_hands_up");
            return group?.courseId === "track_bodyhub_hands_up" &&
                JSON.stringify(group.nodes.filter(node => node.type !== "start").map(({type, params}) => ({type, params}))) ===
                JSON.stringify(template.steps) && group.nodes.some(node => node.type === "track_keyframe" &&
                    Object.keys(node.params.points).length > 2);
        }), "课程举手未按原全身轨迹插入独立动作组调用");

        await freshProject();
        await button("插入举手 · 取物准备").click();
        let saved = await project();
        const shoulder = saved.nodes.find(node => node.type === "prepare_grasp");
        assert(shoulder && !saved.modules.length && !saved.actions.length, "举手未插入原生肩部动作");
        await edit("grasp-pitch", -12.5);
        await edit("grasp-roll", -55.25);
        await edit("field-duration", 3210);

        await button("插入摆头").click();
        const yaw = (await project()).nodes.find(node => node.type === "head_yaw");
        assert(yaw && !await byId("field-joint").count() && await byId("angle-slider").count() === 1,
            "摆头没有固定为单独的 21 号动作或缺少角度滑块");
        assert(await byId("field-angle").getAttribute("min") === "-85" &&
            await byId("field-angle").getAttribute("max") === "85", "摆头角度范围不正确");
        await edit("field-angle", -24.5);
        await edit("field-duration", 1810);
        await rejected("field-angle", -85.1, -24.5, "越界摆头角度未阻止导出或污染工程");
        await rejected("field-duration", 1815, 1810, "非 10 ms 摆头时长未阻止导出");
        await byId("angle-slider").evaluate(input => {
            input.value = "18.5";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            input.dispatchEvent(new Event("change", {bubbles: true}));
        });
        assert(await byId("field-angle").inputValue() === "18.5" &&
            (await project()).nodes.find(node => node.id === yaw.id).params.target_deg === 18.5,
            "摆头滑块未同步角度与保存值");

        await button("插入低头").click();
        const pitch = (await project()).nodes.find(node => node.type === "head_pitch");
        assert(pitch && !await byId("field-joint").count() &&
            await byId("field-angle").getAttribute("min") === "-20" &&
            await byId("field-angle").getAttribute("max") === "30", "低头角度范围或固定关节不正确");
        await edit("field-angle", 12.25);
        await edit("field-duration", 2220);
        await rejected("field-angle", 30.1, 12.25, "越界低头角度未阻止导出");

        await button("插入开闭夹爪").click();
        saved = await project();
        const claw = saved.nodes.find(node => node.type === "gripper");
        assert(claw && same(claw.params, {hand: "right", right_deg: 0, left_deg: 0, duration_ms: 1500}),
            "夹爪默认参数不正确");
        assert(await byId("gripper-hand").inputValue() === "right" && await byId("gripper-right").count() === 1 &&
            !await byId("gripper-left").count(), "右手模式未只显示右爪参数");
        assert(await byId("gripper-right").getAttribute("min") === "-35" &&
            await byId("gripper-right").getAttribute("max") === "0", "右爪范围不正确");
        await edit("gripper-right", -25);
        await byId("gripper-hand").selectOption("left");
        assert(!await byId("gripper-right").count() && await byId("gripper-left").inputValue() === "0" &&
            await byId("gripper-left").getAttribute("min") === "0" &&
            await byId("gripper-left").getAttribute("max") === "35", "左手模式字段或范围不正确");
        await edit("gripper-left", 17.5);
        await byId("gripper-hand").selectOption("both");
        assert(await byId("gripper-right").inputValue() === "-25" &&
            await byId("gripper-left").inputValue() === "17.5", "切换双手丢失分别设置的角度");
        await edit("field-duration", 2400);
        await rejected("gripper-right", -35.1, -25, "越界右爪角度未阻止导出");
        await rejected("gripper-left", -0.1, 17.5, "越界左爪角度未阻止导出");
        await rejected("field-duration", 2405, 2400, "非 10 ms 夹爪时长未阻止导出");

        await button("插入摆头").click();
        await edit("field-angle", -40);
        await edit("field-duration", 3000);
        await button("插入开闭夹爪").click();
        await edit("gripper-right", -35);
        saved = await project();
        const yaws = saved.nodes.filter(node => node.type === "head_yaw");
        const claws = saved.nodes.filter(node => node.type === "gripper");
        assert(!saved.modules.length && !saved.actions.length && saved.nodes.length === 7 && saved.edges.length === 6,
            "取放动作创建共享定义或未按顺序连接");
        assert(same(yaws.map(node => node.params), [
            {target_deg: 18.5, duration_ms: 1810}, {target_deg: -40, duration_ms: 3000}
        ]) && same(claws.map(node => node.params), [
            {hand: "both", right_deg: -25, left_deg: 17.5, duration_ms: 2400},
            {hand: "right", right_deg: -35, left_deg: 0, duration_ms: 1500}
        ]), "同类动作副本之间参数相互影响");
        assert(same(saved.nodes.find(node => node.id === shoulder.id).params,
            {arm: "right", pitch_deg: -12.5, roll_deg: -55.25, duration_ms: 3210}) &&
            same(saved.nodes.find(node => node.id === pitch.id).params, {target_deg: 12.25, duration_ms: 2220}),
            "其他取放动作参数被覆盖");

        const beforeReload = await project();
        await app.reload();
        assert(same(await project(), beforeReload), "重载丢失取放动作或连接");
        await app.locator("#project-menu summary").click();
        const [file] = await Promise.all([app.waitForEvent("download"), byId("save-project").click()]);
        assert(file.suggestedFilename().endsWith(".roban.json"), "保存工程文件类型不正确");
        const stream = await file.createReadStream(), chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const exported = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        assert(same(exported, beforeReload), "保存工程丢失取放动作参数");
        const imported = {...exported, name: "取放动作保存导入回归"};
        await importProject(imported, "task-motion-roundtrip.roban.json");
        assert(same(await project(), imported), "导入未保留取放动作");
        const [python] = await Promise.all([app.waitForEvent("download"), byId("export-python").click()]);
        assert(python.suggestedFilename().endsWith(".py"), "取放动作不能导出 Python");
        const codeStream = await python.createReadStream(), codeChunks = [];
        for await (const chunk of codeStream) codeChunks.push(chunk);
        const source = Buffer.concat(codeChunks).toString("utf8");
        assert(source.includes("SendJointCommand") && source.includes("BezierPlan"), "导出 Python 缺少动作执行代码");

        await app.evaluate(() => {
            let serial = 0;
            delete window.taskMotionEditorSaved;
            window.RobanModules.open({id: "task_motion_editor_probe", scope: null, actionOptions: [], modules: [],
                original: {id: "task_motion_editor_probe", name: "取放动作编辑器回归"},
                steps: [
                    {type: "head_yaw", params: {target_deg: -12, duration_ms: 1500}},
                    {type: "head_pitch", params: {target_deg: 10, duration_ms: 1600}},
                    {type: "gripper", params: {hand: "both", right_deg: -25, left_deg: 20, duration_ms: 1700}}
                ], uid: prefix => prefix + "_test_" + (++serial),
                onSave: definition => { window.taskMotionEditorSaved = definition; }
            });
        });
        const editor = app.getByRole("dialog", {name: "编辑积木组合", exact: true});
        const rows = editor.locator(".module-step");
        for (let i = 0; i < 3; i++) await rows.nth(i).locator(":scope > summary").click();
        for (const [i, type] of [[0, "head_yaw"], [1, "head_pitch"], [2, "gripper"]]) {
            assert(await editor.getByLabel("第 " + (i + 1) + " 步类型", {exact: true}).inputValue() === type,
                "积木组合编辑器不支持新动作：" + type);
        }
        await rows.nth(0).getByLabel("头部转向目标角度（21号，°）", {exact: true}).fill("-18.5");
        await rows.nth(1).getByLabel("头部俯仰目标角度（22号，°）", {exact: true}).fill("14");
        await rows.nth(2).getByLabel("右手爪目标角度（19号，°）", {exact: true}).fill("-29");
        await editor.getByRole("button", {name: "保存修改", exact: true}).click();
        assert(await app.evaluate(() => {
            const steps = window.taskMotionEditorSaved?.nodes.filter(node => node.type !== "start");
            return steps?.[0].params.target_deg === -18.5 && steps?.[1].params.target_deg === 14 &&
                steps?.[2].params.right_deg === -29 && steps?.[2].params.left_deg === 20;
        }), "模块编辑器保存未保留新动作参数");
        assert(same(await project(), imported), "独立编辑器检查污染了主工程");
        await byId("tab-groups").click();
        await cards(claw.id).click();
        await app.screenshot({path: "/tmp/roban_task_motion_ui.png", fullPage: true});
        assert(!robotCommands.length, "测试尝试提交机器人命令");
        assert(!errors.length, errors.join("\n"));
        return "取放任务分组、原课程举手、四种原生动作、参数独立、范围校验、保存导入、Python 导出和模块编辑器通过";
    } catch (error) {
        await app.screenshot({path: "/tmp/roban_task_motion_failed.png", fullPage: true}).catch(() => {});
        throw error;
    } finally {
        await context.close();
    }
}
