// Run with playwright-cli on the local workbench, like studio_editing.js.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 768}});
    const app = await context.newPage();
    const button = name => app.getByRole("button", {name, exact: true});
    const click = name => button(name).click();
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const cards = app.locator(".rg-card");
    const code = () => app.locator("#code-pane").textContent();
    async function connect(from, to) {
        await cards.nth(from).locator(".rg-out").click();
        await cards.nth(to).locator(".rg-in").click();
    }
    try {
        app.setDefaultTimeout(4000);
        await app.goto(page.url());
        await app.locator("#project-menu summary").click();
        await click("新建工程");
        await click("插入动作组 点头");
        await click("插入举手 · 取物准备");
        await click("插入动作组 鞠躬");
        await connect(0, 2);
        await connect(2, 1);
        await connect(1, 3);
        await click("适应画布");
        const baseline = await code();
        const wires = app.locator(".rg-wire-hit");
        const points = await wires.evaluateAll(paths => paths.map(path => {
            const mid = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
            const targets = document.elementsFromPoint(mid.x, mid.y).filter(t => t.matches(".rg-wire-hit"));
            return {x: mid.x, y: mid.y, label: path.getAttribute("aria-label"), visible: targets.length === 1 && targets[0] === path};
        }));
        assert(points.length === 3, "换线后的连接数量有误");
        for (const {x, y, label, visible} of points) {
            assert(visible, "连线中点重叠 " + label);
            await app.mouse.click(x, y);
            const selected = app.locator(".rg-chosen .rg-wire-hit");
            assert(await selected.getAttribute("aria-label") === label, "选错了连线");
            assert(await app.locator(".rg-endpoint").count() === 2, "没有标亮两端");
            await app.locator(".rg-cut").click();
            assert(await wires.count() === 2, "未能断开连接");
            await click("撤销");
            assert(await code() === baseline, "撤销断线后脚本改变");
        }
        await connect(3, 1);
        assert((await app.locator("#toast").innerText()).includes("鞠躬 → 点头") && await code() === baseline, "成环处理异常");

        await app.locator("#tab-blocks").click();
        for (let i = 4; i < 36; i++) await click("插入等待");
        const visible = () => cards.evaluateAll(elements => {
            const bounds = document.querySelector(".rg-viewport").getBoundingClientRect();
            return elements.filter(el => {
                const r = el.getBoundingClientRect();
                return r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom;
            }).map(el => el.dataset.nodeId);
        });
        assert((await visible()).includes(await cards.last().getAttribute("data-node-id")), "新积木在画布外");
        await click("适应画布");
        assert((await visible()).length === 36, "概览未显示完整程序");
        return "换线、断开、撤销、成环与长画布通过";
    } finally {
        await context.close();
    }
}
