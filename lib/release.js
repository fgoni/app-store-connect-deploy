const fs = require('fs');
const path = require('path');
const { run } = require('./exec');
const { log, colors } = require('./logger');

function createDefaultExportOptions(pathOut) {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>destination</key>
  <string>export</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>stripSwiftSymbols</key>
  <true/>
</dict>
</plist>`;
  fs.writeFileSync(pathOut, xml, 'utf8');
  return pathOut;
}

function logArchiveVersion({ archivePath, platform }) {
  try {
    const appDir = path.join(archivePath, 'Products', 'Applications');
    if (!fs.existsSync(appDir)) {
      log.warn('Could not locate archived app to read version');
      return;
    }
    const appName = fs.readdirSync(appDir).find((f) => f.endsWith('.app'));
    if (!appName) {
      log.warn('No .app found in archive to read version');
      return;
    }
    const infoPlist =
      platform === 'macos'
        ? path.join(appDir, appName, 'Contents', 'Info.plist')
        : path.join(appDir, appName, 'Info.plist');
    if (!fs.existsSync(infoPlist)) {
      log.warn('Info.plist missing in archive; cannot print version');
      return;
    }
    const shortVersion = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', infoPlist], {
      ignoreFailure: true,
    });
    const buildVersion = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleVersion', infoPlist], {
      ignoreFailure: true,
    });
    if (shortVersion || buildVersion) {
      log.info(
        `Exported Info.plist version: CFBundleShortVersionString=${shortVersion || 'n/a'}, CFBundleVersion=${
          buildVersion || 'n/a'
        }`
      );
    }
  } catch (err) {
    log.warn(`Could not read exported version: ${err.message}`);
  }
}

function archiveAndExport({ platform, containerPath, type, scheme, configuration, archivePath, exportPath, exportPlist }) {
  const destination = platform === 'ios' ? 'generic/platform=iOS' : 'generic/platform=macOS';
  const artifactExt = platform === 'ios' ? 'ipa' : 'pkg';
  const altoolType = platform === 'ios' ? 'ios' : 'osx';

  fs.mkdirSync(exportPath, { recursive: true });
  log.info(`  Archiving (${platform})...`);
  const archiveArgs = ['-scheme', scheme, '-configuration', configuration, '-destination', destination, '-archivePath', archivePath, 'archive'];
  if (type === 'workspace') {
    archiveArgs.unshift('-workspace', containerPath);
  } else {
    archiveArgs.unshift('-project', containerPath);
  }
  run('xcodebuild', archiveArgs, { stdio: 'inherit' });

  log.info(`  Exporting (${platform})...`);
  run('xcodebuild', ['-exportArchive', '-archivePath', archivePath, '-exportPath', exportPath, '-exportOptionsPlist', exportPlist], {
    stdio: 'inherit',
  });

  const exported = fs.readdirSync(exportPath).find((f) => f.endsWith(`.${artifactExt}`));
  if (!exported) throw new Error(`Could not find exported .${artifactExt}`);
  log.success(`  ✓ Exported: ${path.join(exportPath, exported)}`);
  logArchiveVersion({ archivePath, platform });
  return { artifact: path.join(exportPath, exported), type: altoolType };
}

function uploadWithAltool({ artifact, type }) {
  log.info('  Uploading to App Store Connect...');
  run('xcrun', ['altool', '--upload-app', '--type', type, '-f', artifact, '--apiKey', process.env.APP_STORE_API_KEY_ID || '', '--apiIssuer', process.env.APP_STORE_ISSUER_ID || ''], {
    stdio: 'inherit',
  });
  log.success('  ✓ Upload complete');
}

async function runReleaseFlow({
  skipIos,
  runMacos,
  skipSubmit,
  containerPath,
  type,
  scheme,
  configuration,
  projectRoot,
  marketing,
  build,
  iosExportOptions,
  macosExportOptions,
  pushTag,
  bundleId,
}) {
  if (!process.env.APP_STORE_API_KEY_ID || !process.env.APP_STORE_ISSUER_ID) {
    throw new Error('Missing APP_STORE_API_KEY_ID or APP_STORE_ISSUER_ID');
  }

  log.plain('');
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain(`${colors.magenta}Starting Release${colors.reset}`);
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain('');

  if (runMacos && !skipIos) {
    log.warn('MacOS-only mode detected; skipping iOS');
    skipIos = true;
  }

  const submitScript = path.join(path.dirname(__dirname), 'submit_to_app_store.py');

  if (!skipIos) {
    log.info('iOS Release');
    const iosPlist = iosExportOptions || createDefaultExportOptions(path.join(projectRoot, 'build', 'ios-export-options.plist'));
    const submitArgs = [
      submitScript.replace('.py', '.js'),
      `${marketing}+${build}`,
      '--project-path',
      projectRoot,
      '--platform',
      'ios',
    ];
    if (bundleId) {
      submitArgs.push('--bundle-id', bundleId);
    }
    const result = archiveAndExport({
      platform: 'ios',
      containerPath,
      type,
      scheme,
      configuration,
      archivePath: path.join(projectRoot, 'build', `${scheme}-ios.xcarchive`),
      exportPath: path.join(projectRoot, 'build', 'export-ios'),
      exportPlist: iosPlist,
    });
    uploadWithAltool(result);
    if (!skipSubmit) {
      log.info('Submitting to App Store (iOS)...');
      run('node', submitArgs, { stdio: 'inherit' });
    } else {
      log.warn('Skipping automatic submission (--skip-submit)');
    }
    log.success('✓ iOS release complete');
  } else {
    log.warn('Skipping iOS');
  }

  if (runMacos) {
    log.plain('');
    log.info('macOS Release');
    const macPlist = macosExportOptions || createDefaultExportOptions(path.join(projectRoot, 'build', 'macos-export-options.plist'));
    const submitArgs = [
      submitScript.replace('.py', '.js'),
      `${marketing}+${build}`,
      '--project-path',
      projectRoot,
      '--platform',
      'macos',
    ];
    if (bundleId) {
      submitArgs.push('--bundle-id', bundleId);
    }
    const result = archiveAndExport({
      platform: 'macos',
      containerPath,
      type,
      scheme,
      configuration,
      archivePath: path.join(projectRoot, 'build', `${scheme}-macos.xcarchive`),
      exportPath: path.join(projectRoot, 'build', 'export-macos'),
      exportPlist: macPlist,
    });
    uploadWithAltool(result);
    if (!skipSubmit) {
      log.info('Submitting to App Store (macOS)...');
      run('node', submitArgs, { stdio: 'inherit' });
    } else {
      log.warn('Skipping automatic submission (--skip-submit)');
    }
    log.success('✓ macOS release complete');
  }

  if (pushTag) {
    log.plain('');
    log.info('Pushing commits to remote...');
    run('git', ['push'], { stdio: 'inherit' });
    log.success('✓ Commits pushed');
  }

  log.plain('');
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.success('Release Process Complete');
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain('');
}

module.exports = {
  createDefaultExportOptions,
  archiveAndExport,
  uploadWithAltool,
  runReleaseFlow,
};
