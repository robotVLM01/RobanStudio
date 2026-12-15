// With backend/server.py running, use playwright-cli open about:blank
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
        await app.goto("http://127.0.0.1:8765/");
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
    } finally {
        await app.close();
    }
}
