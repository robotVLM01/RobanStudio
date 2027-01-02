// Real browser regression with mocked robot status; never connects to a robot.
async page => {
    const context = await page.context().browser().newContext({viewport: {width: 1366, height: 900}});
    const app = await context.newPage();
    const byId = id => app.locator('#robot-' + id);
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const errors = [];
    let status = {configured: true, state: 'completed', connected: true, target: 'lemon@robot.local:22',
        host: 'robot.local', user: 'lemon', port: 22, jobId: 'job-1', runId: 'job-1', projectHash: 'a'.repeat(64),
        codeHash: 'b'.repeat(64), nodeId: null, logs: ['sample 1 True', 'sample 2 False'],
        evidenceDir: '/home/lemon/.local/share/robanstudio/jobs/job-1',
        logPath: '/home/lemon/.local/share/robanstudio/jobs/job-1/output.log',
        eventsPath: '/home/lemon/.local/share/robanstudio/jobs/job-1/events.jsonl',
        metadataPath: '/home/lemon/.local/share/robanstudio/jobs/job-1/metadata.json',
        codePath: '/home/lemon/.local/share/robanstudio/jobs/job-1/program.py', evidenceComplete: true,
        progress: {event: 'step', nodeId: 'condition', path: ['body', '0'], iterations: [2]},
        decision: {event: 'sample', conditionId: 'red-ball', path: ['body', '0'], iterations: [2],
            sample: 2, samples: 5, value: false, expected: true, hits: 0, consecutive: 2,
            parameters: {topic: '/camera/color/image_raw', min_area: 180}}};
    try {
        app.setDefaultTimeout(5000);
        app.on('pageerror', error => errors.push(error.message));
        await app.route('**/api/status', route => route.fulfill({json: status}));
        await app.goto(page.url());
        await byId('settings').click();
        await byId('trace').waitFor({state: 'visible'});
        await byId('trace').locator('summary').click();
        assert((await byId('task').innerText()).includes('job-1') && (await byId('task').innerText()).includes('b'.repeat(64)), '任务或代码版本缺失');
        assert((await byId('decision').innerText()).includes('False') && (await byId('decision').innerText()).includes('连续命中 0/2'), '原始值或计数未显示');
        assert((await byId('progress').innerText()).includes('循环轮次 2'), '循环上下文缺失');
        assert((await byId('parameters').innerText()).includes('/camera/color/image_raw'), '实际参数缺失');
        assert((await byId('evidence').innerText()).includes('/job-1/events.jsonl'), '完整事件路径缺失');
        status = {...status, state: 'failed', decision: {...status.decision, event: 'condition_error', errorType: 'RuntimeError', error: '<img src=x onerror=alert(1)>'}, evidenceErrors: ['disk full'], evidenceComplete: false};
        await byId('decision').filter({hasText: 'RuntimeError'}).waitFor();
        assert((await byId('decision').innerText()).includes('<img src=x'), '异常原文没有保留');
        assert(await byId('decision').locator('img').count() === 0, '机器人输出被解析为HTML');
        assert((await byId('evidence-warning').innerText()).includes('disk full'), '落盘失败没有显示');
        status = {configured: true, connected: true, state: 'idle', logs: [], host: 'robot.local', user: 'lemon', port: 22};
        await byId('trace').waitFor({state: 'hidden'});
        assert(await byId('decision').textContent() === '' && await byId('evidence').textContent() === '', '旧任务内容残留');
        assert(!errors.length, errors.join('\n'));
        return '任务版本、参数、逐次判断、嵌套上下文、日志路径和异常文本显示通过';
    } finally {
        await context.close();
    }
}
