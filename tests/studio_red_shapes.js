// Run against the local workbench. This checks visual-test authoring, not camera accuracy.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1440, height: 900}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const errors = [], robotCommands = [], modelRequests = [];
    const defaults = [
        {name: "min_area", default: 180},
        {name: "topic", default: "/camera/color/image_raw"},
        {name: "min_saturation", default: 95},
        {name: "min_value", default: 60},
        {name: "side", default: "any"},
        {name: "split_ratio", default: 0.5}
    ];
    const condition = name => app.locator(".rg-condition").filter({hasText: name});
    const input = name => byId("fields").getByLabel(name, {exact: true});
    async function edit(name, value) {
        await input(name).fill(String(value));
        await input(name).press("Enter");
    }
    async function clickFittedCondition(locator) {
        // Insertion focuses the first step at reading scale. Fit uses the visible
        // canvas control to reveal the entire four-level tree before selection.
        await byId("fit").click();
        const canvas = await app.locator(".rg-viewport").boundingBox();
        const target = await locator.boundingBox();
        assert(canvas && target && target.x >= canvas.x && target.y >= canvas.y &&
            target.x + target.width <= canvas.x + canvas.width &&
            target.y + target.height <= canvas.y + canvas.height,
            "适配画布后视觉条件仍未完整进入可点击区域");
        await locator.click();
    }
    async function downloadText(item) {
        const chunks = [];
        for await (const chunk of await item.createReadStream()) chunks.push(chunk);
        return Buffer.concat(chunks).toString("utf8");
    }
    function visualSteps(saved) {
        const ordered = [];
        function visit(steps) {
            for (const step of steps) {
                ordered.push(step);
                for (const key of ["body", "otherwise"]) if (step.params[key]) visit(step.params[key]);
            }
        }
        visit(saved.nodes);
        return ordered;
    }
    function checkVisualModules(saved) {
        assert(!saved.actions.length && saved.modules.length === 2, "视觉验收工程包含动作或缺少判断模块");
        assert(visualSteps(saved).every(step => ["start", "wait", "if_bool"].includes(step.type)),
            "视觉验收流程出现运动或模块执行积木");
        const square = saved.modules.find(module => module.entrypoint === "red_square");
        const ball = saved.modules.find(module => module.entrypoint === "red_ball");
        assert(square?.name === "识别红方块" && ball?.name === "识别红球（单目标）", "两类视觉模块名称或入口丢失");
        for (const module of [square, ball]) {
            assert(module.kind === "python" && module.returnsValue && same(module.inputs, defaults),
                "判断函数六个公开参数或返回值声明错误：" + module.name);
            assert(same(module.uses, []) && same(module.actionIds, []), "判断函数声明了机器人动作：" + module.name);
        }
        return {square, ball};
    }
    function checkVisualOnly(saved) {
        const {square, ball} = checkVisualModules(saved);
        const outer = saved.nodes.find(step => step.type === "if_bool");
        const inner = outer?.params.otherwise?.[0];
        assert(saved.nodes.length === 3 && saved.nodes[1].type === "wait" &&
            saved.nodes[1].params.duration_ms === 500 && outer.params.condition_id === square.id,
            "顶层流程没有先等待半秒再判断红方块");
        assert(outer.params.body?.length === 1 && outer.params.body[0].type === "wait" &&
            outer.params.body[0].params.duration_ms === 1000, "方块满足分支没有等待 1000 ms");
        assert(outer.params.otherwise.length === 1 && inner?.type === "if_bool" &&
            inner.params.condition_id === ball.id, "方块不满足时没有继续判断红球");
        assert(inner.params.body?.length === 1 && inner.params.body[0].type === "wait" &&
            inner.params.body[0].params.duration_ms === 2000 && inner.params.otherwise?.length === 1 &&
            inner.params.otherwise[0].type === "wait" && inner.params.otherwise[0].params.duration_ms === 3000,
            "红球与未识别分支的等待标识不正确");
        return {square, ball, outer, inner};
    }
    function checkSideVisualOnly(saved) {
        const {square, ball} = checkVisualModules(saved);
        assert(saved.nodes.length === 3 && saved.nodes[1].type === "wait" &&
            saved.nodes[1].params.duration_ms === 500, "左右验收流程没有先等待半秒");
        const expected = [[square.id, "left", 1000], [square.id, "right", 2000],
            [ball.id, "left", 3000], [ball.id, "right", 4000]];
        let step = saved.nodes[2];
        for (const [conditionId, side, duration] of expected) {
            assert(step?.type === "if_bool" && step.params.condition_id === conditionId &&
                step.params.samples === 5 && step.params.consecutive === 2 &&
                same(step.params.args, {side}), "左右验收的条件、位置参数或连续确认不正确：" + side + "/" + conditionId);
            assert(step.params.body?.length === 1 && step.params.body[0].type === "wait" &&
                step.params.body[0].params.duration_ms === duration && step.params.otherwise?.length === 1,
                "左右验收分支等待不正确：" + side + "/" + conditionId);
            step = step.params.otherwise[0];
        }
        assert(step?.type === "wait" && step.params.duration_ms === 5000,
            "左右验收未确定分支没有等待 5000 ms");
        return {square, ball};
    }
    try {
        app.setDefaultTimeout(6000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("dialog", async dialog => {
            errors.push("unexpected dialog: " + dialog.message());
            await dialog.dismiss();
        });
        // Even a failing regression cannot send robot commands or request a paid model.
        await app.route("**/api/**", async route => {
            const request = route.request();
            if (request.method() === "POST" && /\/api\/(?:run|connect|stop)(?:\?|$)/.test(request.url())) {
                robotCommands.push(request.url());
                await route.fulfill({status: 403, json: {error: "UI test blocks robot commands"}});
            } else if (/\/api\/modules\/generate(?:\/stream)?(?:\?|$)/.test(request.url())) {
                modelRequests.push(request.url());
                await route.fulfill({status: 403, json: {error: "UI test blocks model requests"}});
            } else if (/\/api\/model-settings(?:\?|$)/.test(request.url())) {
                await route.fulfill({json: {baseUrl: "http://localhost/v1", model: "", hasKey: false, source: "none"}});
            } else await route.continue();
        });
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        await button("AI 构建器").click();
        await button("预览内置流程 · 红球与红方块验收").click();
        await app.locator(".agent-draft-heading").getByText("红球与红方块视觉验收", {exact: true}).waitFor();
        assert((await app.locator(".agent-transcript").innerText()).includes("未请求模型"), "内置流程没有显示离线预览状态");
        const preview = await app.evaluate(() => window.RobanExamples.redShapeTest());
        assert(preview.kind === "program" && preview.name === "红球与红方块视觉验收" &&
            same(preview.modules.map(module => module.id), ["red_square", "red_ball_single"]),
            "内置红球/方块流程元数据不正确");
        assert((await project()).nodes.length === 1, "预览尚未采用时修改了画布");
        await button("插入画布").click();
        let saved = await project();
        let state = checkVisualOnly(saved);
        assert(await app.locator(".rg-condition").count() === 2, "画布没有展示两层视觉条件");

        await condition("识别红方块").click();
        assert(await byId("flow-source").inputValue() === "python", "红方块没有使用 Python 判断来源");
        for (const {name, default: value} of defaults) {
            assert(await input(name).inputValue() === String(value), "红方块默认参数错误：" + name);
        }
        await edit("min_area", 240);
        await edit("min_saturation", 105);
        await edit("min_value", 70);
        await edit("topic", "/chin_camera/image");
        await edit("side", "left");
        await edit("split_ratio", 0.45);
        saved = await project();
        state = checkVisualOnly(saved);
        assert(same(state.outer.params.args, {min_area: 240, min_saturation: 105, min_value: 70,
            topic: "/chin_camera/image", side: "left", split_ratio: 0.45}),
            "红方块参数没有保存到本次条件调用");
        await edit("topic", "/camera/color/image_raw");
        assert(!Object.hasOwn((await project()).nodes[2].params.args, "topic"), "恢复默认话题没有移除覆盖值");

        await condition("识别红球（单目标）").click();
        for (const {name, default: value} of defaults) {
            assert(await input(name).inputValue() === String(value), "红方块调参影响了红球默认参数：" + name);
        }
        await edit("min_area", 200);
        await edit("side", "right");
        await edit("split_ratio", 0.55);
        saved = await project();
        state = checkVisualOnly(saved);
        assert(same(state.inner.params.args, {min_area: 200, side: "right", split_ratio: 0.55}) &&
            same(state.outer.params.args, {min_area: 240, min_saturation: 105, min_value: 70,
                side: "left", split_ratio: 0.45}),
            "红球与红方块条件参数相互覆盖");
        await byId("project-name").fill("红球与红方块视觉验收");
        await byId("project-name").press("Enter");

        const [pythonDownload] = await Promise.all([app.waitForEvent("download"), byId("export-python").click()]);
        const code = await downloadText(pythonDownload);
        assert(pythonDownload.suggestedFilename().endsWith(".py") && code.includes("def red_square(") &&
            code.includes("def red_ball("), "Python 导出缺少两类识别函数");
        const executableCode = code.split("\n").filter(line => !line.trimStart().startsWith("#")).join("\n");
        assert(!/BodyHub|motionControl|SendJointCommand/.test(executableCode), "纯视觉工程的 Python 导出包含机器人运动实现");
        assert(code.includes("/camera/color/image_raw") && code.includes('u"min_area": 240') && code.includes('u"min_area": 200'),
            "Python 导出没有采用当前相机或两次调用的实际参数");
        assert(code.includes('u"side": u"left"') && code.includes('u"side": u"right"') &&
            code.includes('u"split_ratio": 0.45') && code.includes('u"split_ratio": 0.55'),
            "Python 导出没有保留独立左右位置与分界比例参数");

        const beforeReload = await project();
        await app.reload();
        assert(same(await project(), beforeReload), "重载丢失视觉条件、参数或模块源码");
        await app.locator("#project-menu summary").click();
        const [projectDownload] = await Promise.all([app.waitForEvent("download"), byId("save-project").click()]);
        const exported = JSON.parse(await downloadText(projectDownload));
        assert(projectDownload.suggestedFilename().endsWith(".roban.json") && same(exported, beforeReload),
            "下载工程没有保留视觉流程与参数");
        const imported = {...exported, name: "视觉验收导入回归"};
        await byId("project-file").setInputFiles({
            name: "red-shapes-roundtrip.roban.json", mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(imported), "utf8")
        });
        await app.waitForFunction(name => JSON.parse(sessionStorage.getItem("robanstudio.project.v1"))?.name === name, imported.name);
        assert(same(await project(), imported), "工程文件往返改变了视觉判断逻辑");
        checkVisualOnly(await project());

        // The dedicated left/right preview reuses the same modules with four independent call sites.
        if (!await byId("new-project").isVisible()) await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        const beforeSidePreview = await project();
        await button("AI 构建器").click();
        await button("预览内置流程 · 红球与红方块左右验收").click();
        await app.locator(".agent-draft-heading").getByText("红球与红方块左右视觉验收", {exact: true}).waitFor();
        const sidePreview = await app.evaluate(() => window.RobanExamples.redShapeSideTest());
        assert(sidePreview.kind === "program" && sidePreview.name === "红球与红方块左右视觉验收" &&
            same(sidePreview.modules.map(module => module.id), ["red_square", "red_ball_single"]),
            "内置左右流程元数据不正确");
        const beforeSideInsert = await project();
        assert(same(beforeSideInsert, beforeSidePreview), "左右预览尚未采用时修改了画布");
        await button("插入画布").click();
        saved = await project();
        checkSideVisualOnly(saved);
        assert(await app.locator(".rg-condition").count() === 4, "左右验收画布没有展示四层视觉条件");
        const squareConditions = condition("识别红方块");
        await clickFittedCondition(squareConditions.nth(0));
        assert(await input("side").inputValue() === "left" && await input("split_ratio").inputValue() === "0.5",
            "方块左侧条件编辑器没有显示位置参数");
        await clickFittedCondition(squareConditions.nth(1));
        assert(await input("side").inputValue() === "right" && await input("split_ratio").inputValue() === "0.5",
            "方块右侧条件编辑器没有显示独立位置参数");
        const ballConditions = condition("识别红球（单目标）");
        await clickFittedCondition(ballConditions.nth(0));
        assert(await input("side").inputValue() === "left", "红球左侧条件位置参数错误");
        await clickFittedCondition(ballConditions.nth(1));
        assert(await input("side").inputValue() === "right", "红球右侧条件位置参数错误");
        await byId("project-name").fill("红球与红方块左右视觉验收");
        await byId("project-name").press("Enter");
        await clickFittedCondition(squareConditions.nth(0));
        await byId("fit").click();
        await app.screenshot({path: "/tmp/roban_red_shapes_ui.png", fullPage: true});
        assert(!robotCommands.length, "视觉验收操作尝试提交机器人命令");
        assert(!modelRequests.length, "内置预览请求了模型服务");
        assert(!errors.length, errors.join("\n"));
        return "红球/红方块无 key 预览、独立左右位置参数、纯视觉 Python 导出、工程保存重载/导入与四分支左右验收预览通过；相机识别准确性仍需实机验收";
    } finally {
        await context.close();
    }
}
