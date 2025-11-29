#!/usr/bin/env node

/**
 * App Store Connect submission (JavaScript)
 * Mirrors submit_to_app_store.py functionality.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const jwtLib = require('jsonwebtoken');
const axiosLib = require('axios');
const { loadEnv } = require('./lib/env');
const { log, colors } = require('./lib/logger');

const PLATFORM_MAP = { ios: 'IOS', macos: 'MAC_OS' };
const RELEASE_NOTES = 'Bug fixes and improvements.';

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    version: '',
    projectPath: process.cwd(),
    dryRun: false,
    bundleId: '',
    platform: 'ios',
    latestBuild: false,
  };
  while (args.length) {
    const a = args.shift();
    switch (a) {
      case '--project-path':
        out.projectPath = args.shift() || out.projectPath;
        break;
      case '--dry-run':
        out.dryRun = true;
        break;
      case '--bundle-id':
        out.bundleId = args.shift() || '';
        break;
      case '--platform':
        out.platform = args.shift() || 'ios';
        break;
      case '--latest-build':
      case '--submit-latest':
        out.latestBuild = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        if (!out.version) {
          out.version = a;
        } else {
          throw new Error(`Unknown argument: ${a}`);
        }
    }
  }
  if (!out.version) {
    printHelp();
    throw new Error('Version is required');
  }
  if (!['ios', 'macos'].includes(out.platform)) {
    throw new Error('Platform must be ios or macos');
  }
  return out;
}

function printHelp() {
  console.log(
    `Usage: node submit_to_app_store.js <version> [--project-path PATH] [--platform ios|macos] [--dry-run] [--bundle-id ID] [--latest-build]`
  );
}

function generateJwt({ keyId, issuerId, keyPath }) {
  if (!fs.existsSync(keyPath)) {
    throw new Error(`P8 key file not found: ${keyPath}`);
  }
  const privateKey = fs.readFileSync(keyPath);
  // Match Apple examples: empty payload, ES256, aud=appstoreconnect-v1, 5 min expiry
  return jwtLib.sign({}, privateKey, {
    algorithm: 'ES256',
    expiresIn: '5m',
    issuer: issuerId,
    audience: 'appstoreconnect-v1',
    keyid: keyId,
  });
}

function request(method, endpoint, { body, token }) {
  log.info(`HTTP ${method.toUpperCase()} ${endpoint}`);
  const client = axiosLib.create({
    baseURL: 'https://api.appstoreconnect.apple.com/v1',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    timeout: 30000,
    httpsAgent: new https.Agent({ keepAlive: true }),
  });

  return client
    .request({
      method,
      url: endpoint,
      data: body || undefined,
    })
    .then((res) => res.data)
    .catch((err) => {
      const status = err.response?.status;
      const detail = err.response?.data?.errors?.[0]?.detail || err.message;
      throw new Error(`API ${status || 'ERR'}: ${detail}`);
    });
}

function findBundleId(projectPath) {
  log.info('Detecting bundle ID from Xcode project...');
  const pathObj = path.resolve(projectPath);
  const pbxprojCandidates = [];
  const asPath = (p) => path.join(p, 'project.pbxproj');

  const isPbxproj = (p) => p.endsWith('.pbxproj') && fs.existsSync(p);
  if (pathObj.endsWith('.xcodeproj') && fs.existsSync(pathObj)) {
    pbxprojCandidates.push(asPath(pathObj));
  } else if (fs.existsSync(pathObj) && fs.lstatSync(pathObj).isDirectory()) {
    const topLevel = fs.readdirSync(pathObj).filter((f) => f.endsWith('.xcodeproj'));
    if (topLevel.length) {
      pbxprojCandidates.push(...topLevel.map((f) => asPath(path.join(pathObj, f))));
    } else {
      const iosDir = path.join(pathObj, 'ios');
      const searchRoots = [pathObj];
      if (fs.existsSync(iosDir)) searchRoots.push(iosDir);
      searchRoots.forEach((root) => {
        fs.readdirSync(root, { withFileTypes: true }).forEach((dirent) => {
          if (dirent.isDirectory() && dirent.name.endsWith('.xcodeproj')) {
            pbxprojCandidates.push(asPath(path.join(root, dirent.name)));
          }
        });
      });
    }
  }

  const ignore = new Set(['Pods', 'Carthage', 'SourcePackages', 'DerivedData', 'checkouts', '.build']);
  const score = (p) => {
    const parts = new Set(path.normalize(p).split(path.sep));
    let s = 0;
    if (ignoreIntersection(parts, ignore)) s += 3;
    return s;
  };
  function ignoreIntersection(setA, ignoreSet) {
    for (const item of setA) {
      if (ignoreSet.has(item)) return true;
    }
    return false;
  }
  const pbxprojPath = pbxprojCandidates.length
    ? pbxprojCandidates.sort((a, b) => score(a) - score(b))[0]
    : null;

  if (!pbxprojPath || !fs.existsSync(pbxprojPath)) {
    log.error('Could not find project.pbxproj file');
    return null;
  }

  const content = fs.readFileSync(pbxprojPath, 'utf8');
  const match = content.match(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*([^;]+);/);
  if (!match) {
    log.error('Could not parse bundle ID from project file');
    return null;
  }
  const bundleId = match[1].trim().replace(/"/g, '');
  log.success(`Found bundle ID: ${bundleId}`);
  return bundleId;
}

async function findAppId(bundleId, token) {
  log.info(`Finding app with bundle ID: ${bundleId}`);
  const res = await request('GET', `/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`, { token });
  if (!res?.data?.length) {
    throw new Error(`App not found with bundle ID: ${bundleId}`);
  }
  const app = res.data[0];
  log.success(`Found app: ${app.attributes.name} (ID: ${app.id})`);
  return app.id;
}

async function healthCheckApps(token) {
  try {
    const res = await request('GET', `/apps`, { token });
    const apps = res?.data || [];
    log.success(`Health check OK: fetched ${apps.length} app(s)`);
  } catch (err) {
    throw new Error(`Health check failed (apps): ${err.message}`);
  }
}

async function waitForBuild({ appId, buildNumber, platformApi, token, dryRun }) {
  const platformLabel = platformApi === 'IOS' ? 'iOS' : 'macOS';
  if (dryRun) {
    log.warn('[DRY RUN] Skipping build processing wait');
    return 'dry-run-build-id';
  }
  const start = Date.now();
  let lastState = '';
  while (Date.now() - start < 20 * 60 * 1000) {
    const res = await request('GET', `/builds?filter[app]=${appId}&sort=-uploadedDate&limit=10`, { token });
    const builds = res?.data || [];
    const buildSummary = builds
      .map((b) => `${b.attributes.version}:${b.attributes.processingState || 'UNKNOWN'}`)
      .join(', ');
    log.info(`Builds count: ${builds.length}${buildSummary ? ` | ${buildSummary}` : ''}`);
    let target = null;
    if (buildNumber) {
      target = builds.find((b) => b.attributes.version === buildNumber);
      if (!target) {
        log.info(`Awaiting build ${buildNumber}; not found yet.`);
      }
    } else {
      target = builds[0];
    }
    if (!target) {
      await sleep(5000);
      continue;
    }
    const state = target.attributes.processingState || 'UNKNOWN';
    if (state !== lastState) {
      log.info(`Build ${target.attributes.version} - State: ${state}`);
      lastState = state;
    }
    if (state === 'VALID') {
      log.success(`Build ${target.attributes.version} is ready`);
      return target.id;
    }
    if (state === 'INVALID') {
      throw new Error(`Build ${target.attributes.version} processing failed`);
    }
    await sleep(5000);
  }
  throw new Error('Timeout waiting for build to process');
}

async function getOrCreateVersion({ appId, versionString, platformApi, token, dryRun }) {
  const res = await request(
    'GET',
    `/apps/${appId}/appStoreVersions?filter[platform]=${platformApi}&filter[versionString]=${encodeURIComponent(versionString)}`,
    { token }
  );
  if (res?.data?.length) {
    const v = res.data[0];
    log.success(`Found existing version ${versionString} (State: ${v.attributes.appStoreState})`);
    if (['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE', 'READY_FOR_SALE'].includes(v.attributes.appStoreState)) {
      log.warn(`Version already in state ${v.attributes.appStoreState}, skipping submission.`);
      return null;
    }
    return v.id;
  }
  if (dryRun) {
    log.warn(`[DRY RUN] Would create version ${versionString}`);
    return 'dry-run-version-id';
  }
  const payload = {
    data: {
      type: 'appStoreVersions',
      attributes: { platform: platformApi, versionString },
      relationships: { app: { data: { type: 'apps', id: appId } } },
    },
  };
  const created = await request('POST', '/appStoreVersions', { token, body: payload });
  const id = created?.data?.id;
  if (!id) throw new Error('Failed to create version');
  log.success(`Created version ${versionString}`);
  return id;
}

async function linkBuild({ versionId, buildId, token, dryRun }) {
  if (dryRun) {
    log.warn('[DRY RUN] Would link build to version');
    return;
  }
  const payload = {
    data: {
      type: 'appStoreVersions',
      id: versionId,
      relationships: {
        build: { data: { type: 'builds', id: buildId } },
      },
    },
  };
  await request('PATCH', `/appStoreVersions/${versionId}`, { token, body: payload });
  log.success('Linked build to version');
}

async function addReleaseNotes({ versionId, notes, token, dryRun }) {
  if (dryRun) {
    log.warn('[DRY RUN] Would add release notes');
    return;
  }
  const res = await request('GET', `/appStoreVersions/${versionId}/appStoreVersionLocalizations`, { token });
  const locs = res?.data || [];
  for (const loc of locs) {
    const locId = loc.id;
    const locale = loc.attributes.locale;
    const payload = { data: { type: 'appStoreVersionLocalizations', id: locId, attributes: { whatsNew: notes } } };
    await request('PATCH', `/appStoreVersionLocalizations/${locId}`, { token, body: payload });
    log.info(`Release notes set for ${locale}`);
  }
  log.success('Release notes applied');
}

async function submitForReview({ versionId, appId, token, dryRun }) {
  if (dryRun) {
    log.warn('[DRY RUN] Would submit for review');
    return;
  }
  // Create review submission
  const create = await request('POST', '/reviewSubmissions', {
    token,
    body: { data: { type: 'reviewSubmissions', relationships: { app: { data: { type: 'apps', id: appId } } } } },
  });
  const submissionId = create?.data?.id;
  if (!submissionId) throw new Error('Failed to create review submission');
  // Add version to submission
  await request('POST', '/reviewSubmissionItems', {
    token,
    body: {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: { data: { type: 'reviewSubmissions', id: submissionId } },
          appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
        },
      },
    },
  });
  // Confirm submission
  await request('PATCH', `/reviewSubmissions/${submissionId}`, {
    token,
    body: { data: { type: 'reviewSubmissions', id: submissionId, attributes: { submitted: true } } },
  });
  log.success('Submitted for review');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  loadEnv(log);
  const args = parseArgs();

  const keyId = process.env.APP_STORE_API_KEY_ID;
  const issuerId = process.env.APP_STORE_ISSUER_ID;
  const keyPath =
    process.env.APP_STORE_P8_KEY_PATH ||
    (keyId ? path.join(process.env.HOME || '', `.appstoreconnect/private_keys/AuthKey_${keyId}.p8`) : '');

  log.info(`Using API Key ID: ${keyId || 'undefined'}`);
  log.info(`Using Issuer ID: ${issuerId || 'undefined'}`);
  log.info(`Using P8 Key Path: ${keyPath || 'undefined'}`);

  const versionFull = args.version;
  let versionPart = versionFull;
  let buildNumber = null;
  if (versionFull.includes('+')) {
    [versionPart, buildNumber] = versionFull.split('+');
    log.info(`Parsed: Version ${versionPart}, Build ${buildNumber}`);
  } else {
    log.info(`Version ${versionPart} (no build number)`);
  }

  if (!keyId || !issuerId || !keyPath) {
    throw new Error('Missing APP_STORE_API_KEY_ID or APP_STORE_ISSUER_ID (or key path)');
  }

  const token = generateJwt({ keyId, issuerId, keyPath });
  log.info(`JWT: ${token}`);

  // Health check against ASC before proceeding
  await healthCheckApps(token);

  const bundleId = args.bundleId || findBundleId(args.projectPath);
  if (!bundleId) throw new Error('Bundle ID not found; use --bundle-id');

  const appId = await findAppId(bundleId, token);
  const effectiveBuildNumber = args.latestBuild ? null : buildNumber;
  const buildId = await waitForBuild({
    appId,
    buildNumber: effectiveBuildNumber,
    platformApi: PLATFORM_MAP[args.platform],
    token,
    dryRun: args.dryRun,
  });
  const versionId = await getOrCreateVersion({
    appId,
    versionString: versionPart,
    platformApi: PLATFORM_MAP[args.platform],
    token,
    dryRun: args.dryRun,
  });
  if (!versionId) return;

  await linkBuild({ versionId, buildId, token, dryRun: args.dryRun });
  await addReleaseNotes({ versionId, notes: RELEASE_NOTES, token, dryRun: args.dryRun });
  await submitForReview({ versionId, appId, token, dryRun: args.dryRun });
}

if (require.main === module) {
  main().catch((err) => {
    log.error(err.message);
    process.exit(1);
  });
}
