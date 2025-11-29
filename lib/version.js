function bumpVersion(bumpType, marketingVersion, buildNumber) {
  const [majorRaw, minorRaw = '0', patchRaw = '0'] = marketingVersion.split('.');
  let major = parseInt(majorRaw, 10) || 0;
  let minor = parseInt(minorRaw, 10) || 0;
  let patch = parseInt(patchRaw, 10) || 0;
  let build = parseInt(buildNumber, 10) || 0;

  switch (bumpType) {
    case 'major':
      major += 1;
      minor = 0;
      patch = 0;
      build += 1;
      break;
    case 'minor':
      minor += 1;
      patch = 0;
      build += 1;
      break;
    case 'patch':
      patch += 1;
      build += 1;
      break;
    case 'build':
      build += 1;
      break;
    default: {
      const [rawMarketing, rawBuild] = bumpType.split('+');
      if (!rawBuild || !rawMarketing) throw new Error('Invalid version format. Use MAJOR.MINOR.PATCH+BUILD');
      return { marketing: rawMarketing, build: rawBuild };
    }
  }

  return { marketing: `${major}.${minor}.${patch}`, build: String(build) };
}

module.exports = { bumpVersion };
