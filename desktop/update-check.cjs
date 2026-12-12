const releaseRoot = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases';
const latestReleaseApi = 'https://api.github.com/repos/minh-kendo25/Silde-to-Video-AI/releases/latest';

const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

async function fetchReleaseAsset(url, signal, method = 'GET') {
  let destination = new URL(url);
  for (let redirects = 0; redirects <= 4; redirects++) {
    if (destination.protocol !== 'https:' || !downloadHosts.has(destination.host) || destination.username || destination.password) {
      throw new Error('Unexpected installer host.');
    }
    const response = await fetch(destination, { signal, method, redirect: 'manual' });
    if (response.status === 200) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) throw new Error('Installer download failed.');
    destination = new URL(location, destination);
  }
  throw new Error('Too many installer redirects.');
}

function stableVersion(value) {
  const match = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(value);
  return match ? match.slice(1).map(Number) : null;
}

function newerInstaller(currentVersion, release) {
  const current = stableVersion(currentVersion);
  const candidate = stableVersion(release?.tag_name);
  if (!current || !candidate || release.draft || release.prerelease) return null;
  const difference = candidate.map((value, i) => value - current[i]).find(value => value !== 0) ?? 0;
  if (difference <= 0) return null;
  const version = candidate.join('.');
  const file = `Slide-to-Video-AI-Setup-${version}-x64.exe`;
  const url = `${releaseRoot}/download/${release.tag_name}/${file}`;
  return { version, url, file };
}

function getWindowsUpdate(currentVersion, release) {
  const installer = newerInstaller(currentVersion, release);
  if (!installer) return null;
  const { version, url, file } = installer;
  const asset = Array.isArray(release.assets) && release.assets.find(item => item?.name === file && item.browser_download_url === url);
  if (!asset) return null;
  if (asset.state !== 'uploaded' || !Number.isSafeInteger(asset.size) || asset.size <= 0 ||
      !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
    throw new Error('The Windows installer is missing verified release metadata.');
  }
  return { version, url, size: asset.size, digest: asset.digest.slice(7).toLowerCase() };
}

// The public release page remains available when a shared network exhausts its API quota.
async function checkReleasePage(currentVersion) {
  const signal = AbortSignal.timeout(15000);
  const latest = await fetch(releaseRoot + '/latest', { method: 'HEAD', signal, redirect: 'manual' });
  const location = latest.headers.get('location');
  const prefix = releaseRoot + '/tag/';
  if (!location?.startsWith(prefix)) throw new Error('Unknown latest release.');
  const tag = location.slice(prefix.length);
  if (!stableVersion(tag)) throw new Error('Invalid release tag.');
  const installer = newerInstaller(currentVersion, { tag_name: tag });
  if (!installer) return null;
  const listing = await fetch(releaseRoot + '/expanded_assets/' + tag, { signal, redirect: 'error' });
  if (!listing.ok) throw new Error('Release assets unavailable.');
  const expected = new URL(installer.url).pathname;
  const row = (await listing.text()).split('</li>').find(item => item.includes('href="' + expected + '"'));
  const digest = row?.match(/value="sha256:([0-9a-f]{64})"/i)?.[1];
  if (!digest) throw new Error('No matching installer digest.');
  const headers = await fetchReleaseAsset(installer.url, signal, 'HEAD');
  const size = Number(headers.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('Missing installer size.');
  return { version: installer.version, url: installer.url, digest: digest.toLowerCase(), size };
}

async function checkLatestWindowsUpdate(currentVersion) {
  const response = await fetch(latestReleaseApi, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Slide-to-Video-AI' },
    signal: AbortSignal.timeout(6000),
    redirect: 'error',
  });
  if ([403, 429].includes(response.status)) {
    await response.body?.cancel();
    return checkReleasePage(currentVersion);
  }
  if (!response.ok) throw new Error(`GitHub Releases returned ${response.status}`);
  return getWindowsUpdate(currentVersion, await response.json());
}

module.exports = { checkLatestWindowsUpdate, getWindowsUpdate, fetchReleaseAsset };
