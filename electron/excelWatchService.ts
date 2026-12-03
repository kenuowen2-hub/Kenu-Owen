import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DesktopSqliteStore } from './sqliteStore';

export const DEFAULT_WINDOWS_EXCEL_SYNC_DIR = 'C:\\DARS2\\ExcelSync';

export interface ExcelWatchStatus {
  watching: boolean;
  folderPath: string | null;
  lastScannedAt: string | null;
  pendingWorkbookCount: number;
  lastError: string | null;
}

export function isWindowsDrivePath(targetPath: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(targetPath.trim());
}

/**
 * Resolves the local desktop Excel synchronization directory.
 * - Never executes on the hosted web app (Electron main process only).
 * - Honors an explicit folder saved by the user in SQLite, then DARS_EXCEL_SYNC_DIR,
 *   and defaults to C:\DARS2\ExcelSync on Windows desktops.
 * - Refuses to interpret Windows drive paths (e.g. C:\...) on non-Windows hosts.
 */
export function resolveDesktopExcelSyncDir(params: {
  savedDir?: string | null;
  envDir?: string | null;
  platform?: NodeJS.Platform;
}): string | null {
  const platform = params.platform ?? process.platform;
  const saved = params.savedDir?.trim();
  if (saved) {
    if (isWindowsDrivePath(saved) && platform !== 'win32') return null;
    return saved;
  }

  const configured = params.envDir?.trim();
  if (configured) {
    if (isWindowsDrivePath(configured) && platform !== 'win32') return null;
    return configured;
  }

  if (platform === 'win32') {
    return DEFAULT_WINDOWS_EXCEL_SYNC_DIR;
  }

  return null;
}

export function ensureSyncDirectoryReady(folderPath: string): {
  ok: boolean;
  resolvedPath: string;
  error?: string;
} {
  const resolvedPath = path.resolve(folderPath);
  try {
    fs.mkdirSync(resolvedPath, { recursive: true });
    fs.accessSync(resolvedPath, fs.constants.R_OK | fs.constants.W_OK);
    return { ok: true, resolvedPath };
  } catch (err) {
    return {
      ok: false,
      resolvedPath,
      error:
        err instanceof Error
          ? `Cannot initialize or access Excel sync folder "${resolvedPath}": ${err.message}`
          : `Cannot initialize or access Excel sync folder "${resolvedPath}".`,
    };
  }
}

export class ExcelWatchService {
  private watcher: fs.FSWatcher | null = null;
  private status: ExcelWatchStatus = {
    watching: false,
    folderPath: null,
    lastScannedAt: null,
    pendingWorkbookCount: 0,
    lastError: null,
  };

  constructor(
    private store: DesktopSqliteStore,
    private logFn: (msg: string) => void,
    envSyncDir: string | undefined = process.env.DARS_EXCEL_SYNC_DIR
  ) {
    const targetFolder = resolveDesktopExcelSyncDir({
      savedDir: this.store.getSyncMeta('excelWatchFolder'),
      envDir: envSyncDir,
      platform: process.platform,
    });
    if (targetFolder) {
      this.startWatching(targetFolder);
    }
  }

  startWatching(folderPath: string): void {
    this.stop();
    const prep = ensureSyncDirectoryReady(folderPath);
    if (!prep.ok) {
      this.status.watching = false;
      this.status.folderPath = prep.resolvedPath;
      this.status.lastError = prep.error ?? 'Folder inaccessible';
      this.logFn(`ExcelWatchService error: ${this.status.lastError}`);
      return;
    }

    try {
      this.store.setSyncMeta('excelWatchFolder', prep.resolvedPath);
      this.status.folderPath = prep.resolvedPath;
      this.status.lastError = null;
      this.scanFolder();
      this.watcher = fs.watch(prep.resolvedPath, { persistent: false }, (_eventType, filename) => {
        if (filename && /\.(xlsx|xls)$/i.test(filename) && !filename.startsWith('~$')) {
          this.scanFolder();
        }
      });
      this.status.watching = true;
      this.logFn(`ExcelWatchService started on: ${prep.resolvedPath}`);
    } catch (err) {
      this.status.watching = false;
      this.status.lastError = err instanceof Error ? err.message : 'Unable to watch folder';
      this.logFn(`ExcelWatchService error: ${this.status.lastError}`);
    }
  }

  scanFolder(): void {
    if (!this.status.folderPath || !fs.existsSync(this.status.folderPath)) return;
    try {
      const files = fs
        .readdirSync(this.status.folderPath)
        .filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith('~$'));

      let pending = 0;
      for (const file of files) {
        const full = path.join(this.status.folderPath, file);
        const buf = fs.readFileSync(full);
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        const prevHash = this.store.getExcelHash(full);
        if (prevHash !== hash) {
          pending += 1;
        }
      }
      this.status.pendingWorkbookCount = pending;
      this.status.lastScannedAt = new Date().toISOString();
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : 'Folder scan failed';
    }
  }

  getStatus(): ExcelWatchStatus {
    return { ...this.status };
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    this.status.watching = false;
  }
}
