const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { writeLauncher } = require('../launcher');
const { version } = require('../package.json');

const CLI = path.join(__dirname, '..', 'cli.js');

function tempDir(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return path.join(root, 'José space');
}

function launch(dir, ...args) {
    const windows = process.platform === 'win32';
    const command = path.join(dir, windows ? 'unity-tests.cmd' : 'unity-tests');
    return windows
        ? spawnSync(`"${command}" ${args.join(' ')}`, { shell: true, encoding: 'utf8' })
        : spawnSync(command, args, { encoding: 'utf8' });
}

test('the launcher runs the CLI and passes on its arguments and exit code', t => {
    const dir = tempDir(t);
    writeLauncher(CLI, dir);
    const ok = launch(dir, '--version');
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, new RegExp(`unity-tests ${version.replace(/\./g, '\\.')}`));
    assert.strictEqual(launch(dir, '--nonsense').status, 2);
});

test('the launcher follows an update, and says so when the extension is gone', t => {
    const dir = tempDir(t);
    writeLauncher(path.join(dir, 'old', 'cli.js'), dir);
    const gone = launch(dir, '--version');
    assert.strictEqual(gone.status, 2);
    assert.match(gone.stderr, /Open a Unity project in VS Code/);

    writeLauncher(CLI, dir);
    assert.strictEqual(launch(dir, '--version').status, 0);
});
