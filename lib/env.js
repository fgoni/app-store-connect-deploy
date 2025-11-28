const fs = require('fs');
const path = require('path');

function loadEnv(log) {
  let dotenvLoaded = false;
  let dotenvError = null;
  let dotenvPathUsed = '';

  try {
    const dotenv = require('dotenv');
    const candidatePaths = [
      path.resolve(process.cwd(), '.env'),
      path.resolve(__dirname, '..', '.env'),
    ];
    for (const candidate of candidatePaths) {
      if (fs.existsSync(candidate)) {
        const result = dotenv.config({ path: candidate, override: true });
        if (!result.error) {
          dotenvLoaded = true;
          dotenvPathUsed = candidate;
          break;
        } else {
          dotenvError = result.error;
        }
      }
    }
  } catch (err) {
    dotenvError = err;
  }

  if (dotenvLoaded) {
    log.info(`Loaded environment from ${dotenvPathUsed}`);
  } else if (dotenvError && dotenvError.code === 'MODULE_NOT_FOUND') {
    log.warn('dotenv not installed. Run `npm install dotenv` or export variables manually.');
  } else {
    log.warn('No .env file found. Falling back to existing environment variables.');
  }

  return { dotenvLoaded, dotenvError, dotenvPathUsed };
}

module.exports = { loadEnv };
