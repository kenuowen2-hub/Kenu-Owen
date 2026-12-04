import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useDars } from './context/DarsContext';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar, type NavTabId } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AccountModal } from './components/AccountModal';
import { DashboardView } from './components/DashboardView';
import { DailyReportsView } from './components/DailyReportsView';
import { BitSubscriptionsView } from './components/BitSubscriptionsView';
import { BitChangesView } from './components/BitChangesView';
import { AgentsZonesView } from './components/AgentsZonesView';
import { ReportsAnalyticsView } from './components/ReportsAnalyticsView';
import { ExcelSyncView } from './components/ExcelSyncView';
import { UsersRolesView } from './components/UsersRolesView';
import { AuditLogsView } from './components/AuditLogsView';
import { DataManagementView } from './components/DataManagementView';

export default function App() {
  const {
    firebaseUser,
    authReady,
    isBootstrappedAdmin,
    userProfile,
    systemMetadata,
    loadingData,
    can,
    toasts,
    dismissToast,
  } = useDars();

  const [activeTab, setActiveTab] = useState<NavTabId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const isAuthorizedSession = useMemo(() => {
    if (!firebaseUser || !systemMetadata?.initialized) return false;
    if (isBootstrappedAdmin) return true;
    return Boolean(
      firebaseUser.emailVerified &&
        userProfile &&
        userProfile.isActive &&
        userProfile.recordStatus === 'active'
    );
  }, [firebaseUser, systemMetadata, isBootstrappedAdmin, userProfile]);

  useEffect(() => {
    const allowed: Record<NavTabId, boolean> = {
      dashboard: can('dashboard', 'view'),
      daily_reports: can('daily_reports', 'view'),
      bit_subscriptions: can('bit_subscriptions', 'view'),
      bit_changes: can('bit_changes', 'view'),
      agents_zones: can('agents', 'view'),
      reporting: can('reporting', 'view'),
      excel_sync: can('excel_sync', 'view'),
      users_roles: can('users', 'view') || can('roles', 'view'),
      audit_logs: can('audit_logs', 'view'),
      data_management: can('data_management', 'view') || can('settings', 'view'),
    };
    if (!allowed[activeTab]) {
      const firstAllowed = (Object.keys(allowed) as NavTabId[]).find((k) => allowed[k]);
      if (firstAllowed) setActiveTab(firstAllowed);
    }
  }, [activeTab, can]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Initializing DARS 2.0 session...
      </div>
    );
  }

  if (!isAuthorizedSession) {
    return (
      <>
        <AuthScreen />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          onOpenMobile={() => setMobileOpen(true)}
          onOpenAccountModal={() => setAccountModalOpen(true)}
        />

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">
          {loadingData && (
            <div className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              Refreshing synchronized records...
            </div>
          )}

          {activeTab === 'dashboard' && <DashboardView onNavigate={setActiveTab} />}
          {activeTab === 'daily_reports' && <DailyReportsView />}
          {activeTab === 'bit_subscriptions' && <BitSubscriptionsView />}
          {activeTab === 'bit_changes' && <BitChangesView />}
          {activeTab === 'agents_zones' && <AgentsZonesView />}
          {activeTab === 'reporting' && <ReportsAnalyticsView />}
          {activeTab === 'excel_sync' && <ExcelSyncView />}
          {activeTab === 'users_roles' && <UsersRolesView />}
          {activeTab === 'audit_logs' && <AuditLogsView />}
          {activeTab === 'data_management' && <DataManagementView />}
        </main>
      </div>

      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: { id: string; type: 'success' | 'error' | 'info' | 'warning'; text: string }[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0 no-print">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs font-medium shadow-md flex items-start justify-between gap-3 ${
            t.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950 dark:border-rose-900 dark:text-rose-200'
              : t.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950 dark:border-amber-900 dark:text-amber-200'
                : t.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950 dark:border-emerald-900 dark:text-emerald-200'
                  : 'bg-white border-slate-200 text-slate-800 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200'
          }`}
        >
          <span className="leading-snug">{t.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss message"
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
