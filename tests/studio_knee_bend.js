// Exercise the real UI on an isolated workbench; robot command POSTs are blocked.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1500, height: 1100}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (value, message) => { if (!value) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const errors = [], commands = [];
    async function fresh() {
        await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        await byId("tab-groups").click();
    }
    async function text(download) {
        const stream = await download.createReadStream(), chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        return Buffer.concat(chunks).toString("utf8");
    }
    async function number(id, value) {
        await byId(id).fill(String(value)); await byId(id).press("Enter");
    }
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("dialog", async dialog => { errors.push(dialog.message()); await dialog.dismiss(); });
        await app.route("**/api/**", async route => {
            if (route.request().method() === "POST" && /\/api\/(?:run|connect|stop)(?:\?|$)/.test(route.request().url())) {
                commands.push(route.request().url());
                await route.fulfill({status: 403, contentType: "application/json", body: '{"error":"robot commands blocked"}'});
            } else await route.continue();
        });
        await app.goto(page.url());
        await fresh();
        const tasks = app.locator(".shelf-group").filter({has: app.getByRole("heading", {name: "取放任务", exact: true})});
        assert(await tasks.getByRole("button", {name: "插入屈膝", exact: true}).count() === 1, "缺少取放任务屈膝入口");
        assert(await button("插入动作组 下蹲").count() === 1, "原课程下蹲入口被修改");
        await button("插入屈膝").click();
        let p = await project();
        assert(p.version === 2 && p.nodes[1].type === "knee_bend" && !p.modules.length, "独立屈膝未插入原生容器");
        assert((await byId("fields").innerText()).includes("自动限制"), "屈膝属性未说明自动限深");
        await button("添加到屈膝后").click();
        await byId("tab-blocks").click();
        await button("插入等待").click();
        await number("field-duration", 2700);
        assert((await project()).nodes[1].params.body[0].params.duration_ms === 2700, "独立屈膝等待未保存");

        await fresh();
        await button("插入身体前倾").click();
        const leanId = (await project()).nodes[1].id;
        const card = () => app.locator('.rg-card[data-node-id="' + leanId + '"]');
        const selectLean = () => card().locator(".rg-card-body").click();
        await button("插入屈膝").dragTo(card().locator('.rg-branch[data-branch="body"]'));
        p = await project();
        assert(p.nodes.length === 2 && p.nodes[1].params.body[0].type === "knee_bend",
            "屈膝不能拖入身体前倾或意外插入主链");
        const selectKnee = () => card().locator(".rg-knee_bend > .rg-flow-head > .rg-flow-nested").click();
        async function addInside(name, tab = "groups") {
            await selectKnee();
            await button("添加到屈膝后").click();
            await byId("tab-" + tab).click();
            await button("插入" + name).click();
        }
        await addInside("举手 · 取物准备");
        await byId("grasp-arm").selectOption("left");
        await number("grasp-pitch", 20);
        await addInside("开闭夹爪");
        await byId("gripper-hand").selectOption("both");
        await number("gripper-right", -25); await number("gripper-left", 25);
        await addInside("等待", "blocks");
        await number("field-duration", 3200);
        await addInside("关节转到", "blocks");
        const jointOptions = await app.locator("#field-joint option").evaluateAll(items => items.map(item => item.value));
        assert(same(jointOptions, [13,14,15,16,17,18,19,20].map(String)) && await byId("field-joint").inputValue() === "13",
            "嵌套屈膝内关节选择越过13～20或默认头部");
        await byId("field-joint").selectOption("18");
        await selectKnee(); await button("添加到屈膝后").click();
        await byId("tab-groups").click();
        const valid = await project();
        for (const name of ["插入身体前倾", "插入屈膝", "插入低头", "插入可变距离行走"]) {
            await button(name).click();
            assert(same(await project(), valid), "非法动作进入屈膝或污染工程：" + name);
        }
        await byId("flow-destination").getByRole("button", {name: "取消", exact: true}).click();
        await selectKnee();
        const finish = card().locator(".rg-knee_bend > .rg-knee-finish");
        assert((await finish.innerText()).includes("前倾腿姿"), "嵌套屈膝未说明先恢复前倾姿态");
        await button("收起屈膝").click();
        assert((await finish.innerText()).includes("前倾腿姿"), "折叠后屈膝回位语义消失");
        await button("展开屈膝").click();
        p = await project();
        const steps = p.nodes[1].params.body[0].params.body;
        assert(same(steps.map(item => item.type), ["prepare_grasp", "gripper", "wait", "move_joint"]) &&
            steps[0].params.arm === "left" && steps[1].params.hand === "both" && steps[2].params.duration_ms === 3200,
            "内部动作顺序、左右或等待参数丢失");
        await app.reload();
        assert(same(await project(), p), "刷新丢失嵌套屈膝");
        await app.locator("#project-menu summary").click();
        const [saved] = await Promise.all([app.waitForEvent("download"), byId("save-project").click()]);
        const exported = JSON.parse(await text(saved));
        assert(same(exported, p), "保存丢失嵌套屈膝");
        exported.name = "身体前倾内屈膝验收";
        await byId("project-file").setInputFiles({name: "nested-knee.roban.json", mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(exported), "utf8")});
        await app.waitForFunction(name => JSON.parse(sessionStorage.getItem("robanstudio.project.v1"))?.name === name, exported.name);
        assert(same(await project(), exported), "重开丢失嵌套屈膝");
        const [python] = await Promise.all([app.waitForEvent("download"), byId("export-python").click()]);
        const code = await text(python);
        assert(/with body_lean_pose\(1\):\n\s+with knee_bend_pose\(\):/.test(code) &&
            code.includes("rospy.sleep(3200 / 1000.0)") && code.includes("move_to(saved , 1000)") &&
            code.includes("move_to(saved , 810)"), "Python丢失嵌套或两层独立回退");
        await selectLean();
        await app.screenshot({path: "/tmp/roban-knee-bend.png", fullPage: true});
        assert(!errors.length && !commands.length, "浏览器错误或机器人命令：" + JSON.stringify({errors, commands}));
        return {passed: true, checks: ["standalone", "unchanged-squat", "drag-into-lean", "hand-selection", "wait",
            "joint-scope", "reject-nested-postures", "fold", "reload", "roundtrip", "python-export"], screenshot: "/tmp/roban-knee-bend.png"};
    } finally { await context.close(); }
}
