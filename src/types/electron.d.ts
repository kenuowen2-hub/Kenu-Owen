import type { OfflineQueueItem } from './dars';

export interface DesktopExcelStatus {
  watching: boolean;
  folderPath: string | null;
  lastScannedAt: string | null;
  pendingWorkbookCount: number;
  lastError: string | null;
}

export interface DesktopUpdateStatus {
  currentVersion: string;
  channel: string;
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'error';
  availableVersion?: string;
  message?: string;
}

export interface DarsDesktopBridge {
  isDesktop: true;
  platform: string;
  appVersion: string;
  getSyncQueue: (userId: string) => Promise<OfflineQueueItem[]>;
  enqueueSyncItem: (item: OfflineQueueItem) => Promise<void>;
  updateSyncItem: (item: OfflineQueueItem) => Promise<void>;
  removeSyncItem: (id: string) => Promise<void>;
  saveCachedRecords: (collection: string, userId: string, records: Record<string, unknown>[]) => Promise<void>;
  loadCachedRecords: (collection: string, userId: string) => Promise<Record<string, unknown>[]>;
  getSyncMeta: (key: string) => Promise<string | null>;
  setSyncMeta: (key: string, value: string) => Promise<void>;
  selectExcelSyncFolder: () => Promise<string | null>;
  getExcelWatchStatus: () => Promise<DesktopExcelStatus>;
  checkForUpdates: () => Promise<DesktopUpdateStatus>;
  getLogsTail: () => Promise<string[]>;
}

declare global {
  interface Window {
    darsDesktop?: DarsDesktopBridge;
  }
}

export {};
