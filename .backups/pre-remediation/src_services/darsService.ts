import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import { offlineStorage } from './offlineStorage';
import { DEFAULT_ROLE_DEFINITIONS, ALL_MODULES } from '../utils/permissions';
import { computeSnapshotChecksum } from '../utils/backup';
import { detectVersionConflict, createQueueItem } from '../utils/offlineSync';
import { sanitizePlainObject } from '../utils/validation';
import type {
  Agent,
  AuditLog,
  BackupRecord,
  BitChange,
  BitPayment,
  BitPreviousHistory,
  BitSubscription,
  DailyReport,
  DeletedRecord,
  NotificationItem,
  OfflineQueueItem,
  RoleDefinition,
  RoleId,
  SupervisorAssignment,
  SyncConflict,
  SyncLog,
  SystemMetadata,
  SystemSettings,
  UserAccount,
  Zone,
} from '../types/dars';

export function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}_${ts}_${rand}`;
}

export const DEFAULT_SETTINGS: Omit<SystemSettings, 'updatedAt' | 'updatedBy'> = {
  organizationName: 'DARS Financial Operations',
  organizationLogoUrl: '',
  currencyCode: 'GHS',
  defaultTheme: 'light',
  language: 'en',
  allowDuplicateDailyReports: false,
  requireLoanApplicantsAmount: false,
  bitMinPaymentMinor: 100, // GHS 1.00 configurable minimum
  bitDefaultCycleDays: 30,
  backupSchedule: 'Manual',
};

export async function writeAuditLog(entry: {
  action: string;
  recordType: string;
  recordRef: string;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
  userRole?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const id = makeDocId('AUD');
  const payload = sanitizePlainObject({
    userId: user.uid,
    userEmail: user.email ?? '',
    userRole: entry.userRole ?? '',
    action: entry.action.slice(0, 80),
    recordType: entry.recordType.slice(0, 64),
    recordRef: entry.recordRef.slice(0, 128),
    summary: entry.summary.slice(0, 600),
    ...(entry.beforeSummary ? { beforeSummary: entry.beforeSummary.slice(0, 1000) } : {}),
    ...(entry.afterSummary ? { afterSummary: entry.afterSummary.slice(0, 1000) } : {}),
    deviceMeta:
      typeof navigator !== 'undefined'
        ? `${window.darsDesktop ? 'Desktop' : 'Web'} · ${navigator.platform || 'Unknown'}`.slice(0, 240)
        : 'Server',
    createdAt: serverTimestamp(),
    createdBy: user.uid,
  });
  try {
    await setDoc(doc(db, 'audit_logs', id), payload);
  } catch (err) {
    // Audit write should surface structured error if permission denied
    if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
    }
  }
}

export async function fetchCollectionSafe<T extends { id: string }>(
  collectionName: string,
  constraints: QueryConstraint[] = []
): Promise<T[]> {
  try {
    const q = query(collection(db, collectionName), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
  }
}

export async function initializeFreshDatabase(params: {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  organizationName: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const metaRef = doc(db, 'system_metadata', 'bootstrap');
  const metaPayload: Omit<SystemMetadata, 'createdAt' | 'updatedAt'> & {
    createdAt: unknown;
    updatedAt: unknown;
  } = {
    initialized: true,
    schemaVersion: '2.0.0',
    firstAdminUid: params.uid,
    firstAdminEmail: params.email,
    appVersion: '2.0.0',
    createdAt: now,
    updatedAt: now,
  };
  batch.set(metaRef, metaPayload);

  const settingsRef = doc(db, 'settings', 'system');
  batch.set(settingsRef, {
    ...DEFAULT_SETTINGS,
    organizationName: params.organizationName.trim() || DEFAULT_SETTINGS.organizationName,
    updatedAt: now,
    updatedBy: params.uid,
  });

  const adminUserRef = doc(db, 'users', params.uid);
  batch.set(adminUserRef, {
    uid: params.uid,
    username: params.username.trim(),
    usernameLower: params.username.trim().toLowerCase(),
    email: params.email.trim(),
    fullName: params.fullName.trim(),
    roleId: 'administrator',
    zoneIds: [],
    isActive: true,
    recordStatus: 'active',
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: params.uid,
    updatedBy: params.uid,
  });

  for (const roleId of Object.keys(DEFAULT_ROLE_DEFINITIONS) as RoleId[]) {
    const roleDef = DEFAULT_ROLE_DEFINITIONS[roleId];
    batch.set(doc(db, 'roles', roleId), {
      id: roleDef.id,
      name: roleDef.name,
      description: roleDef.description ?? '',
      permissions: roleDef.permissions,
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: params.uid,
      updatedBy: params.uid,
    });
  }

  for (const mod of ALL_MODULES) {
    batch.set(doc(db, 'permissions', mod.key), {
      moduleKey: mod.key,
      label: mod.label,
      actions: {
        view: true,
        create: true,
        edit: true,
        delete: true,
        approve: true,
        reject: true,
        export: true,
        restore: true,
        manageSettings: true,
      },
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: params.uid,
      updatedBy: params.uid,
    });
  }

  try {
    await batch.commit();
    await writeAuditLog({
      action: 'SYSTEM_INITIALIZE',
      recordType: 'system_metadata',
      recordRef: 'bootstrap',
      summary: `Initialized fresh DARS 2.0 database and first administrator account (${params.username}).`,
      userRole: 'administrator',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_metadata/bootstrap');
  }
}

export async function createOrQueueDocument(params: {
  collectionName: string;
  documentId: string;
  operation: 'create' | 'update';
  baseVersion: number;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  isOnline: boolean;
  userId: string;
  audit?: {
    action: string;
    recordType: string;
    recordRef: string;
    summary: string;
    beforeSummary?: string;
    afterSummary?: string;
    userRole?: string;
  };
}): Promise<{ queuedOffline: boolean }> {
  const cleanPayload = sanitizePlainObject(params.payload);

  if (!params.isOnline) {
    const item = createQueueItem({
      collectionName: params.collectionName,
      documentId: params.documentId,
      operation: params.operation,
      baseVersion: params.baseVersion,
      idempotencyKey: params.idempotencyKey,
      payload: cleanPayload,
      userId: params.userId,
    });
    await offlineStorage.saveSyncItem(item);
    return { queuedOffline: true };
  }

  const ref = doc(db, params.collectionName, params.documentId);
  try {
    if (params.operation === 'create') {
      await setDoc(ref, {
        ...cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...cleanPayload,
        updatedAt: serverTimestamp(),
      });
    }
    if (params.audit) {
      await writeAuditLog(params.audit);
    }
    return { queuedOffline: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${params.collectionName}/${params.documentId}`);
  }
}

export async function flushOfflineSyncQueue(userId: string): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
  conflicts: number;
}> {
  const queue = await offlineStorage.getSyncQueue(userId);
  const actionable = queue.filter((q) => q.status === 'pending' || q.status === 'failed');
  let succeeded = 0;
  let failed = 0;
  let conflicts = 0;

  for (const item of actionable) {
    try {
      const targetRef = doc(db, item.collectionName, item.documentId);
      const serverSnap = await getDoc(targetRef);

      if (item.operation === 'create' && serverSnap.exists()) {
        const serverData = serverSnap.data() as Record<string, unknown>;
        if (serverData.idempotencyKey === item.idempotencyKey) {
          // Idempotent retry: already committed on server
          await offlineStorage.removeSyncItem(item.id);
          succeeded += 1;
          continue;
        }
      }

      if (serverSnap.exists()) {
        const serverData = serverSnap.data() as Record<string, unknown>;
        const serverVersion = Number(serverData.version ?? 1);
        const conflictCheck = detectVersionConflict(item.baseVersion, serverVersion);
        if (conflictCheck.hasConflict) {
          const conflictId = makeDocId('CONF');
          await setDoc(doc(db, 'sync_conflicts', conflictId), {
            entityType: item.collectionName,
            entityId: item.documentId,
            idempotencyKey: item.idempotencyKey,
            localVersion: item.baseVersion,
            serverVersion,
            localPayload: item.payload,
            serverPayload: sanitizePlainObject(serverData),
            status: 'Open',
            zoneId: String(item.payload.zoneId ?? serverData.zoneId ?? ''),
            recordStatus: 'active',
            version: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: userId,
            updatedBy: userId,
          });
          await offlineStorage.saveSyncItem({
            ...item,
            status: 'conflict',
            lastError: conflictCheck.reason,
            updatedAtIso: new Date().toISOString(),
          });
          conflicts += 1;
          continue;
        }
      }

      const cleanPayload = sanitizePlainObject(item.payload);
      if (item.operation === 'create') {
        await setDoc(targetRef, {
          ...cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(targetRef, {
          ...cleanPayload,
          updatedAt: serverTimestamp(),
        });
      }
      await offlineStorage.removeSyncItem(item.id);
      succeeded += 1;
    } catch (err) {
      failed += 1;
      await offlineStorage.saveSyncItem({
        ...item,
        status: 'failed',
        retryCount: item.retryCount + 1,
        lastError: err instanceof Error ? err.message : 'Sync failed',
        updatedAtIso: new Date().toISOString(),
      });
    }
  }

  if (actionable.length > 0) {
    const logId = makeDocId('SYNC');
    const status =
      failed === 0 && conflicts === 0
        ? 'Success'
        : succeeded > 0
          ? 'Partial'
          : 'Failed';
    try {
      await setDoc(doc(db, 'sync_logs', logId), {
        deviceId: offlineStorage.isDesktop() ? 'electron-windows' : 'web-browser',
        platform: offlineStorage.isDesktop() ? 'desktop' : 'web',
        userId,
        attemptedCount: actionable.length,
        succeededCount: succeeded,
        failedCount: failed,
        conflictCount: conflicts,
        status,
        createdAt: serverTimestamp(),
        createdBy: userId,
      });
      await offlineStorage.setMeta('lastSyncAt', new Date().toISOString());
    } catch {
      // Do not crash sync loop if sync_log fails
    }
  }

  return { attempted: actionable.length, succeeded, failed, conflicts };
}

export async function softDeleteRecord(params: {
  collectionName: string;
  documentId: string;
  entityType: string;
  recordRef: string;
  snapshot: Record<string, unknown>;
  reason: string;
  userId: string;
  userRole?: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  const deletedId = makeDocId('DEL');
  const cleanSnap = sanitizePlainObject(params.snapshot);
  delete cleanSnap.createdAt;
  delete cleanSnap.updatedAt;

  batch.update(doc(db, params.collectionName, params.documentId), {
    recordStatus: 'deleted',
    deletedAt: nowIso,
    version: Number(params.snapshot.version ?? 1) + 1,
    updatedAt: serverTimestamp(),
    updatedBy: params.userId,
  });

  batch.set(doc(db, 'deleted_records', deletedId), {
    entityType: params.entityType,
    originalCollection: params.collectionName,
    originalId: params.documentId,
    recordRef: params.recordRef,
    zoneId: String(params.snapshot.zoneId ?? ''),
    snapshot: cleanSnap,
    status: 'InRecycleBin',
    reason: params.reason.slice(0, 400),
    deletedBy: params.userId,
    deletedAt: nowIso,
    createdAt: serverTimestamp(),
    createdBy: params.userId,
  });

  try {
    await batch.commit();
    await writeAuditLog({
      action: 'SOFT_DELETE',
      recordType: params.entityType,
      recordRef: params.recordRef,
      summary: `Moved ${params.entityType} ${params.recordRef} to Recycle Bin. Reason: ${params.reason}`,
      userRole: params.userRole,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${params.collectionName}/${params.documentId}`);
  }
}

export async function restoreDeletedRecord(params: {
  deletedRecord: DeletedRecord;
  userId: string;
  userRole?: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();

  batch.update(doc(db, params.deletedRecord.originalCollection, params.deletedRecord.originalId), {
    recordStatus: 'active',
    deletedAt: '',
    version: Number(params.deletedRecord.snapshot.version ?? 1) + 2,
    updatedAt: serverTimestamp(),
    updatedBy: params.userId,
  });

  batch.update(doc(db, 'deleted_records', params.deletedRecord.id), {
    status: 'Restored',
    restoredBy: params.userId,
    restoredAt: nowIso,
  });

  try {
    await batch.commit();
    await writeAuditLog({
      action: 'RESTORE_RECORD',
      recordType: params.deletedRecord.entityType,
      recordRef: params.deletedRecord.recordRef,
      summary: `Restored ${params.deletedRecord.entityType} ${params.deletedRecord.recordRef} from Recycle Bin.`,
      userRole: params.userRole,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `deleted_records/${params.deletedRecord.id}`);
  }
}

export async function permanentlyPurgeDeletedRecord(params: {
  deletedRecord: DeletedRecord;
  userRole?: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, params.deletedRecord.originalCollection, params.deletedRecord.originalId));
  batch.delete(doc(db, 'deleted_records', params.deletedRecord.id));
  try {
    await batch.commit();
    await writeAuditLog({
      action: 'PERMANENT_DELETE',
      recordType: params.deletedRecord.entityType,
      recordRef: params.deletedRecord.recordRef,
      summary: `Permanently purged ${params.deletedRecord.entityType} ${params.deletedRecord.recordRef}.`,
      userRole: params.userRole,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `deleted_records/${params.deletedRecord.id}`);
  }
}

export async function createSystemBackup(params: {
  backupType: 'Manual' | 'Scheduled' | 'Pre-Destructive';
  userId: string;
  userRole?: string;
  collectionsData: {
    zones: Zone[];
    agents: Agent[];
    supervisor_assignments: SupervisorAssignment[];
    daily_reports: DailyReport[];
    bit_subscriptions: BitSubscription[];
    bit_payments: BitPayment[];
    bit_changes: BitChange[];
    bit_previous_history: BitPreviousHistory[];
  };
}): Promise<BackupRecord> {
  const sanitizeList = (list: unknown[]) =>
    list.map((item) => {
      const obj = sanitizePlainObject({ ...(item as Record<string, unknown>) });
      delete obj.createdAt;
      delete obj.updatedAt;
      return obj;
    });

  const payload: Record<string, unknown[]> = {
    zones: sanitizeList(params.collectionsData.zones),
    agents: sanitizeList(params.collectionsData.agents),
    supervisor_assignments: sanitizeList(params.collectionsData.supervisor_assignments),
    daily_reports: sanitizeList(params.collectionsData.daily_reports),
    bit_subscriptions: sanitizeList(params.collectionsData.bit_subscriptions),
    bit_payments: sanitizeList(params.collectionsData.bit_payments),
    bit_changes: sanitizeList(params.collectionsData.bit_changes),
    bit_previous_history: sanitizeList(params.collectionsData.bit_previous_history),
  };

  const recordCounts: Record<string, number> = {};
  let totalRecords = 0;
  for (const [k, v] of Object.entries(payload)) {
    recordCounts[k] = v.length;
    totalRecords += v.length;
  }

  const checksum = computeSnapshotChecksum(payload);
  const id = makeDocId('BKP');
  const backupRef = `BKP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(-4)}`;

  const docData = {
    backupRef,
    backupType: params.backupType,
    checksum,
    totalRecords,
    recordCounts,
    payload,
    status: 'Verified' as const,
    createdAt: serverTimestamp(),
    createdBy: params.userId,
  };

  try {
    await setDoc(doc(db, 'backup_history', id), docData);
    await writeAuditLog({
      action: 'CREATE_BACKUP',
      recordType: 'backup_history',
      recordRef: backupRef,
      summary: `Created ${params.backupType} backup ${backupRef} (${totalRecords} records, checksum ${checksum}).`,
      userRole: params.userRole,
    });
    return { id, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backup_history/${id}`);
  }
}

export async function restoreFromBackup(params: {
  backup: BackupRecord;
  userId: string;
  userRole?: string;
}): Promise<number> {
  if (!params.backup.payload) {
    throw new Error('Backup snapshot payload is empty.');
  }
  let restoredCount = 0;
  const entries = Object.entries(params.backup.payload);
  for (const [colName, items] of entries) {
    if (!Array.isArray(items)) continue;
    // Chunk writes in batches of 400 to stay under Firestore 500-op batch limit
    for (let i = 0; i < items.length; i += 400) {
      const chunk = items.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const rawItem of chunk) {
        const record = sanitizePlainObject({ ...(rawItem as Record<string, unknown>) });
        const docId = String(record.id ?? makeDocId('RST'));
        delete record.id;
        batch.set(doc(db, colName, docId), {
          ...record,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: String(record.createdBy ?? params.userId),
          updatedBy: params.userId,
        });
        restoredCount += 1;
      }
      await batch.commit();
    }
  }

  await updateDoc(doc(db, 'backup_history', params.backup.id), {
    status: 'Restored',
  });

  await writeAuditLog({
    action: 'RESTORE_BACKUP',
    recordType: 'backup_history',
    recordRef: params.backup.backupRef,
    summary: `Restored ${restoredCount} records from backup ${params.backup.backupRef}.`,
    userRole: params.userRole,
  });

  return restoredCount;
}

export async function deleteAllOperationalData(params: {
  userId: string;
  userRole?: string;
  collectionsToClear: string[];
}): Promise<number> {
  let deletedCount = 0;
  for (const colName of params.collectionsToClear) {
    const snap = await getDocs(collection(db, colName));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const chunk = snap.docs.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.delete(d.ref);
        deletedCount += 1;
      }
      await batch.commit();
    }
  }

  await writeAuditLog({
    action: 'DELETE_ALL_OPERATIONAL_DATA',
    recordType: 'system',
    recordRef: 'operational_reset',
    summary: `Administrator executed protected Delete All Data across ${params.collectionsToClear.length} operational collections (${deletedCount} records removed). Auth and system settings preserved.`,
    userRole: params.userRole,
  });

  return deletedCount;
}

export async function createNotification(params: {
  recipientUid?: string;
  targetRole?: string;
  zoneId?: string;
  title: string;
  message: string;
  category: NotificationItem['category'];
  userId: string;
}): Promise<void> {
  const id = makeDocId('NTF');
  try {
    await setDoc(doc(db, 'notifications', id), {
      ...(params.recipientUid ? { recipientUid: params.recipientUid } : {}),
      ...(params.targetRole ? { targetRole: params.targetRole } : {}),
      ...(params.zoneId ? { zoneId: params.zoneId } : {}),
      title: params.title.slice(0, 140),
      message: params.message.slice(0, 600),
      category: params.category,
      isRead: false,
      createdAt: serverTimestamp(),
      createdBy: params.userId,
    });
  } catch {
    // Non-blocking notification failure
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function checkUsernameUnique(
  username: string,
  excludeUid?: string
): Promise<boolean> {
  const lower = username.trim().toLowerCase();
  try {
    const q = query(
      collection(db, 'users'),
      where('usernameLower', '==', lower),
      limit(5)
    );
    const snap = await getDocs(q);
    return snap.docs.every((d) => d.id === excludeUid);
  } catch {
    // Non-admins cannot list all users; allow save if rule validates
    return true;
  }
}

export async function fetchScopedCollectionsForUser(
  user: UserAccount | null,
  isBootstrappedAdmin: boolean
) {
  const uid = user?.uid ?? auth.currentUser?.uid ?? '';
  const isPrivileged =
    isBootstrappedAdmin ||
    user?.roleId === 'administrator' ||
    user?.roleId === 'accountant';
  const isSup = user?.roleId === 'supervisor';

  const buildScopedQuery = (colName: string, orderField = 'createdAt'): QueryConstraint[] => {
    const base: QueryConstraint[] = [];
    if (!isPrivileged) {
      if (isSup) {
        base.push(where('supervisorId', '==', uid));
      } else {
        base.push(where('createdBy', '==', uid));
      }
    }
    base.push(orderBy(orderField, 'desc'));
    base.push(limit(500));
    return base;
  };

  return {
    fetchDailyReports: () =>
      fetchCollectionSafe<DailyReport>('daily_reports', buildScopedQuery('daily_reports')),
    fetchBitSubscriptions: () =>
      fetchCollectionSafe<BitSubscription>('bit_subscriptions', buildScopedQuery('bit_subscriptions')),
    fetchBitPayments: () =>
      fetchCollectionSafe<BitPayment>('bit_payments', buildScopedQuery('bit_payments')),
    fetchBitChanges: () =>
      fetchCollectionSafe<BitChange>('bit_changes', buildScopedQuery('bit_changes')),
    fetchZones: () =>
      fetchCollectionSafe<Zone>(
        'zones',
        isPrivileged
          ? [orderBy('name', 'asc')]
          : [where('recordStatus', '==', 'active')]
      ),
    fetchAgents: () =>
      fetchCollectionSafe<Agent>(
        'agents',
        isPrivileged
          ? [orderBy('fullName', 'asc')]
          : isSup
            ? [where('supervisorId', '==', uid)]
            : [where('userId', '==', uid)]
      ),
    fetchAssignments: () =>
      fetchCollectionSafe<SupervisorAssignment>(
        'supervisor_assignments',
        isPrivileged ? [orderBy('createdAt', 'desc')] : [where('supervisorId', '==', uid)]
      ),
    fetchRoles: () => fetchCollectionSafe<RoleDefinition>('roles'),
    fetchUsers: () =>
      isPrivileged
        ? fetchCollectionSafe<UserAccount>('users', [orderBy('fullName', 'asc')])
        : fetchCollectionSafe<UserAccount>('users', [where('uid', '==', uid)]),
    fetchAuditLogs: () =>
      fetchCollectionSafe<AuditLog>(
        'audit_logs',
        isPrivileged
          ? [orderBy('createdAt', 'desc'), limit(300)]
          : [where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(150)]
      ),
    fetchSyncLogs: () =>
      fetchCollectionSafe<SyncLog>(
        'sync_logs',
        isPrivileged
          ? [orderBy('createdAt', 'desc'), limit(100)]
          : [where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(50)]
      ),
    fetchSyncConflicts: () =>
      fetchCollectionSafe<SyncConflict>(
        'sync_conflicts',
        isPrivileged
          ? [orderBy('createdAt', 'desc'), limit(100)]
          : [where('createdBy', '==', uid), orderBy('createdAt', 'desc'), limit(50)]
      ),
    fetchBackups: () =>
      user?.roleId === 'administrator' || isBootstrappedAdmin
        ? fetchCollectionSafe<BackupRecord>('backup_history', [orderBy('createdAt', 'desc'), limit(50)])
        : Promise.resolve([]),
    fetchDeletedRecords: () =>
      user?.roleId === 'administrator' || isBootstrappedAdmin
        ? fetchCollectionSafe<DeletedRecord>('deleted_records', [orderBy('createdAt', 'desc'), limit(200)])
        : Promise.resolve([]),
    fetchNotifications: () =>
      fetchCollectionSafe<NotificationItem>(
        'notifications',
        isPrivileged
          ? [orderBy('createdAt', 'desc'), limit(50)]
          : [where('recipientUid', '==', uid), orderBy('createdAt', 'desc'), limit(50)]
      ),
  };
}

export async function clearSingleDoc(col: string, id: string): Promise<void> {
  await deleteDoc(doc(db, col, id));
}
