import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { ALL_MODULES, DEFAULT_ROLE_DEFINITIONS } from './src/utils/permissions.ts';

const EMULATOR_PROJECT_ID = 'demo-dars-2-db';
const BOOTSTRAP_EMAIL = 'kenuowen2@gmail.com';

const ADMIN_UID = 'uid_admin_01';
const SUP_A_UID = 'uid_sup_a';
const SUP_B_UID = 'uid_sup_b';
const AGENT_A1_UID = 'uid_agent_a1';
const AGENT_A2_UID = 'uid_agent_a2';
const AGENT_B1_UID = 'uid_agent_b1';
const ACCOUNTANT_UID = 'uid_acct_01';
const INACTIVE_UID = 'uid_inactive_01';
const UNVERIFIED_UID = 'uid_unverified_01';

const ZONE_A_ID = 'ZONE_A';
const ZONE_B_ID = 'ZONE_B';
const AGENT_A1_DOC_ID = 'AGT_A1';
const AGENT_A2_DOC_ID = 'AGT_A2';
const AGENT_B1_DOC_ID = 'AGT_B1';

function parseEmulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST?.trim();
  if (!raw) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST is not set. Run this suite via `npm run test:security:emulator` (firebase emulators:exec --only firestore --project demo-dars-2-db).'
    );
  }
  const idx = raw.lastIndexOf(':');
  if (idx === -1) {
    return { host: raw, port: 8080 };
  }
  const host = raw.slice(0, idx);
  const port = Number(raw.slice(idx + 1));
  if (!host || !Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid FIRESTORE_EMULATOR_HOST value: ${raw}`);
  }
  return { host, port };
}

let testEnv: RulesTestEnvironment;

function asModularDb(fsInstance: unknown): Firestore {
  return fsInstance as Firestore;
}

function unauthDb(): Firestore {
  return asModularDb(testEnv.unauthenticatedContext().firestore());
}

function userDb(
  uid: string,
  options: { email?: string; email_verified?: boolean } = {}
): Firestore {
  return asModularDb(
    testEnv
      .authenticatedContext(uid, {
        email: options.email ?? `${uid}@dars.local`,
        email_verified: options.email_verified ?? true,
      })
      .firestore()
  );
}

async function seedFixtureData(options: { includeBootstrap?: boolean } = {}): Promise<void> {
  const includeBootstrap = options.includeBootstrap ?? true;
  const now = Timestamp.fromMillis(1_700_000_000_000);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = asModularDb(ctx.firestore());

    if (includeBootstrap) {
      await setDoc(doc(adminDb, 'system_metadata', 'bootstrap'), {
        initialized: true,
        schemaVersion: '2.0.0',
        firstAdminUid: ADMIN_UID,
        firstAdminEmail: BOOTSTRAP_EMAIL,
        appVersion: '2.0.0',
        createdAt: now,
        updatedAt: now,
      });
    }

    await setDoc(doc(adminDb, 'settings', 'system'), {
      organizationName: 'DARS Financial Operations',
      organizationLogoUrl: '',
      currencyCode: 'GHS',
      defaultTheme: 'light',
      language: 'en',
      allowDuplicateDailyReports: false,
      requireLoanApplicantsAmount: false,
      bitMinPaymentMinor: 100,
      bitDefaultCycleDays: 30,
      backupSchedule: 'Manual',
      updatedAt: now,
      updatedBy: ADMIN_UID,
    });

    for (const [roleId, def] of Object.entries(DEFAULT_ROLE_DEFINITIONS)) {
      await setDoc(doc(adminDb, 'roles', roleId), {
        id: def.id,
        name: def.name,
        description: def.description ?? '',
        permissions: def.permissions,
        recordStatus: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: ADMIN_UID,
        updatedBy: ADMIN_UID,
      });
    }

    const users: Array<Record<string, unknown>> = [
      {
        uid: ADMIN_UID,
        username: 'sysadmin',
        usernameLower: 'sysadmin',
        email: BOOTSTRAP_EMAIL,
        fullName: 'System Administrator',
        roleId: 'administrator',
        zoneIds: [],
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: SUP_A_UID,
        username: 'sup_alpha',
        usernameLower: 'sup_alpha',
        email: 'sup_a@dars.local',
        fullName: 'Supervisor Alpha',
        roleId: 'supervisor',
        zoneIds: [ZONE_A_ID],
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: SUP_B_UID,
        username: 'sup_beta',
        usernameLower: 'sup_beta',
        email: 'sup_b@dars.local',
        fullName: 'Supervisor Beta',
        roleId: 'supervisor',
        zoneIds: [ZONE_B_ID],
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: AGENT_A1_UID,
        username: 'agent_a1',
        usernameLower: 'agent_a1',
        email: 'agent_a1@dars.local',
        fullName: 'Agent Alpha One',
        roleId: 'agent',
        zoneIds: [ZONE_A_ID],
        agentId: AGENT_A1_DOC_ID,
        supervisorId: SUP_A_UID,
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: AGENT_A2_UID,
        username: 'agent_a2',
        usernameLower: 'agent_a2',
        email: 'agent_a2@dars.local',
        fullName: 'Agent Alpha Two',
        roleId: 'agent',
        zoneIds: [ZONE_A_ID],
        agentId: AGENT_A2_DOC_ID,
        supervisorId: SUP_A_UID,
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: AGENT_B1_UID,
        username: 'agent_b1',
        usernameLower: 'agent_b1',
        email: 'agent_b1@dars.local',
        fullName: 'Agent Beta One',
        roleId: 'agent',
        zoneIds: [ZONE_B_ID],
        agentId: AGENT_B1_DOC_ID,
        supervisorId: SUP_B_UID,
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: ACCOUNTANT_UID,
        username: 'acct_main',
        usernameLower: 'acct_main',
        email: 'accountant@dars.local',
        fullName: 'Chief Accountant',
        roleId: 'accountant',
        zoneIds: [],
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: INACTIVE_UID,
        username: 'inactive_user',
        usernameLower: 'inactive_user',
        email: 'inactive@dars.local',
        fullName: 'Inactive Staff',
        roleId: 'agent',
        zoneIds: [ZONE_A_ID],
        isActive: false,
        recordStatus: 'active',
        version: 1,
      },
      {
        uid: UNVERIFIED_UID,
        username: 'unverified_user',
        usernameLower: 'unverified_user',
        email: 'unverified@dars.local',
        fullName: 'Unverified Staff',
        roleId: 'agent',
        zoneIds: [ZONE_A_ID],
        isActive: true,
        recordStatus: 'active',
        version: 1,
      },
    ];

    for (const u of users) {
      await setDoc(doc(adminDb, 'users', String(u.uid)), {
        ...u,
        createdAt: now,
        updatedAt: now,
        createdBy: ADMIN_UID,
        updatedBy: ADMIN_UID,
      });
    }

    await setDoc(doc(adminDb, 'zones', ZONE_A_ID), {
      code: 'ZA01',
      name: 'Zone Alpha',
      isActive: true,
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });
    await setDoc(doc(adminDb, 'zones', ZONE_B_ID), {
      code: 'ZB01',
      name: 'Zone Beta',
      isActive: true,
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'agents', AGENT_A1_DOC_ID), {
      agentCode: 'AG-A1',
      fullName: 'Agent Alpha One',
      username: 'agent_a1',
      userId: AGENT_A1_UID,
      zoneId: ZONE_A_ID,
      supervisorId: SUP_A_UID,
      employmentStatus: 'Active',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });
    await setDoc(doc(adminDb, 'agents', AGENT_A2_DOC_ID), {
      agentCode: 'AG-A2',
      fullName: 'Agent Alpha Two',
      username: 'agent_a2',
      userId: AGENT_A2_UID,
      zoneId: ZONE_A_ID,
      supervisorId: SUP_A_UID,
      employmentStatus: 'Active',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });
    await setDoc(doc(adminDb, 'agents', AGENT_B1_DOC_ID), {
      agentCode: 'AG-B1',
      fullName: 'Agent Beta One',
      username: 'agent_b1',
      userId: AGENT_B1_UID,
      zoneId: ZONE_B_ID,
      supervisorId: SUP_B_UID,
      employmentStatus: 'Active',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'daily_reports', 'DR_A1'), {
      reportCode: 'DR-2026-A1',
      reportingDate: '2026-12-03',
      agentId: AGENT_A1_DOC_ID,
      agentName: 'Agent Alpha One',
      agentUserId: AGENT_A1_UID,
      zoneId: ZONE_A_ID,
      zoneName: 'Zone Alpha',
      supervisorId: SUP_A_UID,
      amountCollectedMinor: 25000,
      newCustomersCount: 2,
      subscribersCount: 1,
      loanApplicantsCount: 0,
      loanApplicantsAmountMinor: 0,
      savingsAccountsCount: 1,
      fixedDepositsCount: 0,
      totalWithdrawalsMinor: 0,
      status: 'Submitted',
      idempotencyKey: 'dr_a1_001',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: AGENT_A1_UID,
      updatedBy: AGENT_A1_UID,
    });

    await setDoc(doc(adminDb, 'daily_reports', 'DR_SUP_A_OWN'), {
      reportCode: 'DR-2026-SA',
      reportingDate: '2026-12-03',
      agentId: AGENT_A1_DOC_ID,
      agentName: 'Agent Alpha One',
      agentUserId: AGENT_A1_UID,
      zoneId: ZONE_A_ID,
      zoneName: 'Zone Alpha',
      supervisorId: SUP_A_UID,
      amountCollectedMinor: 15000,
      newCustomersCount: 1,
      subscribersCount: 0,
      loanApplicantsCount: 0,
      loanApplicantsAmountMinor: 0,
      savingsAccountsCount: 0,
      fixedDepositsCount: 0,
      totalWithdrawalsMinor: 0,
      status: 'Submitted',
      idempotencyKey: 'dr_sa_own_001',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: SUP_A_UID,
      updatedBy: SUP_A_UID,
    });

    await setDoc(doc(adminDb, 'daily_reports', 'DR_B1'), {
      reportCode: 'DR-2026-B1',
      reportingDate: '2026-12-03',
      agentId: AGENT_B1_DOC_ID,
      agentName: 'Agent Beta One',
      agentUserId: AGENT_B1_UID,
      zoneId: ZONE_B_ID,
      zoneName: 'Zone Beta',
      supervisorId: SUP_B_UID,
      amountCollectedMinor: 40000,
      newCustomersCount: 3,
      subscribersCount: 2,
      loanApplicantsCount: 1,
      loanApplicantsAmountMinor: 10000,
      savingsAccountsCount: 2,
      fixedDepositsCount: 0,
      totalWithdrawalsMinor: 5000,
      status: 'Approved',
      approvedBy: SUP_B_UID,
      approvedAt: '2026-12-03T08:00:00Z',
      idempotencyKey: 'dr_b1_001',
      recordStatus: 'active',
      version: 2,
      createdAt: now,
      updatedAt: now,
      createdBy: AGENT_B1_UID,
      updatedBy: SUP_B_UID,
    });

    await setDoc(doc(adminDb, 'bit_subscriptions', 'SUB_A1'), {
      subscriptionRef: 'SUB-A1-001',
      subscriberName: 'Kwame Mensah',
      subscriberPhone: '0240000001',
      subscriberAddress: 'Accra Central',
      agentId: AGENT_A1_DOC_ID,
      agentUserId: AGENT_A1_UID,
      zoneId: ZONE_A_ID,
      supervisorId: SUP_A_UID,
      subscriptionDate: '2026-12-01',
      planName: 'Standard 30-Day Bit',
      expectedAmountMinor: 30000,
      paidAmountMinor: 5000,
      outstandingBalanceMinor: 25000,
      paymentFrequency: 'Daily',
      status: 'Active',
      idempotencyKey: 'sub_a1_001',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: AGENT_A1_UID,
      updatedBy: AGENT_A1_UID,
    });

    await setDoc(doc(adminDb, 'bit_payments', 'PAY_A1'), {
      subscriptionId: 'SUB_A1',
      subscriptionRef: 'SUB-A1-001',
      agentId: AGENT_A1_DOC_ID,
      agentUserId: AGENT_A1_UID,
      zoneId: ZONE_A_ID,
      supervisorId: SUP_A_UID,
      amountMinor: 5000,
      paymentDate: '2026-12-02',
      paymentMethod: 'Cash',
      receiptRef: 'RCPT-001',
      idempotencyKey: 'pay_a1_001',
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: ADMIN_UID,
      updatedBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'bit_previous_history', 'BPH_A1'), {
      subscriptionId: 'SUB_A1',
      changeId: 'CHG_A1',
      zoneId: ZONE_A_ID,
      snapshot: { expectedAmountMinor: 30000, planName: 'Standard 30-Day Bit' },
      recordedBy: ADMIN_UID,
      createdAt: now,
      createdBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'audit_logs', 'AUD_A1'), {
      userId: AGENT_A1_UID,
      userEmail: 'agent_a1@dars.local',
      userRole: 'agent',
      action: 'SUBMIT_REPORT',
      recordType: 'daily_reports',
      recordRef: 'DR-2026-A1',
      summary: 'Submitted daily report DR-2026-A1.',
      createdAt: now,
      createdBy: AGENT_A1_UID,
    });

    await setDoc(doc(adminDb, 'deleted_records', 'DEL_BIN_01'), {
      entityType: 'daily_reports',
      originalCollection: 'daily_reports',
      originalId: 'DR_A1',
      recordRef: 'DR-2026-A1',
      zoneId: ZONE_A_ID,
      snapshot: { reportCode: 'DR-2026-A1' },
      status: 'InRecycleBin',
      reason: 'Duplicate test',
      deletedBy: ADMIN_UID,
      deletedAt: '2026-12-03T07:00:00Z',
      createdAt: now,
      createdBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'deleted_records', 'DEL_RESTORED_01'), {
      entityType: 'daily_reports',
      originalCollection: 'daily_reports',
      originalId: 'DR_A1',
      recordRef: 'DR-2026-A1',
      zoneId: ZONE_A_ID,
      snapshot: { reportCode: 'DR-2026-A1' },
      status: 'Restored',
      reason: 'Restored by admin',
      deletedBy: ADMIN_UID,
      deletedAt: '2026-12-03T06:00:00Z',
      restoredBy: ADMIN_UID,
      restoredAt: '2026-12-03T06:30:00Z',
      createdAt: now,
      createdBy: ADMIN_UID,
    });

    await setDoc(doc(adminDb, 'sync_conflicts', 'CONF_A1'), {
      entityType: 'daily_reports',
      entityId: 'DR_A1',
      idempotencyKey: 'conf_a1_001',
      localVersion: 1,
      serverVersion: 2,
      localPayload: { notes: 'offline edit' },
      serverPayload: { notes: 'server edit' },
      status: 'Open',
      zoneId: ZONE_A_ID,
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: AGENT_A1_UID,
      updatedBy: AGENT_A1_UID,
    });

    await setDoc(doc(adminDb, 'sync_conflicts', 'CONF_B1'), {
      entityType: 'daily_reports',
      entityId: 'DR_B1',
      idempotencyKey: 'conf_b1_001',
      localVersion: 1,
      serverVersion: 2,
      localPayload: { notes: 'offline edit b' },
      serverPayload: { notes: 'server edit b' },
      status: 'Open',
      zoneId: ZONE_B_ID,
      recordStatus: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: AGENT_B1_UID,
      updatedBy: AGENT_B1_UID,
    });
  });
}

describe('DARS 2.0 Firestore Security Rules — Emulator Runtime Suite (demo-dars-2-db)', () => {
  before(async () => {
    const { host, port } = parseEmulatorHost();
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: EMULATOR_PROJECT_ID,
      firestore: {
        host,
        port,
        rules,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtureData({ includeBootstrap: true });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  describe('A. Authentication and Account Status', () => {
    it('denies unauthenticated users from reading or writing protected operational records', async () => {
      const db = unauthDb();
      await assertFails(getDoc(doc(db, 'daily_reports', 'DR_A1')));
      await assertFails(getDoc(doc(db, 'bit_subscriptions', 'SUB_A1')));
      await assertFails(getDoc(doc(db, 'users', ADMIN_UID)));
      await assertFails(getDoc(doc(db, 'settings', 'system')));
      await assertFails(
        setDoc(doc(db, 'zones', 'ZONE_UNAUTH'), {
          code: 'ZU01',
          name: 'Unauthorized Zone',
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: 'anon',
          updatedBy: 'anon',
        })
      );
    });

    it('denies email-unverified users from protected reads and writes', async () => {
      const db = userDb(UNVERIFIED_UID, {
        email: 'unverified@dars.local',
        email_verified: false,
      });
      await assertFails(getDoc(doc(db, 'settings', 'system')));
      await assertFails(getDoc(doc(db, 'zones', ZONE_A_ID)));
      await assertFails(
        setDoc(doc(db, 'audit_logs', 'AUD_UNVERIFIED'), {
          userId: UNVERIFIED_UID,
          userEmail: 'unverified@dars.local',
          userRole: 'agent',
          action: 'TEST',
          recordType: 'auth',
          recordRef: UNVERIFIED_UID,
          summary: 'Should fail',
          createdAt: serverTimestamp(),
          createdBy: UNVERIFIED_UID,
        })
      );
    });

    it('denies inactive users from reading or creating operational records', async () => {
      const db = userDb(INACTIVE_UID, { email: 'inactive@dars.local', email_verified: true });
      await assertFails(getDoc(doc(db, 'settings', 'system')));
      await assertFails(getDoc(doc(db, 'zones', ZONE_A_ID)));
      await assertFails(getDoc(doc(db, 'daily_reports', 'DR_A1')));
      await assertFails(
        setDoc(doc(db, 'audit_logs', 'AUD_INACTIVE'), {
          userId: INACTIVE_UID,
          userEmail: 'inactive@dars.local',
          userRole: 'agent',
          action: 'TEST',
          recordType: 'auth',
          recordRef: INACTIVE_UID,
          summary: 'Should fail',
          createdAt: serverTimestamp(),
          createdBy: INACTIVE_UID,
        })
      );
    });

    it('grants active verified users only their permitted scoped access', async () => {
      const db = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(db, 'settings', 'system')));
      await assertSucceeds(getDoc(doc(db, 'zones', ZONE_A_ID)));
      await assertFails(getDoc(doc(db, 'zones', ZONE_B_ID)));
    });
  });

  describe('B. Administrator Permissions', () => {
    it('allows verified active Administrator to manage zones, roles, and settings', async () => {
      const db = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      await assertSucceeds(
        setDoc(doc(db, 'zones', 'ZONE_C'), {
          code: 'ZC01',
          name: 'Zone Gamma',
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );
      await assertSucceeds(
        updateDoc(doc(db, 'settings', 'system'), {
          organizationName: 'DARS Financial Group',
          updatedAt: serverTimestamp(),
          updatedBy: ADMIN_UID,
        })
      );
    });

    it('prevents non-admin users from escalating privileges via client-side user/role writes', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      await assertFails(
        updateDoc(doc(agentDb, 'users', AGENT_A1_UID), {
          roleId: 'administrator',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: AGENT_A1_UID,
        })
      );
      await assertFails(
        updateDoc(doc(agentDb, 'users', AGENT_A1_UID), {
          zoneIds: [ZONE_A_ID, ZONE_B_ID],
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: AGENT_A1_UID,
        })
      );
      await assertFails(
        setDoc(doc(agentDb, 'users', 'uid_self_admin'), {
          uid: 'uid_self_admin',
          username: 'selfadmin',
          usernameLower: 'selfadmin',
          email: 'agent_a1@dars.local',
          fullName: 'Escalator',
          roleId: 'administrator',
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );
    });

    it('allows bootstrap admin only before /system_metadata/bootstrap exists and revokes bootstrap fallback afterward', async () => {
      await testEnv.clearFirestore();
      await seedFixtureData({ includeBootstrap: false });

      // Remove ADMIN_UID user doc so only bootstrap rule could authorize pre-init
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await deleteDoc(doc(asModularDb(ctx.firestore()), 'users', ADMIN_UID));
      });

      const bootstrapDb = userDb('uid_bootstrap_first', {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      });

      // Before bootstrap exists, bootstrap email can initialize bootstrap metadata
      await assertSucceeds(
        setDoc(doc(bootstrapDb, 'system_metadata', 'bootstrap'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: 'uid_bootstrap_first',
          firstAdminEmail: BOOTSTRAP_EMAIL,
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // Once bootstrap exists, without a matching active administrator user doc, admin writes are denied
      await assertFails(
        setDoc(doc(bootstrapDb, 'zones', 'ZONE_POST_BOOTSTRAP'), {
          code: 'ZP01',
          name: 'Post Bootstrap Zone',
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: 'uid_bootstrap_first',
          updatedBy: 'uid_bootstrap_first',
        })
      );
    });
  });

  describe('C. Supervisor Permissions', () => {
    it('allows Supervisor to read assigned zone agents and reports, and blocks other zones/supervisors', async () => {
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(supADb, 'agents', AGENT_A1_DOC_ID)));
      await assertSucceeds(getDoc(doc(supADb, 'daily_reports', 'DR_A1')));
      await assertSucceeds(
        getDocs(
          query(
            collection(supADb, 'daily_reports'),
            where('supervisorId', '==', SUP_A_UID),
            where('zoneId', 'in', [ZONE_A_ID])
          )
        )
      );

      // Cross-zone / cross-supervisor access denied
      await assertFails(getDoc(doc(supADb, 'agents', AGENT_B1_DOC_ID)));
      await assertFails(getDoc(doc(supADb, 'daily_reports', 'DR_B1')));
      await assertFails(
        getDocs(
          query(
            collection(supADb, 'daily_reports'),
            where('supervisorId', '==', SUP_B_UID),
            where('zoneId', 'in', [ZONE_B_ID])
          )
        )
      );
    });

    it('allows Supervisor to approve an assigned agent report but denies self-approval of own report', async () => {
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });

      // Can approve agent A1's submitted report
      await assertSucceeds(
        updateDoc(doc(supADb, 'daily_reports', 'DR_A1'), {
          status: 'Approved',
          approvedBy: SUP_A_UID,
          approvedAt: '2026-12-03T09:00:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: SUP_A_UID,
        })
      );

      // Cannot approve or reject a report created by themselves
      await assertFails(
        updateDoc(doc(supADb, 'daily_reports', 'DR_SUP_A_OWN'), {
          status: 'Approved',
          approvedBy: SUP_A_UID,
          approvedAt: '2026-12-03T09:05:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: SUP_A_UID,
        })
      );
    });

    it('denies Supervisor from resolving sync conflicts outside their assigned zone', async () => {
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });
      await assertFails(
        updateDoc(doc(supADb, 'sync_conflicts', 'CONF_B1'), {
          status: 'ResolvedKeepServer',
          resolvedBy: SUP_A_UID,
          resolvedAt: '2026-12-03T09:10:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: SUP_A_UID,
        })
      );
    });
  });

  describe('D. Agent Permissions', () => {
    it('allows Agent to read own records and create own daily report, while blocking other agents and zones', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });

      await assertSucceeds(getDoc(doc(agentDb, 'daily_reports', 'DR_A1')));
      await assertSucceeds(
        setDoc(doc(agentDb, 'daily_reports', 'DR_A1_NEW'), {
          reportCode: 'DR-2026-A1-NEW',
          reportingDate: '2026-12-03',
          agentId: AGENT_A1_DOC_ID,
          agentName: 'Agent Alpha One',
          agentUserId: AGENT_A1_UID,
          zoneId: ZONE_A_ID,
          zoneName: 'Zone Alpha',
          supervisorId: SUP_A_UID,
          amountCollectedMinor: 12000,
          newCustomersCount: 1,
          subscribersCount: 1,
          loanApplicantsCount: 0,
          loanApplicantsAmountMinor: 0,
          savingsAccountsCount: 1,
          fixedDepositsCount: 0,
          totalWithdrawalsMinor: 0,
          status: 'Submitted',
          idempotencyKey: 'dr_a1_new_001',
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );

      // Cannot read Beta agent's report or create a report for Agent A2 or Zone B
      await assertFails(getDoc(doc(agentDb, 'daily_reports', 'DR_B1')));
      await assertFails(
        setDoc(doc(agentDb, 'daily_reports', 'DR_FORGED_AGENT'), {
          reportCode: 'DR-2026-FORGED',
          reportingDate: '2026-12-03',
          agentId: AGENT_A2_DOC_ID,
          agentName: 'Agent Alpha Two',
          agentUserId: AGENT_A2_UID,
          zoneId: ZONE_A_ID,
          zoneName: 'Zone Alpha',
          supervisorId: SUP_A_UID,
          amountCollectedMinor: 1000,
          newCustomersCount: 0,
          subscribersCount: 0,
          loanApplicantsCount: 0,
          loanApplicantsAmountMinor: 0,
          savingsAccountsCount: 0,
          fixedDepositsCount: 0,
          totalWithdrawalsMinor: 0,
          status: 'Submitted',
          idempotencyKey: 'dr_forged_001',
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );
      await assertFails(
        setDoc(doc(agentDb, 'daily_reports', 'DR_BAD_ZONE'), {
          reportCode: 'DR-2026-ZONEB',
          reportingDate: '2026-12-03',
          agentId: AGENT_B1_DOC_ID,
          agentName: 'Agent Beta One',
          agentUserId: AGENT_B1_UID,
          zoneId: ZONE_B_ID,
          zoneName: 'Zone Beta',
          supervisorId: SUP_B_UID,
          amountCollectedMinor: 1000,
          newCustomersCount: 0,
          subscribersCount: 0,
          loanApplicantsCount: 0,
          loanApplicantsAmountMinor: 0,
          savingsAccountsCount: 0,
          fixedDepositsCount: 0,
          totalWithdrawalsMinor: 0,
          status: 'Submitted',
          idempotencyKey: 'dr_zoneb_001',
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );
    });

    it('denies Agent from altering bit subscription financial balances directly', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      await assertFails(
        updateDoc(doc(agentDb, 'bit_subscriptions', 'SUB_A1'), {
          paidAmountMinor: 30000,
          outstandingBalanceMinor: 0,
          status: 'Completed',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: AGENT_A1_UID,
        })
      );
    });
  });

  describe('E. Accountant Permissions', () => {
    it('allows Accountant to read operational financial reports across zones', async () => {
      const acctDb = userDb(ACCOUNTANT_UID, { email: 'accountant@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(acctDb, 'daily_reports', 'DR_A1')));
      await assertSucceeds(getDoc(doc(acctDb, 'daily_reports', 'DR_B1')));
      await assertSucceeds(getDoc(doc(acctDb, 'bit_subscriptions', 'SUB_A1')));
      await assertSucceeds(getDoc(doc(acctDb, 'bit_payments', 'PAY_A1')));
    });

    it('denies Accountant from creating, updating, approving, or deleting financial records and roles', async () => {
      const acctDb = userDb(ACCOUNTANT_UID, { email: 'accountant@dars.local', email_verified: true });

      await assertFails(
        setDoc(doc(acctDb, 'daily_reports', 'DR_ACCT_NEW'), {
          reportCode: 'DR-2026-ACCT',
          reportingDate: '2026-12-03',
          agentId: AGENT_A1_DOC_ID,
          agentName: 'Agent Alpha One',
          agentUserId: AGENT_A1_UID,
          zoneId: ZONE_A_ID,
          zoneName: 'Zone Alpha',
          supervisorId: SUP_A_UID,
          amountCollectedMinor: 500,
          newCustomersCount: 0,
          subscribersCount: 0,
          loanApplicantsCount: 0,
          loanApplicantsAmountMinor: 0,
          savingsAccountsCount: 0,
          fixedDepositsCount: 0,
          totalWithdrawalsMinor: 0,
          status: 'Draft',
          idempotencyKey: 'dr_acct_001',
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ACCOUNTANT_UID,
          updatedBy: ACCOUNTANT_UID,
        })
      );
      await assertFails(
        updateDoc(doc(acctDb, 'daily_reports', 'DR_A1'), {
          status: 'Approved',
          approvedBy: ACCOUNTANT_UID,
          approvedAt: '2026-12-03T10:00:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: ACCOUNTANT_UID,
        })
      );
      await assertFails(deleteDoc(doc(acctDb, 'bit_subscriptions', 'SUB_A1')));
      await assertFails(
        updateDoc(doc(acctDb, 'roles', 'accountant'), {
          name: 'Elevated Accountant',
          updatedAt: serverTimestamp(),
          updatedBy: ACCOUNTANT_UID,
        })
      );
    });
  });

  describe('F. Financial Integrity', () => {
    it('denies direct client bit_payments creation and updates by non-admins, and enforces valid admin payment writes', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });
      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });

      const paymentPayload = {
        subscriptionId: 'SUB_A1',
        subscriptionRef: 'SUB-A1-001',
        agentId: AGENT_A1_DOC_ID,
        agentUserId: AGENT_A1_UID,
        zoneId: ZONE_A_ID,
        supervisorId: SUP_A_UID,
        amountMinor: 5000,
        paymentDate: '2026-12-03',
        paymentMethod: 'Cash',
        idempotencyKey: 'pay_direct_001',
        recordStatus: 'active',
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      // Staff cannot bypass recordBitPayment Cloud Function
      await assertFails(
        setDoc(doc(agentDb, 'bit_payments', 'PAY_CLIENT_AGENT'), {
          ...paymentPayload,
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );
      await assertFails(
        setDoc(doc(supADb, 'bit_payments', 'PAY_CLIENT_SUP'), {
          ...paymentPayload,
          createdBy: SUP_A_UID,
          updatedBy: SUP_A_UID,
        })
      );

      // Negative/zero payment rejected even for admin
      await assertFails(
        updateDoc(doc(adminDb, 'bit_payments', 'PAY_A1'), {
          amountMinor: 0,
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: ADMIN_UID,
        })
      );
    });

    it('protects bit_subscriptions initial balance on create and limits staff updates to non-financial contact fields', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });

      // Agent cannot forge pre-paid subscription on create
      await assertFails(
        setDoc(doc(agentDb, 'bit_subscriptions', 'SUB_FORGED_PAID'), {
          subscriptionRef: 'SUB-A1-999',
          subscriberName: 'Fake Paid Client',
          agentId: AGENT_A1_DOC_ID,
          agentUserId: AGENT_A1_UID,
          zoneId: ZONE_A_ID,
          supervisorId: SUP_A_UID,
          subscriptionDate: '2026-12-03',
          planName: 'Standard',
          expectedAmountMinor: 30000,
          paidAmountMinor: 30000,
          outstandingBalanceMinor: 0,
          paymentFrequency: 'Daily',
          status: 'Active',
          idempotencyKey: 'sub_forged_paid',
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
          updatedBy: AGENT_A1_UID,
        })
      );

      // Agent CAN update subscriberPhone/notes safely
      await assertSucceeds(
        updateDoc(doc(agentDb, 'bit_subscriptions', 'SUB_A1'), {
          subscriberPhone: '0249998888',
          notes: 'Updated phone number',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: AGENT_A1_UID,
        })
      );
    });

    it('makes bit_previous_history immutable against update and delete even by Administrator', async () => {
      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      await assertFails(
        updateDoc(doc(adminDb, 'bit_previous_history', 'BPH_A1'), {
          recordedBy: 'tampered',
        })
      );
      await assertFails(deleteDoc(doc(adminDb, 'bit_previous_history', 'BPH_A1')));
    });
  });

  describe('G. Audit Logs and Data Recovery', () => {
    it('prevents modifying/deleting audit logs and prevents forging identity on audit_logs create', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });

      // Valid own audit log succeeds
      await assertSucceeds(
        setDoc(doc(agentDb, 'audit_logs', 'AUD_VALID'), {
          userId: AGENT_A1_UID,
          userEmail: 'agent_a1@dars.local',
          userRole: 'agent',
          action: 'LOGIN',
          recordType: 'auth',
          recordRef: AGENT_A1_UID,
          summary: 'Agent signed in.',
          createdAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
        })
      );

      // Forged userId or userRole rejected
      await assertFails(
        setDoc(doc(agentDb, 'audit_logs', 'AUD_FORGED_UID'), {
          userId: ADMIN_UID,
          userEmail: 'agent_a1@dars.local',
          userRole: 'agent',
          action: 'LOGIN',
          recordType: 'auth',
          recordRef: ADMIN_UID,
          summary: 'Impersonation attempt',
          createdAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
        })
      );
      await assertFails(
        setDoc(doc(agentDb, 'audit_logs', 'AUD_FORGED_ROLE'), {
          userId: AGENT_A1_UID,
          userEmail: 'agent_a1@dars.local',
          userRole: 'administrator',
          action: 'LOGIN',
          recordType: 'auth',
          recordRef: AGENT_A1_UID,
          summary: 'Role spoof attempt',
          createdAt: serverTimestamp(),
          createdBy: AGENT_A1_UID,
        })
      );

      // Immutability enforced even for Administrator
      await assertFails(
        updateDoc(doc(adminDb, 'audit_logs', 'AUD_A1'), { summary: 'Tampered log' })
      );
      await assertFails(deleteDoc(doc(adminDb, 'audit_logs', 'AUD_A1')));
    });

    it('enforces deleted_records state transitions and blocks deleting Restored records', async () => {
      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });

      // Non-admin cannot access or transition deleted_records
      await assertFails(getDoc(doc(supADb, 'deleted_records', 'DEL_BIN_01')));

      // Restored record cannot be deleted directly
      await assertFails(deleteDoc(doc(adminDb, 'deleted_records', 'DEL_RESTORED_01')));

      // Valid transition InRecycleBin -> Restored succeeds
      await assertSucceeds(
        updateDoc(doc(adminDb, 'deleted_records', 'DEL_BIN_01'), {
          status: 'Restored',
          restoredBy: ADMIN_UID,
          restoredAt: '2026-12-03T10:15:00Z',
        })
      );

      // Re-transitioning a Restored record back to Purged fails
      await assertFails(
        updateDoc(doc(adminDb, 'deleted_records', 'DEL_BIN_01'), {
          status: 'Purged',
          restoredBy: ADMIN_UID,
          restoredAt: '2026-12-03T10:20:00Z',
        })
      );
    });
  });

  describe('H. Sync Conflicts', () => {
    it('blocks Agents from resolving conflicts, blocks cross-zone Supervisors, and enforces allowed fields', async () => {
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent_a1@dars.local', email_verified: true });
      const supADb = userDb(SUP_A_UID, { email: 'sup_a@dars.local', email_verified: true });

      // Agent cannot resolve their own conflict directly? Wait: check rule!
      // Note: sync_conflicts update rule checks isAdmin() || (isSupervisor() && ...), so Agent is denied!
      await assertFails(
        updateDoc(doc(agentDb, 'sync_conflicts', 'CONF_A1'), {
          status: 'ResolvedUseLocal',
          resolvedBy: AGENT_A1_UID,
          resolvedAt: '2026-12-03T10:30:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: AGENT_A1_UID,
        })
      );

      // Supervisor A cannot tamper with disallowed fields (e.g., localPayload or zoneId) while resolving CONF_A1
      await assertFails(
        updateDoc(doc(supADb, 'sync_conflicts', 'CONF_A1'), {
          status: 'ResolvedKeepServer',
          resolvedBy: SUP_A_UID,
          resolvedAt: '2026-12-03T10:31:00Z',
          localPayload: { tampered: true },
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: SUP_A_UID,
        })
      );

      // Supervisor A CAN resolve CONF_A1 in Zone A using only allowed fields
      await assertSucceeds(
        updateDoc(doc(supADb, 'sync_conflicts', 'CONF_A1'), {
          status: 'ResolvedKeepServer',
          resolvedBy: SUP_A_UID,
          resolvedAt: '2026-12-03T10:32:00Z',
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: SUP_A_UID,
        })
      );
    });
  });

  describe('I. Fresh Start Onboarding, One-Time Bootstrap Hardening & Accountant RBAC', () => {
    async function runAtomicBootstrap(
      targetDb: Firestore,
      uid: string,
      email: string,
      username = 'sysadmin'
    ) {
      return runTransaction(targetDb, async (tx) => {
        const metaRef = doc(targetDb, 'system_metadata', 'bootstrap');
        const userRef = doc(targetDb, 'users', uid);
        const [metaSnap, userSnap] = await Promise.all([
          tx.get(metaRef),
          tx.get(userRef),
        ]);
        if (metaSnap.exists() || userSnap.exists()) {
          throw new Error('ALREADY_BOOTSTRAPPED');
        }

        const now = serverTimestamp();
        tx.set(metaRef, {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: uid,
          firstAdminEmail: email,
          appVersion: '2.0.0',
          createdAt: now,
          updatedAt: now,
        });

        tx.set(doc(targetDb, 'settings', 'system'), {
          organizationName: 'DARS Financial Operations',
          organizationLogoUrl: '',
          currencyCode: 'GHS',
          defaultTheme: 'light',
          language: 'en',
          allowDuplicateDailyReports: false,
          requireLoanApplicantsAmount: false,
          bitMinPaymentMinor: 100,
          bitDefaultCycleDays: 30,
          backupSchedule: 'Manual',
          updatedAt: now,
          updatedBy: uid,
        });

        tx.set(userRef, {
          uid,
          username,
          usernameLower: username.toLowerCase(),
          email,
          fullName: 'System Administrator',
          roleId: 'administrator',
          zoneIds: [],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: now,
          updatedAt: now,
          createdBy: uid,
          updatedBy: uid,
        });

        for (const [roleId, def] of Object.entries(DEFAULT_ROLE_DEFINITIONS)) {
          tx.set(doc(targetDb, 'roles', roleId), {
            id: def.id,
            name: def.name,
            description: def.description ?? '',
            permissions: def.permissions,
            recordStatus: 'active',
            version: 1,
            createdAt: now,
            updatedAt: now,
            createdBy: uid,
            updatedBy: uid,
          });
        }

        for (const mod of ALL_MODULES) {
          tx.set(doc(targetDb, 'permissions', mod.key), {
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
            createdBy: uid,
            updatedBy: uid,
          });
        }

        tx.set(doc(targetDb, 'audit_logs', `AUD_INIT_${uid}`), {
          userId: uid,
          userEmail: email,
          userRole: 'administrator',
          action: 'SYSTEM_INITIALIZE',
          recordType: 'system_metadata',
          recordRef: 'bootstrap',
          summary: `Initialized fresh DARS 2.0 database and first administrator account (${username}).`,
          deviceMeta: 'Web · Emulator',
          createdAt: now,
          createdBy: uid,
        });
      });
    }

    it('1. First administrator bootstrap succeeds atomically via transaction and rejects payload identity spoofing', async () => {
      await testEnv.clearFirestore();

      const bootstrapAdminDb = userDb(ADMIN_UID, {
        email: BOOTSTRAP_EMAIL,
        email_verified: true,
      });

      // Exact initial DarsContext.refreshAllData() pre-bootstrap reads
      const metaSnap = await assertSucceeds(
        getDoc(doc(bootstrapAdminDb, 'system_metadata', 'bootstrap'))
      );
      assert.equal(metaSnap.exists(), false);

      const userSnap = await assertSucceeds(
        getDoc(doc(bootstrapAdminDb, 'users', ADMIN_UID))
      );
      assert.equal(userSnap.exists(), false);

      // Cannot spoof firstAdminUid / firstAdminEmail, create non-bootstrap system_metadata pre-bootstrap, or create another user pre-bootstrap
      await assertFails(
        setDoc(doc(bootstrapAdminDb, 'system_metadata', 'bootstrap'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: 'spoofed_uid',
          firstAdminEmail: 'attacker@example.com',
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(bootstrapAdminDb, 'system_metadata', 'other_meta'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: ADMIN_UID,
          firstAdminEmail: BOOTSTRAP_EMAIL,
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(bootstrapAdminDb, 'users', 'someone_else_uid'), {
          uid: 'someone_else_uid',
          username: 'otheradmin',
          usernameLower: 'otheradmin',
          email: 'other@example.com',
          fullName: 'Other Admin',
          roleId: 'administrator',
          zoneIds: [],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );

      // Valid atomic transaction succeeds
      await assertSucceeds(runAtomicBootstrap(bootstrapAdminDb, ADMIN_UID, BOOTSTRAP_EMAIL));

      // Verify all 22 created bootstrap documents (bootstrap, settings, admin user, 4 roles, 14 permissions, audit log)
      const postMeta = await assertSucceeds(
        getDoc(doc(bootstrapAdminDb, 'system_metadata', 'bootstrap'))
      );
      assert.equal(postMeta.exists(), true);
      assert.equal(postMeta.data()?.firstAdminUid, ADMIN_UID);
      assert.equal(postMeta.data()?.firstAdminEmail, BOOTSTRAP_EMAIL);

      const settingsSnap = await assertSucceeds(
        getDoc(doc(bootstrapAdminDb, 'settings', 'system'))
      );
      assert.equal(settingsSnap.exists(), true);

      const rolesSnap = await assertSucceeds(getDocs(collection(bootstrapAdminDb, 'roles')));
      assert.equal(rolesSnap.size, 4);

      const permsSnap = await assertSucceeds(getDocs(collection(bootstrapAdminDb, 'permissions')));
      assert.equal(permsSnap.size, 14);

      const auditSnap = await assertSucceeds(
        getDoc(doc(bootstrapAdminDb, 'audit_logs', `AUD_INIT_${ADMIN_UID}`))
      );
      assert.equal(auditSnap.exists(), true);

      // Accountant RBAC remains enforced post-bootstrap
      const accountantRole = DEFAULT_ROLE_DEFINITIONS.accountant;
      await assertSucceeds(
        updateDoc(doc(bootstrapAdminDb, 'roles', 'accountant'), {
          permissions: {
            ...accountantRole.permissions,
            zones: { ...accountantRole.permissions.zones, export: true },
          },
          version: 2,
          updatedAt: serverTimestamp(),
          updatedBy: ADMIN_UID,
        })
      );
      await assertFails(
        updateDoc(doc(bootstrapAdminDb, 'roles', 'accountant'), {
          permissions: {
            ...accountantRole.permissions,
            daily_reports: { ...accountantRole.permissions.daily_reports, create: true },
          },
          version: 3,
          updatedAt: serverTimestamp(),
          updatedBy: ADMIN_UID,
        })
      );
    });

    it('2. Denies different verified email from performing bootstrap or creating an administrator account', async () => {
      await testEnv.clearFirestore();

      const otherDb = userDb('uid_intruder', {
        email: 'intruder@gmail.com',
        email_verified: true,
      });

      await assertFails(
        setDoc(doc(otherDb, 'system_metadata', 'bootstrap'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: 'uid_intruder',
          firstAdminEmail: 'intruder@gmail.com',
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(runAtomicBootstrap(otherDb, 'uid_intruder', 'intruder@gmail.com', 'intruder'));
      await assertFails(
        setDoc(doc(otherDb, 'users', 'uid_intruder'), {
          uid: 'uid_intruder',
          username: 'intruder',
          usernameLower: 'intruder',
          email: 'intruder@gmail.com',
          fullName: 'Intruder',
          roleId: 'administrator',
          zoneIds: [],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: 'uid_intruder',
          updatedBy: 'uid_intruder',
        })
      );
    });

    it('3. Denies unverified bootstrap email account from bootstrapping or writing user/settings docs', async () => {
      await testEnv.clearFirestore();

      const unverifiedBootstrapDb = userDb(ADMIN_UID, {
        email: BOOTSTRAP_EMAIL,
        email_verified: false,
      });

      await assertFails(
        setDoc(doc(unverifiedBootstrapDb, 'system_metadata', 'bootstrap'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: ADMIN_UID,
          firstAdminEmail: BOOTSTRAP_EMAIL,
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        runAtomicBootstrap(unverifiedBootstrapDb, ADMIN_UID, BOOTSTRAP_EMAIL, 'unverifiedadmin')
      );
    });

    it('4. Blocks second user or even administrator from repeating, resetting, updating, or deleting bootstrap', async () => {
      await testEnv.clearFirestore();

      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      await assertSucceeds(runAtomicBootstrap(adminDb, ADMIN_UID, BOOTSTRAP_EMAIL));

      // Even the bootstrapped administrator cannot update or delete system_metadata/bootstrap
      await assertFails(
        updateDoc(doc(adminDb, 'system_metadata', 'bootstrap'), {
          initialized: false,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(adminDb, 'system_metadata', 'bootstrap')));

      // Nor overwrite bootstrap (create/set), while non-bootstrap system_metadata remains strictly administrator-only
      await assertFails(
        setDoc(doc(adminDb, 'system_metadata', 'bootstrap'), {
          initialized: false,
          schemaVersion: '2.0.0',
          firstAdminUid: 'other_uid',
          firstAdminEmail: 'other@example.com',
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(adminDb, 'system_metadata', 'schema_migration'), {
          initialized: true,
          schemaVersion: '2.0.1',
          firstAdminUid: ADMIN_UID,
          firstAdminEmail: BOOTSTRAP_EMAIL,
          appVersion: '2.0.1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(
        updateDoc(doc(adminDb, 'system_metadata', 'schema_migration'), {
          schemaVersion: '2.0.2',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(adminDb, 'system_metadata', 'schema_migration')));

      // A second verified user cannot read/write non-bootstrap system_metadata or repeat bootstrap
      const secondUserDb = userDb('uid_second_user', {
        email: 'second.user@gmail.com',
        email_verified: true,
      });
      await assertFails(getDoc(doc(secondUserDb, 'system_metadata', 'schema_migration')));
      await assertFails(
        updateDoc(doc(secondUserDb, 'system_metadata', 'schema_migration'), {
          schemaVersion: '2.0.3',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(secondUserDb, 'system_metadata', 'schema_migration'), {
          initialized: true,
          schemaVersion: '2.0.2',
          firstAdminUid: 'uid_second_user',
          firstAdminEmail: 'second.user@gmail.com',
          appVersion: '2.0.2',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assert.rejects(
        () => runAtomicBootstrap(secondUserDb, 'uid_second_user', 'second.user@gmail.com', 'secondadmin'),
        /ALREADY_BOOTSTRAPPED/
      );
      await assertFails(
        setDoc(doc(secondUserDb, 'system_metadata', 'bootstrap'), {
          initialized: true,
          schemaVersion: '2.0.0',
          firstAdminUid: 'uid_second_user',
          firstAdminEmail: 'second.user@gmail.com',
          appVersion: '2.0.0',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(secondUserDb, 'users', 'uid_second_user'), {
          uid: 'uid_second_user',
          username: 'secondadmin',
          usernameLower: 'secondadmin',
          email: 'second.user@gmail.com',
          fullName: 'Second User',
          roleId: 'administrator',
          zoneIds: [],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: 'uid_second_user',
          updatedBy: 'uid_second_user',
        })
      );
    });

    it('5. Enforces concurrency protection: simultaneous bootstrap transactions allow only one winner', async () => {
      await testEnv.clearFirestore();

      const adminTab1Db = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      const adminTab2Db = userDb('uid_admin_tab2', { email: BOOTSTRAP_EMAIL, email_verified: true });

      const results = await Promise.allSettled([
        runAtomicBootstrap(adminTab1Db, ADMIN_UID, BOOTSTRAP_EMAIL, 'admin_tab1'),
        runAtomicBootstrap(adminTab2Db, 'uid_admin_tab2', BOOTSTRAP_EMAIL, 'admin_tab2'),
      ]);

      const fulfilledCount = results.filter((r) => r.status === 'fulfilled').length;
      const rejectedCount = results.filter((r) => r.status === 'rejected').length;
      assert.equal(fulfilledCount, 1, 'Exactly one concurrent bootstrap transaction must succeed');
      assert.equal(rejectedCount, 1, 'The losing concurrent bootstrap transaction must abort');

      const metaSnap = await assertSucceeds(getDoc(doc(adminTab1Db, 'system_metadata', 'bootstrap')));
      assert.equal(metaSnap.exists(), true);

      // Same-UID multi-tab concurrent attempts must also allow at most one winner when reset
      await testEnv.clearFirestore();
      const sameUserTabA = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      const sameUserTabB = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      const sameUidResults = await Promise.allSettled([
        runAtomicBootstrap(sameUserTabA, ADMIN_UID, BOOTSTRAP_EMAIL, 'admin_same_a'),
        runAtomicBootstrap(sameUserTabB, ADMIN_UID, BOOTSTRAP_EMAIL, 'admin_same_b'),
      ]);
      assert.equal(sameUidResults.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(sameUidResults.filter((r) => r.status === 'rejected').length, 1);
    });

    it('6. Supports normal login and scoped RBAC for Administrator, Supervisor, Agent, and Accountant after bootstrap', async () => {
      await testEnv.clearFirestore();

      const adminDb = userDb(ADMIN_UID, { email: BOOTSTRAP_EMAIL, email_verified: true });
      await assertSucceeds(runAtomicBootstrap(adminDb, ADMIN_UID, BOOTSTRAP_EMAIL));

      // Normal admin login reads bootstrap state, profile, creates Zone + Supervisor + Agent + Accountant users
      await assertSucceeds(getDoc(doc(adminDb, 'system_metadata', 'bootstrap')));
      const adminProfile = await assertSucceeds(getDoc(doc(adminDb, 'users', ADMIN_UID)));
      assert.equal(adminProfile.data()?.roleId, 'administrator');

      await assertSucceeds(
        setDoc(doc(adminDb, 'zones', ZONE_A_ID), {
          code: 'ZA01',
          name: 'Zone Alpha',
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );

      await assertSucceeds(
        setDoc(doc(adminDb, 'users', SUP_A_UID), {
          uid: SUP_A_UID,
          username: 'sup_alpha',
          usernameLower: 'sup_alpha',
          email: 'sup.alpha@dars.local',
          fullName: 'Supervisor Alpha',
          roleId: 'supervisor',
          zoneIds: [ZONE_A_ID],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );

      await assertSucceeds(
        setDoc(doc(adminDb, 'users', AGENT_A1_UID), {
          uid: AGENT_A1_UID,
          username: 'agent_alpha',
          usernameLower: 'agent_alpha',
          email: 'agent.alpha@dars.local',
          fullName: 'Agent Alpha',
          roleId: 'agent',
          zoneIds: [ZONE_A_ID],
          agentId: AGENT_A1_DOC_ID,
          supervisorId: SUP_A_UID,
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );

      await assertSucceeds(
        setDoc(doc(adminDb, 'users', ACCOUNTANT_UID), {
          uid: ACCOUNTANT_UID,
          username: 'acct_one',
          usernameLower: 'acct_one',
          email: 'accountant@dars.local',
          fullName: 'Chief Accountant',
          roleId: 'accountant',
          zoneIds: [],
          isActive: true,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: ADMIN_UID,
          updatedBy: ADMIN_UID,
        })
      );

      // Normal Supervisor login reads bootstrap/profile/assigned zone, blocked from modifying system settings
      const supDb = userDb(SUP_A_UID, { email: 'sup.alpha@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(supDb, 'system_metadata', 'bootstrap')));
      await assertSucceeds(getDoc(doc(supDb, 'users', SUP_A_UID)));
      await assertSucceeds(getDoc(doc(supDb, 'zones', ZONE_A_ID)));
      await assertFails(deleteDoc(doc(supDb, 'zones', ZONE_A_ID)));

      // Normal Agent login reads bootstrap/profile/assigned zone, blocked from creating another user
      const agentDb = userDb(AGENT_A1_UID, { email: 'agent.alpha@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(agentDb, 'system_metadata', 'bootstrap')));
      await assertSucceeds(getDoc(doc(agentDb, 'users', AGENT_A1_UID)));
      await assertSucceeds(getDoc(doc(agentDb, 'zones', ZONE_A_ID)));
      await assertFails(deleteDoc(doc(agentDb, 'zones', ZONE_A_ID)));

      // Newly provisioned Accountant logs in normally, can read zones, and cannot mutate zones
      const acctDb = userDb(ACCOUNTANT_UID, { email: 'accountant@dars.local', email_verified: true });
      await assertSucceeds(getDoc(doc(acctDb, 'system_metadata', 'bootstrap')));
      await assertSucceeds(getDoc(doc(acctDb, 'users', ACCOUNTANT_UID)));
      await assertSucceeds(getDoc(doc(acctDb, 'zones', ZONE_A_ID)));
      await assertFails(deleteDoc(doc(acctDb, 'zones', ZONE_A_ID)));
    });
  });
});
