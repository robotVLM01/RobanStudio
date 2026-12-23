// playwright-cli open http://127.0.0.1:8765/
// playwright-cli run-code --filename=tests/studio_editing.js
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const project = tab => tab.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const downloads = [], errors = [];
    try {
        app.setDefaultTimeout(4000);
        app.on("download", item => downloads.push(item.suggestedFilename()));
        app.on("pageerror", error => errors.push(error.message));
        await app.addInitScript(() => {
            Object.defineProperty(navigator, "clipboard", {value: {writeText: text => { window.copied = text; }}});
        });
        await app.goto(page.url());
        await byId("project-name").fill("A 页练习");
        await app.getByRole("searchbox").click();
        await app.keyboard.type("test");
        assert(await app.getByRole("searchbox").inputValue() === "test", "改名吞掉搜索框的点击");
        await byId("tab-blocks").click();
        await button("插入等待").click();
        await byId("field-duration").fill("812");
        await button("插入关节转到").click();
        assert((await project(app)).nodes.at(-2).params.duration_ms === 812, "等待参数或首次插入丢失");
        const duration = byId("field-duration");
        await duration.fill("1250");
        for (let i = 0; i < 3; i++) await app.keyboard.press("ArrowUp");
        assert(await duration.inputValue() === "1280" && await duration.evaluate(el => el === document.activeElement),
            "方向键调整丢失焦点");
        await duration.fill("1235");
        await byId("export-python").click();
        await byId("copy-code").click();
        await app.keyboard.press("Control+s");
        assert(await duration.inputValue() === "1235" && await duration.evaluate(el => el === document.activeElement),
            "校验失败后未保留无效输入和焦点");
        assert((await byId("toast").innerText()).includes("1230"), "未提示邻近合法时长");
        assert(!await app.evaluate(() => window.copied), "复制了旧值");
        await byId("field-joint").selectOption("18");
        assert(await byId("field-joint").inputValue() === "22", "未提交的选择与当前关节不一致");
        await duration.press("Escape");
        assert(await duration.inputValue() === "1280", "Esc 没有恢复最后一次合法时长");
        await duration.fill("1240");
        await byId("copy-code").click();
        assert((await app.evaluate(() => window.copied)).includes("1240"), "复制未采用合法新值");
        assert(!downloads.length, "无效输入产生下载");
        await duration.fill("1530");
        await Promise.all([app.waitForEvent("download"), app.keyboard.press("Control+s")]);
        assert(downloads.length === 1 && (await project(app)).nodes.at(-1).params.duration_ms === 1530, "快捷保存未提交当前输入");
        await duration.fill("3210");
        await app.reload();
        assert((await project(app)).nodes.at(-1).params.duration_ms === 3210, "刷新丢失未失焦的合法值");

        const other = await context.newPage();
        await other.goto(app.url());
        await byId("project-name").fill("当前页");
        await byId("project-name").press("Enter");
        const otherName = other.locator("#project-name");
        await otherName.fill("另一页");
        await otherName.press("Enter");
        await Promise.all([app.reload(), other.reload()]);
        assert(await byId("project-name").inputValue() === "当前页" && await otherName.inputValue() === "另一页",
            "两个标签页的恢复副本相互覆盖");
        assert((await other.locator("#save-status").textContent()).includes("其他页"), "没有提示多页冲突");
        assert(!errors.length, errors.join("\n"));
        return "编辑、校验、复制、快捷下载、刷新与多页恢复通过";
    } finally {
        await context.close();
    }
}
