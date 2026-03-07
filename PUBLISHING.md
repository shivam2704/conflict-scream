# Publishing Guide

## Prerequisites

```bash
nvm use 20
```

Make sure `vsce` and `ovsx` are installed:

```bash
npm install -g @vscode/vsce ovsx
```

## Steps

### Option A — Publish to both in one command

```bash
source .env
npm run publish:all
```

This cleans old `.vsix` files, builds a fresh package, publishes to VS Code Marketplace, then publishes to Open VSX.

### Option B — Publish individually

```bash
source .env

# VS Code Marketplace only (also rebuilds the .vsix)
npm run publish:vscode

# Open VSX only (uses the .vsix already on disk)
npm run publish:ovsx
```

### Option C — Build package only (no publish)

```bash
npm run package
```

## Notes

- VS Code Marketplace can take a few minutes to show the update publicly
- Open VSX publishes near-instantly
- Bump the version in `package.json` before each new release
- Never commit `.env` — it's in `.gitignore`
