"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const bridge = {
    isDesktop: true,
    platform: process.platform,
    appVersion: process.env.DARS_APP_VERSION || '2.0.0',
    getSyncQueue: (userId) => electron_1.ipcRenderer.invoke('dars:getSyncQueue', userId),
    enqueueSyncItem: (item) => electron_1.ipcRenderer.invoke('dars:enqueueSyncItem', item),
    updateSyncItem: (item) => electron_1.ipcRenderer.invoke('dars:updateSyncItem', item),
    removeSyncItem: (id) => electron_1.ipcRenderer.invoke('dars:removeSyncItem', id),
    saveCachedRecords: (collection, userId, records) => electron_1.ipcRenderer.invoke('dars:saveCachedRecords', collection, userId, records),
    loadCachedRecords: (collection, userId) => electron_1.ipcRenderer.invoke('dars:loadCachedRecords', collection, userId),
    getSyncMeta: (key) => electron_1.ipcRenderer.invoke('dars:getSyncMeta', key),
    setSyncMeta: (key, value) => electron_1.ipcRenderer.invoke('dars:setSyncMeta', key, value),
    selectExcelSyncFolder: () => electron_1.ipcRenderer.invoke('dars:selectExcelSyncFolder'),
    getExcelWatchStatus: () => electron_1.ipcRenderer.invoke('dars:getExcelWatchStatus'),
    checkForUpdates: () => electron_1.ipcRenderer.invoke('dars:checkForUpdates'),
    getLogsTail: () => electron_1.ipcRenderer.invoke('dars:getLogsTail'),
};
electron_1.contextBridge.exposeInMainWorld('darsDesktop', bridge);
