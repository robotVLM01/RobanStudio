// Run with playwright-cli against the local workbench. No robot or model is used.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const loop = app.locator(".rg-card.rg-repeat");
    const count = loop.locator(".rg-count");
    const add = loop.locator(":scope > .rg-flow > .rg-branch > .rg-flow-add");
    const condition = loop.locator(".rg-condition");
    const yes = loop.locator(".rg-if_bool > [data-branch=body]");
    const no = loop.locator(".rg-if_bool > [data-branch=otherwise]");
    const code = () => app.locator(".flow-line").innerText();
    const errors = [], downloads = [], dialogs = [];
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("download", d => downloads.push(d.suggestedFilename()));
        app.on("dialog", async d => { dialogs.push(d.message()); await d.dismiss(); });
        await app.goto(page.url());
        await byId("tab-blocks").click();
        await button("插入循环").click();
        await byId("export-python").click();
        assert(dialogs.length === 1 && dialogs[0].includes("空循环") && !downloads.length, "空循环未先提示");
        const before = await project();
        await app.locator(".rg-card.rg-call_module").dragTo(loop.locator(".rg-branch"));
        const moved = await project();
        assert(moved.nodes.length === 2 && moved.edges[0].to === moved.nodes[1].id &&
            moved.nodes[1].params.body[0].params.module_id === "shake_head_demo", "移入后主链或原动作丢失");
        await byId("undo").click();
        assert(JSON.stringify(await project()) === JSON.stringify(before), "撤销移动未恢复原内容");
        await byId("redo").click();
        await count.fill("3");
        await add.click();
        assert(await byId("flow-destination").count() === 1, "编辑次数吞掉了下一次点击");
        await button("插入等待").click();
        await byId("field-duration").fill("720");
        await button("上移").click();
        assert((await project()).nodes[1].params.body[0].params.duration_ms === 720, "循环内上移或参数提交失败");
        await button("下移").click();
        await button("移到主程序").click();
        assert((await project()).nodes[2].params.duration_ms === 720, "移出后等待参数丢失");

        await app.locator("#project-menu summary").click();
        await byId("new-project").click();
        await button("插入循环与条件示例").click();
        assert(await byId("flow-source").inputValue() === "iteration" && (await code()).includes("if turn_1 == 1:"),
            "示例没有定位到轮次判断");
        assert((await yes.innerText()).includes("第 1 轮") && (await no.innerText()).includes("第 2–3 轮"),
            "分支未标明实际轮次");
        await count.fill("5");
        await condition.click();
        assert((await no.innerText()).includes("第 2–5 轮") && await byId("flow-source").isVisible(), "新次数未更新分支范围");
        await byId("flow-operator").selectOption("!=");
        await byId("flow-threshold").fill("2");
        await yes.locator(".rg-flow-item").click();
        assert(await byId("field-module").isVisible() && (await yes.innerText()).includes("第 1、3–5 轮"), "改阈值后无法选中动作");
        await condition.click();
        await byId("flow-source").selectOption("number");
        await byId("flow-threshold").fill("-0.25");
        await byId("flow-threshold").press("Enter");
        assert((await code()).includes('read_number(u"/distance", 1000 / 1000.0) < -0.25'), "数值判断编译不一致");
        await byId("flow-source").selectOption("bool");
        await byId("flow-expected").selectOption("false");
        await app.locator(".flow-sampling summary").click();
        await byId("flow-consecutive").fill("3");
        await byId("flow-consecutive").press("Enter");
        assert((await code()).includes("3, 3, expected=False"), "连续为假的判断和采样上限不一致");
        await button("插入等待").dragTo(yes.locator(".rg-flow-add"));
        await yes.locator(".rg-flow-item").last().dragTo(no.locator(".rg-flow-add"));
        assert(await yes.locator(".rg-flow-item").count() === 1 && await no.locator(".rg-flow-item").count() === 2,
            "跨分支移动丢失积木");
        await button("收起循环").click();
        assert(await count.inputValue() === "5" && !await condition.count(), "收起后次数或内容有误");
        await button("添加到循环内").click();
        await button("插入同步姿态").click();
        assert(await loop.locator(".rg-inner-selected.rg-pose").isVisible(), "未展开定位到新步骤");
        await count.fill("0");
        await byId("export-python").click();
        assert(!downloads.length && await count.inputValue() === "0", "无效次数没有阻止导出");
        await app.keyboard.press("Escape");
        assert(await count.inputValue() === "5", "取消编辑未恢复次数");
        const saved = await project();
        assert(saved.version === 2, "新流程应使用新版工程文件");
        await app.reload();
        assert(JSON.stringify(await project()) === JSON.stringify(saved), "重新载入后流程发生变化");
        assert(!errors.length, errors.join("\n"));
        return "循环、条件、跨区域拖放、编辑、Python 定位与重载通过";
    } finally {
        await context.close();
    }
}
