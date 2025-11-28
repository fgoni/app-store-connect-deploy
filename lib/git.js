const path = require('path');
const { run } = require('./exec');
const { log } = require('./logger');

function autoCommitChanges({ gitRoot, agvOnly, plistPath, xcodeContainerPath, changelogPath, marketing, build }) {
  if (!gitRoot) return;
  log.info('Committing version changes...');
  const filesToAdd = [];
  if (agvOnly) {
    filesToAdd.push(path.join(xcodeContainerPath, 'project.pbxproj'));
  } else {
    filesToAdd.push(plistPath);
  }
  if (changelogPath && changelogPath.length && require('fs').existsSync(changelogPath)) {
    filesToAdd.push(changelogPath);
  }
  run('git', ['add', ...filesToAdd], { cwd: gitRoot });
  const diffStatus = run('git', ['diff', '--cached', '--quiet'], { cwd: gitRoot, ignoreFailure: true });
  if (diffStatus === '' && require('child_process').spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: gitRoot }).status === 0) {
    log.warn('No changes to commit');
    return;
  }
  const message = `chore: bump version to v${marketing}+${build}

- Updated Info.plist
- Generated changelog from git commits

Generated with flutter-automatic-deploy (native)`;
  run('git', ['commit', '-m', message], { cwd: gitRoot, stdio: 'inherit' });
  log.success('✓ Changes committed');
}

function createGitTag({ gitRoot, marketing, build, changelogContent, pushTag }) {
  if (!gitRoot) return;
  log.info('Creating git tag...');
  const tagName = `v${marketing}+${build}`;
  const existing = require('child_process').spawnSync('git', ['rev-parse', tagName], { cwd: gitRoot, stdio: 'ignore' });
  if (existing.status === 0) {
    log.warn(`Tag ${tagName} already exists, skipping`);
    return;
  }
  const tagMessage = `Release ${tagName}\n\n${changelogContent.replace(/^## \\[.*\\] - .*$/gm, '').trim().split('\n').slice(0, 20).join('\n')}`;
  run('git', ['tag', '-a', tagName, '-m', tagMessage], { cwd: gitRoot });
  log.success(`✓ Created tag: ${tagName}`);
  if (pushTag) {
    log.info('  Pushing tag to remote...');
    run('git', ['push', 'origin', tagName], { cwd: gitRoot, stdio: 'inherit' });
    log.success('✓ Tag pushed');
  }
}

module.exports = { autoCommitChanges, createGitTag };
