const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  loadData: () => ipcRenderer.invoke('load-data'),
  loadDataBackup: () => ipcRenderer.invoke('load-data-backup'),
  saveData: (data) => ipcRenderer.invoke('save-data', data),
  saveDataSync: (data) => ipcRenderer.sendSync('save-data-sync', data),
  hasDataFile: () => ipcRenderer.invoke('has-data-file'),
  getDataPath: () => ipcRenderer.invoke('get-data-path'),
  isElectron: true,
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  notifyUpdaterReady: () => ipcRenderer.invoke('updater-ready'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  setBrandIcons: (palette, theme, trayContrast) =>
    ipcRenderer.invoke('set-brand-icons', { palette, theme, trayContrast }),
  getDesktopBrandPrefs: () => ipcRenderer.invoke('get-desktop-brand-prefs'),
  applyTaskbarIconAndRestart: () => ipcRenderer.invoke('apply-taskbar-icon-and-restart'),
  onUpdateEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update-event', listener);
    return () => ipcRenderer.removeListener('update-event', listener);
  },
  onFlushSave: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('flush-save', listener);
    return () => ipcRenderer.removeListener('flush-save', listener);
  },
  notifyFlushSaveDone: () => ipcRenderer.send('flush-save-done'),
  onQuickCapture: (callback) => {
    ipcRenderer.on('quick-capture', () => callback());
  },
  onAuthCallbackUrl: (callback) => {
    const listener = (_event, url) => callback(url);
    ipcRenderer.on('auth-callback-url', listener);
    return () => ipcRenderer.removeListener('auth-callback-url', listener);
  },
});
