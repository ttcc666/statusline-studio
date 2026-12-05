# Releases

Release process, version management, and Windows installer distribution for **Statusline Studio**.

## Overview

The release system provides:

- Automated GitHub Actions workflow ([.github/workflows/release.yml](../../.github/workflows/release.yml)) for verification and Windows installer builds
- Cross-platform version preparation script ([scripts/prepare-release.js](../../scripts/prepare-release.js))
- Windows installer artifacts:
  - **NSIS installer**: `Statusline Studio_<version>_x64-setup.exe`
  - **MSI installer**: `Statusline Studio_<version>_x64_en-US.msi`

> Note: macOS and Linux runtime deployment is not yet adapted or verified, so releases currently target `windows-latest` only.

## Release Process

### Recommended Method (`release:prepare`)

Ensure your working tree is clean, then run:

```powershell
npm run release:prepare -- v0.2.0
```

This script will:

1. Verify the git working tree is clean
2. Run all quality checks (`npm run check:all`)
3. Sync the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `package-lock.json`, and `src-tauri/Cargo.lock`. Cargo updates workspace packages offline, preserving locked registry dependency versions.
4. Run `cargo check --manifest-path src-tauri/Cargo.toml --locked`
5. Optionally commit, tag (`v0.2.0`), and push `main` + tags to `origin`

### Manual Method (e.g. Releasing Current Version `v0.1.0`)

When `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` already match the target version:

```powershell
npm run check:all
git tag v0.1.0
git push origin main --tags
```

### Manual Trigger via GitHub Actions

You can also run the **Release Statusline Studio** workflow from GitHub Actions (`workflow_dispatch`) by specifying:

- `version`: Tag name matching `package.json` and `tauri.conf.json` (e.g. `v0.1.0`)
- `draft`: `false` (default, publishes immediately) or `true`
- `prerelease`: `false` (default) or `true`

## What GitHub Actions Does

On pushing a `v*` tag or running `workflow_dispatch`:

1. **`verify` job** (`windows-latest`): runs static quality gates (`typecheck`, `lint`, `ast:lint`, `format:check`, `rust:fmt:check`, `rust:clippy`); run full `npm run check:all` locally before tagging, as CLI runtime tests require a local UTF-8 `chcp 65001` Windows environment
2. **`build-and-release` job** (`windows-latest`):
   - Validates that the tag version matches `package.json` and `src-tauri/tauri.conf.json`
   - Runs `tauri-apps/tauri-action@v1` with `--bundles nsis,msi --ci`
   - Uploads `.exe` and `.msi` installers as GitHub Release assets and workflow artifacts
   - Auto-generates release notes and publishes the GitHub Release

## Local Installer Build

To build Windows installers locally without publishing:

```powershell
npm run tauri -- build --bundles nsis,msi --ci
```

Artifacts are written to:

- `src-tauri/target/release/bundle/nsis/Statusline Studio_<version>_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Statusline Studio_<version>_x64_en-US.msi`

## Version Strategy

Semantic versioning (`vX.Y.Z`):

- **Major** (`X.0.0`): Breaking changes
- **Minor** (`x.Y.0`): New features, backwards compatible
- **Patch** (`x.y.Z`): Bug fixes

All three files must stay in sync:

- `package.json` → `"version": "X.Y.Z"`
- `src-tauri/Cargo.toml` → `version = "X.Y.Z"`
- `src-tauri/tauri.conf.json` → `"version": "X.Y.Z"`

## Optional Auto-Updater (Not Enabled)

Auto-updater is currently disabled (`"createUpdaterArtifacts": false` in `src-tauri/tauri.conf.json`). If enabled later:

1. Generate signing keys with `npm run tauri -- signer generate`
2. Add `TAURI_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub repository Actions secrets
3. Configure `plugins.updater` and `"createUpdaterArtifacts": true` in `src-tauri/tauri.conf.json`
4. Set `uploadUpdaterJson: true` and `uploadUpdaterSignatures: true` in `.github/workflows/release.yml`
