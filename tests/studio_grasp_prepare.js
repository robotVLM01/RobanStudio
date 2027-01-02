// Run with playwright-cli against the local workbench. No robot or model is used.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const cards = id => app.locator('.rg-card[data-node-id="' + id + '"] .rg-card-body');
    const errors = [], downloads = [], robotCommands = [];
    async function edit(id, value) {
        await byId(id).fill(String(value));
        await byId(id).press("Enter");
    }
    async function importProject(value, filename) {
        await byId("project-file").setInputFiles({
            name: filename, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value), "utf8")
        });
        await app.waitForFunction(name => {
            const saved = JSON.parse(sessionStorage.getItem("robanstudio.project.v1"));
            return saved && saved.name === name;
        }, value.name);
    }
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("download", item => downloads.push(item.suggestedFilename()));
        app.on("dialog", async dialog => { errors.push("unexpected dialog: " + dialog.message()); await dialog.dismiss(); });
        // A failed test can never submit a robot command to an existing service.
        await app.route("**/api/**", async route => {
            const request = route.request();
            if (request.method() === "POST" && /\/api\/(?:run|connect|stop)(?:\?|$)/.test(request.url())) {
                robotCommands.push(request.url());
                await route.fulfill({status: 403, contentType: "application/json", body: '{"error":"UI test blocks robot commands"}'});
            } else await route.continue();
        });
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        await byId("tab-groups").click();
        await button("插入举手 · 取物准备").click();
        let saved = await project();
        const first = saved.nodes.find(node => node.type === "prepare_grasp");
        assert(first && saved.nodes.length === 2 && !saved.actions.length && !saved.modules.length,
            "动作组入口未插入原生独立肩部积木");
        assert(saved.edges.length === 1 && saved.edges[0].to === first.id, "新动作没有接入主程序");

        await edit("grasp-pitch", -12.5);
        await edit("grasp-roll", -55.25);
        await edit("field-duration", 4210);
        await byId("grasp-arm").selectOption("left");
        assert(await byId("grasp-pitch").inputValue() === "12.5" && await byId("grasp-roll").inputValue() === "55.25",
            "切到左臂没有镜像两个肩角");
        assert(await byId("field-duration").inputValue() === "4210", "切换手臂改变了过渡时间");
        assert(await byId("grasp-pitch").getAttribute("min") === "-90" &&
            await byId("grasp-pitch").getAttribute("max") === "160" &&
            await byId("grasp-roll").getAttribute("min") === "-28" &&
            await byId("grasp-roll").getAttribute("max") === "85", "左肩范围没有更新");
        const leftNotes = await byId("fields").innerText();
        assert(leftNotes.includes("16 号") && leftNotes.includes("17 号") &&
            leftNotes.includes("角度增大向前") && leftNotes.includes("角度增大向外"), "左肩编号或方向说明不正确");
        await byId("grasp-arm").selectOption("right");
        assert(await byId("grasp-pitch").inputValue() === "-12.5" && await byId("grasp-roll").inputValue() === "-55.25",
            "切回右臂未恢复原角度");
        assert(await byId("grasp-pitch").getAttribute("min") === "-160" &&
            await byId("grasp-pitch").getAttribute("max") === "90" &&
            await byId("grasp-roll").getAttribute("min") === "-85" &&
            await byId("grasp-roll").getAttribute("max") === "28", "右肩范围没有恢复");
        const rightNotes = await byId("fields").innerText();
        assert(rightNotes.includes("13 号") && rightNotes.includes("14 号") &&
            rightNotes.includes("角度减小向前") && rightNotes.includes("角度减小向外"), "右肩编号或方向说明不正确");

        await button("插入举手 · 取物准备").click();
        await edit("grasp-pitch", -18.75);
        await edit("grasp-roll", -49.5);
        await edit("field-duration", 3600);
        saved = await project();
        const preparations = saved.nodes.filter(node => node.type === "prepare_grasp");
        assert(preparations.length === 2 && !saved.modules.length, "第二次插入复用了共享动作定义");
        assert(same(preparations[0].params, {arm: "right", pitch_deg: -12.5, roll_deg: -55.25, duration_ms: 4210}) &&
            same(preparations[1].params, {arm: "right", pitch_deg: -18.75, roll_deg: -49.5, duration_ms: 3600}),
            "两个取物准备积木参数相互影响");
        await cards(first.id).click();
        const validBefore = await project();
        const beforeDownloads = downloads.length;
        await byId("grasp-pitch").fill("-160.1");
        await byId("export-python").click();
        assert(same(await project(), validBefore) && downloads.length === beforeDownloads &&
            await byId("grasp-pitch").inputValue() === "-160.1", "越界肩角未阻止导出或污染了保存值");
        await byId("grasp-pitch").press("Escape");
        assert(await byId("grasp-pitch").inputValue() === "-12.5", "Esc未恢复合法肩角");
        await byId("field-duration").fill("4215");
        await byId("export-python").click();
        assert(same(await project(), validBefore) && downloads.length === beforeDownloads &&
            await byId("field-duration").inputValue() === "4215", "非10ms时长未阻止导出");
        await byId("field-duration").press("Escape");
        assert(await byId("field-duration").inputValue() === "4210", "Esc未恢复合法过渡时长");

        const beforeReload = await project();
        await app.reload();
        assert(same(await project(), beforeReload), "重载改变了肩部参数或连接");
        await app.locator("#project-menu summary").click();
        const [download] = await Promise.all([app.waitForEvent("download"), byId("save-project").click()]);
        assert(download.suggestedFilename().endsWith(".roban.json"), "下载的不是工程文件");
        const stream = await download.createReadStream();
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const exported = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        assert(same(exported, beforeReload), "导出工程丢失肩部积木或参数");
        const imported = {...exported, name: "取物准备导入回归"};
        await importProject(imported, "grasp-roundtrip.roban.json");
        assert(same(await project(), imported), "工程文件导入未保留肩部动作");

        const legacy = await app.evaluate(() => {
            const group = window.RobanCourseGroups.sections.flatMap(section => section.entries)
                .find(entry => entry.courseId === "track_bodyhub_hands_up");
            const original = window.RobanPresets.presets.find(action => action.id === "bodyhub_hands_up");
            const p = {version: 1, name: "旧举手转换回归", modules: [], actions: [
                {id: "copied_hands_up_random_4821", name: "复制的举手轨迹", tracks: structuredClone(original.tracks)}
            ], nodes: [
                {id: "legacy_start", type: "start", params: {}, x: 40, y: 80},
                {id: "legacy_group_call", type: "call_module", params: {module_id: "legacy_group"}, x: 236, y: 80},
                {id: "legacy_action_call", type: "call_action", params: {action_id: "copied_hands_up_random_4821"}, x: 432, y: 80}
            ], edges: [{from: "legacy_start", to: "legacy_group_call"}, {from: "legacy_group_call", to: "legacy_action_call"}]};
            window.RobanCourseGroups.include(p.modules, group, () => "legacy_group");
            return p;
        });
        await importProject(legacy, "legacy-hands-up.roban.json");
        for (const id of ["legacy_group_call", "legacy_action_call"]) {
            await cards(id).click();
            assert(await byId("convert-grasp").isVisible(), "旧举手调用没有显示转换入口：" + id);
            await byId("convert-grasp").click();
            const converted = await project();
            assert(converted.nodes.find(node => node.id === id)?.type === "prepare_grasp", "转换丢失节点ID：" + id);
            assert(same(converted.edges, legacy.edges) && same(converted.actions, legacy.actions) &&
                same(converted.modules, legacy.modules), "转换修改了连线或原始动作定义：" + id);
            const other = id === "legacy_group_call" ? "legacy_action_call" : "legacy_group_call";
            assert(same(converted.nodes.find(node => node.id === other), legacy.nodes.find(node => node.id === other)),
                "转换影响了另一个调用");
            await byId("undo").click();
            assert(same(await project(), legacy), "撤销未恢复旧举手调用：" + id);
        }
        await byId("tab-groups").click();
        await button("插入举手 · 取物准备").click();
        await byId("grasp-arm").selectOption("left");
        await app.screenshot({path: "/tmp/roban_grasp_prepare_ui.png", fullPage: true});
        assert(!robotCommands.length, "测试尝试提交了机器人命令");
        assert(!errors.length, errors.join("\n"));
        return "可调肩部举手、左右镜像、独立参数、校验、工程往返与旧调用转换/撤销通过";
    } finally {
        await context.close();
    }
}
