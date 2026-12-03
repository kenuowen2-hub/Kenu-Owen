import type {
  ModuleKey,
  PermissionAction,
  RoleDefinition,
  RoleId,
  UserAccount,
} from '../types/dars';

export const ALL_MODULES: { key: ModuleKey; label: string }[] = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'daily_reports', label: 'Daily Reports' },
  { key: 'bit_subscriptions', label: 'Bit Subscriptions' },
  { key: 'bit_changes', label: 'Bit Changes' },
  { key: 'agents', label: 'Agents' },
  { key: 'zones', label: 'Zones' },
  { key: 'supervisors', label: 'Supervisors' },
  { key: 'users', label: 'User Management' },
  { key: 'roles', label: 'Roles & Permissions' },
  { key: 'reporting', label: 'Reports & Analytics' },
  { key: 'audit_logs', label: 'Audit Logs' },
  { key: 'data_management', label: 'Data Management & Backups' },
  { key: 'excel_sync', label: 'Excel Integration' },
  { key: 'settings', label: 'Settings' },
];

export const ALL_ACTIONS: { key: PermissionAction; label: string }[] = [
  { key: 'view', label: 'View' },
  { key: 'create', label: 'Create' },
  { key: 'edit', label: 'Edit' },
  { key: 'delete', label: 'Delete' },
  { key: 'approve', label: 'Approve' },
  { key: 'reject', label: 'Reject' },
  { key: 'export', label: 'Export' },
  { key: 'restore', label: 'Restore' },
  { key: 'manageSettings', label: 'Manage Settings' },
];

function fullAccess(): Record<PermissionAction, boolean> {
  return {
    view: true,
    create: true,
    edit: true,
    delete: true,
    approve: true,
    reject: true,
    export: true,
    restore: true,
    manageSettings: true,
  };
}

function emptyAccess(): Record<PermissionAction, boolean> {
  return {
    view: false,
    create: false,
    edit: false,
    delete: false,
    approve: false,
    reject: false,
    export: false,
    restore: false,
    manageSettings: false,
  };
}

export const DEFAULT_ROLE_DEFINITIONS: Record<
  RoleId,
  Omit<RoleDefinition, 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>
> = {
  administrator: {
    id: 'administrator',
    name: 'Administrator',
    description: 'Full operational, security, user, role, backup, and system configuration access.',
    recordStatus: 'active',
    version: 1,
    permissions: Object.fromEntries(ALL_MODULES.map((m) => [m.key, fullAccess()])),
  },
  supervisor: {
    id: 'supervisor',
    name: 'Supervisor',
    description: 'Manages assigned agents and zones, reviews daily reports and bit change requests.',
    recordStatus: 'active',
    version: 1,
    permissions: {
      dashboard: { ...emptyAccess(), view: true },
      daily_reports: { ...emptyAccess(), view: true, create: true, edit: true, approve: true, reject: true, export: true },
      bit_subscriptions: { ...emptyAccess(), view: true, create: true, edit: true, export: true },
      bit_changes: { ...emptyAccess(), view: true, create: true, approve: true, reject: true, export: true },
      agents: { ...emptyAccess(), view: true, create: true, edit: true },
      zones: { ...emptyAccess(), view: true },
      supervisors: { ...emptyAccess(), view: true },
      reporting: { ...emptyAccess(), view: true, export: true },
      excel_sync: { ...emptyAccess(), view: true, export: true },
      audit_logs: { ...emptyAccess(), view: true },
      settings: { ...emptyAccess(), view: true },
    },
  },
  agent: {
    id: 'agent',
    name: 'Agent',
    description: 'Submits daily field reports, registers bit subscriptions, records payments, and requests bit changes.',
    recordStatus: 'active',
    version: 1,
    permissions: {
      dashboard: { ...emptyAccess(), view: true },
      daily_reports: { ...emptyAccess(), view: true, create: true, edit: true },
      bit_subscriptions: { ...emptyAccess(), view: true, create: true, edit: true },
      bit_changes: { ...emptyAccess(), view: true, create: true },
      agents: { ...emptyAccess(), view: true },
      zones: { ...emptyAccess(), view: true },
      settings: { ...emptyAccess(), view: true },
    },
  },
  accountant: {
    id: 'accountant',
    name: 'Accountant',
    description: 'Read-only financial reporting, collection reconciliation, and authorized export access.',
    recordStatus: 'active',
    version: 1,
    permissions: {
      dashboard: { ...emptyAccess(), view: true },
      daily_reports: { ...emptyAccess(), view: true, export: true },
      bit_subscriptions: { ...emptyAccess(), view: true, export: true },
      bit_changes: { ...emptyAccess(), view: true, export: true },
      agents: { ...emptyAccess(), view: true },
      zones: { ...emptyAccess(), view: true },
      reporting: { ...emptyAccess(), view: true, export: true },
      excel_sync: { ...emptyAccess(), view: true, export: true },
      audit_logs: { ...emptyAccess(), view: true },
      settings: { ...emptyAccess(), view: true },
    },
  },
};

export type RolePermissionSource = Pick<
  RoleDefinition,
  'id' | 'name' | 'description' | 'permissions' | 'recordStatus' | 'version'
>;

export function hasPermission(
  user: UserAccount | null,
  rolesMap: Partial<Record<RoleId, RolePermissionSource>>,
  moduleKey: ModuleKey,
  action: PermissionAction,
  isBootstrappedAdmin = false
): boolean {
  if (isBootstrappedAdmin) return true;
  if (!user || !user.isActive || user.recordStatus !== 'active') return false;
  if (user.roleId === 'administrator') return true;
  if (user.roleId === 'accountant' && action !== 'view' && action !== 'export') {
    return false;
  }

  const roleDef = rolesMap[user.roleId] ?? DEFAULT_ROLE_DEFINITIONS[user.roleId];
  if (!roleDef || roleDef.recordStatus !== 'active') return false;
  const modulePerms = roleDef.permissions?.[moduleKey];
  if (!modulePerms) return false;
  return modulePerms[action] === true;
}

export function canUserAccessScopedRecord(
  user: UserAccount | null,
  record: {
    agentUserId?: string;
    supervisorId?: string;
    zoneId?: string;
  },
  isBootstrappedAdmin = false
): boolean {
  if (isBootstrappedAdmin) return true;
  if (!user || !user.isActive || user.recordStatus !== 'active') return false;
  if (user.roleId === 'administrator' || user.roleId === 'accountant') return true;
  if (user.roleId === 'supervisor') {
    const inZone = Boolean(record.zoneId && user.zoneIds?.includes(record.zoneId));
    return Boolean(inZone && record.supervisorId && record.supervisorId === user.uid);
  }
  return Boolean(record.agentUserId && record.agentUserId === user.uid);
}
