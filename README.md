# Native Automatic Deploy (iOS + macOS)

Automate version bumping, changelog generation, and App Store uploads for native Xcode projects.
This fork removes Flutter/Android assumptions and now targets iOS and macOS native apps.

Disclaimer: this repo started as a personal tool. Tweak paths/signing/export options to match your project.

**Built by Filip Kowalski — Adapted for native apps by Facundo Goñi**

- X: [@filippkowalski](https://x.com/filippkowalski)
- Website: [fkowalski.com](https://fkowalski.com)
- Support: [Buy me a coffee](https://buymeacoffee.com/filipkowalski)

---

## Features

- **Info.plist version bumping** – Updates `CFBundleShortVersionString` and `CFBundleVersion`
- **Auto-changelog** – Conventional-commit aware changelog + git tags
- **iOS automation** – Archive, export IPA, upload to App Store Connect, optionally auto-submit
- **macOS automation** – Archive/export `.pkg`, upload and submit to the Mac App Store (`--macos`)
- **Xcode auto-detection** – Finds workspace/project and default scheme if not provided
- **Git integration** – Auto-commit, create/push tags

## Quick Start

### 1. Clone or download the scripts

```bash
git clone https://github.com/fgoni/app-store-connect-deploy.git
cd app-store-connect-deploy
chmod +x bump_version.js submit_to_app_store.js
```

### 2. Set up environment variables (for App Store uploads)

```dotenv
APP_STORE_API_KEY_ID=your_key_id
APP_STORE_ISSUER_ID=your_issuer_id
APP_STORE_P8_KEY_PATH=~/.appstoreconnect/private_keys/AuthKey_YOUR_KEY_ID.p8
```

Find credentials in [App Store Connect > Users and Access > Keys](https://appstoreconnect.apple.com/access/api).

## Usage

### Basic Version Bumping (Info.plist)

```bash
# Bump patch version (1.0.0 -> 1.0.1, build++)
node bump_version patch

# Bump minor version
node bump_version minor

# Bump major version
node bump_version major

# Bump build number only (marketing unchanged)
node bump_version build

# Set specific version
node bump_version 1.14.0+31
```

### Full Release (Build + Upload + Submit)

```bash
# Full iOS release
node bump_version patch --release

# Release including macOS
node bump_version patch --release --macos

# Skip automatic submission (upload only)
node bump_version patch --release --skip-submit

# Specify scheme explicitly
node bump_version patch --release --scheme MyApp
```

### Git Integration

```bash
# Auto-commit version changes
node bump_version patch --commit

# Create and push git tag
node bump_version patch --push-tag

# Full release with tag push
node bump_version patch --release --push-tag
```

### Preview Mode

```bash
# See what would happen without making changes
node bump_version patch --dry-run
```

## Options

| Option                      | Description                             |
|-----------------------------|-----------------------------------------|
| `major`                     | Bump major version (1.0.0 -> 2.0.0)     |
| `minor`                     | Bump minor version (1.0.0 -> 1.1.0)     |
| `patch`                     | Bump patch version (1.0.0 -> 1.0.1)     |
| `build`                     | Bump build number only                  |
| `X.Y.Z+B`                   | Set specific version                    |
| `--release`                 | Build and upload after version bump     |
| `--skip-ios`                | Skip iOS build/upload                   |
| `--macos`                   | Include macOS build/upload              |
| `--skip-submit`             | Upload without auto-submitting          |
| `--scheme`                  | Xcode scheme (auto-detected if omitted) |
| `--workspace` / `--project` | Force Xcode container                   |
| `--configuration`           | Xcode configuration (default: Release)  |
| `--ios-export-options`      | Custom exportOptions.plist for iOS      |
| `--macos-export-options`    | Custom exportOptions.plist for macOS    |
| `--commit`                  | Auto-commit version changes             |
| `--push-tag`                | Create and push git tag                 |
| `--no-tag`                  | Skip git tag creation                   |
| `--dry-run`                 | Preview changes without modifying files |
| `--help`                    | Show help message                       |

## Environment Variables

| Variable                      | Required    | Description                                                                              |
|-------------------------------|-------------|------------------------------------------------------------------------------------------|
| `APP_STORE_API_KEY_ID`        | For uploads | App Store Connect API Key ID                                                             |
| `APP_STORE_ISSUER_ID`         | For uploads | App Store Connect Issuer ID                                                              |
| `APP_STORE_P8_KEY_PATH`       | Optional    | Path to .p8 key file (defaults to `~/.appstoreconnect/private_keys/AuthKey_{KEY_ID}.p8`) |

## Changelog Generation

The script automatically generates changelog entries from git commits
using [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` commits go under **Added**
- `fix:` commits go under **Fixed**
- `refactor:`, `perf:`, `style:`, `chore:` go under **Changed**

Example generated changelog:

```markdown
## [1.14.0+32] - 2024-01-15

### Added

- New user authentication flow
- Dark mode support

### Fixed

- Login button not responding on iOS
- Memory leak in image cache

### Changed

- Improved performance of list rendering
```

## Pre-Release Validation

Before releasing, the script validates:

1. **Info.plist** - `plutil -lint`
2. **Build settings** - Runs `xcodebuild -showBuildSettings` for the selected scheme/configuration

## App Store Submission Script

The `submit_to_app_store.js` script can also be used standalone:

```bash
# Submit a specific version
node submit_to_app_store.js 1.13.0 --platform ios

# With project path
node submit_to_app_store.js 1.13.0 --project-path /path/to/project --platform macos

# Preview mode
node submit_to_app_store.js 1.13.0 --dry-run --platform ios

# Override bundle ID
node submit_to_app_store.js 1.13.0 --bundle-id com.example.app --platform ios
```

## Setting Up App Store Connect API

1. Go to [App Store Connect > Users and Access > Keys](https://appstoreconnect.apple.com/access/api)
2. Click the **+** button to create a new API key
3. Give it a name and select **Admin** or **App Manager** role
4. Download the .p8 file (you can only download it once!)
5. Note the **Key ID** and **Issuer ID**
6. Place the .p8 file at `~/.appstoreconnect/private_keys/AuthKey_YOUR_KEY_ID.p8`
7. Set the environment variables:

```dotenv
# Add to ~/.zshrc or ~/.bashrc
APP_STORE_API_KEY_ID=YOUR_KEY_ID
APP_STORE_ISSUER_ID=YOUR_ISSUER_ID
```

## Community Forks

- [Dart Version](https://github.com/Indy9000/flutter-automatic-deploy) by [@Indy9000](https://github.com/Indy9000)

## License

MIT License - feel free to use in your projects!

---

**If this tool saved you time, consider [buying me a coffee](https://buymeacoffee.com/filipkowalski)!**
