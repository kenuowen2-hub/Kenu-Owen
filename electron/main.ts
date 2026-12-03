import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron';
import { DesktopSqliteStore, type OfflineQueueRow } from './sqliteStore';
import { ExcelWatchService } from './excelWatchService';
import { checkDesktopUpdates } from './updater';

let mainWindow: BrowserWindow | null = null;
let store: DesktopSqliteStore | null = null;
let excelWatcher: ExcelWatchService | null = null;
const memoryLogs: string[] = [];

function pushLog(message: string) {
  const line = `[${new Date().toISOString()}] ${message}`;
  memoryLogs.push(line);
  if (memoryLogs.length > 200) {
    memoryLogs.shift();
  }
}

function getValidatedUserId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) {
    throw new Error('Invalid user identifier');
  }
  return raw;
}

function registerIpcHandlers() {
  ipcMain.handle('dars:getSyncQueue', (_evt, userId: unknown) => {
    return store!.getSyncQueue(getValidatedUserId(userId));
  });

  ipcMain.handle('dars:enqueueSyncItem', (_evt, item: OfflineQueueRow) => {
    getValidatedUserId(item.userId);
    store!.upsertSyncItem(item);
  });

  ipcMain.handle('dars:updateSyncItem', (_evt, item: OfflineQueueRow) => {
    getValidatedUserId(item.userId);
    store!.upsertSyncItem(item);
  });

  ipcMain.handle('dars:removeSyncItem', (_evt, id: unknown) => {
    if (typeof id !== 'string' || id.length > 256) throw new Error('Invalid item id');
    store!.removeSyncItem(id);
  });

  ipcMain.handle(
    'dars:saveCachedRecords',
    (_evt, col: unknown, userId: unknown, records: unknown) => {
      if (typeof col !== 'string' || !/^[a-z_]{2,64}$/.test(col)) {
        throw new Error('Invalid collection');
      }
      if (!Array.isArray(records)) throw new Error('Invalid records array');
      store!.saveCachedRecords(col, getValidatedUserId(userId), records as Record<string, unknown>[]);
    }
  );

  ipcMain.handle('dars:loadCachedRecords', (_evt, col: unknown, userId: unknown) => {
    if (typeof col !== 'string' || !/^[a-z_]{2,64}$/.test(col)) {
      throw new Error('Invalid collection');
    }
    return store!.loadCachedRecords(col, getValidatedUserId(userId));
  });

  ipcMain.handle('dars:getSyncMeta', (_evt, key: unknown) => {
    if (typeof key !== 'string' || key.length > 128) throw new Error('Invalid meta key');
    const val = store!.getSyncMeta(key);
    if (val && key.startsWith('secret:') && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(val, 'base64'));
    }
    return val;
  });

  ipcMain.handle('dars:setSyncMeta', (_evt, key: unknown, value: unknown) => {
    if (typeof key !== 'string' || key.length > 128 || typeof value !== 'string') {
      throw new Error('Invalid meta entry');
    }
    if (key.startsWith('secret:') && safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(value).toString('base64');
      store!.setSyncMeta(key, enc);
      return;
    }
    store!.setSyncMeta(key, value);
  });

  ipcMain.handle('dars:selectExcelSyncFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory'],
      title: 'Select Controlled Excel Sync Folder',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const selected = result.filePaths[0];
    excelWatcher?.startWatching(selected);
    return selected;
  });

  ipcMain.handle('dars:getExcelWatchStatus', () => {
    return excelWatcher?.getStatus() ?? {
      watching: false,
      folderPath: null,
      lastScannedAt: null,
      pendingWorkbookCount: 0,
      lastError: null,
    };
  });

  ipcMain.handle('dars:checkForUpdates', () => {
    return checkDesktopUpdates(app.getVersion());
  });

  ipcMain.handle('dars:getLogsTail', () => {
    return [...memoryLogs];
  });
}

function getConfiguredAuthOrigin(): string | null {
  try {
    const envDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
    if (envDomain && !envDomain.startsWith('REPLACE_WITH_')) {
      return `https://${envDomain}`;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs') as typeof import('node:fs');
    const cfgPath = path.join(__dirname, '../firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { authDomain?: string };
      if (cfg.authDomain && !cfg.authDomain.startsWith('REPLACE_WITH_')) {
        return `https://${cfg.authDomain}`;
      }
    }
  } catch {
    // Ignore malformed config
  }
  return null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'DARS 2.0 — Daily Agent Reporting System',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Block untrusted window.open navigation inside Electron renderer
  const allowedAuthOrigin = getConfiguredAuthOrigin();
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith('https://accounts.google.com') ||
      (allowedAuthOrigin && url.startsWith(allowedAuthOrigin))
    ) {
      return { action: 'allow' };
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.DARS_ELECTRON_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  process.env.DARS_APP_VERSION = app.getVersion();
  const dataDir = app.getPath('userData');
  store = new DesktopSqliteStore(dataDir);
  excelWatcher = new ExcelWatchService(store, pushLog);
  registerIpcHandlers();
  createWindow();
  pushLog('DARS 2.0 Desktop initialized.');

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  excelWatcher?.stop();
  store?.close();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
