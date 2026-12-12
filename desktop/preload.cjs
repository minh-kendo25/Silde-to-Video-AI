const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('s2vDesktop', {
  updates: process.platform === 'win32' ? {
    status: () => ipcRenderer.invoke('s2v:update', 'status'),
    check: () => ipcRenderer.invoke('s2v:update', 'check'),
    download: () => ipcRenderer.invoke('s2v:update', 'download'),
    cancel: () => ipcRenderer.invoke('s2v:update', 'cancel'),
    install: () => ipcRenderer.invoke('s2v:update', 'install'),
    onStatus: callback => subscribe('s2v:update-status', callback),
    onOpen: callback => subscribe('s2v:open-updates', callback),
  } : undefined,
  setLanguage: language => ipcRenderer.send('s2v:language', language),
});
