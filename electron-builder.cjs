const path = require('node:path');
const os = require('node:os');

module.exports = {
  appId: 'com.minhkendo.slidetovideoai',
  productName: 'Slide to Video AI',
  asar: false,
  npmRebuild: false,
  electronDist: path.join(__dirname, 'node_modules', 'electron', 'dist'),
  directories: { output: path.join(os.homedir(), 'Downloads', 'Slide-to-Video-AI-Windows') },
  files: ['dist/**/*', 'desktop/**/*', 'desktop-runtime/**/*', 'package.json', '!**/.env*', '!data/**/*'],
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'desktop/assets/icon.ico', signExecutable: false },
  nsis: {
    oneClick: true, perMachine: false, allowElevation: false,
    createDesktopShortcut: true, createStartMenuShortcut: true,
    deleteAppDataOnUninstall: false,
    artifactName: 'Slide-to-Video-AI-Setup-${version}-x64.${ext}',
  },
};
