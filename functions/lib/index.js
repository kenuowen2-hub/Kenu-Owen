"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduledDailyBackup = exports.reviewBitChange = exports.recordBitPayment = exports.adminResetStaffPassword = exports.adminCreateStaffUser = exports.bootstrapInitialAdmin = exports.checkUsernameAvailability = exports.resolveUsername = void 0;
const crypto = __importStar(require("node:crypto"));
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const v2_1 = require("firebase-functions/v2");
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
(0, v2_1.setGlobalOptions)({ region: 'us-central1' });
const app = (0, app_1.initializeApp)();
const FIRESTORE_DATABASE_ID = process.env.FIRESTORE_DATABASE_ID?.trim();
const db = FIRESTORE_DATABASE_ID && FIRESTORE_DATABASE_ID !== '(default)'
    ? (0, firestore_1.getFirestore)(app, FIRESTORE_DATABASE_ID)
    : (0, firestore_1.getFirestore)(app);
const adminAuth = (0, auth_1.getAuth)(app);
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BOOTSTRAPPED_ADMIN_EMAIL = 'kenuowen2@gmail.com';
const VALID_ROLES = new Set(['administrator', 'supervisor', 'agent', 'accountant']);
const VALID_PAYMENT_METHODS = new Set(['Cash', 'Mobile Money', 'Bank Transfer', 'Other']);
const VALID_SUB_STATUSES = new Set(['Active', 'Completed', 'Defaulted', 'Suspended', 'Cancelled']);
const SERVER_MODULE_LIST = [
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
function buildRoleActionSet(overrides = {}) {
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
        ...overrides,
    };
}
function buildDefaultRoleDefs() {
    const full = buildRoleActionSet({
        view: true,
        create: true,
        edit: true,
        delete: true,
        approve: true,
        reject: true,
        export: true,
        restore: true,
        manageSettings: true,
    });
    return [
        {
            id: 'administrator',
            name: 'Administrator',
            description: 'Full operational, security, user, role, backup, and system configuration access.',
            permissions: Object.fromEntries(SERVER_MODULE_LIST.map((m) => [m.key, { ...full }])),
        },
        {
            id: 'supervisor',
            name: 'Supervisor',
            description: 'Manages assigned agents and zones, reviews daily reports and bit change requests.',
            permissions: {
                dashboard: buildRoleActionSet({ view: true }),
                daily_reports: buildRoleActionSet({ view: true, create: true, edit: true, approve: true, reject: true, export: true }),
                bit_subscriptions: buildRoleActionSet({ view: true, create: true, edit: true, export: true }),
                bit_changes: buildRoleActionSet({ view: true, create: true, approve: true, reject: true, export: true }),
                agents: buildRoleActionSet({ view: true, create: true, edit: true }),
                zones: buildRoleActionSet({ view: true }),
                supervisors: buildRoleActionSet({ view: true }),
                reporting: buildRoleActionSet({ view: true, export: true }),
                excel_sync: buildRoleActionSet({ view: true, export: true }),
                audit_logs: buildRoleActionSet({ view: true }),
                settings: buildRoleActionSet({ view: true }),
            },
        },
        {
            id: 'agent',
            name: 'Agent',
            description: 'Submits daily field reports, registers bit subscriptions, records payments, and requests bit changes.',
            permissions: {
                dashboard: buildRoleActionSet({ view: true }),
                daily_reports: buildRoleActionSet({ view: true, create: true, edit: true }),
                bit_subscriptions: buildRoleActionSet({ view: true, create: true, edit: true }),
                bit_changes: buildRoleActionSet({ view: true, create: true }),
                agents: buildRoleActionSet({ view: true }),
                zones: buildRoleActionSet({ view: true }),
                settings: buildRoleActionSet({ view: true }),
            },
        },
        {
            id: 'accountant',
            name: 'Accountant',
            description: 'Read-only financial reporting, collection reconciliation, and authorized export access.',
            permissions: {
                dashboard: buildRoleActionSet({ view: true }),
                daily_reports: buildRoleActionSet({ view: true, export: true }),
                bit_subscriptions: buildRoleActionSet({ view: true, export: true }),
                bit_changes: buildRoleActionSet({ view: true, export: true }),
                agents: buildRoleActionSet({ view: true }),
                zones: buildRoleActionSet({ view: true }),
                reporting: buildRoleActionSet({ view: true, export: true }),
                excel_sync: buildRoleActionSet({ view: true, export: true }),
                audit_logs: buildRoleActionSet({ view: true }),
                settings: buildRoleActionSet({ view: true }),
            },
        },
    ];
}
function makeServerDocId(prefix) {
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    const ts = Date.now().toString(36).toUpperCase();
    return `${prefix}_${ts}_${rand}`;
}
async function getCallerContext(authInfo) {
    if (!authInfo) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    if (!authInfo.token.email_verified) {
        throw new https_1.HttpsError('permission-denied', 'Verified email address required.');
    }
    const email = String(authInfo.token.email ?? '');
    const [userSnap, metaSnap] = await Promise.all([
        db.collection('users').doc(authInfo.uid).get(),
        db.collection('system_metadata').doc('bootstrap').get(),
    ]);
    if (!metaSnap.exists && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
        return {
            uid: authInfo.uid,
            email,
            roleId: 'administrator',
            zoneIds: [],
            isAdmin: true,
        };
    }
    if (!userSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'Caller profile does not exist.');
    }
    const data = userSnap.data() ?? {};
    if (data.isActive !== true || data.recordStatus !== 'active') {
        throw new https_1.HttpsError('permission-denied', 'User account is inactive or deleted.');
    }
    const roleId = String(data.roleId ?? '');
    if (!VALID_ROLES.has(roleId)) {
        throw new https_1.HttpsError('permission-denied', 'Invalid user role.');
    }
    return {
        uid: authInfo.uid,
        email,
        roleId: roleId,
        zoneIds: Array.isArray(data.zoneIds) ? data.zoneIds.map(String) : [],
        isAdmin: roleId === 'administrator',
    };
}
async function assertCallerIsAdmin(authInfo) {
    const ctx = await getCallerContext(authInfo);
    if (!ctx.isAdmin) {
        throw new https_1.HttpsError('permission-denied', 'Administrator privileges required.');
    }
    return ctx;
}
async function assertRolePermission(ctx, moduleKey, action) {
    if (ctx.isAdmin)
        return;
    if (ctx.roleId === 'accountant' && action !== 'view' && action !== 'export') {
        throw new https_1.HttpsError('permission-denied', 'Accountant role is strictly read-only.');
    }
    const roleSnap = await db.collection('roles').doc(ctx.roleId).get();
    if (!roleSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'Assigned role definition was not found.');
    }
    const roleData = roleSnap.data() ?? {};
    if (roleData.recordStatus !== 'active') {
        throw new https_1.HttpsError('permission-denied', 'Assigned role is inactive.');
    }
    const perms = (roleData.permissions ?? {});
    if (perms[moduleKey]?.[action] !== true) {
        throw new https_1.HttpsError('permission-denied', `Permission "${moduleKey}.${action}" is not granted for role ${ctx.roleId}.`);
    }
}
/**
 * Resolves a staff username to its Firebase Auth login email without exposing
 * unauthenticated read access on the /users Firestore collection.
 */
exports.resolveUsername = (0, https_1.onRequest)({ cors: true }, async (req, res) => {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    if (!rawUsername || !/^[a-z0-9_.-]{3,48}$/.test(rawUsername)) {
        res.status(400).json({ error: 'Invalid username format.' });
        return;
    }
    const snap = await db
        .collection('users')
        .where('usernameLower', '==', rawUsername)
        .where('isActive', '==', true)
        .where('recordStatus', '==', 'active')
        .limit(1)
        .get();
    if (snap.empty) {
        res.status(404).json({ error: 'Account not found or inactive.' });
        return;
    }
    const user = snap.docs[0].data();
    res.status(200).json({ email: String(user.email) });
});
/**
 * Checks whether a username is available without leaking any user profiles or emails.
 */
exports.checkUsernameAvailability = (0, https_1.onCall)({ cors: true }, async (request) => {
    if (!request.auth || !request.auth.token.email_verified) {
        throw new https_1.HttpsError('unauthenticated', 'Verified authentication required.');
    }
    const { username, excludeUid } = (request.data ?? {});
    const lower = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_.-]{3,48}$/.test(lower)) {
        throw new https_1.HttpsError('invalid-argument', 'Username must be 3-48 valid characters.');
    }
    const snap = await db
        .collection('users')
        .where('usernameLower', '==', lower)
        .limit(5)
        .get();
    const available = snap.docs.every((d) => Boolean(excludeUid) && d.id === excludeUid);
    return { available };
});
/**
 * One-time transactional bootstrap for the initial Administrator account.
 * Identity (UID and verified email) and role ('administrator') are derived
 * strictly from the verified Firebase Auth ID token — never from client input.
 */
exports.bootstrapInitialAdmin = (0, https_1.onCall)({ cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    if (!request.auth.token.email_verified) {
        throw new https_1.HttpsError('permission-denied', 'Verified email address required for bootstrap.');
    }
    const verifiedEmail = String(request.auth.token.email ?? '').trim();
    if (!verifiedEmail || verifiedEmail.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new https_1.HttpsError('permission-denied', 'Only the authorized bootstrap administrator email may initialize the database.');
    }
    const { fullName, username, organizationName } = (request.data ?? {});
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const usernameLower = cleanUsername.toLowerCase();
    if (!/^[a-z0-9_.-]{3,48}$/.test(usernameLower)) {
        throw new https_1.HttpsError('invalid-argument', 'Admin username must be 3–48 valid characters.');
    }
    const cleanFullName = typeof fullName === 'string' ? fullName.trim().slice(0, 120) : '';
    if (cleanFullName.length < 2) {
        throw new https_1.HttpsError('invalid-argument', 'Administrator full name is required.');
    }
    const cleanOrgName = typeof organizationName === 'string' && organizationName.trim().length > 0
        ? organizationName.trim().slice(0, 120)
        : 'DARS Financial Operations';
    const uid = request.auth.uid;
    await db.runTransaction(async (tx) => {
        const metaRef = db.collection('system_metadata').doc('bootstrap');
        const userRef = db.collection('users').doc(uid);
        const [metaSnap, userSnap] = await Promise.all([tx.get(metaRef), tx.get(userRef)]);
        if (metaSnap.exists) {
            throw new https_1.HttpsError('already-exists', 'System bootstrap has already been completed.');
        }
        if (userSnap.exists) {
            throw new https_1.HttpsError('already-exists', 'Administrator user profile already exists.');
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.set(metaRef, {
            initialized: true,
            schemaVersion: '2.0.0',
            firstAdminUid: uid,
            firstAdminEmail: verifiedEmail,
            appVersion: '2.0.0',
            createdAt: now,
            updatedAt: now,
        });
        tx.set(db.collection('settings').doc('system'), {
            organizationName: cleanOrgName,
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
            username: cleanUsername,
            usernameLower,
            email: verifiedEmail,
            fullName: cleanFullName,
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
        for (const roleDef of buildDefaultRoleDefs()) {
            tx.set(db.collection('roles').doc(roleDef.id), {
                id: roleDef.id,
                name: roleDef.name,
                description: roleDef.description,
                permissions: roleDef.permissions,
                recordStatus: 'active',
                version: 1,
                createdAt: now,
                updatedAt: now,
                createdBy: uid,
                updatedBy: uid,
            });
        }
        for (const mod of SERVER_MODULE_LIST) {
            tx.set(db.collection('permissions').doc(mod.key), {
                moduleKey: mod.key,
                label: mod.label,
                actions: buildRoleActionSet({
                    view: true,
                    create: true,
                    edit: true,
                    delete: true,
                    approve: true,
                    reject: true,
                    export: true,
                    restore: true,
                    manageSettings: true,
                }),
                recordStatus: 'active',
                version: 1,
                createdAt: now,
                updatedAt: now,
                createdBy: uid,
                updatedBy: uid,
            });
        }
        tx.set(db.collection('audit_logs').doc(makeServerDocId('AUD')), {
            userId: uid,
            userEmail: verifiedEmail,
            userRole: 'administrator',
            action: 'SYSTEM_INITIALIZE',
            recordType: 'system_metadata',
            recordRef: 'bootstrap',
            summary: `Initialized fresh DARS 2.0 database and first administrator account (${cleanUsername}).`,
            createdAt: now,
            createdBy: uid,
        });
    });
    return { ok: true, uid, email: verifiedEmail };
});
/**
 * Allows verified Administrators to provision a Firebase Authentication account
 * and matching Firestore user profile atomically.
 */
exports.adminCreateStaffUser = (0, https_1.onCall)({ cors: true }, async (request) => {
    const ctx = await assertCallerIsAdmin(request.auth);
    const { email, password, username, fullName, roleId, zoneIds, supervisorId } = (request.data ?? {});
    if (!email || !password || password.length < 8 || !username || !fullName || !roleId) {
        throw new https_1.HttpsError('invalid-argument', 'Missing required staff fields or weak password.');
    }
    if (!VALID_ROLES.has(roleId)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid roleId.');
    }
    const cleanUsername = username.trim();
    const usernameLower = cleanUsername.toLowerCase();
    if (!/^[a-z0-9_.-]{3,48}$/.test(usernameLower)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid username format.');
    }
    const dupSnap = await db.collection('users').where('usernameLower', '==', usernameLower).limit(1).get();
    if (!dupSnap.empty) {
        throw new https_1.HttpsError('already-exists', 'Username is already taken.');
    }
    const createdUser = await adminAuth.createUser({
        email: email.trim(),
        password,
        displayName: fullName.trim(),
        emailVerified: true,
    });
    const now = firestore_1.FieldValue.serverTimestamp();
    await db.collection('users').doc(createdUser.uid).set({
        uid: createdUser.uid,
        username: cleanUsername,
        usernameLower,
        email: email.trim(),
        fullName: fullName.trim().slice(0, 120),
        roleId,
        zoneIds: Array.isArray(zoneIds) ? zoneIds.map(String).slice(0, 50) : [],
        ...(supervisorId ? { supervisorId: String(supervisorId).slice(0, 128) } : {}),
        isActive: true,
        recordStatus: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: ctx.uid,
        updatedBy: ctx.uid,
    });
    await db.collection('audit_logs').add({
        userId: ctx.uid,
        userEmail: ctx.email,
        userRole: 'administrator',
        action: 'ADMIN_CREATE_STAFF_USER',
        recordType: 'users',
        recordRef: createdUser.uid,
        summary: `Provisioned staff user ${cleanUsername} (${roleId}).`,
        createdAt: now,
        createdBy: ctx.uid,
    });
    return { uid: createdUser.uid };
});
/**
 * Allows verified Administrators to reset a staff user's password securely.
 */
exports.adminResetStaffPassword = (0, https_1.onCall)({ cors: true }, async (request) => {
    const ctx = await assertCallerIsAdmin(request.auth);
    const { targetUid, newPassword } = (request.data ?? {});
    if (!targetUid || !VALID_ID_RE.test(targetUid) || !newPassword || newPassword.length < 8) {
        throw new https_1.HttpsError('invalid-argument', 'Target UID and password (min 8 chars) required.');
    }
    await adminAuth.updateUser(targetUid, { password: newPassword });
    await db.collection('audit_logs').add({
        userId: ctx.uid,
        userEmail: ctx.email,
        userRole: 'administrator',
        action: 'ADMIN_RESET_PASSWORD',
        recordType: 'users',
        recordRef: targetUid,
        summary: `Administrator reset password for user ${targetUid}.`,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
        createdBy: ctx.uid,
    });
    return { ok: true };
});
/**
 * Transactional Bit Payment recording with duplicate idempotencyKey protection,
 * minimum payment validation, zone/ownership enforcement, and atomic balance update.
 */
exports.recordBitPayment = (0, https_1.onCall)({ cors: true }, async (request) => {
    const ctx = await getCallerContext(request.auth);
    if (ctx.roleId === 'accountant') {
        throw new https_1.HttpsError('permission-denied', 'Accountants have read-only access.');
    }
    await assertRolePermission(ctx, 'bit_subscriptions', 'edit');
    const { subscriptionId, amountMinor, paymentDate, paymentMethod, receiptRef, notes, idempotencyKey, } = (request.data ?? {});
    if (!subscriptionId || !VALID_ID_RE.test(subscriptionId)) {
        throw new https_1.HttpsError('invalid-argument', 'Valid subscriptionId is required.');
    }
    if (typeof amountMinor !== 'number' || !Number.isInteger(amountMinor) || amountMinor <= 0) {
        throw new https_1.HttpsError('invalid-argument', 'amountMinor must be a positive integer.');
    }
    if (!paymentDate || !VALID_DATE_RE.test(paymentDate)) {
        throw new https_1.HttpsError('invalid-argument', 'paymentDate must be YYYY-MM-DD.');
    }
    if (!paymentMethod || !VALID_PAYMENT_METHODS.has(paymentMethod)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid paymentMethod.');
    }
    const cleanKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    if (!/^[a-zA-Z0-9_:-]{3,160}$/.test(cleanKey)) {
        throw new https_1.HttpsError('invalid-argument', 'Valid idempotencyKey is required.');
    }
    const cleanReceipt = typeof receiptRef === 'string' ? receiptRef.trim().slice(0, 64) : '';
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 500) : '';
    const result = await db.runTransaction(async (tx) => {
        const settingsRef = db.collection('settings').doc('system');
        const subRef = db.collection('bit_subscriptions').doc(subscriptionId);
        const dupQuery = db
            .collection('bit_payments')
            .where('idempotencyKey', '==', cleanKey)
            .limit(1);
        const [settingsSnap, subSnap, dupSnap] = await Promise.all([
            tx.get(settingsRef),
            tx.get(subRef),
            tx.get(dupQuery),
        ]);
        if (!dupSnap.empty) {
            throw new https_1.HttpsError('already-exists', 'Duplicate payment rejected: a payment with this idempotencyKey already exists.');
        }
        if (!subSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Bit subscription not found.');
        }
        const sub = subSnap.data() ?? {};
        if (sub.recordStatus !== 'active' || sub.status === 'Cancelled') {
            throw new https_1.HttpsError('failed-precondition', 'Cannot record payment on inactive or cancelled subscription.');
        }
        const minPaymentMinor = Number(settingsSnap.data()?.bitMinPaymentMinor ?? 0);
        if (amountMinor < minPaymentMinor) {
            throw new https_1.HttpsError('invalid-argument', `Payment must be at least ${minPaymentMinor} pesewas.`);
        }
        const agentId = String(sub.agentId ?? '');
        const zoneId = String(sub.zoneId ?? '');
        const agentSnap = await tx.get(db.collection('agents').doc(agentId));
        const agent = agentSnap.data() ?? {};
        const resolvedSupervisorId = String(sub.supervisorId ?? agent.supervisorId ?? '');
        const resolvedAgentUserId = String(sub.agentUserId ?? agent.userId ?? '');
        if (!ctx.isAdmin) {
            if (!ctx.zoneIds.includes(zoneId)) {
                throw new https_1.HttpsError('permission-denied', 'Subscription is outside your assigned zones.');
            }
            if (ctx.roleId === 'supervisor' && resolvedSupervisorId !== ctx.uid) {
                throw new https_1.HttpsError('permission-denied', 'Subscription is not assigned to you as supervisor.');
            }
            if (ctx.roleId === 'agent' && resolvedAgentUserId !== ctx.uid) {
                throw new https_1.HttpsError('permission-denied', 'Subscription is not assigned to your agent account.');
            }
        }
        const expectedMinor = Number(sub.expectedAmountMinor ?? 0);
        const currentPaidMinor = Number(sub.paidAmountMinor ?? 0);
        const nextPaidMinor = currentPaidMinor + amountMinor;
        const nextOutstandingMinor = Math.max(0, expectedMinor - nextPaidMinor);
        const nextStatus = nextOutstandingMinor === 0 && expectedMinor > 0 ? 'Completed' : String(sub.status ?? 'Active');
        const nextVersion = Number(sub.version ?? 1) + 1;
        const paymentId = makeServerDocId('PAY');
        const now = firestore_1.FieldValue.serverTimestamp();
        tx.set(db.collection('bit_payments').doc(paymentId), {
            subscriptionId,
            subscriptionRef: String(sub.subscriptionRef ?? ''),
            agentId,
            ...(resolvedAgentUserId ? { agentUserId: resolvedAgentUserId } : {}),
            zoneId,
            ...(resolvedSupervisorId ? { supervisorId: resolvedSupervisorId } : {}),
            amountMinor,
            paymentDate,
            paymentMethod,
            receiptRef: cleanReceipt,
            ...(cleanNotes ? { notes: cleanNotes } : {}),
            idempotencyKey: cleanKey,
            recordStatus: 'active',
            version: 1,
            createdAt: now,
            updatedAt: now,
            createdBy: ctx.uid,
            updatedBy: ctx.uid,
        });
        tx.update(subRef, {
            paidAmountMinor: nextPaidMinor,
            outstandingBalanceMinor: nextOutstandingMinor,
            status: nextStatus,
            version: nextVersion,
            updatedAt: now,
            updatedBy: ctx.uid,
        });
        const auditRef = db.collection('audit_logs').doc(makeServerDocId('AUD'));
        tx.set(auditRef, {
            userId: ctx.uid,
            userEmail: ctx.email,
            userRole: ctx.roleId,
            action: 'RECORD_BIT_PAYMENT',
            recordType: 'bit_payments',
            recordRef: String(sub.subscriptionRef ?? paymentId),
            summary: `Recorded bit payment of ${amountMinor} pesewas (${paymentMethod}) on ${String(sub.subscriptionRef ?? subscriptionId)}.`,
            afterSummary: `paid=${nextPaidMinor}, outstanding=${nextOutstandingMinor}, status=${nextStatus}`,
            createdAt: now,
            createdBy: ctx.uid,
        });
        return {
            paymentId,
            paidAmountMinor: nextPaidMinor,
            outstandingBalanceMinor: nextOutstandingMinor,
            status: nextStatus,
            version: nextVersion,
        };
    });
    return result;
});
/**
 * Transactional Bit Change review workflow ('approve' | 'reject' | 'reverse').
 * Prevents Supervisor self-approval, enforces zone/ownership and dynamic role
 * permissions, archives immutable bit_previous_history, and updates subscription
 * balances safely.
 */
exports.reviewBitChange = (0, https_1.onCall)({ cors: true }, async (request) => {
    const ctx = await getCallerContext(request.auth);
    if (ctx.roleId === 'accountant' || ctx.roleId === 'agent') {
        throw new https_1.HttpsError('permission-denied', 'Insufficient role privileges to review bit changes.');
    }
    const { changeId, decision, reason } = (request.data ?? {});
    if (!changeId || !VALID_ID_RE.test(changeId)) {
        throw new https_1.HttpsError('invalid-argument', 'Valid changeId is required.');
    }
    if (decision !== 'approve' && decision !== 'reject' && decision !== 'reverse') {
        throw new https_1.HttpsError('invalid-argument', 'Decision must be approve, reject, or reverse.');
    }
    const requiredAction = decision === 'approve' ? 'approve' : decision === 'reject' ? 'reject' : 'restore';
    await assertRolePermission(ctx, 'bit_changes', requiredAction);
    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
    if ((decision === 'reject' || decision === 'reverse') && cleanReason.length < 3) {
        throw new https_1.HttpsError('invalid-argument', 'A reason of at least 3 characters is required.');
    }
    const result = await db.runTransaction(async (tx) => {
        const changeRef = db.collection('bit_changes').doc(changeId);
        const changeSnap = await tx.get(changeRef);
        if (!changeSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Bit change request not found.');
        }
        const change = changeSnap.data() ?? {};
        if (change.recordStatus !== 'active') {
            throw new https_1.HttpsError('failed-precondition', 'Bit change record is deleted.');
        }
        const subId = String(change.subscriptionId ?? '');
        const subRef = db.collection('bit_subscriptions').doc(subId);
        const subSnap = await tx.get(subRef);
        if (!subSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Referenced bit subscription not found.');
        }
        const sub = subSnap.data() ?? {};
        if (!ctx.isAdmin) {
            if (!ctx.zoneIds.includes(String(change.zoneId ?? ''))) {
                throw new https_1.HttpsError('permission-denied', 'Bit change is outside your assigned zones.');
            }
            if (String(change.supervisorId ?? '') !== ctx.uid) {
                throw new https_1.HttpsError('permission-denied', 'Bit change is not assigned to you as supervisor.');
            }
            if (String(change.createdBy ?? '') === ctx.uid || String(change.agentUserId ?? '') === ctx.uid) {
                throw new https_1.HttpsError('permission-denied', 'Supervisors cannot approve or review their own requests.');
            }
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        const nowIso = new Date().toISOString();
        const nextChangeVersion = Number(change.version ?? 1) + 1;
        if (decision === 'reject') {
            if (change.approvalStatus !== 'Pending') {
                throw new https_1.HttpsError('failed-precondition', 'Only Pending changes can be rejected.');
            }
            tx.update(changeRef, {
                approvalStatus: 'Rejected',
                reviewedBy: ctx.uid,
                reviewedAt: nowIso,
                rejectionReason: cleanReason,
                version: nextChangeVersion,
                updatedAt: now,
                updatedBy: ctx.uid,
            });
            tx.set(db.collection('audit_logs').doc(makeServerDocId('AUD')), {
                userId: ctx.uid,
                userEmail: ctx.email,
                userRole: ctx.roleId,
                action: 'REJECT_BIT_CHANGE',
                recordType: 'bit_changes',
                recordRef: String(change.changeRef ?? changeId),
                summary: `Rejected bit change ${String(change.changeRef ?? changeId)}. Reason: ${cleanReason}`,
                createdAt: now,
                createdBy: ctx.uid,
            });
            return { ok: true, approvalStatus: 'Rejected' };
        }
        if (decision === 'approve' && change.approvalStatus !== 'Pending') {
            throw new https_1.HttpsError('failed-precondition', 'Only Pending changes can be approved.');
        }
        if (decision === 'reverse' && change.approvalStatus !== 'Approved') {
            throw new https_1.HttpsError('failed-precondition', 'Only Approved changes can be reversed.');
        }
        const targetDetails = (decision === 'approve' ? change.newDetails : change.previousDetails);
        const targetAgentId = String(targetDetails?.agentId ?? sub.agentId ?? '');
        const targetZoneId = String(targetDetails?.zoneId ?? sub.zoneId ?? '');
        const targetPlanName = String(targetDetails?.planName ?? sub.planName ?? '').trim().slice(0, 80);
        const targetStatus = String(targetDetails?.status ?? sub.status ?? 'Active');
        const targetExpectedMinor = Number(targetDetails?.expectedAmountMinor ?? sub.expectedAmountMinor ?? 0);
        if (!VALID_ID_RE.test(targetAgentId) || !VALID_ID_RE.test(targetZoneId)) {
            throw new https_1.HttpsError('invalid-argument', 'Target agentId or zoneId is invalid.');
        }
        if (!Number.isInteger(targetExpectedMinor) || targetExpectedMinor < 0) {
            throw new https_1.HttpsError('invalid-argument', 'Target expectedAmountMinor must be a non-negative integer.');
        }
        if (!VALID_SUB_STATUSES.has(targetStatus)) {
            throw new https_1.HttpsError('invalid-argument', 'Target subscription status is invalid.');
        }
        const [targetAgentSnap, targetZoneSnap] = await Promise.all([
            tx.get(db.collection('agents').doc(targetAgentId)),
            tx.get(db.collection('zones').doc(targetZoneId)),
        ]);
        if (!targetAgentSnap.exists || targetAgentSnap.data()?.recordStatus !== 'active') {
            throw new https_1.HttpsError('failed-precondition', 'Target agent does not exist or is inactive.');
        }
        if (!targetZoneSnap.exists || targetZoneSnap.data()?.recordStatus !== 'active') {
            throw new https_1.HttpsError('failed-precondition', 'Target zone does not exist or is inactive.');
        }
        const targetAgent = targetAgentSnap.data() ?? {};
        if (String(targetAgent.zoneId ?? '') !== targetZoneId) {
            throw new https_1.HttpsError('failed-precondition', 'Target agent does not belong to target zone.');
        }
        const resolvedAgentUserId = String(targetAgent.userId ?? '');
        const resolvedSupervisorId = String(targetAgent.supervisorId ?? '');
        const paidMinor = Number(sub.paidAmountMinor ?? 0);
        const nextOutstandingMinor = Math.max(0, targetExpectedMinor - paidMinor);
        if (decision === 'approve') {
            tx.set(db.collection('bit_previous_history').doc(makeServerDocId('BPH')), {
                subscriptionId: sub.id ?? subId,
                changeId,
                zoneId: String(sub.zoneId ?? ''),
                snapshot: {
                    planName: sub.planName ?? '',
                    expectedAmountMinor: Number(sub.expectedAmountMinor ?? 0),
                    paidAmountMinor: paidMinor,
                    outstandingBalanceMinor: Number(sub.outstandingBalanceMinor ?? 0),
                    agentId: sub.agentId ?? '',
                    zoneId: sub.zoneId ?? '',
                    status: sub.status ?? 'Active',
                },
                recordedBy: ctx.uid,
                createdAt: now,
                createdBy: ctx.uid,
            });
        }
        tx.update(subRef, {
            planName: targetPlanName,
            expectedAmountMinor: targetExpectedMinor,
            outstandingBalanceMinor: nextOutstandingMinor,
            agentId: targetAgentId,
            agentUserId: resolvedAgentUserId,
            zoneId: targetZoneId,
            supervisorId: resolvedSupervisorId,
            status: targetStatus,
            version: Number(sub.version ?? 1) + 1,
            updatedAt: now,
            updatedBy: ctx.uid,
        });
        if (decision === 'approve') {
            tx.update(changeRef, {
                approvalStatus: 'Approved',
                reviewedBy: ctx.uid,
                reviewedAt: nowIso,
                version: nextChangeVersion,
                updatedAt: now,
                updatedBy: ctx.uid,
            });
        }
        else {
            tx.update(changeRef, {
                approvalStatus: 'Reversed',
                reversalReason: cleanReason,
                reversedBy: ctx.uid,
                reversedAt: nowIso,
                version: nextChangeVersion,
                updatedAt: now,
                updatedBy: ctx.uid,
            });
        }
        tx.set(db.collection('audit_logs').doc(makeServerDocId('AUD')), {
            userId: ctx.uid,
            userEmail: ctx.email,
            userRole: ctx.roleId,
            action: decision === 'approve' ? 'APPROVE_BIT_CHANGE' : 'REVERSE_BIT_CHANGE',
            recordType: 'bit_changes',
            recordRef: String(change.changeRef ?? changeId),
            summary: decision === 'approve'
                ? `Approved bit change ${String(change.changeRef ?? changeId)} on ${String(change.subscriptionRef ?? subId)} and archived prior snapshot.`
                : `Reversed approved bit change ${String(change.changeRef ?? changeId)}. Reason: ${cleanReason}`,
            beforeSummary: JSON.stringify(change.previousDetails ?? {}),
            afterSummary: JSON.stringify(change.newDetails ?? {}),
            createdAt: now,
            createdBy: ctx.uid,
        });
        return {
            ok: true,
            approvalStatus: decision === 'approve' ? 'Approved' : 'Reversed',
        };
    });
    return result;
});
/**
 * Scheduled daily operational snapshot backup at 02:00 UTC when configured.
 */
exports.scheduledDailyBackup = (0, scheduler_1.onSchedule)('every day 02:00', async () => {
    const settingsSnap = await db.collection('settings').doc('system').get();
    if (!settingsSnap.exists)
        return;
    const settingsData = settingsSnap.data() ?? {};
    if (settingsData.backupSchedule !== 'Daily')
        return;
    const collections = [
        'zones',
        'agents',
        'supervisor_assignments',
        'daily_reports',
        'bit_subscriptions',
        'bit_payments',
        'bit_changes',
        'bit_previous_history',
    ];
    const payload = {};
    const recordCounts = {};
    let totalRecords = 0;
    for (const col of collections) {
        const snap = await db.collection(col).get();
        payload[col] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        recordCounts[col] = payload[col].length;
        totalRecords += payload[col].length;
    }
    const hash = crypto
        .createHash('sha256')
        .update(JSON.stringify(payload))
        .digest('hex')
        .slice(0, 16);
    const backupRef = `BKP-AUTO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
    await db.collection('backup_history').add({
        backupRef,
        backupType: 'Scheduled',
        checksum: `SHA256-${hash}-${totalRecords}`,
        totalRecords,
        recordCounts,
        payload,
        status: 'Verified',
        createdAt: firestore_1.FieldValue.serverTimestamp(),
        createdBy: 'system-scheduler',
    });
});
//# sourceMappingURL=index.js.map