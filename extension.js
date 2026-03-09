const vscode = require('vscode');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const CONFLICT_SOUND = path.join(__dirname, 'fahhhhh.mp3');
const SUCCESS_SOUND = path.join(__dirname, 'victoryff.swf.mp3');
const FETCH_SOUND = path.join(__dirname, 'the-censor-beep-duck-bird.mp3');
const CHECKOUT_SOUND = path.join(__dirname, 'whoosh-6.mp3');
const PUSH_SOUND = path.join(__dirname, 'kids-saying-yay-sound-effect_3.mp3');
const COMMIT_SOUND = path.join(__dirname, '-click-nice_1.mp3');

let isMuted = false;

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

// Returns the SHA the remote tracking branch points to (e.g. refs/remotes/origin/main)
function getRemoteRef(repoPath, branch) {
    return new Promise((resolve) => {
        exec(`git rev-parse refs/remotes/origin/${branch} 2>/dev/null`, { cwd: repoPath }, (err, stdout) => {
            resolve(err ? null : stdout.trim());
        });
    });
}

function ensureMpg123() {
    if (process.platform === 'linux' || (process.platform !== 'darwin' && process.platform !== 'win32')) {
        exec('which mpg123', (err) => {
            if (err) {
                // mpg123 not found — try to install silently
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

    ensureMpg123();

    const gitExtension = vscode.extensions.getExtension('vscode.git');
    if (!gitExtension) {
        log('vscode.git extension not found!');
        return;
    }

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
            let wasInConflict = fs.existsSync(path.join(gitDir, 'MERGE_HEAD'));

            log(`Initial state — branch: ${lastBranch}, commit: ${lastCommit}, remoteRef: ${lastRemoteRef}, conflict: ${wasInConflict}`);

            let ready = false;
            setTimeout(() => {
                ready = true;
                log('Ready!');
            }, 2000);

            const watchers = [];
            const WATCHED_FILES = new Set(['MERGE_HEAD', 'FETCH_HEAD', 'HEAD', 'COMMIT_EDITMSG']);
            const isExactMatch = (f) => WATCHED_FILES.has(f) && !f.endsWith('.lock');

            let headDebounce = null;
            let fetchDebounce = null;
            let pushDebounce = null;

            // Tracks whether a fetch/pull is in progress so remote-ref watcher doesn't misfire
            let fetchInProgress = false;

            try {
                const gitDirWatcher = fs.watch(gitDir, { recursive: false }, async (event, filename) => {
                    log(`fs.watch fired: event=${event} filename=${filename} ready=${ready}`);
                    if (!ready || !filename) return;
                    if (!isExactMatch(filename)) return;

                    // MERGE_HEAD: conflict start / merge complete
                    if (filename === 'MERGE_HEAD') {
                        const conflictActive = fs.existsSync(path.join(gitDir, 'MERGE_HEAD'));
                        log(`MERGE_HEAD: conflictActive=${conflictActive} wasInConflict=${wasInConflict}`);
                        if (conflictActive && !wasInConflict) {
                            wasInConflict = true;
                            playSound(CONFLICT_SOUND);
                            vscode.window.showErrorMessage('💀 MERGE CONFLICT! FAAAAAAAA!');
                        } else if (!conflictActive && wasInConflict) {
                            wasInConflict = false;
                            lastCommit = await getCurrentCommit(repoPath);
                            playSound(SUCCESS_SOUND);
                            vscode.window.showInformationMessage("✅ Merge complete! LET'S GOOO!");
                        }
                        return;
                    }

                    // FETCH_HEAD: written by fetch and pull
                    // Mark fetch in progress so remote-ref watcher doesn't fire push sound during pull
                    if (filename === 'FETCH_HEAD') {
                        fetchInProgress = true;
                        clearTimeout(fetchDebounce);
                        fetchDebounce = setTimeout(async () => {
                            const currentCommit = await getCurrentCommit(repoPath);
                            log(`FETCH_HEAD check: currentCommit=${currentCommit} lastCommit=${lastCommit}`);
                            // Only fire fetch sound if commit did NOT move (pure fetch, not pull)
                            if (currentCommit === lastCommit) {
                                playSound(FETCH_SOUND);
                                vscode.window.showInformationMessage('📡 Fetch complete!');
                            }
                            setTimeout(() => { fetchInProgress = false; }, 1500);
                        }, 800);
                        return;
                    }

                    // COMMIT_EDITMSG: written on every commit
                    if (filename === 'COMMIT_EDITMSG') {
                        setTimeout(async () => {
                            const currentCommit = await getCurrentCommit(repoPath);
                            if (currentCommit !== lastCommit) {
                                lastCommit = currentCommit;
                                playSound(COMMIT_SOUND);
                                vscode.window.showInformationMessage('📝 Committed!');
                            }
                        }, 300);
                        return;
                    }

                    // HEAD: checkout or pull
                    if (filename === 'HEAD') {
                        clearTimeout(headDebounce);
                        headDebounce = setTimeout(async () => {
                            const currentBranch = await getCurrentBranch(repoPath);
                            const currentCommit = await getCurrentCommit(repoPath);
                            log(`HEAD check: branch=${currentBranch}(was ${lastBranch}) commit=${currentCommit}(was ${lastCommit})`);

                            if (currentBranch !== lastBranch) {
                                // Branch switched — update remote ref baseline for new branch
                                lastRemoteRef = await getRemoteRef(repoPath, currentBranch);
                                playSound(CHECKOUT_SOUND);
                                vscode.window.showInformationMessage(`🌀 Switched to: ${currentBranch}`);
                            } else if (currentCommit !== lastCommit) {
                                // Commit moved on same branch = pull succeeded
                                // Suppress FETCH_HEAD fetch sound for this operation
                                clearTimeout(fetchDebounce);
                                fetchInProgress = false;
                                playSound(SUCCESS_SOUND);
                                vscode.window.showInformationMessage("✅ Pull successful! LET'S GOOO!");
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

            // Watch .git/refs/remotes/ recursively — this file is written on every push
            // (git updates refs/remotes/origin/<branch> as a loose ref file after a successful push)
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

                            // Push: remote tracking ref moved and now matches local HEAD
                            if (currentRemoteRef && currentRemoteRef !== lastRemoteRef && currentRemoteRef === currentCommit) {
                                lastRemoteRef = currentRemoteRef;
                                playSound(PUSH_SOUND);
                                vscode.window.showInformationMessage("🚀 Pushed! YAY!");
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

    // Mute toggle
    const toggleMute = vscode.commands.registerCommand('conflict-scream.toggleMute', () => {
        isMuted = !isMuted;
        const msg = isMuted ? '🔇 Conflict Scream muted' : '🔊 Conflict Scream unmuted';
        vscode.window.showInformationMessage(msg);
        log(msg);
    });

    const testConflict = vscode.commands.registerCommand('conflict-scream.testScream', () => {
        playSound(CONFLICT_SOUND);
        vscode.window.showErrorMessage('💀 Testing conflict sound... FAAAAAAAA!');
    });

    const testSuccess = vscode.commands.registerCommand('conflict-scream.testSuccess', () => {
        playSound(SUCCESS_SOUND);
        vscode.window.showInformationMessage("✅ Testing success sound... LET'S GOOO!");
    });

    const testFetch = vscode.commands.registerCommand('conflict-scream.testFetch', () => {
        playSound(FETCH_SOUND);
        vscode.window.showInformationMessage('📡 Testing fetch sound...');
    });

    const testCheckout = vscode.commands.registerCommand('conflict-scream.testCheckout', () => {
        playSound(CHECKOUT_SOUND);
        vscode.window.showInformationMessage('🌀 Testing checkout sound...');
    });

    const testPush = vscode.commands.registerCommand('conflict-scream.testPush', () => {
        playSound(PUSH_SOUND);
        vscode.window.showInformationMessage('🚀 Testing push sound...');
    });

    const testCommit = vscode.commands.registerCommand('conflict-scream.testCommit', () => {
        playSound(COMMIT_SOUND);
        vscode.window.showInformationMessage('📝 Testing commit sound...');
    });

    context.subscriptions.push(toggleMute, testConflict, testSuccess, testFetch, testCheckout, testPush, testCommit);
}

function playSound(soundPath) {
    if (isMuted) return;

    let command;
    switch (process.platform) {
        case 'darwin':
            command = `afplay "${soundPath}"`;
            break;
        case 'win32':
            // SoundPlayer only supports .wav — use ffplay if available, fall back to vlc, then SoundPlayer
            command = `powershell -c "` +
                `$p = '${soundPath}'; ` +
                `if (Get-Command ffplay -ErrorAction SilentlyContinue) { ffplay -nodisp -autoexit \\"$p\\" 2>$null } ` +
                `elseif (Get-Command vlc -ErrorAction SilentlyContinue) { vlc --play-and-exit --intf dummy \\"$p\\" 2>$null } ` +
                `else { (New-Object Media.SoundPlayer \\"$p\\").PlaySync() }"`;
            break;
        default:
            command = `mpg123 -q "${soundPath}" || ffplay -nodisp -autoexit "${soundPath}" 2>/dev/null || paplay "${soundPath}" 2>/dev/null`;
    }
    exec(command, { env: { ...process.env, PATH: `/usr/bin:/usr/local/bin:/bin:${process.env.PATH || ''}` } }, (error) => {
        if (error) console.error('[ConflictScream] Error playing sound:', error);
    });
}

function deactivate() {}

module.exports = { activate, deactivate };
