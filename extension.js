const vscode = require('vscode');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const MUTE_STATE_KEY = 'conflictScream.isMuted';
const CONFLICT_FILES = ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD'];
const WATCHED_FILES = new Set([...CONFLICT_FILES, 'FETCH_HEAD', 'HEAD', 'COMMIT_EDITMSG']);

const SOUND_EVENTS = {
    conflict: {
        defaultPath: path.join(__dirname, 'fahhhhh.mp3'),
        configKey: 'enableConflict'
    },
    success: {
        defaultPath: path.join(__dirname, 'victoryff.swf.mp3'),
        configKey: 'enableSuccess'
    },
    fetch: {
        defaultPath: path.join(__dirname, 'the-censor-beep-duck-bird.mp3'),
        configKey: 'enableFetch'
    },
    checkout: {
        defaultPath: path.join(__dirname, 'whoosh-6.mp3'),
        configKey: 'enableCheckout'
    },
    push: {
        defaultPath: path.join(__dirname, 'kids-saying-yay-sound-effect_3.mp3'),
        configKey: 'enablePush'
    },
    commit: {
        defaultPath: path.join(__dirname, '-click-nice_1.mp3'),
        configKey: 'enableCommit'
    }
};

let isMuted = false;
let statusBarItem = null;

function getCurrentCommit(repoPath) {
    return new Promise((resolve) => {
        exec('git rev-parse HEAD', { cwd: repoPath }, (err, stdout) => {
            resolve(err ? null : stdout.trim());
        });
    });
}

function getCurrentBranch(repoPath) {
    return new Promise((resolve) => {
        exec('git rev-parse --abbrev-ref HEAD', { cwd: repoPath }, (err, stdout) => {
            resolve(err ? null : stdout.trim());
        });
    });
}

/**
 * Returns the SHA the remote tracking branch points to (e.g. refs/remotes/origin/main).
 * @param {string} repoPath
 * @param {string | null} branch
 * @returns {Promise<string | null>}
 */
function getRemoteRef(repoPath, branch) {
    if (!branch) return Promise.resolve(null);
    return new Promise((resolve) => {
        exec(`git rev-parse refs/remotes/origin/${branch} 2>/dev/null`, { cwd: repoPath }, (err, stdout) => {
            resolve(err ? null : stdout.trim());
        });
    });
}

/**
 * Returns true if any conflict marker file exists in .git.
 * @param {string} gitDir
 * @returns {boolean}
 */
function hasActiveConflict(gitDir) {
    return CONFLICT_FILES.some((file) => fs.existsSync(path.join(gitDir, file)));
}

/**
 * Resolves the audio file path for an event, preferring a valid custom path from config.
 * @param {keyof typeof SOUND_EVENTS} eventName
 * @param {vscode.WorkspaceConfiguration} [config]
 * @returns {string}
 */
function resolveSoundPath(eventName, config) {
    const entry = SOUND_EVENTS[eventName];
    if (!entry) {
        throw new Error(`Unknown sound event: ${eventName}`);
    }
    if (config) {
        const customSounds = config.get('customSounds', {});
        const customPath = customSounds && typeof customSounds[eventName] === 'string'
            ? customSounds[eventName].trim()
            : '';
        if (customPath && fs.existsSync(customPath)) {
            return customPath;
        }
    }
    return entry.defaultPath;
}

/**
 * Checks whether a specific sound event is enabled in configuration.
 * @param {keyof typeof SOUND_EVENTS} eventName
 * @param {vscode.WorkspaceConfiguration} [config]
 * @returns {boolean}
 */
function isEventEnabled(eventName, config) {
    const entry = SOUND_EVENTS[eventName];
    if (!entry) return false;
    if (!config) return true;
    return config.get(entry.configKey, true);
}

/**
 * Builds the OS-specific shell command to play an audio file.
 * @param {string} soundPath
 * @param {NodeJS.Platform} [platform]
 * @returns {string}
 */
function buildPlayCommand(soundPath, platform = process.platform) {
    switch (platform) {
        case 'darwin':
            return `afplay "${soundPath}"`;
        case 'win32': {
            const psPath = soundPath.replace(/'/g, "''");
            // Prefer ffplay/vlc if installed; otherwise use WPF MediaPlayer (supports MP3/WAV natively)
            return `powershell -NoProfile -NonInteractive -Command "` +
                `$p = '${psPath}'; ` +
                `if (Get-Command ffplay -ErrorAction SilentlyContinue) { ffplay -nodisp -autoexit \\"$p\\" 2>$null } ` +
                `elseif (Get-Command vlc -ErrorAction SilentlyContinue) { vlc --play-and-exit --intf dummy \\"$p\\" 2>$null } ` +
                `else { try { Add-Type -AssemblyName PresentationCore; $mp = New-Object System.Windows.Media.MediaPlayer; $mp.Open([Uri]$p); $mp.Play(); Start-Sleep -Milliseconds 300; while ($mp.NaturalDuration.HasTimeSpan -and $mp.Position -lt $mp.NaturalDuration.TimeSpan) { Start-Sleep -Milliseconds 100 }; $mp.Close() } catch { (New-Object Media.SoundPlayer \\"$p\\").PlaySync() } }"`;
        }
        default:
            return `mpg123 -q "${soundPath}" || ffplay -nodisp -autoexit "${soundPath}" 2>/dev/null || paplay "${soundPath}" 2>/dev/null`;
    }
}

function playSound(soundPath) {
    if (isMuted) return;

    const command = buildPlayCommand(soundPath, process.platform);
    const env = process.platform === 'win32'
        ? process.env
        : { ...process.env, PATH: `/usr/bin:/usr/local/bin:/bin:${process.env.PATH || ''}` };

    exec(command, { env }, (error) => {
        if (error) console.error('[ConflictScream] Error playing sound:', error);
    });
}

function triggerEvent(eventName, level, message, options = {}) {
    const { force = false } = options;
    const config = vscode.workspace.getConfiguration('conflict-scream');

    if (!force && !isEventEnabled(eventName, config)) {
        return;
    }

    const soundPath = resolveSoundPath(eventName, config);
    playSound(soundPath);

    if (force || config.get('showNotifications', true)) {
        if (level === 'error') {
            vscode.window.showErrorMessage(message);
        } else {
            vscode.window.showInformationMessage(message);
        }
    }
}

function updateStatusBar() {
    if (!statusBarItem) return;
    if (isMuted) {
        statusBarItem.text = '$(mute) Scream Off';
        statusBarItem.tooltip = 'Conflict Scream is muted (click to unmute)';
    } else {
        statusBarItem.text = '$(unmute) Scream On';
        statusBarItem.tooltip = 'Conflict Scream is active (click to mute)';
    }
}

function ensureMpg123() {
    if (process.platform === 'linux' || (process.platform !== 'darwin' && process.platform !== 'win32')) {
        exec('which mpg123', (err) => {
            if (err) {
                const pkgManagers = [
                    'apt-get install -y mpg123',
                    'dnf install -y mpg123',
                    'pacman -S --noconfirm mpg123',
                    'zypper install -y mpg123'
                ];
                const tryInstall = (index) => {
                    if (index >= pkgManagers.length) {
                        vscode.window.showWarningMessage(
                            'Conflict Scream: Could not auto-install mpg123. Please install it manually for sound support on Linux.',
                            'How?'
                        ).then(choice => {
                            if (choice === 'How?') {
                                vscode.env.openExternal(vscode.Uri.parse('https://github.com/Shivam2704/conflict-scream#linux'));
                            }
                        });
                        return;
                    }
                    exec(`sudo ${pkgManagers[index]} 2>/dev/null`, (installErr) => {
                        if (installErr) {
                            tryInstall(index + 1);
                        } else {
                            console.log(`[ConflictScream] mpg123 installed via: ${pkgManagers[index]}`);
                        }
                    });
                };
                tryInstall(0);
            }
        });
    }
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    const log = (msg) => console.log(`[ConflictScream] ${msg}`);
    log('Activating...');

    isMuted = context.globalState.get(MUTE_STATE_KEY, false);

    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'conflict-scream.toggleMute';
    updateStatusBar();
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);

    ensureMpg123();

    const gitExtension = vscode.extensions.getExtension('vscode.git');
    if (!gitExtension) {
        log('vscode.git extension not found!');
    } else {
        gitExtension.activate().then(gitApi => {
            const api = gitApi.getAPI(1);
            log(`Git API ready. Repos found: ${api.repositories.length}`);

            const watchedPaths = new Set();

            const watchRepo = async (repo) => {
                const repoPath = repo.rootUri.fsPath;
                const gitDir = path.join(repoPath, '.git');

                if (watchedPaths.has(repoPath)) return;
                watchedPaths.add(repoPath);

                log(`Setting up watcher for: ${repoPath}`);

                let lastBranch = await getCurrentBranch(repoPath);
                let lastCommit = await getCurrentCommit(repoPath);
                let lastRemoteRef = await getRemoteRef(repoPath, lastBranch);
                let wasInConflict = hasActiveConflict(gitDir);

                log(`Initial state — branch: ${lastBranch}, commit: ${lastCommit}, remoteRef: ${lastRemoteRef}, conflict: ${wasInConflict}`);

                let ready = false;
                setTimeout(() => {
                    ready = true;
                    log('Ready!');
                }, 2000);

                const watchers = [];
                const isExactMatch = (f) => WATCHED_FILES.has(f) && !f.endsWith('.lock');

                let headDebounce = null;
                let fetchDebounce = null;
                let pushDebounce = null;
                let fetchInProgress = false;

                try {
                    const gitDirWatcher = fs.watch(gitDir, { recursive: false }, async (event, filename) => {
                        log(`fs.watch fired: event=${event} filename=${filename} ready=${ready}`);
                        if (!ready || !filename) return;
                        if (!isExactMatch(filename)) return;

                        if (CONFLICT_FILES.includes(filename)) {
                            const conflictActive = hasActiveConflict(gitDir);
                            log(`${filename}: conflictActive=${conflictActive} wasInConflict=${wasInConflict}`);
                            if (conflictActive && !wasInConflict) {
                                wasInConflict = true;
                                triggerEvent('conflict', 'error', '💀 MERGE CONFLICT! FAAAAAAAA!');
                            } else if (!conflictActive && wasInConflict) {
                                wasInConflict = false;
                                lastCommit = await getCurrentCommit(repoPath);
                                triggerEvent('success', 'info', "✅ Merge complete! LET'S GOOO!");
                            }
                            return;
                        }

                        if (filename === 'FETCH_HEAD') {
                            fetchInProgress = true;
                            clearTimeout(fetchDebounce);
                            fetchDebounce = setTimeout(async () => {
                                const currentCommit = await getCurrentCommit(repoPath);
                                log(`FETCH_HEAD check: currentCommit=${currentCommit} lastCommit=${lastCommit}`);
                                if (currentCommit === lastCommit) {
                                    triggerEvent('fetch', 'info', '📡 Fetch complete!');
                                }
                                setTimeout(() => { fetchInProgress = false; }, 1500);
                            }, 800);
                            return;
                        }

                        if (filename === 'COMMIT_EDITMSG') {
                            setTimeout(async () => {
                                const currentCommit = await getCurrentCommit(repoPath);
                                if (currentCommit !== lastCommit) {
                                    lastCommit = currentCommit;
                                    triggerEvent('commit', 'info', '📝 Committed!');
                                }
                            }, 300);
                            return;
                        }

                        if (filename === 'HEAD') {
                            clearTimeout(headDebounce);
                            headDebounce = setTimeout(async () => {
                                const currentBranch = await getCurrentBranch(repoPath);
                                const currentCommit = await getCurrentCommit(repoPath);
                                log(`HEAD check: branch=${currentBranch}(was ${lastBranch}) commit=${currentCommit}(was ${lastCommit})`);

                                if (currentBranch !== lastBranch) {
                                    lastRemoteRef = await getRemoteRef(repoPath, currentBranch);
                                    triggerEvent('checkout', 'info', `🌀 Switched to: ${currentBranch}`);
                                } else if (currentCommit !== lastCommit) {
                                    clearTimeout(fetchDebounce);
                                    fetchInProgress = false;
                                    triggerEvent('success', 'info', "✅ Pull successful! LET'S GOOO!");
                                }

                                lastBranch = currentBranch;
                                lastCommit = currentCommit;
                            }, 500);
                            return;
                        }
                    });

                    gitDirWatcher.on('error', (err) => log(`fs.watch error: ${err.message}`));
                    watchers.push(gitDirWatcher);
                } catch (err) {
                    log(`Failed to watch .git dir: ${err.message}`);
                }

                const remoteRefsDir = path.join(gitDir, 'refs', 'remotes');
                try {
                    if (fs.existsSync(remoteRefsDir)) {
                        const remoteRefsWatcher = fs.watch(remoteRefsDir, { recursive: true }, async (event, filename) => {
                            log(`remoteRefs watch fired: event=${event} filename=${filename} ready=${ready} fetchInProgress=${fetchInProgress}`);
                            if (!ready || !filename) return;
                            if (filename.endsWith('.lock')) return;

                            clearTimeout(pushDebounce);
                            pushDebounce = setTimeout(async () => {
                                if (fetchInProgress) {
                                    log('remote ref changed but fetch/pull in progress — skipping push sound');
                                    return;
                                }
                                const currentBranch = await getCurrentBranch(repoPath);
                                const currentRemoteRef = await getRemoteRef(repoPath, currentBranch);
                                const currentCommit = await getCurrentCommit(repoPath);
                                log(`remoteRefs check: remoteRef=${currentRemoteRef}(was ${lastRemoteRef}) commit=${currentCommit}`);

                                if (currentRemoteRef && currentRemoteRef !== lastRemoteRef && currentRemoteRef === currentCommit) {
                                    lastRemoteRef = currentRemoteRef;
                                    triggerEvent('push', 'info', '🚀 Pushed! YAY!');
                                }
                            }, 600);
                        });

                        remoteRefsWatcher.on('error', (err) => log(`remoteRefs watch error: ${err.message}`));
                        watchers.push(remoteRefsWatcher);
                    } else {
                        log('refs/remotes not found — push detection unavailable until first fetch/push');
                    }
                } catch (err) {
                    log(`Failed to watch refs/remotes: ${err.message}`);
                }

                context.subscriptions.push({
                    dispose: () => watchers.forEach(w => { try { w.close(); } catch {} })
                });
            };

            api.repositories.forEach(watchRepo);
            api.onDidOpenRepository(watchRepo);

            setTimeout(() => {
                log(`Retry check — repos: ${api.repositories.length}`);
                api.repositories.forEach(watchRepo);
            }, 3000);
        });
    }

    const toggleMute = vscode.commands.registerCommand('conflict-scream.toggleMute', async () => {
        isMuted = !isMuted;
        await context.globalState.update(MUTE_STATE_KEY, isMuted);
        updateStatusBar();
        const msg = isMuted ? '🔇 Conflict Scream muted' : '🔊 Conflict Scream unmuted';
        vscode.window.showInformationMessage(msg);
        log(msg);
    });

    const testCommands = [
        ['conflict-scream.testScream', 'conflict', 'error', '💀 Testing conflict sound... FAAAAAAAA!'],
        ['conflict-scream.testSuccess', 'success', 'info', "✅ Testing success sound... LET'S GOOO!"],
        ['conflict-scream.testFetch', 'fetch', 'info', '📡 Testing fetch sound...'],
        ['conflict-scream.testCheckout', 'checkout', 'info', '🌀 Testing checkout sound...'],
        ['conflict-scream.testPush', 'push', 'info', '🚀 Testing push sound...'],
        ['conflict-scream.testCommit', 'commit', 'info', '📝 Testing commit sound...']
    ].map(([commandId, eventName, level, message]) =>
        vscode.commands.registerCommand(commandId, () => {
            triggerEvent(eventName, level, message, { force: true });
        })
    );

    context.subscriptions.push(toggleMute, ...testCommands);
}

function deactivate() {
    statusBarItem = null;
}

module.exports = {
    activate,
    deactivate,
    buildPlayCommand,
    hasActiveConflict,
    isEventEnabled,
    resolveSoundPath,
    SOUND_EVENTS
};
