"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const sqliteStore_1 = require("./sqliteStore");
const excelWatchService_1 = require("./excelWatchService");
const updater_1 = require("./updater");
let mainWindow = null;
let store = null;
let excelWatcher = null;
const memoryLogs = [];
function pushLog(message) {
    const line = `[${new Date().toISOString()}] ${message}`;
    memoryLogs.push(line);
    if (memoryLogs.length > 200) {
        memoryLogs.shift();
    }
}
function getValidatedUserId(raw) {
    if (typeof raw !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) {
        throw new Error('Invalid user identifier');
    }
    return raw;
}
function registerIpcHandlers() {
    electron_1.ipcMain.handle('dars:getSyncQueue', (_evt, userId) => {
        return store.getSyncQueue(getValidatedUserId(userId));
    });
    electron_1.ipcMain.handle('dars:enqueueSyncItem', (_evt, item) => {
        getValidatedUserId(item.userId);
        store.upsertSyncItem(item);
    });
    electron_1.ipcMain.handle('dars:updateSyncItem', (_evt, item) => {
        getValidatedUserId(item.userId);
        store.upsertSyncItem(item);
    });
    electron_1.ipcMain.handle('dars:removeSyncItem', (_evt, id) => {
        if (typeof id !== 'string' || id.length > 256)
            throw new Error('Invalid item id');
        store.removeSyncItem(id);
    });
    electron_1.ipcMain.handle('dars:saveCachedRecords', (_evt, col, userId, records) => {
        if (typeof col !== 'string' || !/^[a-z_]{2,64}$/.test(col)) {
            throw new Error('Invalid collection');
        }
        if (!Array.isArray(records))
            throw new Error('Invalid records array');
        store.saveCachedRecords(col, getValidatedUserId(userId), records);
    });
    electron_1.ipcMain.handle('dars:loadCachedRecords', (_evt, col, userId) => {
        if (typeof col !== 'string' || !/^[a-z_]{2,64}$/.test(col)) {
            throw new Error('Invalid collection');
        }
        return store.loadCachedRecords(col, getValidatedUserId(userId));
    });
    electron_1.ipcMain.handle('dars:getSyncMeta', (_evt, key) => {
        if (typeof key !== 'string' || key.length > 128)
            throw new Error('Invalid meta key');
        const val = store.getSyncMeta(key);
        if (val && key.startsWith('secret:') && electron_1.safeStorage.isEncryptionAvailable()) {
            return electron_1.safeStorage.decryptString(Buffer.from(val, 'base64'));
        }
        return val;
    });
    electron_1.ipcMain.handle('dars:setSyncMeta', (_evt, key, value) => {
        if (typeof key !== 'string' || key.length > 128 || typeof value !== 'string') {
            throw new Error('Invalid meta entry');
        }
        if (key.startsWith('secret:') && electron_1.safeStorage.isEncryptionAvailable()) {
            const enc = electron_1.safeStorage.encryptString(value).toString('base64');
            store.setSyncMeta(key, enc);
            return;
        }
        store.setSyncMeta(key, value);
    });
    electron_1.ipcMain.handle('dars:selectExcelSyncFolder', async () => {
        const result = await electron_1.dialog.showOpenDialog(mainWindow, {
            properties: ['openDirectory'],
            title: 'Select Controlled Excel Sync Folder',
        });
        if (result.canceled || result.filePaths.length === 0)
            return null;
        const selected = result.filePaths[0];
        excelWatcher?.startWatching(selected);
        return selected;
    });
    electron_1.ipcMain.handle('dars:getExcelWatchStatus', () => {
        return excelWatcher?.getStatus() ?? {
            watching: false,
            folderPath: null,
            lastScannedAt: null,
            pendingWorkbookCount: 0,
            lastError: null,
        };
    });
    electron_1.ipcMain.handle('dars:checkForUpdates', () => {
        return (0, updater_1.checkDesktopUpdates)(electron_1.app.getVersion());
    });
    electron_1.ipcMain.handle('dars:getLogsTail', () => {
        return [...memoryLogs];
    });
}
function getConfiguredAuthOrigin() {
    try {
        const envDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
        if (envDomain && !envDomain.startsWith('REPLACE_WITH_')) {
            return `https://${envDomain}`;
        }
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require('node:fs');
        const cfgPath = node_path_1.default.join(__dirname, '../firebase-applet-config.json');
        if (fs.existsSync(cfgPath)) {
            const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            if (cfg.authDomain && !cfg.authDomain.startsWith('REPLACE_WITH_')) {
                return `https://${cfg.authDomain}`;
            }
        }
    }
    catch {
        // Ignore malformed config
    }
    return null;
}
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 1360,
        height: 860,
        minWidth: 1024,
        minHeight: 680,
        title: 'DARS 2.0 — Daily Agent Reporting System',
        webPreferences: {
            preload: node_path_1.default.join(__dirname, 'preload.js'),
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
        if (url.startsWith('https://accounts.google.com') ||
            (allowedAuthOrigin && url.startsWith(allowedAuthOrigin))) {
            return { action: 'allow' };
        }
        return { action: 'deny' };
    });
    const devUrl = process.env.DARS_ELECTRON_DEV_URL;
    if (devUrl) {
        mainWindow.loadURL(devUrl);
    }
    else {
        mainWindow.loadFile(node_path_1.default.join(__dirname, '../dist/index.html'));
    }
}
electron_1.app.whenReady().then(() => {
    process.env.DARS_APP_VERSION = electron_1.app.getVersion();
    const dataDir = electron_1.app.getPath('userData');
    store = new sqliteStore_1.DesktopSqliteStore(dataDir);
    excelWatcher = new excelWatchService_1.ExcelWatchService(store, pushLog);
    registerIpcHandlers();
    createWindow();
    pushLog('DARS 2.0 Desktop initialized.');
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0)
            createWindow();
    });
});
electron_1.app.on('window-all-closed', () => {
    excelWatcher?.stop();
    store?.close();
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
