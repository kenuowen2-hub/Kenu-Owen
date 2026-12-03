import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  testConnection,
} from '../services/firebase';
import {
  createSystemBackup,
  deleteAllOperationalData,
  fetchCollectionSafe,
  permanentlyPurgeDeletedRecord,
  restoreDeletedRecord,
  restoreFromBackup,
  writeAuditLog,
} from '../services/darsService';
import { offlineStorage } from '../services/offlineStorage';
import { verifyBackupSnapshot } from '../utils/backup';
import { fromMinorUnits, toMinorUnits } from '../utils/money';
import { sanitizePlainObject } from '../utils/validation';
import { useDars } from '../context/DarsContext';
import { ConfirmDialog } from './ConfirmDialog';
import type {
  BackupRecord,
  BitPreviousHistory,
  DeletedRecord,
  LanguageCode,
  SyncConflict,
  ThemeMode,
} from '../types/dars';
import type { DesktopUpdateStatus } from '../types/electron';

type SubTab = 'settings' | 'backups' | 'recycle_bin' | 'sync_conflicts' | 'health_reset';

const OPERATIONAL_COLLECTIONS = [
  'daily_reports',
  'bit_subscriptions',
  'bit_payments',
  'bit_pages',
  'bit_changes',
  'agents',
  'supervisor_assignments',
  'zones',
  'notifications',
  'sync_logs',
  'sync_conflicts',
  'deleted_records',
];

const CONFLICT_MUTABLE_FIELDS: Record<string, string[]> = {
  daily_reports: [
    'amountCollectedMinor',
    'newCustomersCount',
    'subscribersCount',
    'loanApplicantsCount',
    'loanApplicantsAmountMinor',
    'savingsAccountsCount',
    'fixedDepositsCount',
    'totalWithdrawalsMinor',
    'notes',
    'submittedAt',
    'status',
  ],
  bit_subscriptions: ['subscriberPhone', 'subscriberAddress', 'notes'],
};

function isSafeLogoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function DataManagementView() {
  const {
    settings,
    theme,
    setTheme,
    language,
    setLanguage,
    firebaseUser,
    userProfile,
    isBootstrappedAdmin,
    zones,
    agents,
    assignments,
    dailyReports,
    bitSubscriptions,
    bitPayments,
    bitChanges,
    backups,
    deletedRecords,
    syncLogs,
    syncConflicts,
    queueItems,
    syncStatus,
    can,
    refreshAllData,
    triggerSyncNow,
    notify,
  } = useDars();

  const [subTab, setSubTab] = useState<SubTab>('settings');
  const [busy, setBusy] = useState(false);

  // Settings form state
  const [orgName, setOrgName] = useState(settings.organizationName);
  const [orgLogoUrl, setOrgLogoUrl] = useState(settings.organizationLogoUrl ?? '');
  const [defaultTheme, setDefaultTheme] = useState<ThemeMode>(settings.defaultTheme);
  const [defaultLanguage, setDefaultLanguage] = useState<LanguageCode>(settings.language);
  const [allowDuplicateReports, setAllowDuplicateReports] = useState(
    settings.allowDuplicateDailyReports
  );
  const [requireLoanAmount, setRequireLoanAmount] = useState(
    settings.requireLoanApplicantsAmount
  );
  const [bitMinPaymentGhs, setBitMinPaymentGhs] = useState(
    String(fromMinorUnits(settings.bitMinPaymentMinor))
  );
  const [bitCycleDays, setBitCycleDays] = useState(settings.bitDefaultCycleDays);
  const [backupSchedule, setBackupSchedule] = useState<'Manual' | 'Daily' | 'Weekly'>(
    settings.backupSchedule
  );

  // Dialog states
  const [restoreBackupTarget, setRestoreBackupTarget] = useState<BackupRecord | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<DeletedRecord | null>(null);
  const [showDeleteAllDialog, setShowDeleteAllDialog] = useState(false);
  const [healthLatency, setHealthLatency] = useState<number | null>(null);
  const [desktopUpdate, setDesktopUpdate] = useState<DesktopUpdateStatus | null>(null);

  useEffect(() => {
    setOrgName(settings.organizationName);
    setOrgLogoUrl(settings.organizationLogoUrl ?? '');
    setDefaultTheme(settings.defaultTheme);
    setDefaultLanguage(settings.language);
    setAllowDuplicateReports(settings.allowDuplicateDailyReports);
    setRequireLoanAmount(settings.requireLoanApplicantsAmount);
    setBitMinPaymentGhs(String(fromMinorUnits(settings.bitMinPaymentMinor)));
    setBitCycleDays(settings.bitDefaultCycleDays);
    setBackupSchedule(settings.backupSchedule);
  }, [settings]);

  const isAdmin = isBootstrappedAdmin || userProfile?.roleId === 'administrator';

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (!orgName.trim()) {
      notify('error', 'Organization name is required.');
      return;
    }
    if (!isSafeLogoUrl(orgLogoUrl)) {
      notify('error', 'Logo URL must be a valid http(s) URL or data:image URI.');
      return;
    }
    let minPayMinor = 100;
    try {
      minPayMinor = toMinorUnits(bitMinPaymentGhs);
    } catch {
      notify('error', 'Minimum Bit payment must be a valid non-negative GHS amount.');
      return;
    }
    if (!Number.isInteger(bitCycleDays) || bitCycleDays < 1) {
      notify('error', 'Default Bit cycle days must be >= 1.');
      return;
    }

    setBusy(true);
    try {
      await setDoc(doc(db, 'settings', 'system'), {
        organizationName: orgName.trim().slice(0, 120),
        organizationLogoUrl: orgLogoUrl.trim().slice(0, 400),
        currencyCode: 'GHS',
        defaultTheme,
        language: defaultLanguage,
        allowDuplicateDailyReports: allowDuplicateReports,
        requireLoanApplicantsAmount: requireLoanAmount,
        bitMinPaymentMinor: minPayMinor,
        bitDefaultCycleDays: bitCycleDays,
        backupSchedule,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      setTheme(defaultTheme);
      setLanguage(defaultLanguage);

      await writeAuditLog({
        action: 'UPDATE_SETTINGS',
        recordType: 'settings',
        recordRef: 'system',
        summary: `Updated organization settings (${orgName.trim()}, schedule: ${backupSchedule}).`,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', 'System settings updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBackup = async (type: 'Manual' | 'Scheduled' = 'Manual') => {
    if (!firebaseUser) return;
    setBusy(true);
    try {
      const bitHistory = await fetchCollectionSafe<BitPreviousHistory>('bit_previous_history').catch(
        () => []
      );
      const bkp = await createSystemBackup({
        backupType: type,
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
        collectionsData: {
          zones,
          agents,
          supervisor_assignments: assignments,
          daily_reports: dailyReports,
          bit_subscriptions: bitSubscriptions,
          bit_payments: bitPayments,
          bit_changes: bitChanges,
          bit_previous_history: bitHistory,
        },
      });
      await refreshAllData();
      notify('success', `Backup ${bkp.backupRef} created and verified (${bkp.totalRecords} records).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBackup = (bkp: BackupRecord) => {
    const res = verifyBackupSnapshot(bkp.payload, bkp.checksum, bkp.totalRecords);
    if (res.valid) {
      notify('success', `Backup ${bkp.backupRef} passed checksum integrity check (${res.actualTotal} records).`);
    } else {
      notify('error', `Backup integrity failed: ${res.reason}`);
    }
  };

  const handleDownloadBackupJson = (bkp: BackupRecord) => {
    const blob = new Blob([JSON.stringify(bkp, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bkp.backupRef}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = async () => {
    if (!restoreBackupTarget || !firebaseUser) return;
    const verification = verifyBackupSnapshot(
      restoreBackupTarget.payload,
      restoreBackupTarget.checksum,
      restoreBackupTarget.totalRecords
    );
    if (!verification.valid) {
      notify('error', `Cannot restore corrupt backup: ${verification.reason}`);
      setRestoreBackupTarget(null);
      return;
    }

    setBusy(true);
    try {
      const count = await restoreFromBackup({
        backup: restoreBackupTarget,
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
      });
      setRestoreBackupTarget(null);
      await refreshAllData();
      notify('success', `Restored ${count} records from ${restoreBackupTarget.backupRef}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreDeleted = async (item: DeletedRecord) => {
    if (!firebaseUser) return;
    setBusy(true);
    try {
      await restoreDeletedRecord({
        deletedRecord: item,
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', `Restored ${item.recordRef} from Recycle Bin.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePurgeDeleted = async () => {
    if (!purgeTarget) return;
    setBusy(true);
    try {
      await permanentlyPurgeDeletedRecord({
        deletedRecord: purgeTarget,
        userRole: userProfile?.roleId,
      });
      setPurgeTarget(null);
      await refreshAllData();
      notify('success', 'Record permanently deleted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Permanent delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    conflict: SyncConflict,
    choice: 'ResolvedKeepServer' | 'ResolvedUseLocal'
  ) => {
    if (!firebaseUser) return;
    setBusy(true);
    try {
      if (choice === 'ResolvedUseLocal' && conflict.localPayload) {
        const allowedFields = CONFLICT_MUTABLE_FIELDS[conflict.entityType];
        if (!allowedFields) {
          throw new Error(
            `Local overwrite resolution is not permitted for collection "${conflict.entityType}". Use Keep Server Version instead.`
          );
        }
        const rawClean = sanitizePlainObject({ ...conflict.localPayload });
        const filteredUpdate: Record<string, unknown> = {};
        for (const key of allowedFields) {
          if (key in rawClean) {
            filteredUpdate[key] = rawClean[key];
          }
        }
        filteredUpdate.version = Number(conflict.serverVersion ?? 1) + 1;
        filteredUpdate.updatedBy = firebaseUser.uid;
        filteredUpdate.updatedAt = serverTimestamp();
        await updateDoc(doc(db, conflict.entityType, conflict.entityId), filteredUpdate);
      }

      await updateDoc(doc(db, 'sync_conflicts', conflict.id), {
        status: choice,
        resolvedBy: firebaseUser.uid,
        resolvedAt: new Date().toISOString(),
        version: conflict.version + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      const matchingQueue = queueItems.find((q) => q.idempotencyKey === conflict.idempotencyKey);
      if (matchingQueue) {
        await offlineStorage.removeSyncItem(matchingQueue.id);
      }

      await writeAuditLog({
        action: 'RESOLVE_SYNC_CONFLICT',
        recordType: 'sync_conflicts',
        recordRef: conflict.id,
        summary: `Resolved conflict on ${conflict.entityType}/${conflict.entityId} using ${choice}.`,
        userRole: userProfile?.roleId,
      });

      await refreshAllData();
      notify('success', 'Synchronization conflict resolved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Conflict resolution failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleProtectedDeleteAll = async () => {
    if (!firebaseUser || !isAdmin) return;
    setBusy(true);
    try {
      const bitHistory = await fetchCollectionSafe<BitPreviousHistory>('bit_previous_history').catch(
        () => []
      );
      const preBackup = await createSystemBackup({
        backupType: 'Pre-Destructive',
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
        collectionsData: {
          zones,
          agents,
          supervisor_assignments: assignments,
          daily_reports: dailyReports,
          bit_subscriptions: bitSubscriptions,
          bit_payments: bitPayments,
          bit_changes: bitChanges,
          bit_previous_history: bitHistory,
        },
      });
      const verified = verifyBackupSnapshot(
        preBackup.payload,
        preBackup.checksum,
        preBackup.totalRecords
      );
      if (!verified.valid) {
        throw new Error(`Pre-destructive backup verification failed: ${verified.reason}`);
      }

      const deletedCount = await deleteAllOperationalData({
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
        collectionsToClear: OPERATIONAL_COLLECTIONS,
      });

      setShowDeleteAllDialog(false);
      await refreshAllData();
      notify(
        'success',
        `Operational reset complete (${deletedCount} records deleted). Pre-destructive backup ${preBackup.backupRef} preserved.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Operational reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const runHealthCheck = async () => {
    const res = await testConnection();
    setHealthLatency(res.latencyMs ?? null);
    if (res.ok) {
      notify('success', `Firestore reachable (${res.latencyMs ?? 0}ms).`);
    } else {
      notify('error', res.error ?? 'Firestore health check failed.');
    }
    if (window.darsDesktop) {
      const upd = await window.darsDesktop.checkForUpdates().catch(() => null);
      if (upd) setDesktopUpdate(upd);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Data Management, Backups & System Settings
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure organization rules, verify snapshot backups, recover deleted records, and resolve offline sync conflicts.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            ['settings', 'System Settings', SettingsIcon],
            ['backups', 'Backups & Recovery', Database],
            ['recycle_bin', 'Recycle Bin', ArchiveRestore],
            ['sync_conflicts', 'Sync & Conflicts', RefreshCw],
            ['health_reset', 'System Health & Reset', ShieldAlert],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              subTab === id
                ? 'bg-slate-900 text-white dark:bg-emerald-600'
                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {subTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 max-w-3xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Organization Name
              </label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Organization Logo URL (optional)
              </label>
              <input
                type="text"
                value={orgLogoUrl}
                onChange={(e) => setOrgLogoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Theme Mode
              </label>
              <select
                value={theme}
                onChange={(e) => {
                  const val = e.target.value as ThemeMode;
                  setDefaultTheme(val);
                  setTheme(val);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => {
                  const val = e.target.value as LanguageCode;
                  setDefaultLanguage(val);
                  setLanguage(val);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="tw">Twi (Akan)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Minimum Bit Payment (GHS)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={bitMinPaymentGhs}
                onChange={(e) => setBitMinPaymentGhs(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Bit Cycle Days
              </label>
              <input
                type="number"
                min="1"
                value={bitCycleDays}
                onChange={(e) => setBitCycleDays(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Automated Backup Schedule
              </label>
              <select
                value={backupSchedule}
                onChange={(e) =>
                  setBackupSchedule(e.target.value as 'Manual' | 'Daily' | 'Weekly')
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="Manual">Manual</option>
                <option value="Daily">Daily (02:00 UTC Cloud Function)</option>
                <option value="Weekly">Weekly</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDuplicateReports}
                onChange={(e) => setAllowDuplicateReports(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Allow multiple Daily Reports per Agent on the same reporting date</span>
            </label>

            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={requireLoanAmount}
                onChange={(e) => setRequireLoanAmount(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Require Loan Applicants Amount (GHS) whenever loan applicants count &gt; 0</span>
            </label>
          </div>

          {can('settings', 'manageSettings') && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-40"
              >
                <Save className="w-4 h-4" />
                {busy ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          )}
        </form>
      )}

      {subTab === 'backups' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Snapshots include deterministic integrity checksums verified before restoration.
            </p>
            {isAdmin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCreateBackup('Manual')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-40"
              >
                <Database className="w-4 h-4" />
                Create Manual Backup
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">Backup Ref</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold text-right">Records</th>
                  <th className="px-4 py-3 font-semibold">Checksum</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {backups.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      No backups recorded yet. Create a manual snapshot to begin backup history.
                    </td>
                  </tr>
                ) : (
                  backups.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {b.backupRef}
                      </td>
                      <td className="px-4 py-3">{b.backupType}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{b.totalRecords}</td>
                      <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400">{b.checksum}</td>
                      <td className="px-4 py-3">{b.status}</td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleVerifyBackup(b)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadBackupJson(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Download className="w-3 h-3" />
                          JSON
                        </button>
                        {isAdmin && can('data_management', 'restore') && (
                          <button
                            type="button"
                            onClick={() => setRestoreBackupTarget(b)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 dark:bg-emerald-600 text-white"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'recycle_bin' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Entity</th>
                <th className="px-4 py-3 font-semibold">Reference</th>
                <th className="px-4 py-3 font-semibold">Deleted At</th>
                <th className="px-4 py-3 font-semibold">Reason</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {deletedRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    Recycle Bin is empty.
                  </td>
                </tr>
              ) : (
                deletedRecords.map((del) => (
                  <tr key={del.id}>
                    <td className="px-4 py-3 font-medium">{del.entityType}</td>
                    <td className="px-4 py-3 font-mono">{del.recordRef}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{del.deletedAt.slice(0, 19).replace('T', ' ')}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{del.reason || '—'}</td>
                    <td className="px-4 py-3">{del.status}</td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      {del.status === 'InRecycleBin' && isAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRestoreDeleted(del)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPurgeTarget(del)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white"
                          >
                            <Trash2 className="w-3 h-3" />
                            Purge
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'sync_conflicts' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-sm">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Offline Queue & Sync Engine ({syncStatus.storageBackend === 'electron-sqlite' ? 'Electron SQLite' : 'Browser IndexedDB'})
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Pending: {syncStatus.pendingCount} · Failed: {syncStatus.failedCount} · Open Conflicts: {syncConflicts.filter((c) => c.status === 'Open').length} · Last Sync: {syncStatus.lastSyncAt ?? 'Never'}
              </div>
            </div>
            <button
              type="button"
              disabled={!syncStatus.isOnline || syncStatus.isSyncing}
              onClick={triggerSyncNow}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
              Sync Pending Queue Now
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Synchronization Conflicts
            </h2>
            {syncConflicts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No synchronization conflicts detected.
              </p>
            ) : (
              <div className="space-y-3">
                {syncConflicts.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {c.entityType} / <span className="font-mono">{c.entityId}</span>
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        Local v{c.localVersion} vs Server v{c.serverVersion} · {c.status}
                      </div>
                    </div>
                    {c.status === 'Open' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveConflict(c, 'ResolvedKeepServer')}
                          className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-medium"
                        >
                          Keep Server Version
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveConflict(c, 'ResolvedUseLocal')}
                          className="px-3 py-1.5 rounded bg-slate-900 dark:bg-emerald-600 text-white font-medium"
                        >
                          Apply Local Version
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Synchronization History
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Platform</th>
                  <th className="px-4 py-2.5 text-right">Attempted</th>
                  <th className="px-4 py-2.5 text-right">Succeeded</th>
                  <th className="px-4 py-2.5 text-right">Failed</th>
                  <th className="px-4 py-2.5 text-right">Conflicts</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {syncLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                      No sync runs logged yet.
                    </td>
                  </tr>
                ) : (
                  syncLogs.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2.5 capitalize">{s.platform}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{s.attemptedCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{s.succeededCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{s.failedCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{s.conflictCount}</td>
                      <td className="px-4 py-2.5">{s.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'health_reset' && (
        <div className="space-y-6 max-w-3xl">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                System Health & Environment Diagnostics
              </h2>
              <button
                type="button"
                onClick={runHealthCheck}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Run Health Check
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Firebase Project</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {FIREBASE_PROJECT_ID}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Firestore Database</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {FIRESTORE_DATABASE_ID}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Offline Engine</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {syncStatus.storageBackend}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Last Ping Latency</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {healthLatency !== null ? `${healthLatency} ms` : 'Not tested in this view'}
                </div>
              </div>
            </div>
            {desktopUpdate && (
              <div className="text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-3">
                Desktop Updater ({desktopUpdate.currentVersion}): {desktopUpdate.status} — {desktopUpdate.message ?? 'Up to date'}
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-rose-900 dark:text-rose-200">
                    Protected Operational Data Reset (DELETE ALL DATA)
                  </h2>
                  <p className="text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                    Clears all operational records (reports, Bit subscriptions, payments, changes, agents, zones, assignments, notifications, and sync queues) to restore a clean fresh-start state. Users, roles, permissions, system settings, backup history, and immutable audit logs are strictly preserved. A verified Pre-Destructive backup is automatically created and checksum-verified before deletion begins.
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowDeleteAllDialog(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium"
                >
                  <Trash2 className="w-4 h-4" />
                  DELETE ALL DATA
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(restoreBackupTarget)}
        title="Restore Verified Backup"
        description={`Restore ${restoreBackupTarget?.totalRecords ?? 0} record(s) from ${restoreBackupTarget?.backupRef ?? ''}? Existing documents with matching IDs will be updated to match this verified snapshot.`}
        confirmLabel="Restore Snapshot"
        busy={busy}
        onConfirm={handleRestoreBackup}
        onCancel={() => setRestoreBackupTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(purgeTarget)}
        title="Permanently Delete Record"
        description={`Permanently purge ${purgeTarget?.entityType ?? ''} (${purgeTarget?.recordRef ?? ''}) from both the operational collection and the Recycle Bin? This cannot be undone.`}
        confirmLabel="Permanently Delete"
        destructive
        busy={busy}
        onConfirm={handlePurgeDeleted}
        onCancel={() => setPurgeTarget(null)}
      />

      <ConfirmDialog
        open={showDeleteAllDialog}
        title="Confirm Protected Operational Reset"
        description="This will automatically create and verify a Pre-Destructive backup, then permanently delete all operational collections while preserving authentication accounts, roles, settings, backups, and audit logs."
        confirmLabel="Execute Reset"
        destructive
        requireTypedPhrase="DELETE ALL DATA"
        busy={busy}
        onConfirm={handleProtectedDeleteAll}
        onCancel={() => setShowDeleteAllDialog(false)}
      />
    </div>
  );
}
