const fs = require('fs');
const path = require('path');
const jwtLib = require('jsonwebtoken');
const { loadEnv } = require('../lib/env');
const { log } = require('../lib/logger');

loadEnv(log);

const keyId = process.env.APP_STORE_API_KEY_ID;
const issuerId = process.env.APP_STORE_ISSUER_ID;
const keyPath =
  process.env.APP_STORE_P8_KEY_PATH ||
  (keyId ? path.join(process.env.HOME || '', `.appstoreconnect/private_keys/AuthKey_${keyId}.p8`) : '');

function main() {
  if (!keyId || !issuerId || !keyPath) {
    console.error('Missing APP_STORE_API_KEY_ID or APP_STORE_ISSUER_ID or key path');
    process.exit(1);
  }
  if (!fs.existsSync(keyPath)) {
    console.error(`Key not found at ${keyPath}`);
    process.exit(1);
  }
  const privateKey = fs.readFileSync(keyPath);
  const token = jwtLib.sign({}, privateKey, {
    algorithm: 'ES256',
    expiresIn: '50m',
    issuer: issuerId,
    audience: 'appstoreconnect-v1',
    keyid: keyId,
  });

  console.log('kid:', keyId);
  console.log('iss:', issuerId);
  console.log('keyPath:', keyPath);
  console.log('JWT length:', token.length);
  console.log('JWT:', token);
}

main();
