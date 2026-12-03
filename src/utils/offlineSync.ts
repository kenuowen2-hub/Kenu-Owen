import type { OfflineQueueItem } from '../types/dars';

export interface ConflictDetectionResult {
  hasConflict: boolean;
  reason?: string;
}

export function detectVersionConflict(
  localBaseVersion: number,
  serverCurrentVersion: number | undefined
): ConflictDetectionResult {
  if (serverCurrentVersion === undefined) {
    return { hasConflict: false };
  }
  if (serverCurrentVersion > localBaseVersion) {
    return {
      hasConflict: true,
      reason: `Server revision (${serverCurrentVersion}) is newer than offline base revision (${localBaseVersion}).`,
    };
  }
  return { hasConflict: false };
}

export function createQueueItem(params: {
  collectionName: string;
  documentId: string;
  operation: 'create' | 'update';
  baseVersion: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  userId: string;
  nowIso?: string;
}): OfflineQueueItem {
  const now = params.nowIso ?? new Date().toISOString();
  return {
    id: `${params.collectionName}_${params.documentId}_${params.idempotencyKey}`,
    idempotencyKey: params.idempotencyKey,
    collectionName: params.collectionName,
    documentId: params.documentId,
    operation: params.operation,
    baseVersion: params.baseVersion,
    payload: params.payload,
    userId: params.userId,
    status: 'pending',
    retryCount: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
}

/**
 * Deduplicates queue items by idempotencyKey so retrying offline creation
 * never produces duplicate server writes.
 */
export function enqueueIdempotent(
  queue: OfflineQueueItem[],
  incoming: OfflineQueueItem
): OfflineQueueItem[] {
  const existingIndex = queue.findIndex(
    (item) => item.idempotencyKey === incoming.idempotencyKey
  );
  if (existingIndex === -1) {
    return [...queue, incoming];
  }
  const existing = queue[existingIndex];
  if (existing.status === 'synced') {
    return queue;
  }
  const updated = [...queue];
  updated[existingIndex] = {
    ...existing,
    payload: incoming.payload,
    operation: existing.operation === 'create' ? 'create' : incoming.operation,
    updatedAtIso: incoming.updatedAtIso,
  };
  return updated;
}

export function mergeConflictPayloads(
  serverPayload: Record<string, unknown>,
  localPayload: Record<string, unknown>,
  selectedFields: Record<string, 'server' | 'local'>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...serverPayload };
  for (const [field, choice] of Object.entries(selectedFields)) {
    if (choice === 'local' && field in localPayload) {
      merged[field] = localPayload[field];
    }
  }
  const serverVersion = Number(serverPayload.version ?? 1);
  merged.version = serverVersion + 1;
  return merged;
}
