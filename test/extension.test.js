const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const childProcess = require('node:child_process');

function createVscodeMock(initialConfig = {}) {
    const registeredCommands = new Map();
    const infoMessages = [];
    const errorMessages = [];
    const warningMessages = [];
    const statusBarItems = [];

    const mockVscode = {
        StatusBarAlignment: { Left: 1, Right: 2 },
        Uri: {
            parse: (value) => ({ toString: () => value }),
            file: (fsPath) => ({ fsPath })
        },
        env: {
            openExternal: () => Promise.resolve(true)
        },
        extensions: {
            getExtension: () => null
        },
        workspace: {
            getConfiguration: () => ({
                get: (key, defaultValue) => (key in initialConfig ? initialConfig[key] : defaultValue)
            })
        },
        window: {
            createStatusBarItem: (alignment, priority) => {
                const item = {
                    alignment,
                    priority,
                    text: '',
                    tooltip: '',
                    command: '',
                    shown: false,
                    show() { this.shown = true; },
                    dispose() {}
                };
                statusBarItems.push(item);
                return item;
            },
            showInformationMessage: (msg) => {
                infoMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showErrorMessage: (msg) => {
                errorMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showWarningMessage: (msg) => {
                warningMessages.push(msg);
                return Promise.resolve(undefined);
            }
        },
        commands: {
            registerCommand: (id, handler) => {
                registeredCommands.set(id, handler);
                return { dispose: () => registeredCommands.delete(id) };
            }
        }
    };

    return {
        mockVscode,
        registeredCommands,
        infoMessages,
        errorMessages,
        warningMessages,
        statusBarItems
    };
}

function loadExtensionWithMocks(vscodeMock, execStub) {
    const originalLoad = Module._load;
    const originalExec = childProcess.exec;

    childProcess.exec = execStub || ((_cmd, _opts, cb) => {
        if (typeof _opts === 'function') _opts(null, '', '');
        else if (typeof cb === 'function') cb(null, '', '');
    });

    Module._load = function (request, parent, isMain) {
        if (request === 'vscode') {
            return vscodeMock;
        }
        return originalLoad.apply(this, arguments);
    };

    const extPath = require.resolve('../extension.js');
    delete require.cache[extPath];
    const ext = require('../extension.js');

    const restore = () => {
        Module._load = originalLoad;
        childProcess.exec = originalExec;
        delete require.cache[extPath];
    };

    return { ext, restore };
}

describe('Conflict Scream extension', () => {
    let tempDir;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conflict-scream-test-'));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('includes all expected default sound files on disk', () => {
        const { mockVscode } = createVscodeMock();
        const { ext, restore } = loadExtensionWithMocks(mockVscode);
        try {
            const expectedEvents = ['conflict', 'success', 'fetch', 'checkout', 'push', 'commit'];
            assert.deepEqual(Object.keys(ext.SOUND_EVENTS), expectedEvents);
            for (const eventName of expectedEvents) {
                const filePath = ext.SOUND_EVENTS[eventName].defaultPath;
                assert.equal(fs.existsSync(filePath), true, `Missing sound file: ${filePath}`);
            }
        } finally {
            restore();
        }
    });

    it('builds OS-specific play commands and escapes Windows single quotes', () => {
        const { mockVscode } = createVscodeMock();
        const { ext, restore } = loadExtensionWithMocks(mockVscode);
        try {
            assert.equal(ext.buildPlayCommand('/tmp/a.mp3', 'darwin'), 'afplay "/tmp/a.mp3"');

            const winCmd = ext.buildPlayCommand("C:\\Users\\O'Brien\\fahhhhh.mp3", 'win32');
            assert.match(winCmd, /powershell -NoProfile -NonInteractive/);
            assert.match(winCmd, /PresentationCore/);
            assert.match(winCmd, /O''Brien/);

            const linuxCmd = ext.buildPlayCommand('/tmp/a.mp3', 'linux');
            assert.match(linuxCmd, /mpg123 -q "\/tmp\/a\.mp3"/);
            assert.match(linuxCmd, /ffplay/);
            assert.match(linuxCmd, /paplay/);
        } finally {
            restore();
        }
    });

    it('detects MERGE_HEAD, REBASE_HEAD, and CHERRY_PICK_HEAD conflicts', () => {
        const { mockVscode } = createVscodeMock();
        const { ext, restore } = loadExtensionWithMocks(mockVscode);
        try {
            assert.equal(ext.hasActiveConflict(tempDir), false);

            for (const marker of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD']) {
                const markerPath = path.join(tempDir, marker);
                fs.writeFileSync(markerPath, 'deadbeef\n');
                assert.equal(ext.hasActiveConflict(tempDir), true, `${marker} should trigger conflict`);
                fs.unlinkSync(markerPath);
                assert.equal(ext.hasActiveConflict(tempDir), false);
            }
        } finally {
            restore();
        }
    });

    it('resolves custom sound paths when present and falls back to defaults otherwise', () => {
        const customFile = path.join(tempDir, 'custom.mp3');
        fs.writeFileSync(customFile, 'fake-mp3');

        const { mockVscode } = createVscodeMock({
            customSounds: {
                conflict: customFile,
                push: path.join(tempDir, 'does-not-exist.mp3')
            },
            enableFetch: false
        });
        const { ext, restore } = loadExtensionWithMocks(mockVscode);
        try {
            const config = mockVscode.workspace.getConfiguration('conflict-scream');
            assert.equal(ext.resolveSoundPath('conflict', config), customFile);
            assert.equal(ext.resolveSoundPath('push', config), ext.SOUND_EVENTS.push.defaultPath);
            assert.equal(ext.isEventEnabled('fetch', config), false);
            assert.equal(ext.isEventEnabled('commit', config), true);
            assert.throws(() => ext.resolveSoundPath('unknown', config), /Unknown sound event/);
        } finally {
            restore();
        }
    });

    it('persists mute state in globalState, updates status bar, and gates sound playback', async () => {
        const executedCommands = [];
        const { mockVscode, registeredCommands, infoMessages, errorMessages, statusBarItems } = createVscodeMock();
        const { ext, restore } = loadExtensionWithMocks(mockVscode, (cmd, opts, cb) => {
            if (/^(afplay|powershell|mpg123)/.test(cmd)) {
                executedCommands.push(cmd);
            }
            if (typeof opts === 'function') opts(null, '', '');
            else if (typeof cb === 'function') cb(null, '', '');
        });

        try {
            const store = new Map([['conflictScream.isMuted', true]]);
            const context = {
                subscriptions: [],
                globalState: {
                    get: (key, fallback) => (store.has(key) ? store.get(key) : fallback),
                    update: async (key, value) => { store.set(key, value); }
                }
            };

            ext.activate(context);

            assert.equal(statusBarItems.length, 1);
            assert.equal(statusBarItems[0].shown, true);
            assert.equal(statusBarItems[0].text, '$(mute) Scream Off');
            assert.equal(statusBarItems[0].command, 'conflict-scream.toggleMute');

            // Muted: test command shows toast but does not execute audio command
            registeredCommands.get('conflict-scream.testScream')();
            assert.equal(executedCommands.length, 0);
            assert.equal(errorMessages.length, 1);

            // Toggle mute -> unmuted
            await registeredCommands.get('conflict-scream.toggleMute')();
            assert.equal(store.get('conflictScream.isMuted'), false);
            assert.equal(statusBarItems[0].text, '$(unmute) Scream On');
            assert.match(infoMessages[0], /unmuted/);

            // Unmuted: test commands execute audio playback
            registeredCommands.get('conflict-scream.testPush')();
            assert.equal(executedCommands.length, 1);
            assert.match(executedCommands[0], /kids-saying-yay-sound-effect_3\.mp3/);

            ext.deactivate();
        } finally {
            restore();
        }
    });

    it('detects real git commit, push, checkout, merge conflict, and conflict resolution', async () => {
        const remoteDir = path.join(tempDir, 'remote.git');
        const repoDir = path.join(tempDir, 'repo');
        const git = (args, cwd = repoDir) => childProcess.execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

        childProcess.execFileSync('git', ['init', '--bare', remoteDir], { stdio: 'pipe' });
        childProcess.execFileSync('git', ['clone', remoteDir, repoDir], { stdio: 'pipe' });
        git(['config', 'user.name', 'Test User']);
        git(['config', 'user.email', 'test@example.com']);
        git(['config', 'advice.detachedHead', 'false']);
        git(['checkout', '-B', 'main']);

        fs.writeFileSync(path.join(repoDir, 'file.txt'), 'line 1\n');
        git(['add', 'file.txt']);
        git(['commit', '-m', 'initial']);
        git(['push', '-u', 'origin', 'main']);

        const playedSounds = [];
        const originalExec = childProcess.exec;
        const { mockVscode } = createVscodeMock();

        mockVscode.extensions.getExtension = (id) => {
            if (id !== 'vscode.git') return null;
            return {
                activate: async () => ({
                    getAPI: () => ({
                        repositories: [{ rootUri: { fsPath: repoDir } }],
                        onDidOpenRepository: () => ({ dispose: () => {} })
                    })
                })
            };
        };

        const { ext, restore } = loadExtensionWithMocks(mockVscode, (cmd, opts, cb) => {
            if (/^(afplay|powershell|mpg123)/.test(cmd)) {
                playedSounds.push(cmd);
                if (typeof opts === 'function') opts(null, '', '');
                else if (typeof cb === 'function') cb(null, '', '');
                return;
            }
            return originalExec(cmd, opts, cb);
        });

        const context = {
            subscriptions: [],
            globalState: {
                get: () => false,
                update: async () => {}
            }
        };

        const waitForSound = async (pattern, timeoutMs = 4000) => {
            const start = Date.now();
            while (Date.now() - start < timeoutMs) {
                if (playedSounds.some((s) => pattern.test(s))) return;
                await new Promise((r) => setTimeout(r, 100));
            }
            assert.fail(`Timed out waiting for sound matching ${pattern}. Captured: ${JSON.stringify(playedSounds)}`);
        };

        try {
            ext.activate(context);
            // Wait for watchRepo's 2000ms ready delay
            await new Promise((r) => setTimeout(r, 2300));

            // 1. Commit
            fs.writeFileSync(path.join(repoDir, 'file.txt'), 'main change 1\n');
            git(['add', 'file.txt']);
            git(['commit', '-m', 'main commit']);
            await waitForSound(/-click-nice_1\.mp3/);

            // 2. Push
            git(['push', 'origin', 'main']);
            await waitForSound(/kids-saying-yay-sound-effect_3\.mp3/);

            // 3. Checkout new branch from initial commit to set up a conflict
            const initialSha = git(['rev-list', '--max-parents=0', 'HEAD']);
            git(['checkout', '-b', 'feature', initialSha]);
            await waitForSound(/whoosh-6\.mp3/);

            // 4. Merge conflict
            fs.writeFileSync(path.join(repoDir, 'file.txt'), 'feature conflicting change\n');
            git(['add', 'file.txt']);
            git(['commit', '-m', 'feature commit']);
            await waitForSound(/-click-nice_1\.mp3/);

            assert.throws(() => git(['merge', 'main']));
            await waitForSound(/fahhhhh\.mp3/);

            // 5. Resolve conflict & complete merge
            fs.writeFileSync(path.join(repoDir, 'file.txt'), 'resolved\n');
            git(['add', 'file.txt']);
            git(['commit', '--no-edit']);
            await waitForSound(/victoryff\.swf\.mp3/);
        } finally {
            context.subscriptions.forEach((s) => { try { s.dispose(); } catch {} });
            ext.deactivate();
            restore();
        }
    });
});
