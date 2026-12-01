const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  MenuItem,
  nativeImage,
  shell,
  nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { setupAutoUpdater, onRendererReady, checkForUpdates, downloadUpdate, installUpdate, waitForRendererFlush, resolvePendingFlush, getIsInstallingUpdate } = require('./update.cjs');
const { getTrayIcon, getWindowIcon } = require('./icon-utils.cjs');

app.setName('Dino');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.notes.app');
}

const isDev = !app.isPackaged;
let mainWindow;
let tray;
let brandPalette = 'default';
let brandTheme = 'light';
/** @type {'auto' | 'light' | 'dark'} */
let trayIconContrast = 'auto';
/** @type {string | null} */
let pendingExeIconPatch = null;

const AUTH_CALLBACK_PREFIX = 'notes://';

function extractAuthCallbackUrl(argv) {
  return argv.find((arg) => typeof arg === 'string' && arg.startsWith(AUTH_CALLBACK_PREFIX));
}

let pendingAuthCallbackUrl = null;

function deliverAuthCallbackUrl(url) {
  if (!url || !url.startsWith(AUTH_CALLBACK_PREFIX)) return;
  showMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('auth-callback-url', url);
  } else {
    pendingAuthCallbackUrl = url;
  }
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const url = extractAuthCallbackUrl(argv);
    if (url) deliverAuthCallbackUrl(url);
    else showMainWindow();
  });
}

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('notes', process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient('notes');
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  deliverAuthCallbackUrl(url);
});

function getDataPath() {
  return path.join(app.getPath('userData'), 'notes-data.json');
}

function getBrandPrefsPath() {
  return path.join(app.getPath('userData'), 'brand-prefs.json');
}

function writeBrandPrefsToDisk() {
  try {
    const dataPath = getBrandPrefsPath();
    const json = JSON.stringify(
      {
        colorPalette: brandPalette,
        theme: brandTheme,
        trayIconContrast,
      },
      null,
      2,
    );
    fs.mkdirSync(path.dirname(dataPath), { recursive: true });
    fs.writeFileSync(dataPath, json, 'utf-8');
  } catch (err) {
    console.warn('Could not save brand prefs:', err);
  }
}

function readBrandPrefsFromDisk() {
  try {
    const prefsPath = getBrandPrefsPath();
    if (fs.existsSync(prefsPath)) {
      const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf-8'));
      if (typeof prefs.colorPalette === 'string') brandPalette = prefs.colorPalette;
      if (prefs.theme === 'light' || prefs.theme === 'dark') brandTheme = prefs.theme;
      const c = prefs.trayIconContrast;
      if (c === 'auto' || c === 'light' || c === 'dark') trayIconContrast = c;
      return;
    }
  } catch (err) {
    console.warn('Could not read brand-prefs.json:', err);
  }

  try {
    const dataPath = getDataPath();
    if (!fs.existsSync(dataPath)) return;
    const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
    if (typeof data.colorPalette === 'string') brandPalette = data.colorPalette;
    if (data.theme === 'light' || data.theme === 'dark') brandTheme = data.theme;
    const c = data.trayIconContrast;
    if (c === 'auto' || c === 'light' || c === 'dark') trayIconContrast = c;
  } catch (err) {
    console.warn('Could not read brand prefs from notes data:', err);
  }
}

function syncBrandPrefsFromAppData(data) {
  if (!data || typeof data !== 'object') return;
  if (typeof data.colorPalette === 'string') brandPalette = data.colorPalette;
  if (data.theme === 'light' || data.theme === 'dark') brandTheme = data.theme;
  const c = data.trayIconContrast;
  if (c === 'auto' || c === 'light' || c === 'dark') trayIconContrast = c;
  writeBrandPrefsToDisk();
}

function getBackupPath() {
  return path.join(app.getPath('userData'), 'notes-data.json.bak');
}

function saveDataToDisk(data) {
  const dataPath = getDataPath();
  const tmpPath = `${dataPath}.tmp`;
  const json = JSON.stringify(data, null, 2);
  fs.mkdirSync(path.dirname(dataPath), { recursive: true });
  if (fs.existsSync(dataPath)) {
    fs.copyFileSync(dataPath, getBackupPath());
  }
  fs.writeFileSync(tmpPath, json, 'utf-8');
  fs.renameSync(tmpPath, dataPath);
  return true;
}

let quitAfterFlush = false;

function requestQuitAfterFlush() {
  if (getIsInstallingUpdate()) return;
  quitAfterFlush = true;
  app.isQuitting = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('flush-save');
    setTimeout(() => {
      if (quitAfterFlush && !getIsInstallingUpdate()) {
        quitAfterFlush = false;
        launchExeIconPatcherAfterExit();
        app.exit(0);
      }
    }, 2000);
    return;
  }
  launchExeIconPatcherAfterExit();
  app.exit(0);
}

function iconsDirectory() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'icons');
  }
  return path.join(__dirname, 'icons');
}

function brandIcoPath(palette, contrastTheme) {
  const file = path.join(iconsDirectory(), `${palette}-${contrastTheme}.ico`);
  if (fs.existsSync(file)) return file;
  const fallback = path.join(__dirname, 'icons', `${palette}-${contrastTheme}.ico`);
  if (fs.existsSync(fallback)) return fallback;
  return path.join(iconsDirectory(), `default-${contrastTheme}.ico`);
}

function patchScriptPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'exe-icon-patch-headless.cjs');
  }
  return path.join(__dirname, 'exe-icon-patch-headless.cjs');
}

/**
 * Windows (installed): taskbar button uses the icon embedded in Dino.exe — not BrowserWindow.setIcon.
 * spawn a headless Node process (ELECTRON_RUN_AS_NODE) to rcedit the exe after we exit.
 */
function scheduleRelaunchDino(delaySeconds = 6) {
  const exe = process.execPath;
  const quoted = `"${exe.replace(/"/g, '\\"')}"`;
  const cmd = `timeout /t ${delaySeconds} /nobreak >nul && start "" ${quoted}`;
  try {
    spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch (err) {
    console.warn('Could not schedule Dino relaunch:', err);
  }
}

function launchExeIconPatcherAfterExit() {
  if (process.platform !== 'win32' || !app.isPackaged || !pendingExeIconPatch) return;
  const script = patchScriptPath();
  if (!fs.existsSync(script) || !fs.existsSync(pendingExeIconPatch)) {
    console.warn('Taskbar icon patch skipped — missing script or ico', script, pendingExeIconPatch);
    return;
  }
  const logDir = app.getPath('userData');
  try {
    const child = spawn(process.execPath, [script, process.execPath, pendingExeIconPatch, logDir], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    child.unref();
  } catch (err) {
    console.warn('Could not schedule taskbar icon patch:', err);
  }
}

/** Tray PNG suffix: `light` = white logo, `dark` = dark logo (for light taskbars). */
function trayIconTheme() {
  if (trayIconContrast === 'light') return 'light';
  if (trayIconContrast === 'dark') return 'dark';
  return nativeTheme.shouldUseDarkColors ? 'light' : 'dark';
}

function applyBrandIcons() {
  const contrastTheme = trayIconTheme();
  const trayIcon = getTrayIcon(brandPalette, contrastTheme);
  if (tray && !trayIcon.isEmpty()) {
    tray.setImage(trayIcon);
  }
  const icoPath = brandIcoPath(brandPalette, contrastTheme);
  if (mainWindow && !mainWindow.isDestroyed() && fs.existsSync(icoPath)) {
    mainWindow.setIcon(icoPath);
  }
  if (app.isPackaged && fs.existsSync(icoPath)) {
    pendingExeIconPatch = icoPath;
  }
  writeBrandPrefsToDisk();
}

function createTrayIcon() {
  return getTrayIcon(brandPalette, trayIconTheme());
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function triggerQuickCapture() {
  showMainWindow();
  mainWindow?.webContents.send('quick-capture');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Dino',
    icon: (() => {
      const ico = brandIcoPath(brandPalette, trayIconTheme());
      return fs.existsSync(ico) ? ico : getWindowIcon(brandPalette, trayIconTheme());
    })(),
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return;
    const toggleDevTools =
      input.key === 'F12' ||
      (input.control && input.shift && (input.key === 'I' || input.key === 'i'));
    if (toggleDevTools) {
      if (mainWindow.webContents.isDevToolsOpened()) {
        mainWindow.webContents.closeDevTools();
      } else {
        mainWindow.webContents.openDevTools({ mode: 'bottom' });
      }
    }
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const menu = new Menu();

    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 6)) {
        menu.append(
          new MenuItem({
            label: suggestion,
            click: () => mainWindow.webContents.replaceMisspelling(suggestion),
          }),
        );
      }
      if (params.dictionarySuggestions.length > 0) {
        menu.append(new MenuItem({ type: 'separator' }));
      }
      menu.append(
        new MenuItem({
          label: 'Add to dictionary',
          click: () => {
            mainWindow.webContents.session.addWordToSpellCheckerDictionary(
              params.misspelledWord,
            );
          },
        }),
      );
    }

    if (params.isEditable) {
      if (menu.items.length > 0) menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'cut' }));
      menu.append(new MenuItem({ role: 'copy' }));
      menu.append(new MenuItem({ role: 'paste' }));
    } else if (params.selectionText) {
      if (menu.items.length > 0) menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'copy' }));
    }

    if (menu.items.length > 0) {
      menu.popup();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    setupAutoUpdater(mainWindow);
    if (pendingAuthCallbackUrl) {
      const url = pendingAuthCallbackUrl;
      pendingAuthCallbackUrl = null;
      mainWindow.webContents.send('auth-callback-url', url);
    }
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5174');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isDev && url.startsWith('http://localhost:')) return;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.on('close', (e) => {
    if (getIsInstallingUpdate()) return;
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('show', () => applyBrandIcons());
  mainWindow.once('ready-to-show', () => applyBrandIcons());

  // Allow NSIS installer / auto-updater to replace the app (Squirrel.Windows / electron-updater)
  if (process.platform === 'win32') {
    process.on('message', (message) => {
      if (message === 'squirrel-firstrun') {
        app.isQuitting = true;
      }
    });
  }
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Dino');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Quick Capture',
      click: triggerQuickCapture,
    },
    {
      label: 'Open Dino',
      click: showMainWindow,
    },
    {
      label: 'Check for Updates',
      click: () => checkForUpdates(true),
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => requestQuitAfterFlush(),
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', showMainWindow);
}

ipcMain.handle('load-data', () => {
  try {
    const dataPath = getDataPath();
    if (fs.existsSync(dataPath)) {
      return JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
    }
    const backupPath = getBackupPath();
    if (fs.existsSync(backupPath)) {
      return JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
    }
    return null;
  } catch (err) {
    console.error('Failed to load notes data:', err);
    return null;
  }
});

ipcMain.handle('load-data-backup', () => {
  try {
    const backupPath = getBackupPath();
    if (fs.existsSync(backupPath)) {
      return JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
    }
    return null;
  } catch (err) {
    console.error('Failed to load notes backup:', err);
    return null;
  }
});

ipcMain.handle('save-data', (_event, data) => {
  try {
    return saveDataToDisk(data);
  } catch (err) {
    console.error('Failed to save notes data:', err);
    return false;
  }
});

ipcMain.on('save-data-sync', (event, data) => {
  try {
    const ok = saveDataToDisk(data);
    syncBrandPrefsFromAppData(data);
    event.returnValue = ok;
  } catch (err) {
    console.error('Failed to save notes data (sync):', err);
    event.returnValue = false;
  }
});

ipcMain.handle('has-data-file', () => {
  return fs.existsSync(getDataPath()) || fs.existsSync(getBackupPath());
});

ipcMain.handle('get-data-path', () => getDataPath());

ipcMain.on('flush-save-done', () => {
  if (resolvePendingFlush()) return;
  if (getIsInstallingUpdate()) return;
  quitAfterFlush = false;
  app.exit(0);
});

ipcMain.handle('check-for-updates', () => checkForUpdates(true));
ipcMain.handle('updater-ready', () => {
  onRendererReady();
  return { ok: true };
});
ipcMain.handle('download-update', () => downloadUpdate());
ipcMain.handle('install-update', async () => {
  if (getIsInstallingUpdate()) return { ok: false, reason: 'already-installing' };
  quitAfterFlush = false;
  await waitForRendererFlush();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.removeAllListeners('close');
    mainWindow.close();
  }
  installUpdate();
  return { ok: true };
});
ipcMain.handle('set-brand-icons', (_event, { palette, theme, trayContrast }) => {
  if (typeof palette === 'string') brandPalette = palette;
  if (theme === 'light' || theme === 'dark') brandTheme = theme;
  if (trayContrast === 'auto' || trayContrast === 'light' || trayContrast === 'dark') {
    trayIconContrast = trayContrast;
  }
  applyBrandIcons();
});
ipcMain.handle('get-desktop-brand-prefs', () => ({
  colorPalette: brandPalette,
  theme: brandTheme,
  trayIconContrast,
}));
ipcMain.handle('apply-taskbar-icon-and-restart', async () => {
  applyBrandIcons();
  if (!app.isPackaged || process.platform !== 'win32') {
    return { ok: false, reason: 'desktop-only' };
  }
  if (!pendingExeIconPatch) {
    return { ok: false, reason: 'no-icon' };
  }
  app.isQuitting = true;
  quitAfterFlush = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.removeAllListeners('close');
    mainWindow.webContents.send('flush-save');
    await waitForRendererFlush().catch(() => {});
  }
  scheduleRelaunchDino(7);
  launchExeIconPatcherAfterExit();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  setImmediate(() => app.exit(0));
  return { ok: true };
});
ipcMain.handle('get-app-version', () => app.getVersion());
ipcMain.handle('open-external', (_event, url) => {
  if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
    return shell.openExternal(url);
  }
  return false;
});

if (gotTheLock) {
  app.whenReady().then(() => {
    const bootUrl = extractAuthCallbackUrl(process.argv);
    if (bootUrl) pendingAuthCallbackUrl = bootUrl;
    readBrandPrefsFromDisk();
    createWindow();
    createTray();
    nativeTheme.on('updated', () => applyBrandIcons());
  });

  app.on('window-all-closed', () => {
    if (getIsInstallingUpdate()) {
      // Tray apps stay alive with no windows — force exit so NSIS can replace files.
      setImmediate(() => app.exit(0));
      return;
    }
    // Keep running in tray on Windows
  });

  app.on('activate', () => {
    showMainWindow();
  });

  app.on('before-quit', (e) => {
    if (getIsInstallingUpdate()) return;
    if (app.isQuitting && !quitAfterFlush) return;
    if (quitAfterFlush) return;
    e.preventDefault();
    requestQuitAfterFlush();
  });

  app.on('will-quit', () => {
    if (!getIsInstallingUpdate()) launchExeIconPatcherAfterExit();
  });
}
