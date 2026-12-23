// With backend/server.py running, use playwright-cli open http://127.0.0.1:8765/
// then playwright-cli run-code --filename=tests/agent_send.js
async page => {
    const app = await page.context().browser().newPage({viewport: {width: 1101, height: 600}});
    const button = name => app.getByRole("button", {name, exact: true});
    const send = button("发送");
    const task = app.locator(".agent-intent");
    const prompt = "等待半秒";
    const requests = [];
    let model = "";
    async function checkSend(enabled) {
        await send.waitFor();
        const {width, height} = app.viewportSize();
        const box = await send.boundingBox();
        if (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height ||
            await send.isEnabled() !== enabled) throw Error("发送按钮位置或状态异常");
    }
    try {
        app.setDefaultTimeout(5000);
        await app.route("**/api/model-settings", route => {
            if (route.request().method() === "POST") model = route.request().postDataJSON().model || "";
            return route.fulfill({json: {baseUrl: "http://localhost/v1", model, hasKey: !!model, source: model ? "page" : "none"}});
        });
        await app.route("**/api/modules/generate/stream", route => {
            requests.push(route.request().postDataJSON().description);
            return route.fulfill({contentType: "application/x-ndjson", body: '{"type":"error","message":"模拟失败"}\n'});
        });
        await app.goto(page.url() === "about:blank" ? "http://127.0.0.1:8765/" : page.url());
        await button("AI 构建器").click();
        await button("设置模型").waitFor();
        await checkSend(false);
        await task.fill(prompt);
        await checkSend(true);
        await send.click();
        const settings = app.locator("#model-settings-panel");
        await settings.getByLabel("模型 ID", {exact: true}).fill("long-model-name-".repeat(8));
        await settings.getByLabel("API Key", {exact: true}).fill("test-only");
        await button("保存设置").click();
        await settings.getByRole("status").filter({hasText: "生效"}).waitFor();
        await settings.getByRole("button", {name: "关闭", exact: true}).click();
        if (requests.length || await task.inputValue() !== prompt) throw Error("配置模型时误发或丢失了输入");
        await checkSend(true);
        await send.click();
        await app.getByText("模拟失败", {exact: true}).waitFor();
        if (requests.length !== 1 || requests[0] !== prompt || await task.inputValue() !== prompt)
            throw Error("请求次数、任务内容或失败后的输入异常");
        await checkSend(true);

        // The first request is based on 1200 ms. Undo while it is waiting for
        // a response. Discarding it must start the next request from 500 ms.
        const bases = [];
        await app.route("**/api/modules/generate/stream", async route => {
            const {currentProgram} = route.request().postDataJSON();
            const wait = currentProgram.steps.find(step => step.type === "wait");
            bases.push(wait.params.duration_ms);
            wait.params.duration_ms = 900;
            if (bases.length === 1) await button("撤销").click();
            const result = {type: "result", draft: currentProgram};
            return route.fulfill({contentType: "application/x-ndjson", body: JSON.stringify(result) + "\n"});
        });
        await task.fill("");
        await app.locator("#back-to-properties").click();
        await app.locator("#tab-blocks").click();
        await button("插入等待").click();
        const duration = app.locator("#field-duration");
        await duration.fill("1200");
        await duration.press("Enter");
        await button("AI 构建器").click();
        await app.getByLabel("生成内容", {exact: true}).selectOption("revise");
        await task.fill("改为 900 ms");
        await send.click();
        await button("用当前画布重建").waitFor();
        if (await button("替换主程序").isVisible()) throw Error("过期草稿仍可替换主程序");
        await button("放弃草稿").click();
        await task.fill("改为 900 ms");
        await send.click();
        await button("替换主程序").waitFor();
        const diff = await app.locator(".agent-diff-lines").last().innerText();
        if (bases.join(",") !== "1200,500" || !diff.includes("− 3") || !diff.includes("500 ms"))
            throw Error("修改基准或步骤编号没有跟随最新画布");
        await button("替换主程序").click();
        if (await duration.inputValue() !== "900") throw Error("未定位到修改的等待步骤");
        return "模型设置、失败重试、过期草稿与主程序修订通过";
    } finally {
        await app.close();
    }
}
