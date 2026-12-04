import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  FIREBASE_PROJECT_ID,
  IS_FIREBASE_CONFIGURED,
  testConnection,
} from '../services/firebase';
import { handleFirestoreError, OperationType } from '../services/firestoreErrors';
import {
  DEFAULT_SETTINGS,
  fetchScopedCollectionsForUser,
  flushOfflineSyncQueue,
  writeAuditLog,
} from '../services/darsService';
import { offlineStorage } from '../services/offlineStorage';
import { TRANSLATIONS, type TranslationDictionary } from '../i18n/translations';
import { DEFAULT_ROLE_DEFINITIONS, hasPermission, type RolePermissionSource } from '../utils/permissions';
import type {
  Agent,
  AuditLog,
  BackupRecord,
  BitChange,
  BitPayment,
  BitSubscription,
  DailyReport,
  DeletedRecord,
  LanguageCode,
  ModuleKey,
  NotificationItem,
  OfflineQueueItem,
  PermissionAction,
  RoleDefinition,
  RoleId,
  SupervisorAssignment,
  SyncConflict,
  SyncLog,
  SyncStatusSummary,
  SystemMetadata,
  SystemSettings,
  ThemeMode,
  UserAccount,
  Zone,
} from '../types/dars';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}

interface DarsContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  isBootstrappedAdmin: boolean;
  userProfile: UserAccount | null;
  systemMetadata: SystemMetadata | null;
  settings: SystemSettings;
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: TranslationDictionary;
  connectionOk: boolean;
  loadingData: boolean;
  dataLoadError: string | null;
  syncStatus: SyncStatusSummary;
  queueItems: OfflineQueueItem[];
  zones: Zone[];
  agents: Agent[];
  assignments: SupervisorAssignment[];
  users: UserAccount[];
  rolesMap: Partial<Record<RoleId, RolePermissionSource>>;
  dailyReports: DailyReport[];
  bitSubscriptions: BitSubscription[];
  bitPayments: BitPayment[];
  bitChanges: BitChange[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  backups: BackupRecord[];
  syncLogs: SyncLog[];
  syncConflicts: SyncConflict[];
  deletedRecords: DeletedRecord[];
  can: (moduleKey: ModuleKey, action: PermissionAction) => boolean;
  refreshAllData: () => Promise<void>;
  triggerSyncNow: () => Promise<void>;
  logoutUser: () => Promise<void>;
  notify: (type: ToastMessage['type'], text: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const DarsContext = createContext<DarsContextValue | null>(null);

export function DarsProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserAccount | null>(null);
  const [systemMetadata, setSystemMetadata] = useState<SystemMetadata | null>(null);
  const [settings, setSettings] = useState<SystemSettings>({
    ...DEFAULT_SETTINGS,
    updatedBy: 'system',
  });
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('dars2_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });
  const [language, setLanguageState] = useState<LanguageCode>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('dars2_lang');
      if (saved === 'en' || saved === 'fr' || saved === 'tw') return saved;
    }
    return 'en';
  });
  const [connectionOk, setConnectionOk] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [queueItems, setQueueItems] = useState<OfflineQueueItem[]>([]);

  const [zones, setZones] = useState<Zone[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [assignments, setAssignments] = useState<SupervisorAssignment[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [rolesMap, setRolesMap] = useState<Partial<Record<RoleId, RoleDefinition>>>({});
  const [dailyReports, setDailyReports] = useState<DailyReport[]>([]);
  const [bitSubscriptions, setBitSubscriptions] = useState<BitSubscription[]>([]);
  const [bitPayments, setBitPayments] = useState<BitPayment[]>([]);
  const [bitChanges, setBitChanges] = useState<BitChange[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecord[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isBootstrappedAdmin = useMemo(() => {
    return (
      Boolean(firebaseUser?.emailVerified) &&
      (firebaseUser?.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
      !systemMetadata?.initialized
    );
  }, [firebaseUser, systemMetadata]);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('dars2_theme', mode);
      document.documentElement.classList.toggle('dark', mode === 'dark');
    }
  }, []);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('dars2_lang', lang);
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
  }, [theme]);

  useEffect(() => {
    if (!IS_FIREBASE_CONFIGURED) {
      setConnectionOk(false);
      return;
    }
    testConnection().then((res) => setConnectionOk(res.ok));
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!IS_FIREBASE_CONFIGURED) {
      setFirebaseUser(null);
      setUserProfile(null);
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (!u) {
        setUserProfile(null);
        setSystemMetadata(null);
        setDataLoadError(null);
        setZones([]);
        setAgents([]);
        setDailyReports([]);
        setBitSubscriptions([]);
        setBitPayments([]);
        setBitChanges([]);
        setAuditLogs([]);
      }
    });
    return () => unsub();
  }, []);

  const refreshQueue = useCallback(async (uid: string) => {
    const q = await offlineStorage.getSyncQueue(uid);
    setQueueItems(q);
    const last = await offlineStorage.getMeta('lastSyncAt');
    if (last) setLastSyncAt(last);
  }, []);

  const refreshAllData = useCallback(async () => {
    if (!firebaseUser || !IS_FIREBASE_CONFIGURED) return;
    setLoadingData(true);
    setDataLoadError(null);
    try {
      await refreshQueue(firebaseUser.uid);

      let metaSnap;
      try {
        metaSnap = await getDoc(doc(db, 'system_metadata', 'bootstrap'));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'system_metadata/bootstrap');
      }
      const metaExists = metaSnap.exists();
      setSystemMetadata(
        metaExists ? (metaSnap.data() as SystemMetadata) : null
      );

      let userSnap;
      try {
        userSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
      }
      const profile = userSnap.exists()
        ? ({ id: userSnap.id, ...(userSnap.data() as Record<string, unknown>) } as UserAccount)
        : null;
      setUserProfile(profile);

      const activeBootstrapAdmin =
        Boolean(firebaseUser.emailVerified) &&
        (firebaseUser.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
        !metaExists;

      // Only query settings and operational collections if initialized and user is verified & active (or bootstrapped admin)
      if (!metaExists) {
        setLoadingData(false);
        return;
      }

      if (
        !activeBootstrapAdmin &&
        (!firebaseUser.emailVerified || !profile || !profile.isActive || profile.recordStatus !== 'active')
      ) {
        setLoadingData(false);
        return;
      }

      let settingsSnap;
      try {
        settingsSnap = await getDoc(doc(db, 'settings', 'system'));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'settings/system');
      }
      if (settingsSnap.exists()) {
        const s = settingsSnap.data() as SystemSettings;
        setSettings(s);
      }

      const scoped = await fetchScopedCollectionsForUser(profile, activeBootstrapAdmin);
      const [
        zList,
        aList,
        asList,
        rList,
        uList,
        drList,
        bsList,
        bpList,
        bcList,
        auList,
        ntList,
        bkList,
        slList,
        scList,
        delList,
      ] = await Promise.all([
        scoped.fetchZones().catch(() => []),
        scoped.fetchAgents().catch(() => []),
        scoped.fetchAssignments().catch(() => []),
        scoped.fetchRoles().catch(() => []),
        scoped.fetchUsers().catch(() => []),
        scoped.fetchDailyReports().catch(() => []),
        scoped.fetchBitSubscriptions().catch(() => []),
        scoped.fetchBitPayments().catch(() => []),
        scoped.fetchBitChanges().catch(() => []),
        scoped.fetchAuditLogs().catch(() => []),
        scoped.fetchNotifications().catch(() => []),
        scoped.fetchBackups().catch(() => []),
        scoped.fetchSyncLogs().catch(() => []),
        scoped.fetchSyncConflicts().catch(() => []),
        scoped.fetchDeletedRecords().catch(() => []),
      ]);

      setZones(zList);
      setAgents(aList);
      setAssignments(asList);
      const rMap: Partial<Record<RoleId, RoleDefinition>> = {};
      for (const r of rList) {
        rMap[r.id] = r;
      }
      setRolesMap(rMap);
      setUsers(uList);
      setDailyReports(drList);
      setBitSubscriptions(bsList);
      setBitPayments(bpList);
      setBitChanges(bcList);
      setAuditLogs(auList);
      setNotifications(ntList);
      setBackups(bkList);
      setSyncLogs(slList);
      setSyncConflicts(scList);
      setDeletedRecords(delList);

      // Persist permitted records to offline cache for offline access
      await Promise.all([
        offlineStorage.saveCachedRecords('zones', firebaseUser.uid, zList as unknown as Record<string, unknown>[]),
        offlineStorage.saveCachedRecords('agents', firebaseUser.uid, aList as unknown as Record<string, unknown>[]),
        offlineStorage.saveCachedRecords('daily_reports', firebaseUser.uid, drList as unknown as Record<string, unknown>[]),
        offlineStorage.saveCachedRecords('bit_subscriptions', firebaseUser.uid, bsList as unknown as Record<string, unknown>[]),
      ]);
    } catch (err) {
      // If completely offline, hydrate permitted cached records
      if (!isOnline && firebaseUser) {
        const [cz, ca, cdr, cbs] = await Promise.all([
          offlineStorage.loadCachedRecords('zones', firebaseUser.uid),
          offlineStorage.loadCachedRecords('agents', firebaseUser.uid),
          offlineStorage.loadCachedRecords('daily_reports', firebaseUser.uid),
          offlineStorage.loadCachedRecords('bit_subscriptions', firebaseUser.uid),
        ]);
        if (cz.length) setZones(cz as unknown as Zone[]);
        if (ca.length) setAgents(ca as unknown as Agent[]);
        if (cdr.length) setDailyReports(cdr as unknown as DailyReport[]);
        if (cbs.length) setBitSubscriptions(cbs as unknown as BitSubscription[]);
      } else {
        const rawMsg = err instanceof Error ? err.message : String(err);
        let parsedPath: string | null = null;
        let parsedError = rawMsg;
        let handledByFirestoreHelper = false;
        try {
          const parsed = JSON.parse(rawMsg) as { error?: string; path?: string | null };
          if (parsed && typeof parsed === 'object' && 'error' in parsed) {
            handledByFirestoreHelper = true;
            parsedError = String(parsed.error ?? rawMsg);
            parsedPath = parsed.path ?? null;
          }
        } catch {
          // Non-JSON error
        }
        if (!handledByFirestoreHelper) {
          console.error('Data refresh error:', err);
        }
        const isPermDenied =
          parsedError.includes('Missing or insufficient permissions') ||
          parsedError.includes('permission-denied');
        if (
          isPermDenied &&
          (parsedPath === 'system_metadata/bootstrap' || parsedPath?.startsWith('users/'))
        ) {
          setDataLoadError(
            `Firestore security rules for project "${FIREBASE_PROJECT_ID}" rejected reading ${parsedPath}. Deploy firestore.rules and firestore.indexes.json (firebase deploy --only firestore:rules,firestore:indexes), then click Retry Connection.`
          );
        } else if (isPermDenied) {
          setDataLoadError(
            `Firestore permission denied on ${parsedPath ?? 'requested collection'}. Ensure your email is verified, your account is active, and firestore.rules are deployed to "${FIREBASE_PROJECT_ID}".`
          );
        } else {
          setDataLoadError(`Data refresh failed: ${parsedError}`);
        }
      }
    } finally {
      setLoadingData(false);
    }
  }, [firebaseUser, isOnline, refreshQueue]);

  useEffect(() => {
    if (authReady && firebaseUser) {
      refreshAllData();
    }
  }, [authReady, firebaseUser, refreshAllData]);

  const triggerSyncNow = useCallback(async () => {
    if (!firebaseUser || !isOnline || isSyncing) return;
    setIsSyncing(true);
    try {
      const res = await flushOfflineSyncQueue(firebaseUser.uid);
      await refreshQueue(firebaseUser.uid);
      if (res.attempted > 0) {
        await refreshAllData();
        if (res.conflicts > 0 || res.failed > 0) {
          notify(
            'warning',
            `Sync finished: ${res.succeeded} synced, ${res.conflicts} conflicts, ${res.failed} failed.`
          );
        } else {
          notify('success', `Synchronized ${res.succeeded} offline record(s).`);
        }
      }
    } finally {
      setIsSyncing(false);
    }
  }, [firebaseUser, isOnline, isSyncing, notify, refreshAllData, refreshQueue]);

  useEffect(() => {
    if (isOnline && firebaseUser && queueItems.some((q) => q.status === 'pending')) {
      triggerSyncNow();
    }
  }, [isOnline, firebaseUser, queueItems, triggerSyncNow]);

  const logoutUser = useCallback(async () => {
    if (firebaseUser) {
      await writeAuditLog({
        action: 'LOGOUT',
        recordType: 'auth',
        recordRef: firebaseUser.uid,
        summary: `User ${firebaseUser.email ?? firebaseUser.uid} signed out.`,
        userRole: userProfile?.roleId,
      }).catch(() => {});
    }
    await signOut(auth);
  }, [firebaseUser, userProfile]);

  const can = useCallback(
    (moduleKey: ModuleKey, action: PermissionAction) => {
      return hasPermission(userProfile, rolesMap, moduleKey, action, isBootstrappedAdmin);
    },
    [userProfile, rolesMap, isBootstrappedAdmin]
  );

  const syncStatus: SyncStatusSummary = useMemo(
    () => ({
      isOnline,
      isSyncing,
      lastSyncAt,
      pendingCount: queueItems.filter((q) => q.status === 'pending').length,
      failedCount: queueItems.filter((q) => q.status === 'failed').length,
      conflictCount:
        queueItems.filter((q) => q.status === 'conflict').length +
        syncConflicts.filter((c) => c.status === 'Open').length,
      storageBackend: offlineStorage.backendName(),
    }),
    [isOnline, isSyncing, lastSyncAt, queueItems, syncConflicts]
  );

  const value: DarsContextValue = {
    firebaseUser,
    authReady,
    isBootstrappedAdmin,
    userProfile,
    systemMetadata,
    settings,
    theme,
    setTheme,
    language,
    setLanguage,
    t: TRANSLATIONS[language],
    connectionOk,
    loadingData,
    dataLoadError,
    syncStatus,
    queueItems,
    zones,
    agents,
    assignments,
    users,
    rolesMap: Object.keys(rolesMap).length ? rolesMap : DEFAULT_ROLE_DEFINITIONS,
    dailyReports,
    bitSubscriptions,
    bitPayments,
    bitChanges,
    auditLogs,
    notifications,
    backups,
    syncLogs,
    syncConflicts,
    deletedRecords,
    can,
    refreshAllData,
    triggerSyncNow,
    logoutUser,
    notify,
    toasts,
    dismissToast,
  };

  return <DarsContext.Provider value={value}>{children}</DarsContext.Provider>;
}

export function useDars() {
  const ctx = useContext(DarsContext);
  if (!ctx) throw new Error('useDars must be used inside DarsProvider');
  return ctx;
}
