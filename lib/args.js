const usageText = `Native Automatic Deploy - Xcode (JavaScript)

Usage:
  bump_version.js [major|minor|patch|build|X.Y.Z+B] [options]

Options:
  --release                    Build, upload, and (optionally) submit
  --skip-ios                   Skip iOS build/upload
  --macos                      Include macOS build/upload
  --skip-submit                Upload but do not auto-submit
  --scheme <name>              Xcode scheme (auto-detected if omitted)
  --workspace <path>           Use this .xcworkspace
  --project <path>             Use this .xcodeproj (fallback when no workspace)
  --configuration <name>       Xcode configuration (default: Release)
  --ios-export-options <plist> Custom exportOptions.plist for iOS
  --macos-export-options <plist> Custom exportOptions.plist for macOS
  --bundle-id <id>             Override bundle identifier for submission
  --commit                     Auto-commit version + changelog
  --push-tag                   Create and push git tag
  --no-tag                     Skip tag creation
  --dry-run                    Preview without writing files
  --no-git                     Skip git usage entirely
  --help, -h                   Show this help
`;

function showUsage(log) {
  log.plain(usageText);
}

function parseArguments(argv, log) {
  const args = [...argv];
  const state = {
    bumpType: '',
    runRelease: false,
    runMacos: false,
    skipIos: false,
    dryRun: false,
    createTag: true,
    pushTag: false,
    autoCommit: false,
    skipSubmit: false,
    scheme: '',
    configuration: 'Release',
    workspace: '',
    project: '',
    iosExportOptions: '',
    macosExportOptions: '',
    noGit: false,
    bundleId: '',
  };

  while (args.length) {
    const current = args.shift();
    switch (current) {
      case 'major':
      case 'minor':
      case 'patch':
      case 'build':
        state.bumpType = current;
        break;
      case '--release':
        state.runRelease = true;
        state.createTag = true;
        break;
      case '--skip-ios':
        state.skipIos = true;
        break;
      case '--macos':
        state.runMacos = true;
        break;
      case '--macos-only':
        state.runMacos = true;
        state.skipIos = true;
        break;
      case '--skip-submit':
        state.skipSubmit = true;
        break;
      case '--scheme':
        state.scheme = args.shift() || '';
        break;
      case '--workspace':
        state.workspace = args.shift() || '';
        break;
      case '--project':
        state.project = args.shift() || '';
        break;
      case '--configuration':
        state.configuration = args.shift() || 'Release';
        break;
      case '--ios-export-options':
        state.iosExportOptions = args.shift() || '';
        break;
      case '--macos-export-options':
        state.macosExportOptions = args.shift() || '';
        break;
      case '--bundle-id':
        state.bundleId = args.shift() || '';
        break;
      case '--no-git':
        state.noGit = true;
        state.createTag = false;
        state.autoCommit = false;
        state.pushTag = false;
        break;
      case '--dry-run':
        state.dryRun = true;
        break;
      case '--no-tag':
        state.createTag = false;
        break;
      case '--push-tag':
        state.pushTag = true;
        state.createTag = true;
        break;
      case '--commit':
        state.autoCommit = true;
        break;
      case '--help':
      case '-h':
        showUsage(log);
        process.exit(0);
        break;
      default:
        if (/^\d+\.\d+\.\d+\+\d+$/.test(current)) {
          state.bumpType = current;
        } else {
          throw new Error(`Unknown option: ${current}`);
        }
    }
  }

  if (!state.bumpType) {
    showUsage(log);
    throw new Error('Version bump type required');
  }

  return state;
}

module.exports = { parseArguments, showUsage, usageText };
