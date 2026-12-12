# Conflict Scream 😱

Plays sounds for git operations — conflicts, merges, pulls, checkouts, fetches and commits. Make your git workflow loud and chaotic.

## Sounds

| Git Operation | Sound |
|---|---|
| Merge / rebase / cherry-pick conflict | `fahhhhh.mp3` 💀 |
| Merge / pull success | `victoryff.swf.mp3` ✅ |
| Checkout branch | `whoosh-6.mp3` 🌀 |
| Fetch | `the-censor-beep-duck-bird.mp3` 📡 |
| Push | `kids-saying-yay-sound-effect_3.mp3` 🚀 |
| Commit | `-click-nice_1.mp3` 📝 |

## Requirements

### macOS
- No extra dependencies — uses built-in `afplay`
- VS Code / Cursor with the built-in Git extension enabled

### Linux
- VS Code / Cursor with the built-in Git extension enabled
- Install `mpg123` for MP3 playback:
  ```bash
  sudo apt install mpg123       # Debian/Ubuntu
  sudo dnf install mpg123       # Fedora
  sudo pacman -S mpg123         # Arch
  ```

### Windows
- VS Code / Cursor with the built-in Git extension enabled
- No extra dependencies — plays MP3s natively via PowerShell `PresentationCore` (or `ffplay` / `vlc` if installed)

## How to Run

1. Open the `conflict-scream` folder in VS Code / Cursor
2. Go to **Run → Start Debugging** (or `Fn+F5`)
3. A new **Extension Development Host** window opens
4. Open any git repo in that window and start working

## Test Sounds

Open Command Palette (`Cmd+Shift+P`) and run:
- `Conflict Scream: Toggle Mute` — mute/unmute all sounds
- `Conflict Scream: Test Conflict Sound`
- `Conflict Scream: Test Success Sound`
- `Conflict Scream: Test Fetch Sound`
- `Conflict Scream: Test Checkout Sound`
- `Conflict Scream: Test Commit Sound`
- `Conflict Scream: Test Push Sound`

## What is Detected Automatically

| Operation | Auto-detected? |
|---|---|
| `git merge` / `git pull` / `git rebase` / `git cherry-pick` → conflict | ✅ |
| `git merge` / `git pull` → success | ✅ |
| `git checkout <branch>` | ✅ |
| `git fetch` | ✅ |
| `git commit` | ✅ |
| `git push` | ✅ |

## Mute Toggle

Click the **Scream On / Scream Off** button in the bottom-right status bar, or open the Command Palette (`Cmd+Shift+P`) and run `Conflict Scream: Toggle Mute`. Your mute state persists across VS Code reloads.

## Settings

Configure Conflict Scream in VS Code Settings (`conflict-scream.*`):
- `conflict-scream.showNotifications` — toggle popup notifications alongside sounds
- `conflict-scream.enableConflict` / `enableSuccess` / `enableFetch` / `enableCheckout` / `enablePush` / `enableCommit` — enable or disable individual sounds
- `conflict-scream.customSounds` — map any event (`conflict`, `success`, `fetch`, `checkout`, `push`, `commit`) to a custom audio file path
