import React, { useState } from 'react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  googleProvider,
  IS_FIREBASE_CONFIGURED,
} from '../services/firebase';
import { initializeFreshDatabase, writeAuditLog } from '../services/darsService';
import {
  FunctionsNotConfiguredError,
  isFunctionsConfigured,
  resolveEmailForUsername,
} from '../services/functionsClient';
import { useDars } from '../context/DarsContext';

export function AuthScreen() {
  const {
    firebaseUser,
    isBootstrappedAdmin,
    userProfile,
    systemMetadata,
    connectionOk,
    dataLoadError,
    theme,
    setTheme,
    refreshAllData,
    logoutUser,
    notify,
  } = useDars();

  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Client-side rate limit guard for repeated failed logins
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntilMs, setLockedUntilMs] = useState<number | null>(null);

  // First-admin onboarding state (when system_metadata/bootstrap is not initialized)
  const [orgName, setOrgName] = useState('DARS Financial Operations');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminFullName, setAdminFullName] = useState(
    firebaseUser?.displayName || 'System Administrator'
  );
  const [requestUsername, setRequestUsername] = useState('');
  const [requestFullName, setRequestFullName] = useState('');

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!IS_FIREBASE_CONFIGURED) {
      setErrorMsg(
        'Connect your new dedicated Firebase project in firebase-applet-config.json (or VITE_FIREBASE_* variables) before signing in.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await writeAuditLog({
        action: 'LOGIN_GOOGLE',
        recordType: 'auth',
        recordRef: cred.user.uid,
        summary: `Authenticated via Google Sign-In (${cred.user.email ?? cred.user.uid}).`,
        bestEffort: true,
      }).catch(() => {});
      await refreshAllData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!IS_FIREBASE_CONFIGURED) {
      setErrorMsg(
        'Connect your new dedicated Firebase project in firebase-applet-config.json (or VITE_FIREBASE_* variables) before signing in.'
      );
      return;
    }

    if (lockedUntilMs && Date.now() < lockedUntilMs) {
      const secs = Math.ceil((lockedUntilMs - Date.now()) / 1000);
      setErrorMsg(`Too many failed attempts. Please wait ${secs}s before trying again.`);
      return;
    }

    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setErrorMsg('Enter your email or username and password.');
      return;
    }

    setSubmitting(true);
    try {
      let loginEmail = trimmed;
      if (!trimmed.includes('@')) {
        try {
          loginEmail = await resolveEmailForUsername(trimmed);
        } catch (lookupErr) {
          if (lookupErr instanceof FunctionsNotConfiguredError) {
            setErrorMsg(
              'Username lookup requires the deployed Cloud Function endpoint (VITE_FUNCTIONS_BASE_URL). Please sign in with your registered email address or Google account.'
            );
          } else {
            setErrorMsg(
              lookupErr instanceof Error
                ? lookupErr.message
                : 'Unable to resolve username.'
            );
          }
          setSubmitting(false);
          return;
        }
      }

      const cred = await signInWithEmailAndPassword(auth, loginEmail, password);
      setFailedAttempts(0);
      setLockedUntilMs(null);
      await writeAuditLog({
        action: 'LOGIN_PASSWORD',
        recordType: 'auth',
        recordRef: cred.user.uid,
        summary: `Authenticated via Email/Password (${loginEmail}).`,
        bestEffort: true,
      }).catch(() => {});
      await refreshAllData();
    } catch (err) {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      if (nextFails >= 5) {
        setLockedUntilMs(Date.now() + 60_000);
      }
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      if (raw.includes('operation-not-allowed')) {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Use Google Sign-In below or enable Email/Password in Firebase Console.'
        );
      } else {
        setErrorMsg('Invalid email or password. Repeated failures temporarily lock sign-in.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!IS_FIREBASE_CONFIGURED) {
      setErrorMsg(
        'Connect your new dedicated Firebase project in firebase-applet-config.json (or VITE_FIREBASE_* variables) before sending reset links.'
      );
      return;
    }
    const email = resetEmail.trim();
    if (!email || !email.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setInfoMsg(`Password reset instructions sent to ${email} if an account exists.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send reset email.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitializeDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg(null);
    if (!firebaseUser.emailVerified) {
      setErrorMsg('Your email address must be verified before initializing the database.');
      return;
    }
    if ((firebaseUser.email ?? '').toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      setErrorMsg(
        `Only the authorized primary administrator (${BOOTSTRAPPED_ADMIN_EMAIL}) can initialize the system.`
      );
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{3,48}$/.test(adminUsername.trim())) {
      setErrorMsg('Admin username must be 3–48 characters (letters, numbers, _, ., -).');
      return;
    }
    if (adminFullName.trim().length < 2) {
      setErrorMsg('Full name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await initializeFreshDatabase({
        fullName: adminFullName.trim(),
        username: adminUsername.trim(),
        organizationName: orgName.trim(),
      });
      notify('success', 'Fresh DARS 2.0 database initialized.');
      await refreshAllData();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Initialization failed.';
      if (raw.includes('already been initialized') || raw.includes('already exists')) {
        setInfoMsg('Database bootstrap was already completed. Refreshing workspace...');
        await refreshAllData();
      } else if (raw.includes('Missing or insufficient permissions') || raw.includes('permission-denied')) {
        setErrorMsg(
          `Bootstrap write denied by Firestore security rules on "${FIREBASE_PROJECT_ID}". Ensure updated firestore.rules are deployed to ${FIREBASE_PROJECT_ID} and your account (${firebaseUser.email}) is email-verified.`
        );
      } else {
        setErrorMsg(raw);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfRegistrationRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (!systemMetadata?.initialized) {
      setErrorMsg('System bootstrap must be completed by the primary administrator first.');
      return;
    }
    if (!firebaseUser.emailVerified) {
      setErrorMsg(
        'Your email address must be verified before submitting an activation request. Check your inbox or click Resend Verification Email.'
      );
      return;
    }
    const uname = requestUsername.trim();
    if (!/^[a-zA-Z0-9_.-]{3,48}$/.test(uname)) {
      setErrorMsg('Username must be 3–48 characters (letters, numbers, _, ., -).');
      return;
    }
    if (requestFullName.trim().length < 2) {
      setErrorMsg('Full name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid), {
        uid: firebaseUser.uid,
        username: uname,
        usernameLower: uname.toLowerCase(),
        email: firebaseUser.email ?? '',
        fullName: requestFullName.trim(),
        roleId: 'agent',
        zoneIds: [],
        isActive: false,
        recordStatus: 'active',
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: firebaseUser.uid,
        updatedBy: firebaseUser.uid,
      });
      notify('info', 'Account profile submitted for Administrator activation.');
      await refreshAllData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit profile.');
    } finally {
      setSubmitting(false);
    }
  };

  // Signed-in state when Firestore access fails (e.g. rules not yet deployed to dars-2-db)
  if (firebaseUser && dataLoadError) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-rose-700 dark:text-rose-400">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-bold">Database Access Blocked</h1>
            </div>
            <button
              type="button"
              onClick={logoutUser}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0"
            >
              Sign out
            </button>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {dataLoadError}
          </p>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Deploy Security Rules &amp; Indexes to <span className="font-mono">{FIREBASE_PROJECT_ID}</span>
            </div>
            <pre className="font-mono text-[11px] overflow-x-auto text-slate-800 dark:text-slate-200">
              firebase deploy --only firestore:rules,firestore:indexes
            </pre>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => refreshAllData()}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Signed-in states needing onboarding or pending activation
  if (firebaseUser && !systemMetadata?.initialized) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Fresh Start Onboarding
              </p>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                Initialize DARS 2.0 Database
              </h1>
            </div>
            <button
              type="button"
              onClick={logoutUser}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0"
            >
              Sign out
            </button>
          </div>

          {!isBootstrappedAdmin ? (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-800 dark:text-amber-300 space-y-2">
              <p className="font-semibold">Administrator Initialization Required</p>
              <p>
                Signed in as <span className="font-mono">{firebaseUser.email}</span>. The fresh database has not been initialized yet. Sign in with the primary administrator account (<span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) with a verified email to initialize system roles, settings, and the first administrator record.
              </p>
            </div>
          ) : (
            <form onSubmit={handleInitializeDatabase} className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                This provisions the four initial roles (Administrator, Supervisor, Agent, Accountant), default GHS financial configuration, and your Administrator profile with zero demonstration records.
              </p>
              <div>
                <label
                  htmlFor="init-org-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Organization Name
                </label>
                <input
                  id="init-org-name"
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="init-admin-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Administrator Full Name
                  </label>
                  <input
                    id="init-admin-name"
                    type="text"
                    required
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="init-admin-username"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Administrator Username
                  </label>
                  <input
                    id="init-admin-username"
                    type="text"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              {errorMsg && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Initializing...' : 'Initialize Fresh Production Database'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (
    firebaseUser &&
    systemMetadata?.initialized &&
    !isBootstrappedAdmin &&
    (!firebaseUser.emailVerified || !userProfile || !userProfile.isActive || userProfile.recordStatus !== 'active')
  ) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {!firebaseUser.emailVerified ? 'Email Verification Required' : 'Account Pending Activation'}
            </h1>
            <button
              type="button"
              onClick={logoutUser}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
            >
              Sign out
            </button>
          </div>
          {!firebaseUser.emailVerified && userProfile ? (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-800 dark:text-amber-300 space-y-3">
              <p className="font-medium">Verify your email address to continue</p>
              <p>
                Signed in as <span className="font-mono">{firebaseUser.email}</span>. Firestore security rules require a verified email before loading workspace records.
              </p>
              {infoMsg && <p className="text-emerald-700 dark:text-emerald-400">{infoMsg}</p>}
              {errorMsg && <p className="text-rose-600 dark:text-rose-400">{errorMsg}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setErrorMsg(null);
                    setInfoMsg(null);
                    try {
                      await sendEmailVerification(firebaseUser);
                      setInfoMsg('Verification email sent. Check your inbox.');
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Unable to send verification email.'
                      );
                    }
                  }}
                  className="px-2.5 py-1.5 rounded border border-amber-400 dark:border-amber-700 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setErrorMsg(null);
                    await firebaseUser.reload();
                    await refreshAllData();
                  }}
                  className="px-2.5 py-1.5 rounded bg-slate-900 dark:bg-emerald-600 text-white font-medium"
                >
                  Refresh Verification Status
                </button>
              </div>
            </div>
          ) : !userProfile ? (
            <form onSubmit={handleSelfRegistrationRequest} className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Your authentication account (<span className="font-mono">{firebaseUser.email}</span>) does not have an active DARS 2.0 user profile yet. Submit your details for Administrator approval.
              </p>
              {!firebaseUser.emailVerified && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                  <p className="font-medium">Email Verification Required</p>
                  <p>
                    Verify your email address before requesting activation. Once verified, refresh your status below.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={async () => {
                        setErrorMsg(null);
                        setInfoMsg(null);
                        try {
                          await sendEmailVerification(firebaseUser);
                          setInfoMsg('Verification email sent. Check your inbox.');
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error ? err.message : 'Unable to send verification email.'
                          );
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-amber-400 dark:border-amber-700 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    >
                      Resend Verification Email
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={async () => {
                        setErrorMsg(null);
                        await firebaseUser.reload();
                        await refreshAllData();
                      }}
                      className="px-2.5 py-1 rounded bg-slate-900 dark:bg-emerald-600 text-white font-medium"
                    >
                      Refresh Verification Status
                    </button>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="req-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  id="req-fullname"
                  type="text"
                  required
                  value={requestFullName}
                  onChange={(e) => setRequestFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="req-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Requested Username
                </label>
                <input
                  id="req-username"
                  type="text"
                  required
                  value={requestUsername}
                  onChange={(e) => setRequestUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              {infoMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400">{infoMsg}</p>}
              {errorMsg && <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>}
              <button
                type="submit"
                disabled={submitting || !firebaseUser.emailVerified}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Activation Request'}
              </button>
            </form>
          ) : (
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <p>
                Profile <span className="font-mono font-medium">{userProfile.username}</span> is currently inactive or deactivated. Contact an Administrator to activate your account and assign your role and zone.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            DARS 2.0
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="lg:col-span-5 bg-slate-900 dark:bg-slate-950 text-white p-8 flex flex-col justify-between space-y-8">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-emerald-400 text-xs font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Daily Agent Reporting System</span>
              </div>
              <h1 className="text-2xl font-bold leading-tight text-balance">
                Secure field operations and financial reporting
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                Centralized Cloud Firestore synchronization, precision GHS ledger tracking, role-based access enforcement, and offline resilience across web and Windows desktop.
              </p>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-5 text-xs text-slate-400">
              <div className="flex items-center justify-between">
                <span>Project</span>
                <span className="font-mono text-slate-200 truncate max-w-[170px]" title={FIREBASE_PROJECT_ID}>
                  {IS_FIREBASE_CONFIGURED ? FIREBASE_PROJECT_ID : 'Awaiting New Project'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Database</span>
                <span className="font-mono text-slate-200 truncate max-w-[170px]" title={FIRESTORE_DATABASE_ID}>
                  {FIRESTORE_DATABASE_ID}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Connectivity</span>
                <span
                  className={
                    !IS_FIREBASE_CONFIGURED
                      ? 'text-amber-400 font-medium'
                      : connectionOk
                        ? 'text-emerald-400 font-medium'
                        : 'text-amber-400 font-medium'
                  }
                >
                  {!IS_FIREBASE_CONFIGURED
                    ? 'Awaiting Project Config'
                    : connectionOk
                      ? 'Firebase Ready'
                      : 'Offline Mode'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 p-8 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {mode === 'login' ? 'Sign in to DARS 2.0' : 'Reset your password'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {mode === 'login'
                    ? 'Authenticate using your Google workspace account or email credentials.'
                    : 'Receive a secure Firebase password reset link by email.'}
                </p>
              </div>
            </div>

            {!IS_FIREBASE_CONFIGURED && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                <div className="font-semibold">
                  Dedicated Firebase Project Required (Option B)
                </div>
                <p className="leading-relaxed">
                  Shared legacy project connections are disabled. Update{' '}
                  <span className="font-mono">firebase-applet-config.json</span> (or{' '}
                  <span className="font-mono">VITE_FIREBASE_*</span>) and{' '}
                  <span className="font-mono">.firebaserc</span> with your new dedicated Firebase project details to activate authentication and Firestore.
                </p>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {mode === 'login' ? (
              <div className="space-y-5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Continue with Google Account
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="shrink mx-3 text-xs text-slate-400">
                    {isFunctionsConfigured() ? 'or email / username' : 'or email credentials'}
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>

                <form onSubmit={handleEmailPasswordLogin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isFunctionsConfigured() ? 'Email or Username' : 'Email Address'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        id="login-identifier"
                        type="text"
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="staff@organization.com"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setInfoMsg(null);
                          setMode('reset');
                        }}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        id="login-password"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                  >
                    {submitting ? 'Authenticating...' : 'Sign in with Credentials'}
                  </button>
                </form>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Registered Email Address
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="staff@organization.com"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    {submitting ? 'Sending...' : 'Send Reset Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setMode('login');
                    }}
                    className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="py-4 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
        DARS 2.0 · Daily Agent Reporting System · Currency: GHS
      </footer>
    </div>
  );
}
