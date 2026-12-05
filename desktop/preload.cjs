const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('s2vDesktop', {
  checkForUpdates: () => ipcRenderer.invoke('s2v:check-for-updates'),
  setLanguage: language => ipcRenderer.send('s2v:language', language),
});
