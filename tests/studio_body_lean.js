// Run against an isolated local workbench. Every robot command is blocked.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1440, height: 1000}});
    const app = await context.newPage();
    const id = value => app.locator("#" + value);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const errors = [], commands = [];
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const options = selector => app.locator(selector + " option").evaluateAll(items => items.map(item => item.value));
    async function importProject(value) {
        await id("project-file").setInputFiles({name: "lean-test.roban.json", mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(value), "utf8")});
        await app.waitForFunction(name => JSON.parse(sessionStorage.getItem("robanstudio.project.v1"))?.name === name,
            value.name);
    }
    async function contents(download) {
        const stream = await download.createReadStream(), chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        return Buffer.concat(chunks).toString("utf8");
    }
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("dialog", async dialog => { errors.push(dialog.message()); await dialog.dismiss(); });
        await app.route("**/api/**", async route => {
            const request = route.request();
            if (request.method() === "POST" && /\/api\/(?:run|connect|stop)(?:\?|$)/.test(request.url())) {
                commands.push(request.url());
                await route.fulfill({status: 403, contentType: "application/json", body: '{"error":"robot commands blocked"}'});
            } else await route.continue();
        });
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await id("new-project").click();
        await id("tab-groups").click();
        await button("插入身体前倾").click();
        let p = await project();
        const leanId = p.nodes.find(node => node.type === "body_lean")?.id;
        assert(leanId && p.version === 2 && !p.modules.length && !p.actions.length,
            "前倾未插入独立原生容器");
        const card = () => app.locator('.rg-card[data-node-id="' + leanId + '"]');
        const selectLean = () => card().locator(".rg-card-body").click();
        await selectLean();
        assert(await id("lean-offset").inputValue() === "1" &&
            await id("lean-offset").getAttribute("min") === "0" &&
            await id("lean-offset").getAttribute("max") === "30", "新前倾没有从 1 度相对增量开始");
        await id("lean-offset").fill("2.5"); await id("lean-offset").press("Enter");
        assert((await project()).nodes.find(node => node.id === leanId).params.offset_deg === 2.5 &&
            (await card().locator(".rg-lean-stage").innerText()).includes("2.5"), "修改前倾增量未保存或未显示在卡片");
        async function add(type, tab = "groups") {
            await selectLean();
            await button("添加到前倾后").click();
            assert((await id("flow-destination").innerText()).includes("13～20"), "添加提示缺少关节限制");
            await id("tab-" + tab).click();
            await button("插入" + type).click();
        }
        assert((await card().innerText()).includes("等待 2 秒"), "卡片未显示固定等待与回退");
        await add("举手 · 取物准备");
        await id("grasp-arm").selectOption("left");
        await id("grasp-pitch").fill("12"); await id("grasp-pitch").press("Enter");
        await add("开闭夹爪");
        await id("gripper-hand").selectOption("both");
        await id("gripper-right").fill("-25"); await id("gripper-right").press("Enter");
        await id("gripper-left").fill("20"); await id("gripper-left").press("Enter");
        await id("gripper-hand").selectOption("left");
        await id("gripper-hand").selectOption("right");
        await id("gripper-hand").selectOption("both");
        assert(await id("gripper-right").inputValue() === "-25" && await id("gripper-left").inputValue() === "20",
            "切换左右爪丢失独立参数");
        await add("关节转到", "blocks");
        assert(await id("field-joint").inputValue() === "13" &&
            equal(await options("#field-joint"), [13,14,15,16,17,18,19,20].map(String)), "前倾内关节范围或默认值错误");
        await id("field-joint").selectOption("20");
        await add("同步姿态", "blocks");
        assert(await id("target-0").inputValue() === "13" && await id("target-1").inputValue() === "14",
            "前倾内同步姿态仍默认头部");
        await id("add-target").click();
        assert(await id("target-2").inputValue() === "15" &&
            (await options("#target-2")).every(value => Number(value) >= 13 && Number(value) <= 20),
            "同步姿态新增关节越出手臂");
        // Both click insertion and drag insertion must be rejected atomically.
        await selectLean(); await button("添加到前倾后").click();
        const beforeInvalid = await project();
        await id("tab-groups").click();
        await button("插入低头").click();
        assert(equal(await project(), beforeInvalid) && (await id("toast").innerText()).includes("13 至 20"),
            "头部动作进入前倾容器或污染工程");
        await button("插入可变距离行走").dragTo(card().locator('.rg-branch[data-branch="body"]'));
        assert(equal(await project(), beforeInvalid), "行走动作被拖入前倾容器");
        await id("flow-destination").getByRole("button", {name: "取消", exact: true}).click();
        await selectLean();
        await button("收起身体前倾").click();
        assert((await card().innerText()).includes("等待 2 秒"), "折叠后固定回退提示丢失");
        await button("展开身体前倾").click();
        p = await project();
        const body = p.nodes.find(node => node.id === leanId).params.body;
        assert(equal(body.map(step => step.type), ["prepare_grasp", "gripper", "move_joint", "pose"]) &&
            body[0].params.arm === "left" && body[1].params.hand === "both", "内部步骤或左右选择未保存");
        await app.reload();
        assert(equal(await project(), p), "重载丢失前倾内部步骤");
        await app.locator("#project-menu summary").click();
        const [saved] = await Promise.all([app.waitForEvent("download"), id("save-project").click()]);
        const exported = JSON.parse(await contents(saved));
        assert(equal(exported, p), "下载工程丢失前倾参数");
        await importProject({...exported, name: "前倾容器保存重开"});
        const [python] = await Promise.all([app.waitForEvent("download"), id("export-python").click()]);
        const source = await contents(python);
        assert(source.includes("with body_lean_pose(2.5):") && source.includes("rospy.sleep(2.0)") &&
            source.includes("move_to(saved , 810)"), "导出未包含固定等待和身体回退");
        // Import an old saved lean call; conversion changes this call only and can be undone.
        const legacy = {version: 1, name: "旧前倾兼容测试", actions: [], modules: [{
            id: "legacy", courseId: "task_body_lean", name: "身体前倾", nodes: [
                {id: "s", type: "start", params: {}, x: 0, y: 0},
                {id: "p", type: "pose", params: {targets: [{joint_id: 3, target_deg: 23}, {joint_id: 9, target_deg: -23}], duration_ms: 1500}, x: 196, y: 0}
            ], edges: [{from: "s", to: "p"}]
        }], nodes: [
            {id: "s", type: "start", params: {}, x: 0, y: 0},
            {id: "old", type: "call_module", params: {module_id: "legacy"}, x: 196, y: 0}
        ], edges: [{from: "s", to: "old"}]};
        await importProject(legacy);
        await app.locator('.rg-card[data-node-id="old"] .rg-card-body').click();
        await id("convert-lean").click();
        let converted = await project();
        assert(converted.nodes[1].type === "body_lean" && equal(converted.modules, legacy.modules) &&
            equal(converted.edges, legacy.edges), "旧积木转换修改了定义或连线");
        await id("undo").click();
        assert(equal(await project(), legacy), "旧积木转换无法撤销");
        // An imported native lean without offset retains its saved absolute behavior
        // until the user explicitly enables relative tuning.
        const nativeLegacy = {version: 2, name: "旧原生前倾兼容测试", actions: [], modules: [], nodes: [
            {id: "s", type: "start", params: {}, x: 0, y: 0},
            {id: "native-old", type: "body_lean", params: {body: []}, x: 196, y: 0}
        ], edges: [{from: "s", to: "native-old"}]};
        await importProject(nativeLegacy);
        await app.locator('.rg-card[data-node-id="native-old"] .rg-card-body').click();
        assert(await id("lean-offset").count() === 0 && await id("lean-relative-enable").isVisible() &&
            equal(await project(), nativeLegacy), "导入旧前倾时被自动改成相对模式");
        const [oldPython] = await Promise.all([app.waitForEvent("download"), id("export-python").click()]);
        assert((await contents(oldPython)).includes("with body_lean_pose():"), "旧原生前倾导出未保留无参调用");
        await id("lean-relative-enable").click();
        assert(await id("lean-offset").inputValue() === "1" &&
            (await project()).nodes[1].params.offset_deg === 1, "显式启用相对调节未从 1 度开始");
        await id("undo").click();
        assert(equal(await project(), nativeLegacy), "启用相对调节无法撤销为旧固定模式");
        await importProject({...exported, name: "前倾容器界面验收"});
        await selectLean();
        await app.screenshot({path: "/tmp/roban-body-lean.png", fullPage: true});
        assert(!errors.length && !commands.length, "页面错误或出现机器人命令：" + JSON.stringify({errors, commands}));
        return {passed: true, checks: ["relative-offset-default-edit", "insert", "left-right", "joint-scope", "reject-head-walk", "fold",
            "reload", "project-roundtrip", "python-export", "legacy-convert-undo", "native-legacy-explicit-enable-undo"], screenshot: "/tmp/roban-body-lean.png"};
    } finally { await context.close(); }
}
