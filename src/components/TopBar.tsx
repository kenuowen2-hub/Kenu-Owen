import React, { useState } from 'react';
import {
  Bell,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  UserCog,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useDars } from '../context/DarsContext';
import { markNotificationRead } from '../services/darsService';
import type { NavTabId } from './Sidebar';

interface TopBarProps {
  activeTab: NavTabId;
  onOpenMobile: () => void;
  onOpenAccountModal: () => void;
}

const TAB_TITLES: Record<NavTabId, string> = {
  dashboard: 'Financial Operations Dashboard',
  daily_reports: 'Daily Agent Reporting',
  bit_subscriptions: 'Bit Subscriptions & Payments',
  bit_changes: 'Bit Changes & Reversals',
  agents_zones: 'Agents, Zones & Supervisors',
  reporting: 'Reports & Analytics',
  excel_sync: 'Excel Synchronization',
  users_roles: 'Users, Roles & Permissions',
  audit_logs: 'Immutable Audit Logs',
  data_management: 'Data Management, Backups & Settings',
};

export function TopBar({
  activeTab,
  onOpenMobile,
  onOpenAccountModal,
}: TopBarProps) {
  const {
    userProfile,
    firebaseUser,
    isBootstrappedAdmin,
    theme,
    setTheme,
    syncStatus,
    triggerSyncNow,
    refreshAllData,
    notifications,
    logoutUser,
    t,
  } = useDars();

  const [showNotifs, setShowNotifs] = useState(false);
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const displayRole = isBootstrappedAdmin
    ? 'Administrator'
    : userProfile?.roleId
      ? userProfile.roleId.charAt(0).toUpperCase() + userProfile.roleId.slice(1)
      : 'Staff';

  return (
    <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3 flex items-center justify-between gap-4 no-print">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
        >
          <Menu className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
            DARS 2.0 / <span className="text-slate-900 dark:text-slate-100 font-medium">{TAB_TITLES[activeTab]}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={syncStatus.pendingCount > 0 ? triggerSyncNow : refreshAllData}
          title="Synchronize and refresh records"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          {syncStatus.isOnline ? (
            <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          )}
          <span>{syncStatus.isSyncing ? t.syncing : syncStatus.isOnline ? t.online : t.offline}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{syncStatus.pendingCount} pending</span>
          <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowNotifs((v) => !v)}
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="ml-1 text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-3 z-50 space-y-2">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Notifications
                </span>
                <button
                  type="button"
                  onClick={() => setShowNotifs(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  Close
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    No notifications recorded.
                  </p>
                ) : (
                  notifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      className={`p-2.5 rounded-lg border text-xs space-y-1 ${
                        n.isRead
                          ? 'border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{n.title}</span>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => {
                              markNotificationRead(n.id).then(refreshAllData);
                            }}
                            className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                      <p className="leading-snug">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenAccountModal}
          aria-label="Account security and profile settings"
          className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <UserCog className="w-3.5 h-3.5" />
          <span className="font-medium truncate max-w-[130px]">
            {userProfile?.username ?? firebaseUser?.email ?? 'Account'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-500 dark:text-slate-400">{displayRole}</span>
        </button>

        <button
          type="button"
          onClick={onOpenAccountModal}
          aria-label="Account settings"
          className="sm:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
        >
          <KeyRound className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={logoutUser}
          aria-label="Sign out"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t.signOut}</span>
        </button>
      </div>
    </header>
  );
}
