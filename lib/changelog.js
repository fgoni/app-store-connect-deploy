const { run } = require('./exec');
const { log, colors } = require('./logger');

function generateChangelog(gitRoot, versionString) {
  if (!gitRoot) {
    return { content: '' };
  }

  log.info('Generating changelog from git commits...');
  const lastTag = run('git', ['tag', '--sort=-v:refname'], { cwd: gitRoot })
    .split('\n')
    .find((t) => /^v?\d+\.\d+\.\d+/.test(t));

  let commits = [];
  if (lastTag) {
    log.info(`  Last release: ${lastTag}`);
    commits = run('git', ['log', `${lastTag}..HEAD`, '--pretty=format:%s', '--no-merges'], { cwd: gitRoot }).split('\n');
  } else {
    log.warn('  No previous version tag found, using last 20 commits');
    commits = run('git', ['log', '--pretty=format:%s', '--no-merges'], { cwd: gitRoot })
      .split('\n')
      .slice(0, 20);
  }

  let added = '';
  let changed = '';
  let fixed = '';
  commits.forEach((commit) => {
    if (!commit) return;
    const featMatch = commit.match(/^feat(\(.*\))?:\s+(.+)$/);
    const fixMatch = commit.match(/^fix(\(.*\))?:\s+(.+)$/);
    const miscMatch = commit.match(/^(refactor|perf|style|chore)(\(.*\))?:\s+(.+)$/);
    if (featMatch) {
      added += `- ${featMatch[2]}\n`;
    } else if (fixMatch) {
      fixed += `- ${fixMatch[2]}\n`;
    } else if (miscMatch) {
      changed += `- ${miscMatch[3]}\n`;
    } else if (/^[A-Z]/.test(commit)) {
      if (/^(Add|Implement|Create|Build)/.test(commit)) {
        added += `- ${commit}\n`;
      } else if (/^(Fix|Resolve|Correct)/.test(commit)) {
        fixed += `- ${commit}\n`;
      } else {
        changed += `- ${commit}\n`;
      }
    }
  });

  let content = `## [${versionString}] - ${new Date().toISOString().slice(0, 10)}\n`;
  if (added) content += `\n### Added\n${added}`;
  if (changed) content += `\n### Changed\n${changed}`;
  if (fixed) content += `\n### Fixed\n${fixed}`;

  log.plain('');
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain(`${colors.magenta}Changelog Preview:${colors.reset}`);
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);
  log.plain(content.split('\n').slice(0, 20).join('\n'));
  log.plain(`${colors.magenta}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${colors.reset}`);

  return { content };
}

function updateChangelogFile(changelogPath, content) {
  const fs = require('fs');
  if (!content || !fs.existsSync(changelogPath)) return;
  const existing = fs.readFileSync(changelogPath, 'utf8').split('\n');
  const out = [];
  let inserted = false;
  existing.forEach((line, index) => {
    out.push(line);
    if (!inserted && /^# /.test(line)) {
      out.push('');
      out.push(content);
      inserted = true;
    } else if (!inserted && index === 0 && line.trim() === '') {
      out.push(content);
      inserted = true;
    }
  });
  if (!inserted) {
    out.unshift(content);
  }
  fs.writeFileSync(changelogPath, out.join('\n'), 'utf8');
  log.success('✓ CHANGELOG.md updated');
}

module.exports = { generateChangelog, updateChangelogFile };
