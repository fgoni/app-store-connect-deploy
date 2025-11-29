#!/usr/bin/env node

/**
 * Native Automatic Deploy (Xcode) - JavaScript edition
 * Logic split into focused modules for readability and maintenance.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const { log, colors } = require('./lib/logger');
const { loadEnv } = require('./lib/env');
const { parseArguments, showUsage } = require('./lib/args');
const { bumpVersion } = require('./lib/version');
const { generateChangelog, updateChangelogFile } = require('./lib/changelog');
const { autoCommitChanges, createGitTag } = require('./lib/git');
const {
  detectXcodeContainer,
  detectGitRoot,
  detectScheme,
  readBuildSettings,
  readVersionFromPlist,
  updateInfoPlist,
  runPreflight,
} = require('./lib/xcode');
const { runReleaseFlow } = require('./lib/release');

function promptConfirm(message) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`${message} (Y/n) `, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      if (trimmed === '') return resolve(true);
      resolve(/^y/i.test(trimmed));
    });
  });
}

async function main() {
  try {
    loadEnv(log);

    const args = parseArguments(process.argv.slice(2), log);

    log.plain(`${colors.cyan}Detecting Xcode project...${colors.reset}`);
    const container = detectXcodeContainer({ workspace: args.workspace, project: args.project, startDir: process.cwd() });
    if (!container) throw new Error('Could not find an .xcworkspace or .xcodeproj');
    const projectRoot = path.dirname(container.path);
    log.success(`✓ Found ${container.type}: ${colors.cyan}${container.path}${colors.reset}`);
    log.info(`  Project root: ${projectRoot}`);

    const gitRoot = args.noGit ? null : detectGitRoot(projectRoot);
    if (gitRoot) {
      log.info(`  Git root: ${gitRoot}`);
    } else if (!args.noGit) {
      log.warn('Warning: Not a git repository, changelog generation disabled');
    }

    const scheme = args.scheme || detectScheme(container.path, container.type, args.configuration);
    const buildSettings = readBuildSettings(container.path, container.type, scheme, args.configuration);

    let agvOnly = false;
    let plistPath = '';
    if (!buildSettings.INFOPLIST_FILE) {
      agvOnly = true;
      log.warn('Info.plist not specified (GENERATE_INFOPLIST_FILE=YES). Will update MARKETING_VERSION/CURRENT_PROJECT_VERSION via agvtool.');
    } else {
      const baseDir = buildSettings.PROJECT_DIR || projectRoot;
      plistPath = path.isAbsolute(buildSettings.INFOPLIST_FILE)
        ? buildSettings.INFOPLIST_FILE
        : path.resolve(baseDir, buildSettings.INFOPLIST_FILE);
      if (!fs.existsSync(plistPath)) throw new Error(`Info.plist not found at ${plistPath}`);
      log.success(`✓ Info.plist: ${colors.cyan}${plistPath}${colors.reset}`);
    }

    if (buildSettings.PRODUCT_BUNDLE_IDENTIFIER) {
      log.info(`  Bundle ID: ${buildSettings.PRODUCT_BUNDLE_IDENTIFIER}`);
    }

    let marketingVersion;
    let buildNumber;
    if (agvOnly) {
      marketingVersion = buildSettings.MARKETING_VERSION || '1.0.0';
      buildNumber = /^\d+$/.test(buildSettings.CURRENT_PROJECT_VERSION || '') ? buildSettings.CURRENT_PROJECT_VERSION : '1';
      if (!buildSettings.MARKETING_VERSION) log.warn('MARKETING_VERSION missing, defaulting to 1.0.0');
      if (!/^\d+$/.test(buildSettings.CURRENT_PROJECT_VERSION || '')) log.warn('CURRENT_PROJECT_VERSION missing or non-numeric, defaulting to 1');
    } else {
      const { marketing, build } = readVersionFromPlist(plistPath);
      marketingVersion = marketing || '1.0.0';
      buildNumber = /^\d+$/.test(build) ? build : '1';
      if (!marketing) log.warn('CFBundleShortVersionString missing, defaulting to 1.0.0');
      if (!/^\d+$/.test(build || '')) log.warn('CFBundleVersion missing or non-numeric, defaulting to 1');
    }

    const originalMarketing = marketingVersion;
    const originalBuild = buildNumber;

    const bumped = bumpVersion(args.bumpType, marketingVersion, buildNumber);
    marketingVersion = bumped.marketing;
    buildNumber = bumped.build;

    log.plain('');
    log.info(`Current version: ${colors.green}${originalMarketing}+${originalBuild}${colors.reset}`);
    log.success(`New version:     ${colors.green}${marketingVersion}+${buildNumber}${colors.reset}`);

    const changelog = generateChangelog(gitRoot, `${marketingVersion}+${buildNumber}`);

    if (!args.dryRun) {
      const confirmed = await promptConfirm(`Update version to ${marketingVersion}+${buildNumber}?`);
      if (!confirmed) {
        log.error('Aborted');
        process.exit(0);
      }
    } else {
      log.info(`[DRY RUN] Would update version to ${marketingVersion}+${buildNumber}`);
    }

    if (!args.dryRun) {
      updateInfoPlist({
        agvOnly,
        projectRoot,
        marketing: marketingVersion,
        build: buildNumber,
        plistPath,
      });
    }

    const changelogPath = gitRoot ? path.join(gitRoot, 'CHANGELOG.md') : '';
    if (changelog.content && changelogPath) {
      if (!args.dryRun) {
        updateChangelogFile(changelogPath, changelog.content);
      } else {
        log.info('[DRY RUN] Would update CHANGELOG.md');
      }
    }

    if (args.autoCommit && !args.dryRun && gitRoot && !args.noGit) {
      autoCommitChanges({
        gitRoot,
        agvOnly,
        plistPath,
        xcodeContainerPath: container.path,
        changelogPath,
        marketing: marketingVersion,
        build: buildNumber,
      });
    }

    if (args.createTag && !args.dryRun && gitRoot && !args.noGit) {
      createGitTag({
        gitRoot,
        marketing: marketingVersion,
        build: buildNumber,
        changelogContent: changelog.content || '',
        pushTag: args.pushTag,
      });
    } else if (args.createTag && args.dryRun) {
      log.info(`[DRY RUN] Would create git tag: v${marketingVersion}+${buildNumber}`);
      if (args.pushTag) log.info('[DRY RUN] Would push tag to remote');
    }

    if (args.runRelease) {
      if (args.dryRun) {
        log.info('[DRY RUN] Would run release process');
        process.exit(0);
      }
      runPreflight({
        agvOnly,
        processedPlistPath: buildSettings.PROCESSED_INFOPLIST_PATH,
        plistPath,
        type: container.type,
        containerPath: container.path,
        scheme,
        configuration: args.configuration,
      });
      await runReleaseFlow({
        skipIos: args.skipIos,
        runMacos: args.runMacos,
        skipSubmit: args.skipSubmit,
        containerPath: container.path,
        type: container.type,
        scheme,
        configuration: args.configuration,
        projectRoot,
        marketing: marketingVersion,
        build: buildNumber,
        iosExportOptions: args.iosExportOptions,
        macosExportOptions: args.macosExportOptions,
        pushTag: args.pushTag && gitRoot,
        bundleId: args.bundleId,
      });
    } else {
      log.plain('');
      log.success('Version bump complete!');
      if (!args.dryRun) {
        log.plain('');
        log.info('Next steps:');
        let step = 1;
        log.plain(`  ${colors.blue}${step++}.${colors.reset} Review Info.plist and CHANGELOG.md`);
        if (!args.autoCommit) {
          log.plain(`  ${colors.blue}${step++}.${colors.reset} Commit: git add . && git commit -m "chore: bump version to v${marketingVersion}+${buildNumber}"`);
        }
        if (!args.createTag) {
          log.plain(`  ${colors.blue}${step++}.${colors.reset} Tag: git tag v${marketingVersion}+${buildNumber}`);
        }
        log.plain(`  ${colors.blue}${step++}.${colors.reset} Push: git push${args.pushTag ? ` && git push origin v${marketingVersion}+${buildNumber}` : ''}`);
        log.plain('');
        log.info(`  Or run full release: ${colors.yellow}node bump_version.js ${args.bumpType} --release${args.runMacos ? ' --macos' : ''}${colors.reset}`);
      }
    }
  } catch (err) {
    log.error(err.message);
    if (err.stderr) log.error(err.stderr);
    showUsage(log);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
