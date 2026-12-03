import { contextBridge, ipcRenderer } from 'electron';
import type { DarsDesktopBridge } from '../src/types/electron';

const bridge: DarsDesktopBridge = {
  isDesktop: true,
  platform: process.platform,
  appVersion: process.env.DARS_APP_VERSION || '2.0.0',
  getSyncQueue: (userId) => ipcRenderer.invoke('dars:getSyncQueue', userId),
  enqueueSyncItem: (item) => ipcRenderer.invoke('dars:enqueueSyncItem', item),
  updateSyncItem: (item) => ipcRenderer.invoke('dars:updateSyncItem', item),
  removeSyncItem: (id) => ipcRenderer.invoke('dars:removeSyncItem', id),
  saveCachedRecords: (collection, userId, records) =>
    ipcRenderer.invoke('dars:saveCachedRecords', collection, userId, records),
  loadCachedRecords: (collection, userId) =>
    ipcRenderer.invoke('dars:loadCachedRecords', collection, userId),
  getSyncMeta: (key) => ipcRenderer.invoke('dars:getSyncMeta', key),
  setSyncMeta: (key, value) => ipcRenderer.invoke('dars:setSyncMeta', key, value),
  selectExcelSyncFolder: () => ipcRenderer.invoke('dars:selectExcelSyncFolder'),
  getExcelWatchStatus: () => ipcRenderer.invoke('dars:getExcelWatchStatus'),
  checkForUpdates: () => ipcRenderer.invoke('dars:checkForUpdates'),
  getLogsTail: () => ipcRenderer.invoke('dars:getLogsTail'),
};

contextBridge.exposeInMainWorld('darsDesktop', bridge);
