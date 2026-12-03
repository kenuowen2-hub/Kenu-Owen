import path from 'node:path';
import fs from 'node:fs';

interface SqliteStatement {
  run: (...params: unknown[]) => void;
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Record<string, unknown>[];
}

interface SqliteDatabase {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
}

export interface OfflineQueueRow {
  id: string;
  idempotencyKey: string;
  collectionName: string;
  documentId: string;
  operation: 'create' | 'update';
  baseVersion: number;
  payload: Record<string, unknown>;
  userId: string;
  status: 'pending' | 'syncing' | 'failed' | 'conflict' | 'synced';
  retryCount: number;
  lastError?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

/**
 * Local SQLite storage for Electron desktop offline access, sync queue,
 * permitted record cache, and watch-folder file checksums.
 * Uses Node's built-in node:sqlite (Node 22.5+ / Electron 34+) without native C++ rebuilds.
 */
export class DesktopSqliteStore {
  private db: SqliteDatabase;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    const dbPath = path.join(userDataDir, 'dars2-offline.sqlite');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sqlite = require('node:sqlite') as { DatabaseSync: new (file: string) => SqliteDatabase };
    this.db = new sqlite.DatabaseSync(dbPath);
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS sync_queue (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        collection_name TEXT NOT NULL,
        document_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        base_version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        user_id TEXT NOT NULL,
        status TEXT NOT NULL,
        retry_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at_iso TEXT NOT NULL,
        updated_at_iso TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sync_queue_user_status ON sync_queue(user_id, status);

      CREATE TABLE IF NOT EXISTS cached_records (
        cache_key TEXT PRIMARY KEY,
        collection_name TEXT NOT NULL,
        user_id TEXT NOT NULL,
        records_json TEXT NOT NULL,
        updated_at_iso TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_meta (
        meta_key TEXT PRIMARY KEY,
        meta_value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS excel_import_hashes (
        file_path TEXT PRIMARY KEY,
        sha256_hash TEXT NOT NULL,
        processed_at_iso TEXT NOT NULL
      );
    `);
  }

  getSyncQueue(userId: string): OfflineQueueRow[] {
    const rows = this.db
      .prepare('SELECT * FROM sync_queue WHERE user_id = ? ORDER BY created_at_iso ASC')
      .all(userId);
    return rows.map((r) => ({
      id: String(r.id),
      idempotencyKey: String(r.idempotency_key),
      collectionName: String(r.collection_name),
      documentId: String(r.document_id),
      operation: String(r.operation) as 'create' | 'update',
      baseVersion: Number(r.base_version),
      payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
      userId: String(r.user_id),
      status: String(r.status) as OfflineQueueRow['status'],
      retryCount: Number(r.retry_count),
      lastError: r.last_error ? String(r.last_error) : undefined,
      createdAtIso: String(r.created_at_iso),
      updatedAtIso: String(r.updated_at_iso),
    }));
  }

  upsertSyncItem(item: OfflineQueueRow): void {
    this.db
      .prepare(`
        INSERT INTO sync_queue (
          id, idempotency_key, collection_name, document_id, operation,
          base_version, payload_json, user_id, status, retry_count,
          last_error, created_at_iso, updated_at_iso
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(idempotency_key) DO UPDATE SET
          payload_json = excluded.payload_json,
          status = excluded.status,
          retry_count = excluded.retry_count,
          last_error = excluded.last_error,
          updated_at_iso = excluded.updated_at_iso
      `)
      .run(
        item.id,
        item.idempotencyKey,
        item.collectionName,
        item.documentId,
        item.operation,
        item.baseVersion,
        JSON.stringify(item.payload),
        item.userId,
        item.status,
        item.retryCount,
        item.lastError ?? null,
        item.createdAtIso,
        item.updatedAtIso
      );
  }

  removeSyncItem(id: string): void {
    this.db.prepare('DELETE FROM sync_queue WHERE id = ?').run(id);
  }

  saveCachedRecords(collection: string, userId: string, records: Record<string, unknown>[]): void {
    const key = `${collection}::${userId}`;
    this.db
      .prepare(`
        INSERT INTO cached_records (cache_key, collection_name, user_id, records_json, updated_at_iso)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          records_json = excluded.records_json,
          updated_at_iso = excluded.updated_at_iso
      `)
      .run(key, collection, userId, JSON.stringify(records), new Date().toISOString());
  }

  loadCachedRecords(collection: string, userId: string): Record<string, unknown>[] {
    const key = `${collection}::${userId}`;
    const row = this.db
      .prepare('SELECT records_json FROM cached_records WHERE cache_key = ?')
      .get(key);
    if (!row || typeof row.records_json !== 'string') return [];
    return JSON.parse(row.records_json) as Record<string, unknown>[];
  }

  getSyncMeta(key: string): string | null {
    const row = this.db.prepare('SELECT meta_value FROM sync_meta WHERE meta_key = ?').get(key);
    return row && typeof row.meta_value === 'string' ? row.meta_value : null;
  }

  setSyncMeta(key: string, value: string): void {
    this.db
      .prepare(`
        INSERT INTO sync_meta (meta_key, meta_value) VALUES (?, ?)
        ON CONFLICT(meta_key) DO UPDATE SET meta_value = excluded.meta_value
      `)
      .run(key, value);
  }

  getExcelHash(filePath: string): string | null {
    const row = this.db
      .prepare('SELECT sha256_hash FROM excel_import_hashes WHERE file_path = ?')
      .get(filePath);
    return row && typeof row.sha256_hash === 'string' ? row.sha256_hash : null;
  }

  recordExcelHash(filePath: string, hash: string): void {
    this.db
      .prepare(`
        INSERT INTO excel_import_hashes (file_path, sha256_hash, processed_at_iso)
        VALUES (?, ?, ?)
        ON CONFLICT(file_path) DO UPDATE SET
          sha256_hash = excluded.sha256_hash,
          processed_at_iso = excluded.processed_at_iso
      `)
      .run(filePath, hash, new Date().toISOString());
  }

  close(): void {
    this.db.close();
  }
}
