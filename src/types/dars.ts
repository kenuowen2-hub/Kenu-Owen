export type RoleId = 'administrator' | 'supervisor' | 'agent' | 'accountant';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export'
  | 'restore'
  | 'manageSettings';

export type ModuleKey =
  | 'dashboard'
  | 'daily_reports'
  | 'bit_subscriptions'
  | 'bit_changes'
  | 'agents'
  | 'zones'
  | 'supervisors'
  | 'users'
  | 'roles'
  | 'reporting'
  | 'audit_logs'
  | 'data_management'
  | 'excel_sync'
  | 'settings';

export type RecordStatus = 'active' | 'deleted';

export type ReportStatus =
  | 'Draft'
  | 'Submitted'
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected'
  | 'Archived';

export type SubscriptionStatus =
  | 'Active'
  | 'Completed'
  | 'Defaulted'
  | 'Suspended'
  | 'Cancelled';

export type PaymentFrequency = 'Daily' | 'Weekly' | 'Monthly' | 'Custom';
export type PaymentMethod = 'Cash' | 'Mobile Money' | 'Bank Transfer' | 'Other';
export type BitChangeType =
  | 'PlanAdjustment'
  | 'AgentReassignment'
  | 'ZoneTransfer'
  | 'SubscriberCorrection'
  | 'StatusUpdate';
export type ChangeApprovalStatus = 'Pending' | 'Approved' | 'Rejected' | 'Reversed';
export type EmploymentStatus = 'Active' | 'Suspended' | 'Inactive';
export type LanguageCode = 'en' | 'fr' | 'tw';
export type ThemeMode = 'light' | 'dark';

export interface BaseAuditFields {
  recordStatus: RecordStatus;
  version: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  updatedBy: string;
  deletedAt?: string;
}

export interface UserAccount extends BaseAuditFields {
  id: string;
  uid: string;
  username: string;
  usernameLower: string;
  email: string;
  fullName: string;
  roleId: RoleId;
  zoneIds?: string[];
  agentId?: string;
  supervisorId?: string;
  isActive: boolean;
}

export type RolePermissionMatrix = Record<ModuleKey, Record<PermissionAction, boolean>>;

export interface RoleDefinition extends BaseAuditFields {
  id: RoleId;
  name: string;
  description?: string;
  permissions: Partial<Record<ModuleKey, Partial<Record<PermissionAction, boolean>>>>;
}

export interface PermissionPolicy extends BaseAuditFields {
  id: string;
  moduleKey: ModuleKey;
  label: string;
  actions: Record<PermissionAction, boolean>;
}

export interface Zone extends BaseAuditFields {
  id: string;
  code: string;
  name: string;
  region?: string;
  description?: string;
  supervisorIds?: string[];
  isActive: boolean;
}

export interface Agent extends BaseAuditFields {
  id: string;
  agentCode: string;
  fullName: string;
  username?: string;
  userId?: string;
  phone?: string;
  zoneId: string;
  supervisorId?: string;
  employmentStatus: EmploymentStatus;
}

export interface SupervisorAssignment extends BaseAuditFields {
  id: string;
  supervisorId: string;
  agentId: string;
  zoneId: string;
  effectiveFrom: string;
  effectiveTo?: string;
  status: 'Active' | 'Ended';
  notes?: string;
}

export interface DailyReport extends BaseAuditFields {
  id: string;
  reportCode: string;
  reportingDate: string;
  agentId: string;
  agentName: string;
  agentUserId?: string;
  zoneId: string;
  zoneName: string;
  supervisorId?: string;
  amountCollectedMinor: number;
  newCustomersCount: number;
  subscribersCount: number;
  loanApplicantsCount: number;
  loanApplicantsAmountMinor: number;
  savingsAccountsCount: number;
  fixedDepositsCount: number;
  totalWithdrawalsMinor: number;
  notes?: string;
  submittedAt?: string;
  status: ReportStatus;
  rejectionReason?: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  idempotencyKey: string;
}

export interface BitSubscription extends BaseAuditFields {
  id: string;
  subscriptionRef: string;
  subscriberName: string;
  subscriberPhone?: string;
  subscriberAddress?: string;
  agentId: string;
  agentUserId?: string;
  zoneId: string;
  supervisorId?: string;
  subscriptionDate: string;
  planName: string;
  expectedAmountMinor: number;
  paidAmountMinor: number;
  outstandingBalanceMinor: number;
  paymentFrequency: PaymentFrequency;
  status: SubscriptionStatus;
  notes?: string;
  idempotencyKey: string;
}

export interface BitPayment extends BaseAuditFields {
  id: string;
  subscriptionId: string;
  subscriptionRef: string;
  agentId: string;
  agentUserId?: string;
  zoneId: string;
  supervisorId?: string;
  amountMinor: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  receiptRef?: string;
  notes?: string;
  idempotencyKey: string;
}

export interface BitPage extends BaseAuditFields {
  id: string;
  subscriptionId: string;
  pageNumber: number;
  agentId: string;
  agentUserId?: string;
  zoneId: string;
  supervisorId?: string;
  status: 'Open' | 'Completed' | 'Voided';
}

export interface BitChange extends BaseAuditFields {
  id: string;
  changeRef: string;
  subscriptionId: string;
  subscriptionRef: string;
  changeType: BitChangeType;
  previousDetails: Record<string, unknown>;
  newDetails: Record<string, unknown>;
  reason: string;
  agentId: string;
  agentUserId?: string;
  zoneId: string;
  supervisorId?: string;
  requestDate: string;
  approvalStatus: ChangeApprovalStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  reversalReason?: string;
  reversedBy?: string;
  reversedAt?: string;
  idempotencyKey: string;
}

export interface BitPreviousHistory {
  id: string;
  subscriptionId: string;
  changeId: string;
  zoneId: string;
  snapshot: Record<string, unknown>;
  recordedBy: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userEmail?: string;
  userRole?: string;
  action: string;
  recordType: string;
  recordRef: string;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
  deviceMeta?: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface NotificationItem {
  id: string;
  recipientUid?: string;
  targetRole?: string;
  zoneId?: string;
  title: string;
  message: string;
  category: 'approval' | 'sync' | 'system' | 'security';
  isRead: boolean;
  createdAt?: unknown;
  createdBy: string;
}

export interface SystemSettings {
  organizationName: string;
  organizationLogoUrl?: string;
  currencyCode: 'GHS';
  defaultTheme: ThemeMode;
  language: LanguageCode;
  allowDuplicateDailyReports: boolean;
  requireLoanApplicantsAmount: boolean;
  bitMinPaymentMinor: number;
  bitDefaultCycleDays: number;
  backupSchedule: 'Manual' | 'Daily' | 'Weekly';
  updatedAt?: unknown;
  updatedBy: string;
}

export interface SystemMetadata {
  initialized: boolean;
  schemaVersion: string;
  firstAdminUid: string;
  firstAdminEmail?: string;
  appVersion: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BackupRecord {
  id: string;
  backupRef: string;
  backupType: 'Manual' | 'Scheduled' | 'Pre-Destructive';
  checksum: string;
  totalRecords: number;
  recordCounts: Record<string, number>;
  payload?: Record<string, unknown[]>;
  status: 'Verified' | 'Restored' | 'Failed';
  createdAt?: unknown;
  createdBy: string;
}

export interface SyncLog {
  id: string;
  deviceId: string;
  platform: 'web' | 'desktop';
  userId: string;
  attemptedCount: number;
  succeededCount: number;
  failedCount: number;
  conflictCount: number;
  status: 'Success' | 'Partial' | 'Failed';
  errorSummary?: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface SyncConflict extends BaseAuditFields {
  id: string;
  entityType: string;
  entityId: string;
  idempotencyKey: string;
  localVersion: number;
  serverVersion: number;
  localPayload?: Record<string, unknown>;
  serverPayload?: Record<string, unknown>;
  status: 'Open' | 'ResolvedKeepServer' | 'ResolvedUseLocal' | 'ResolvedMerged';
  zoneId?: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

export interface DeletedRecord {
  id: string;
  entityType: string;
  originalCollection: string;
  originalId: string;
  recordRef: string;
  zoneId?: string;
  snapshot: Record<string, unknown>;
  status: 'InRecycleBin' | 'Restored' | 'Purged';
  reason?: string;
  deletedBy: string;
  deletedAt: string;
  restoredBy?: string;
  restoredAt?: string;
  createdAt?: unknown;
  createdBy: string;
}

export interface OfflineQueueItem {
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

export interface SyncStatusSummary {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  storageBackend: 'electron-sqlite' | 'indexeddb';
}
