import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ClipboardList,
  Database,
  FileSpreadsheet,
  GitCompare,
  LayoutDashboard,
  MapPin,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { useDars } from '../context/DarsContext';
import type { ModuleKey } from '../types/dars';

export type NavTabId =
  | 'dashboard'
  | 'daily_reports'
  | 'bit_subscriptions'
  | 'bit_changes'
  | 'agents_zones'
  | 'reporting'
  | 'excel_sync'
  | 'users_roles'
  | 'audit_logs'
  | 'data_management';

interface SidebarProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { settings, t, can, syncStatus } = useDars();

  const items: {
    id: NavTabId;
    label: string;
    moduleKey: ModuleKey;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: t.dashboard, moduleKey: 'dashboard', icon: LayoutDashboard },
    { id: 'daily_reports', label: t.dailyReports, moduleKey: 'daily_reports', icon: ClipboardList },
    { id: 'bit_subscriptions', label: t.bitSubscriptions, moduleKey: 'bit_subscriptions', icon: BookOpen },
    { id: 'bit_changes', label: t.bitChanges, moduleKey: 'bit_changes', icon: GitCompare },
    { id: 'agents_zones', label: t.agentsZones, moduleKey: 'agents', icon: MapPin },
    { id: 'reporting', label: t.reporting, moduleKey: 'reporting', icon: BarChart3 },
    { id: 'excel_sync', label: t.excelSync, moduleKey: 'excel_sync', icon: FileSpreadsheet },
    { id: 'users_roles', label: t.usersRoles, moduleKey: 'users', icon: Users },
    { id: 'audit_logs', label: t.auditLogs, moduleKey: 'audit_logs', icon: Activity },
    { id: 'data_management', label: t.dataManagement, moduleKey: 'settings', icon: Database },
  ];

  const visibleItems = items.filter((item) => {
    if (item.id === 'users_roles') return can('users', 'view') || can('roles', 'view');
    if (item.id === 'data_management') return can('data_management', 'view') || can('settings', 'view');
    return can(item.moduleKey, 'view');
  });

  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 w-64">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {settings.organizationLogoUrl ? (
            <img
              src={settings.organizationLogoUrl}
              alt={settings.organizationName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              DARS 2.0
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {settings.organizationName}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white dark:bg-emerald-600 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
        <div className="flex items-center justify-between">
          <span>Storage</span>
          <span className="font-mono text-slate-700 dark:text-slate-300">
            {syncStatus.storageBackend === 'electron-sqlite' ? 'SQLite' : 'IndexedDB'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Pending Queue</span>
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {syncStatus.pendingCount}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 no-print">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50">{navContent}</aside>
        </div>
      )}
    </>
  );
}
