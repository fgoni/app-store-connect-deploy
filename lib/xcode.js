const fs = require('fs');
const path = require('path');
const { run } = require('./exec');
const { log, colors } = require('./logger');

function locatePbxproj(containerPath) {
  if (containerPath.endsWith('.xcodeproj')) return path.join(containerPath, 'project.pbxproj');
  if (containerPath.endsWith('.xcworkspace')) {
    const dir = path.dirname(containerPath);
    const candidate = fs.readdirSync(dir).find((f) => f.endsWith('.xcodeproj'));
    if (candidate) return path.join(dir, candidate, 'project.pbxproj');
  }
  return null;
}

function updatePbxprojVersions({ containerPath, marketing, build }) {
  const pbxprojPath = locatePbxproj(containerPath);
  if (!pbxprojPath || !fs.existsSync(pbxprojPath)) return;
  try {
    const original = fs.readFileSync(pbxprojPath, 'utf8');
    let updated = original.replace(/MARKETING_VERSION\s*=\s*[^;]+;/g, `MARKETING_VERSION = ${marketing};`);
    updated = updated.replace(/CURRENT_PROJECT_VERSION\s*=\s*[^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`);
    if (updated !== original) {
      fs.writeFileSync(pbxprojPath, updated, 'utf8');
      log.info('Synced MARKETING_VERSION/CURRENT_PROJECT_VERSION in project.pbxproj');
    }
  } catch (err) {
    log.warn(`Could not update project.pbxproj versions: ${err.message}`);
  }
}

function findUpwards(startDir, matcher) {
  let dir = startDir;
  while (dir !== path.parse(dir).root) {
    const entries = fs.readdirSync(dir);
    const found = matcher(dir, entries);
    if (found) return found;
    dir = path.dirname(dir);
  }
  const rootEntries = fs.readdirSync(dir);
  return matcher(dir, rootEntries) || null;
}

function detectXcodeContainer({ workspace, project, startDir }) {
  if (workspace) {
    if (!fs.existsSync(workspace)) throw new Error(`Workspace not found: ${workspace}`);
    return { path: path.resolve(workspace), type: 'workspace' };
  }
  if (project) {
    if (!fs.existsSync(project)) throw new Error(`Project not found: ${project}`);
    return { path: path.resolve(project), type: 'project' };
  }

  return findUpwards(startDir, (dir, entries) => {
    const workspacePath = entries.find((e) => e.endsWith('.xcworkspace'));
    if (workspacePath) return { path: path.join(dir, workspacePath), type: 'workspace' };
    const projectPath = entries.find((e) => e.endsWith('.xcodeproj'));
    if (projectPath) return { path: path.join(dir, projectPath), type: 'project' };
    return null;
  });
}

function detectGitRoot(startDir) {
  return findUpwards(startDir, (dir, entries) => (entries.includes('.git') ? dir : null));
}

function detectScheme(containerPath, type, configuration) {
  log.info('Detecting scheme...');
  const args = ['-list', '-json'];
  if (type === 'workspace') {
    args.push('-workspace', containerPath);
  } else {
    args.push('-project', containerPath);
  }
  const output = run('xcodebuild', args, { errorMessage: 'Failed to list schemes via xcodebuild' });
  const data = JSON.parse(output);
  const schemes = data.workspace?.schemes || data.project?.schemes || [];
  if (!schemes.length) throw new Error('No scheme detected. Pass --scheme <name>.');
  log.success(`✓ Using scheme: ${schemes[0]}`);
  log.info(`  Configuration: ${configuration}`);
  return schemes[0];
}

function readBuildSettings(containerPath, type, scheme, configuration) {
  log.info('Reading build settings...');
  const args = ['-scheme', scheme, '-configuration', configuration, '-showBuildSettings'];
  if (type === 'workspace') {
    args.unshift('-workspace', containerPath);
  } else {
    args.unshift('-project', containerPath);
  }
  const output = run('xcodebuild', args, { errorMessage: 'Failed to read build settings' });
  const getValue = (key) => {
    const match = output.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`, 'm'));
    return match ? match[1].trim() : '';
  };
  return {
    INFOPLIST_FILE: getValue('INFOPLIST_FILE'),
    PROJECT_DIR: getValue('PROJECT_DIR'),
    PRODUCT_BUNDLE_IDENTIFIER: getValue('PRODUCT_BUNDLE_IDENTIFIER'),
    MARKETING_VERSION: getValue('MARKETING_VERSION'),
    CURRENT_PROJECT_VERSION: getValue('CURRENT_PROJECT_VERSION'),
    PROCESSED_INFOPLIST_PATH: getValue('PROCESSED_INFOPLIST_PATH'),
  };
}

function readVersionFromPlist(plistPath) {
  const marketing = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', plistPath], {
    ignoreFailure: true,
  });
  const build = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleVersion', plistPath], { ignoreFailure: true });
  return { marketing, build };
}

function updateBuildSettingsWithAgvtool({ projectRoot, marketing, build }) {
  try {
    const out1 = run('xcrun', ['agvtool', 'new-marketing-version', marketing], { cwd: projectRoot });
    const out2 = run('xcrun', ['agvtool', 'new-version', '-all', build], { cwd: projectRoot });
    log.info('Updated MARKETING_VERSION/CURRENT_PROJECT_VERSION via agvtool');
    if (out1) log.info(out1);
    if (out2) log.info(out2);
  } catch (err) {
    const extra = err.stderr ? ` | stderr: ${err.stderr}` : '';
    log.warn(`agvtool failed to update MARKETING_VERSION/CURRENT_PROJECT_VERSION: ${err.message}${extra}`);
  }
}

function updateInfoPlist({ agvOnly, projectRoot, marketing, build, plistPath }) {
  if (agvOnly) {
    log.info('Updating MARKETING_VERSION and CURRENT_PROJECT_VERSION via agvtool...');
    run('xcrun', ['agvtool', 'new-marketing-version', marketing], { cwd: projectRoot, stdio: 'ignore' });
    run('xcrun', ['agvtool', 'new-version', '-all', build], { cwd: projectRoot, stdio: 'ignore' });
    log.success(`✓ Updated to ${marketing}+${build}`);
    return;
  }

  log.info('Updating Info.plist...');
  run('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleShortVersionString ${marketing}`, plistPath], {
    ignoreFailure: true,
  });
  run('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleVersion ${build}`, plistPath], { ignoreFailure: true });
  const newMarketing = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', plistPath]);
  const newBuild = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleVersion', plistPath]);
  log.success(`✓ Updated to ${newMarketing}+${newBuild}`);
  updateBuildSettingsWithAgvtool({ projectRoot, marketing, build });
  updatePbxprojVersions({ containerPath, marketing, build });
}

function runPreflight({ agvOnly, processedPlistPath, plistPath, type, containerPath, scheme, configuration }) {
  log.plain('');
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain(`${colors.magenta}Pre-Release Validation${colors.reset}`);
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain('');

  log.info('Linting Info.plist...');
  if (agvOnly) {
    if (processedPlistPath && fs.existsSync(processedPlistPath)) {
      run('plutil', ['-lint', processedPlistPath], { stdio: 'ignore' });
      log.success('   ✓ Generated Info.plist valid');
    } else {
      log.warn('   Skipping Info.plist lint (generated at build time)');
    }
  } else {
    run('plutil', ['-lint', plistPath], { stdio: 'ignore' });
    log.success('   ✓ Info.plist valid');
  }

  log.info('Verifying scheme/build settings...');
  const args = ['-scheme', scheme, '-configuration', configuration, '-showBuildSettings'];
  if (type === 'workspace') {
    args.unshift('-workspace', containerPath);
  } else {
    args.unshift('-project', containerPath);
  }
  run('xcodebuild', args, { stdio: 'ignore' });
  log.success('   ✓ Build settings resolved');
}

module.exports = {
  detectXcodeContainer,
  detectGitRoot,
  detectScheme,
  readBuildSettings,
  readVersionFromPlist,
  updateInfoPlist,
  runPreflight,
};
