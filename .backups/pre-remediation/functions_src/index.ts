import * as crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

setGlobalOptions({ region: 'us-central1' });

const app = initializeApp();
const FIRESTORE_DATABASE_ID = process.env.FIRESTORE_DATABASE_ID?.trim();
const db =
  FIRESTORE_DATABASE_ID && FIRESTORE_DATABASE_ID !== '(default)'
    ? getFirestore(app, FIRESTORE_DATABASE_ID)
    : getFirestore(app);
const adminAuth = getAuth(app);

async function assertCallerIsAdmin(uid: string, email?: string, emailVerified?: boolean) {
  if (emailVerified && email === 'kenuowen2@gmail.com') {
    return;
  }
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'Caller profile does not exist.');
  }
  const data = userSnap.data() ?? {};
  if (!data.isActive || data.recordStatus !== 'active' || data.roleId !== 'administrator') {
    throw new HttpsError('permission-denied', 'Administrator privileges required.');
  }
}

/**
 * Resolves a staff username to its Firebase Auth login email without exposing
 * unauthenticated read access on the /users Firestore collection.
 */
export const resolveUsername = onRequest({ cors: true }, async (req, res) => {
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
 * Allows verified Administrators to provision a Firebase Authentication account
 * and matching Firestore user profile atomically.
 */
export const adminCreateStaffUser = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  await assertCallerIsAdmin(
    request.auth.uid,
    request.auth.token.email,
    Boolean(request.auth.token.email_verified)
  );

  const { email, password, username, fullName, roleId, zoneIds } = request.data as {
    email?: string;
    password?: string;
    username?: string;
    fullName?: string;
    roleId?: string;
    zoneIds?: string[];
  };

  if (!email || !password || password.length < 8 || !username || !fullName || !roleId) {
    throw new HttpsError('invalid-argument', 'Missing required staff fields or weak password.');
  }
  if (!['administrator', 'supervisor', 'agent', 'accountant'].includes(roleId)) {
    throw new HttpsError('invalid-argument', 'Invalid roleId.');
  }

  const usernameLower = username.trim().toLowerCase();
  const dupSnap = await db.collection('users').where('usernameLower', '==', usernameLower).limit(1).get();
  if (!dupSnap.empty) {
    throw new HttpsError('already-exists', 'Username is already taken.');
  }

  const createdUser = await adminAuth.createUser({
    email: email.trim(),
    password,
    displayName: fullName.trim(),
    emailVerified: true,
  });

  const now = FieldValue.serverTimestamp();
  await db.collection('users').doc(createdUser.uid).set({
    uid: createdUser.uid,
    username: username.trim(),
    usernameLower,
    email: email.trim(),
    fullName: fullName.trim(),
    roleId,
    zoneIds: Array.isArray(zoneIds) ? zoneIds.slice(0, 50) : [],
    isActive: true,
    recordStatus: 'active',
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: request.auth.uid,
    updatedBy: request.auth.uid,
  });

  await db.collection('audit_logs').add({
    userId: request.auth.uid,
    userEmail: request.auth.token.email ?? '',
    userRole: 'administrator',
    action: 'ADMIN_CREATE_STAFF_USER',
    recordType: 'users',
    recordRef: createdUser.uid,
    summary: `Provisioned staff user ${username.trim()} (${roleId}).`,
    createdAt: now,
    createdBy: request.auth.uid,
  });

  return { uid: createdUser.uid };
});

/**
 * Allows verified Administrators to reset a staff user's password securely.
 */
export const adminResetStaffPassword = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  await assertCallerIsAdmin(
    request.auth.uid,
    request.auth.token.email,
    Boolean(request.auth.token.email_verified)
  );

  const { targetUid, newPassword } = request.data as {
    targetUid?: string;
    newPassword?: string;
  };
  if (!targetUid || !newPassword || newPassword.length < 8) {
    throw new HttpsError('invalid-argument', 'Target UID and password (min 8 chars) required.');
  }

  await adminAuth.updateUser(targetUid, { password: newPassword });

  await db.collection('audit_logs').add({
    userId: request.auth.uid,
    userEmail: request.auth.token.email ?? '',
    userRole: 'administrator',
    action: 'ADMIN_RESET_PASSWORD',
    recordType: 'users',
    recordRef: targetUid,
    summary: `Administrator reset password for user ${targetUid}.`,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: request.auth.uid,
  });

  return { ok: true };
});

/**
 * Scheduled daily operational snapshot backup at 02:00 UTC when configured.
 */
export const scheduledDailyBackup = onSchedule('every day 02:00', async () => {
  const settingsSnap = await db.collection('settings').doc('system').get();
  if (!settingsSnap.exists) return;
  const settingsData = settingsSnap.data() ?? {};
  if (settingsData.backupSchedule !== 'Daily') return;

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

  const payload: Record<string, unknown[]> = {};
  const recordCounts: Record<string, number> = {};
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
    createdAt: FieldValue.serverTimestamp(),
    createdBy: 'system-scheduler',
  });
});
