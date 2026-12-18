const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('elisaDesktop', {
  platform: process.platform,
  isDesktopApp: true,
  version: '2.0.0',
  vault: {
    getStatus: () => ipcRenderer.invoke('vault:getStatus'),
    setKey: (provider, value) => ipcRenderer.invoke('vault:setKey', { provider, value }),
    deleteKey: (provider) => ipcRenderer.invoke('vault:deleteKey', provider),
    testProvider: (provider) => ipcRenderer.invoke('vault:testProvider', provider),
  },
  files: {
    pickDocuments: () => ipcRenderer.invoke('files:pickDocuments'),
  },
  system: {
    openVaultFolder: () => ipcRenderer.invoke('system:openVaultFolder'),
    importEnvFile: () => ipcRenderer.invoke('system:importEnvFile'),
  },
});
