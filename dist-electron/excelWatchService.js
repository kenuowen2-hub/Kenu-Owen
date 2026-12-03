"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExcelWatchService = exports.DEFAULT_WINDOWS_EXCEL_SYNC_DIR = void 0;
exports.isWindowsDrivePath = isWindowsDrivePath;
exports.resolveDesktopExcelSyncDir = resolveDesktopExcelSyncDir;
exports.ensureSyncDirectoryReady = ensureSyncDirectoryReady;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
exports.DEFAULT_WINDOWS_EXCEL_SYNC_DIR = 'C:\\DARS2\\ExcelSync';
function isWindowsDrivePath(targetPath) {
    return /^[a-zA-Z]:[\\/]/.test(targetPath.trim());
}
/**
 * Resolves the local desktop Excel synchronization directory.
 * - Never executes on the hosted web app (Electron main process only).
 * - Honors an explicit folder saved by the user in SQLite, then DARS_EXCEL_SYNC_DIR,
 *   and defaults to C:\DARS2\ExcelSync on Windows desktops.
 * - Refuses to interpret Windows drive paths (e.g. C:\...) on non-Windows hosts.
 */
function resolveDesktopExcelSyncDir(params) {
    const platform = params.platform ?? process.platform;
    const saved = params.savedDir?.trim();
    if (saved) {
        if (isWindowsDrivePath(saved) && platform !== 'win32')
            return null;
        return saved;
    }
    const configured = params.envDir?.trim();
    if (configured) {
        if (isWindowsDrivePath(configured) && platform !== 'win32')
            return null;
        return configured;
    }
    if (platform === 'win32') {
        return exports.DEFAULT_WINDOWS_EXCEL_SYNC_DIR;
    }
    return null;
}
function ensureSyncDirectoryReady(folderPath) {
    const resolvedPath = node_path_1.default.resolve(folderPath);
    try {
        node_fs_1.default.mkdirSync(resolvedPath, { recursive: true });
        node_fs_1.default.accessSync(resolvedPath, node_fs_1.default.constants.R_OK | node_fs_1.default.constants.W_OK);
        return { ok: true, resolvedPath };
    }
    catch (err) {
        return {
            ok: false,
            resolvedPath,
            error: err instanceof Error
                ? `Cannot initialize or access Excel sync folder "${resolvedPath}": ${err.message}`
                : `Cannot initialize or access Excel sync folder "${resolvedPath}".`,
        };
    }
}
class ExcelWatchService {
    store;
    logFn;
    watcher = null;
    status = {
        watching: false,
        folderPath: null,
        lastScannedAt: null,
        pendingWorkbookCount: 0,
        lastError: null,
    };
    constructor(store, logFn, envSyncDir = process.env.DARS_EXCEL_SYNC_DIR) {
        this.store = store;
        this.logFn = logFn;
        const targetFolder = resolveDesktopExcelSyncDir({
            savedDir: this.store.getSyncMeta('excelWatchFolder'),
            envDir: envSyncDir,
            platform: process.platform,
        });
        if (targetFolder) {
            this.startWatching(targetFolder);
        }
    }
    startWatching(folderPath) {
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
            this.watcher = node_fs_1.default.watch(prep.resolvedPath, { persistent: false }, (_eventType, filename) => {
                if (filename && /\.(xlsx|xls)$/i.test(filename) && !filename.startsWith('~$')) {
                    this.scanFolder();
                }
            });
            this.status.watching = true;
            this.logFn(`ExcelWatchService started on: ${prep.resolvedPath}`);
        }
        catch (err) {
            this.status.watching = false;
            this.status.lastError = err instanceof Error ? err.message : 'Unable to watch folder';
            this.logFn(`ExcelWatchService error: ${this.status.lastError}`);
        }
    }
    scanFolder() {
        if (!this.status.folderPath || !node_fs_1.default.existsSync(this.status.folderPath))
            return;
        try {
            const files = node_fs_1.default
                .readdirSync(this.status.folderPath)
                .filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith('~$'));
            let pending = 0;
            for (const file of files) {
                const full = node_path_1.default.join(this.status.folderPath, file);
                const buf = node_fs_1.default.readFileSync(full);
                const hash = node_crypto_1.default.createHash('sha256').update(buf).digest('hex');
                const prevHash = this.store.getExcelHash(full);
                if (prevHash !== hash) {
                    pending += 1;
                }
            }
            this.status.pendingWorkbookCount = pending;
            this.status.lastScannedAt = new Date().toISOString();
        }
        catch (err) {
            this.status.lastError = err instanceof Error ? err.message : 'Folder scan failed';
        }
    }
    getStatus() {
        return { ...this.status };
    }
    stop() {
        if (this.watcher) {
            this.watcher.close();
            this.watcher = null;
        }
        this.status.watching = false;
    }
}
exports.ExcelWatchService = ExcelWatchService;
