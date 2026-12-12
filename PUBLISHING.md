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

### 1. Build the package

```bash
npm run package
```

### 2. Publish to VS Code Marketplace

```bash
vsce publish --pat $(grep VS_CODE .env | cut -d= -f2)
```

### 3. Publish to Open VSX

```bash
ovsx publish conflict-scream-$(node -p "require('./package.json').version").vsix --pat $(grep OPEN_VCX .env | cut -d= -f2)
```

---

### Troubleshooting: `source .env` not working?

If `$VS_CODE` is empty after `source .env`, use the `grep` approach above — it reads the token directly from the file without relying on shell env vars.

## Notes

- VS Code Marketplace can take a few minutes to show the update publicly
- Open VSX publishes near-instantly
- Bump the version in `package.json` before each new release
- Never commit `.env` — it's in `.gitignore`
