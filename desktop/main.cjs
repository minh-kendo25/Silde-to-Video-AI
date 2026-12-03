const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

// An explicit directory is useful for isolated desktop smoke tests.
app.setPath('userData', process.env.S2V_DESKTOP_USER_DATA
  ? path.resolve(process.env.S2V_DESKTOP_USER_DATA)
  : path.join(app.getPath('appData'), 'slide-to-video-ai'));
let window;
let server;
let closing = false;
let log;

function stopServer() {
  if (!server || server.exitCode !== null) return;
  // Stop only the process tree started by this window, including export workers.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else server.kill('SIGTERM');
}

function freePort(preferred = 0) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', error => {
      if (preferred && error.code === 'EADDRINUSE') freePort().then(resolve, reject);
      else reject(error);
    });
    probe.listen(preferred, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForServer(origin) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Local server stopped (${server.exitCode}).`);
    try {
      const response = await fetch(`${origin}/api/projects`, { signal: AbortSignal.timeout(1200) });
      if (response.ok) return;
    } catch { /* Wait for the local process to listen. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Local server did not start within 60 seconds.');
}

function openExternal(url) {
  try {
    if (['https:', 'http:', 'mailto:'].includes(new URL(url).protocol)) void shell.openExternal(url);
  } catch { /* Ignore invalid destinations. */ }
}

async function start() {
  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  log = fs.createWriteStream(path.join(app.getPath('userData'), 'desktop.log'), { flags: 'a' });
  const portFile = path.join(app.getPath('userData'), 'desktop-port.json');
  let preferred = 0;
  try { const saved = JSON.parse(fs.readFileSync(portFile, 'utf8')); if (Number.isInteger(saved.port) && saved.port >= 1024 && saved.port <= 65535) preferred = saved.port; } catch { /* First launch. */ }
  const port = await freePort(preferred);
  fs.writeFileSync(portFile, JSON.stringify({ port }));
  const origin = `http://127.0.0.1:${port}`;
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), S2V_DATA_DIR: dataDir,
    DOTENV_CONFIG_PATH: path.join(app.getPath('userData'), 'desktop-no-env'),
  };
  // A shared installer must never inherit personal keys from the launch shell.
  for (const key of Object.keys(env)) if (/^GEMINI_API_KEY(S|_\d+)?$/.test(key) || key === 'NODE_OPTIONS') delete env[key];
  server = spawn(process.execPath, [path.join(app.getAppPath(), 'desktop-runtime', 'server.mjs')], {
    cwd: app.getAppPath(), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.pipe(log, { end: false });
  server.stderr.pipe(log, { end: false });
  server.on('error', error => { if (!closing) { dialog.showErrorBox('Slide to Video AI', error.message); app.quit(); } });
  server.on('exit', () => { if (!closing && window) { dialog.showErrorBox('Slide to Video AI', 'The local server stopped. Please reopen the app.'); app.quit(); } });
  await waitForServer(origin);
  window = new BrowserWindow({
    width: 1500, height: 960, minWidth: 1000, minHeight: 700,
    title: 'Slide to Video AI', backgroundColor: '#11151d', show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) { event.preventDefault(); openExternal(url); }
  });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.webContents.session.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())) });
  });
  window.once('ready-to-show', () => window.show());
  await window.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.on('before-quit', () => { closing = true; stopServer(); log?.end(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Slide to Video AI — Startup error', `${error.message}\n\nDetails: ${path.join(app.getPath('userData'), 'desktop.log')}`);
    app.quit();
  });
}
