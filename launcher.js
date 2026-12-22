// Keeps a unity-tests command at a fixed place, running the CLI of the extension version that's installed.
const fs = require('fs');
const os = require('os');
const path = require('path');

const LAUNCHER_DIR = path.join(os.homedir(), '.unity-tests');

// Only the script holds a path, because cmd misreads accented characters in a batch file.
const WINDOWS_COMMAND = '@node "%~dp0launch.cjs" %*\r\n';
const SHELL_COMMAND = '#!/bin/sh\nexec node "$(dirname "$0")/launch.cjs" "$@"\n';

function launchScript(cliPath) {
    return `// Written by the Test Explorer for Unity extension each time it starts.
const cli = ${JSON.stringify(cliPath)};
if (!require('fs').existsSync(cli)) {
    console.error('unity-tests: the extension has moved or was removed. Open a Unity project in VS Code to fix this.');
    process.exit(2);
}
process.argv[1] = cli;
require('module').runMain();
`;
}

/** Writes the command into `dir`, leaving files that are already right alone. */
function writeLauncher(cliPath, dir = LAUNCHER_DIR) {
    fs.mkdirSync(dir, { recursive: true });
    const files = { 'launch.cjs': launchScript(cliPath), 'unity-tests.cmd': WINDOWS_COMMAND, 'unity-tests': SHELL_COMMAND };
    for (const [name, text] of Object.entries(files)) {
        const file = path.join(dir, name);
        if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) continue;
        fs.writeFileSync(file, text, { mode: 0o755 });
    }
}

module.exports = { LAUNCHER_DIR, writeLauncher };
