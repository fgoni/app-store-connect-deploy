const { spawnSync } = require('child_process');

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: options.stdio || 'pipe',
    cwd: options.cwd,
    env: { ...process.env, ...(options.env || {}) },
  });

  if (res.error) throw res.error;
  if (!options.ignoreFailure && res.status !== 0) {
    const stderr = res.stderr || '';
    const stdout = res.stdout || '';
    const message = options.errorMessage || `${cmd} ${args.join(' ')} failed with code ${res.status}`;
    const err = new Error(message);
    err.stderr = stderr.trim();
    err.stdout = stdout.trim();
    err.status = res.status;
    throw err;
  }
  return (res.stdout || '').trim();
}

module.exports = { run };
