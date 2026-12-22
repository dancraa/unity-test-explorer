const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { isProcessAlive } = require('../lock');
const { TestWorker, withProductName } = require('../worker');

const SETTINGS = '%YAML 1.1\nPlayerSettings:\n  companyName: Me\n  productName: My Game\n  defaultCursor: {fileID: 0}\n';

function tempWorker(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const worker = new TestWorker(path.join(root, 'Game'));
    fs.mkdirSync(worker.stateDir, { recursive: true });
    return worker;
}

test('renames only the product, whatever its name looks like', () => {
    assert.strictEqual(withProductName(SETTINGS, 'Game-TestWorker'), SETTINGS.replace('My Game', '"Game-TestWorker"'));
    const wrapped = SETTINGS.replace('My Game', '"A very long name\n    that continues"');
    assert.strictEqual(withProductName(wrapped, 'X'), SETTINGS.replace('My Game', '"X"'));
    assert.strictEqual(withProductName(SETTINGS, '$& "quoted"').includes('productName: "$& \\"quoted\\""'), true);
});

test('refuses to separate saves with binary settings', () => {
    assert.throws(() => withProductName('\u0000binary', 'X'), /Force Text/);
});

test('refuses to start without memory, or waits for it', async t => {
    const worker = tempWorker(t);
    worker.freeMemoryGb = () => 1;
    const refused = await worker.run({ onEvent: () => {} });
    assert.match(refused.message, /1\.0 GB/);

    const cancellation = { isCancellationRequested: false };
    const waiting = await worker.run({
        wait: true,
        cancellation,
        onEvent: () => {},
        onStatus: text => {
            assert.match(text, /Waiting for more/);
            cancellation.isCancellationRequested = true;
        },
    });
    assert.strictEqual(waiting.type, 'cancelled');
    assert.strictEqual(worker.lock.read(), null);
});

test('remembers the last failures, and the ones an interrupted run did not reach', t => {
    const worker = tempWorker(t);
    assert.strictEqual(worker.readLastFailed(), null);

    worker.recordRun(new Map([['A', 'failed'], ['B', 'passed'], ['C', 'inconclusive'], ['D', 'skipped']]), true);
    assert.deepStrictEqual(worker.readLastFailed(), ['A', 'C']);

    worker.recordRun(new Map([['A', 'passed'], ['E', 'started']]), false);
    assert.deepStrictEqual(worker.readLastFailed(), ['E', 'C']);

    worker.recordRun(new Map([['E', 'passed']]), true);
    assert.deepStrictEqual(worker.readLastFailed(), []);
});

/** A worker whose Unity writes these events and then never exits. */
function hangingWorker(t, events) {
    const worker = tempWorker(t);
    worker.freeMemoryGb = () => 64;
    worker.findUnity = () => process.execPath;
    worker.sync = async () => null;
    worker.cleanupTimeoutMs = 200;
    worker.spawnUnity = exe => {
        const lines = events.map(event => `${JSON.stringify(event)}\n`).join('');
        const script = `require('fs').writeFileSync(process.argv[1], process.argv[2]); setInterval(() => {}, 1000);`;
        worker.fakeUnity = spawn(exe, ['-e', script, worker.eventsPath, lines], { stdio: 'ignore', detached: process.platform !== 'win32' });
        return worker.fakeUnity;
    };
    return worker;
}

const PASSED = [{ type: 'started', fullName: 'A' }, { type: 'test', fullName: 'A', status: 'passed' }];

test('keeps the results and stops Unity when it hangs after the last test', async t => {
    const worker = hangingWorker(t, [...PASSED, { type: 'testsFinished' }]);
    const results = [];
    const end = await worker.run({ onEvent: event => results.push(event.type) });
    assert.deepStrictEqual(end, { type: 'done', cleanupHung: true });
    assert.deepStrictEqual(results, ['started', 'test']);
    assert.deepStrictEqual(worker.readLastFailed(), []);
    assert.strictEqual(isProcessAlive(worker.fakeUnity.pid), false);
    assert.strictEqual(worker.lock.read(), null);
});

test('keeps waiting while tests are still to come', async t => {
    const worker = hangingWorker(t, PASSED);
    const cancellation = { isCancellationRequested: false };
    setTimeout(() => { cancellation.isCancellationRequested = true; }, 2000);
    assert.strictEqual((await worker.run({ cancellation, onEvent: () => {} })).type, 'cancelled');
});
