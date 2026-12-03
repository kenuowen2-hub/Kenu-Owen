import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMinor,
  computeOutstandingBalance,
  formatGHS,
  fromMinorUnits,
  subtractMinor,
  toMinorUnits,
} from './money';
import {
  canUserAccessScopedRecord,
  DEFAULT_ROLE_DEFINITIONS,
  hasPermission,
} from './permissions';
import { normalizeFunctionsBaseUrl } from '../services/functionsClient';
import {
  aggregateEntityPerformance,
  aggregatePerformanceSeries,
  buildDailyReportIdempotencyKey,
  computeDashboardSummary,
  hasDuplicateDailyReport,
} from './calculations';
import { validateDailyReportInput } from './validation';
import {
  createQueueItem,
  detectVersionConflict,
  enqueueIdempotent,
  mergeConflictPayloads,
} from './offlineSync';
import { computeSnapshotChecksum, verifyBackupSnapshot } from './backup';
import type { Agent, DailyReport, UserAccount, Zone } from '../types/dars';

test('precision-safe GHS minor-unit math avoids floating-point drift', () => {
  assert.equal(toMinorUnits('125.45'), 12545);
  assert.equal(toMinorUnits('GHS 1,000.10'), 100010);
  assert.equal(addMinor(toMinorUnits(0.1), toMinorUnits(0.2)), 30);
  assert.equal(fromMinorUnits(30), 0.3);
  assert.equal(subtractMinor(500, 125), 375);
  assert.equal(computeOutstandingBalance(10000, 4250), 5750);
  assert.equal(formatGHS(125450), 'GHS 1,254.50');
});

test('RBAC permissions and record scoping enforce role boundaries', () => {
  const admin: UserAccount = {
    id: 'u1',
    uid: 'u1',
    username: 'admin1',
    usernameLower: 'admin1',
    email: 'admin@dars.local',
    fullName: 'Admin One',
    roleId: 'administrator',
    isActive: true,
    recordStatus: 'active',
    version: 1,
    createdBy: 'u1',
    updatedBy: 'u1',
  };
  const supervisor: UserAccount = {
    ...admin,
    id: 'sup1',
    uid: 'sup1',
    username: 'sup1',
    usernameLower: 'sup1',
    roleId: 'supervisor',
    zoneIds: ['zone-a'],
  };
  const agent: UserAccount = {
    ...admin,
    id: 'ag1',
    uid: 'ag1',
    username: 'ag1',
    usernameLower: 'ag1',
    roleId: 'agent',
    zoneIds: ['zone-a'],
  };
  const accountant: UserAccount = {
    ...admin,
    id: 'acc1',
    uid: 'acc1',
    username: 'acc1',
    usernameLower: 'acc1',
    roleId: 'accountant',
  };

  assert.equal(hasPermission(admin, DEFAULT_ROLE_DEFINITIONS, 'data_management', 'delete'), true);
  assert.equal(hasPermission(supervisor, DEFAULT_ROLE_DEFINITIONS, 'daily_reports', 'approve'), true);
  assert.equal(hasPermission(supervisor, DEFAULT_ROLE_DEFINITIONS, 'users', 'create'), false);
  assert.equal(hasPermission(agent, DEFAULT_ROLE_DEFINITIONS, 'daily_reports', 'approve'), false);
  assert.equal(hasPermission(accountant, DEFAULT_ROLE_DEFINITIONS, 'reporting', 'export'), true);
  assert.equal(hasPermission(accountant, DEFAULT_ROLE_DEFINITIONS, 'daily_reports', 'create'), false);

  assert.equal(
    canUserAccessScopedRecord(supervisor, { supervisorId: 'sup1', zoneId: 'zone-b' }),
    false
  );
  assert.equal(
    canUserAccessScopedRecord(supervisor, { supervisorId: 'sup1', zoneId: 'zone-a' }),
    true
  );
  assert.equal(
    canUserAccessScopedRecord(supervisor, {
      supervisorId: 'sup2',
      zoneId: 'zone-a',
      createdBy: 'sup1',
    } as Record<string, string>),
    false
  );
  assert.equal(
    canUserAccessScopedRecord(agent, {
      createdBy: 'ag1',
      agentUserId: 'ag2',
    } as Record<string, string>),
    false
  );

  // Accountant remains strictly read-only even if a mutated role matrix tries granting write flags
  const tamperedRoles = {
    ...DEFAULT_ROLE_DEFINITIONS,
    accountant: {
      ...DEFAULT_ROLE_DEFINITIONS.accountant,
      permissions: {
        ...DEFAULT_ROLE_DEFINITIONS.accountant.permissions,
        daily_reports: { view: true, create: true, edit: true, approve: true, export: true },
      },
    },
    supervisor: {
      ...DEFAULT_ROLE_DEFINITIONS.supervisor,
      recordStatus: 'deleted' as const,
    },
  };
  assert.equal(hasPermission(accountant, tamperedRoles, 'daily_reports', 'create'), false);
  assert.equal(hasPermission(accountant, tamperedRoles, 'daily_reports', 'approve'), false);
  assert.equal(hasPermission(accountant, tamperedRoles, 'daily_reports', 'view'), true);
  assert.equal(hasPermission(supervisor, tamperedRoles, 'daily_reports', 'approve'), false);

  assert.equal(normalizeFunctionsBaseUrl('C:\\DARS2\\ExcelSync'), '');
  assert.equal(normalizeFunctionsBaseUrl('http://example.com/fn'), '');
  assert.equal(normalizeFunctionsBaseUrl('https://us-central1-dars-2-db.cloudfunctions.net'), 'https://us-central1-dars-2-db.cloudfunctions.net');
});

test('dashboard calculations exclude deleted, draft, and rejected reports', () => {
  const zones: Zone[] = [
    {
      id: 'z1',
      code: 'ACC-N',
      name: 'Accra North',
      isActive: true,
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
  ];
  const agents: Agent[] = [
    {
      id: 'a1',
      agentCode: 'AG-001',
      fullName: 'Kwame Mensah',
      zoneId: 'z1',
      employmentStatus: 'Active',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
    {
      id: 'a2',
      agentCode: 'AG-002',
      fullName: 'Ama Boateng',
      zoneId: 'z1',
      employmentStatus: 'Active',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
  ];
  const reports: DailyReport[] = [
    {
      id: 'r1',
      reportCode: 'DR-001',
      reportingDate: '2026-12-02',
      agentId: 'a1',
      agentName: 'Kwame Mensah',
      zoneId: 'z1',
      zoneName: 'Accra North',
      amountCollectedMinor: 50000,
      newCustomersCount: 3,
      subscribersCount: 5,
      loanApplicantsCount: 2,
      loanApplicantsAmountMinor: 120000,
      savingsAccountsCount: 4,
      fixedDepositsCount: 1,
      totalWithdrawalsMinor: 10000,
      status: 'Approved',
      idempotencyKey: 'DR_a1_2026-12-02',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
    {
      id: 'r2',
      reportCode: 'DR-002',
      reportingDate: '2026-12-02',
      agentId: 'a2',
      agentName: 'Ama Boateng',
      zoneId: 'z1',
      zoneName: 'Accra North',
      amountCollectedMinor: 99999,
      newCustomersCount: 10,
      subscribersCount: 10,
      loanApplicantsCount: 1,
      loanApplicantsAmountMinor: 10000,
      savingsAccountsCount: 1,
      fixedDepositsCount: 0,
      totalWithdrawalsMinor: 0,
      status: 'Rejected',
      idempotencyKey: 'DR_a2_2026-12-02',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
    {
      id: 'r3',
      reportCode: 'DR-003',
      reportingDate: '2026-12-01',
      agentId: 'a1',
      agentName: 'Kwame Mensah',
      zoneId: 'z1',
      zoneName: 'Accra North',
      amountCollectedMinor: 25000,
      newCustomersCount: 1,
      subscribersCount: 2,
      loanApplicantsCount: 0,
      loanApplicantsAmountMinor: 0,
      savingsAccountsCount: 2,
      fixedDepositsCount: 0,
      totalWithdrawalsMinor: 5000,
      status: 'Submitted',
      idempotencyKey: 'DR_a1_2026-12-01',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
  ];

  const summary = computeDashboardSummary(reports, agents, { referenceDate: '2026-12-02' });
  assert.equal(summary.totalAmountCollectedTodayMinor, 50000);
  assert.equal(summary.totalAmountCollectedFilteredMinor, 75000);
  assert.equal(summary.totalNewCustomersAndSubscribers, 11);
  assert.equal(summary.totalLoanApplicants, 2);
  assert.equal(summary.totalSavingsAccounts, 6);
  assert.equal(summary.totalFixedDeposits, 1);
  assert.equal(summary.totalWithdrawalsMinor, 15000);
  assert.equal(summary.agentsSubmittedCount, 1);
  assert.equal(summary.agentsNotSubmittedCount, 1);
  assert.equal(summary.pendingApprovalsCount, 1);

  assert.equal(hasDuplicateDailyReport(reports, 'a1', '2026-12-02'), true);
  assert.equal(hasDuplicateDailyReport(reports, 'a2', '2026-12-02'), false); // Rejected allows resubmission
  assert.equal(aggregatePerformanceSeries(reports, 'daily').length, 2);
  assert.equal(aggregateEntityPerformance(reports, agents, zones, 'zone')[0].collectedMinor, 75000);
});

test('daily report validation and offline sync idempotency/conflict logic work correctly', () => {
  const valid = validateDailyReportInput({
    reportingDate: '2026-12-02',
    agentId: 'a1',
    zoneId: 'z1',
    amountCollectedMajor: '450.75',
    newCustomersCount: 2,
    subscribersCount: 3,
    loanApplicantsCount: 1,
    loanApplicantsAmountMajor: '1000',
    savingsAccountsCount: 2,
    fixedDepositsCount: 0,
    totalWithdrawalsMajor: '50',
    requireLoanApplicantsAmount: true,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized?.amountCollectedMinor, 45075);

  const invalid = validateDailyReportInput({
    reportingDate: '2026-02-30',
    agentId: '',
    zoneId: 'z1',
    amountCollectedMajor: -10,
    newCustomersCount: 1,
    subscribersCount: 0,
    loanApplicantsCount: 1,
    loanApplicantsAmountMajor: 0,
    savingsAccountsCount: 0,
    fixedDepositsCount: 0,
    totalWithdrawalsMajor: 0,
    requireLoanApplicantsAmount: true,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 3);

  const key = buildDailyReportIdempotencyKey('a1', '2026-12-02', false);
  const item1 = createQueueItem({
    collectionName: 'daily_reports',
    documentId: 'rep-1',
    operation: 'create',
    baseVersion: 1,
    idempotencyKey: key,
    payload: { amountCollectedMinor: 1000 },
    userId: 'u1',
  });
  const item2 = createQueueItem({
    collectionName: 'daily_reports',
    documentId: 'rep-1',
    operation: 'create',
    baseVersion: 1,
    idempotencyKey: key,
    payload: { amountCollectedMinor: 2000 },
    userId: 'u1',
  });
  const queued = enqueueIdempotent(enqueueIdempotent([], item1), item2);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].payload.amountCollectedMinor, 2000);

  assert.equal(detectVersionConflict(1, 2).hasConflict, true);
  assert.equal(detectVersionConflict(2, 2).hasConflict, false);

  const merged = mergeConflictPayloads(
    { version: 2, amountCollectedMinor: 5000, notes: 'Server note' },
    { version: 1, amountCollectedMinor: 7500, notes: 'Offline note' },
    { amountCollectedMinor: 'local', notes: 'server' }
  );
  assert.equal(merged.amountCollectedMinor, 7500);
  assert.equal(merged.notes, 'Server note');
  assert.equal(merged.version, 3);
});

test('backup snapshot checksum detects tampering and verifies intact backups', () => {
  const payload = {
    zones: [{ id: 'z1', code: 'ACC', name: 'Accra' }],
    daily_reports: [{ id: 'r1', amountCollectedMinor: 5000 }],
  };
  const checksum = computeSnapshotChecksum(payload);
  assert.equal(verifyBackupSnapshot(payload, checksum, 2).valid, true);
  assert.equal(
    verifyBackupSnapshot(
      { ...payload, daily_reports: [{ id: 'r1', amountCollectedMinor: 9999 }] },
      checksum,
      2
    ).valid,
    false
  );
});
