// Run with playwright-cli on the local workbench, like studio_editing.js.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const byId = id => app.locator("#" + id);
    const button = name => app.getByRole("button", {name, exact: true});
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const project = () => app.evaluate(() => JSON.parse(sessionStorage.getItem("robanstudio.project.v1")));
    const names = async () => (await project()).actions.map(action => action.name);
    const errors = [];
    try {
        app.setDefaultTimeout(5000);
        app.on("pageerror", error => errors.push(error.message));
        app.on("dialog", async dialog => { errors.push("unexpected dialog: " + dialog.message()); await dialog.dismiss(); });
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await button("新建工程").click();
        await byId("tab-actions").click();
        assert(await button("删除轨迹 低头").count() === 0 && await button("从工程移除轨迹副本 低头").count() === 0,
            "内置预设不应显示删除按钮");

        await button("新建轨迹").click();
        await app.locator(".ra-dialog .ra-name").fill("临时删除轨迹");
        await button("保存轨迹").click();
        assert((await names()).includes("临时删除轨迹"), "新建轨迹未保存到工程");
        await button("删除轨迹 临时删除轨迹").click();
        assert(!(await names()).includes("临时删除轨迹"), "删除按钮未移除工程轨迹");
        assert((await byId("toast").innerText()).includes("已删除轨迹"), "删除后没有提示");
        await byId("undo").click();
        assert((await names()).includes("临时删除轨迹"), "撤销未恢复被删轨迹");

        await button("插入轨迹 临时删除轨迹（1 个关节）").click();
        assert((await project()).nodes.some(node => node.type === "call_action"), "插入轨迹未生成调用积木");
        await button("删除轨迹 临时删除轨迹").click();
        assert((await names()).includes("临时删除轨迹") && (await byId("toast").innerText()).includes("仍在使用"),
            "仍被调用时删除轨迹应被阻止并说明原因");
        await byId("delete-block").click();
        await button("删除轨迹 临时删除轨迹").click();
        assert(!(await names()).includes("临时删除轨迹"), "移除调用后无法删除轨迹");

        await button("插入预设轨迹 低头（22 个关节）").click();
        assert(await button("从工程移除轨迹副本 低头").count() === 1, "工程内的预设副本缺少删除按钮");
        await button("从工程移除轨迹副本 低头").click();
        assert((await names()).includes("低头"), "仍被调用时不应移除预设副本");
        await byId("delete-block").click();
        await button("从工程移除轨迹副本 低头").click();
        assert(!(await names()).includes("低头"), "预设副本未从工程移除");
        assert(await button("插入预设轨迹 低头（22 个关节）").count() === 1, "移除副本后预设条目丢失");
        assert(!errors.length, errors.join("\n"));
        return "轨迹删除、引用保护、撤销与预设副本恢复通过";
    } finally {
        await context.close();
    }
}
