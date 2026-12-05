const releaseRoot = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases';
const latestReleaseApi = 'https://api.github.com/repos/minh-kendo25/Silde-to-Video-AI/releases/latest';

function stableVersion(value) {
  const match = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(value);
  return match ? match.slice(1).map(Number) : null;
}

function getWindowsUpdate(currentVersion, release) {
  const current = stableVersion(currentVersion);
  const candidate = stableVersion(release?.tag_name);
  if (!current || !candidate || release.draft || release.prerelease) return null;
  const difference = candidate.map((value, i) => value - current[i]).find(value => value !== 0) ?? 0;
  if (difference <= 0) return null;
  const version = candidate.join('.');
  const file = `Slide-to-Video-AI-Setup-${version}-x64.exe`;
  const url = `${releaseRoot}/download/${release.tag_name}/${file}`;
  if (!Array.isArray(release.assets) || !release.assets.some(asset => asset?.name === file && asset.browser_download_url === url)) return null;
  return { version, url };
}

async function checkLatestWindowsUpdate(currentVersion) {
  const response = await fetch(latestReleaseApi, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Slide-to-Video-AI' },
    signal: AbortSignal.timeout(6000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`GitHub Releases returned ${response.status}`);
  return getWindowsUpdate(currentVersion, await response.json());
}

module.exports = { checkLatestWindowsUpdate, getWindowsUpdate };
