import React, { useEffect, useState } from 'react';
import { updatePassword } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { KeyRound, User, X } from 'lucide-react';
import { auth, db } from '../services/firebase';
import { checkUsernameUnique, writeAuditLog } from '../services/darsService';
import { FunctionsNotConfiguredError } from '../services/functionsClient';
import { useDars } from '../context/DarsContext';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
}

export function AccountModal({ open, onClose }: AccountModalProps) {
  const { firebaseUser, userProfile, isBootstrappedAdmin, refreshAllData, notify } = useDars();
  const [username, setUsername] = useState(userProfile?.username ?? '');
  const [fullName, setFullName] = useState(userProfile?.fullName ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUsername(userProfile?.username ?? '');
      setFullName(userProfile?.fullName ?? '');
      setError(null);
    }
  }, [open, userProfile?.username, userProfile?.fullName]);

  if (!open || !firebaseUser) return null;

  const isAdminCaller = Boolean(isBootstrappedAdmin || userProfile?.roleId === 'administrator');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const uname = username.trim();
    if (!/^[a-zA-Z0-9_.-]{3,48}$/.test(uname)) {
      setError('Username must be 3–48 characters (letters, numbers, _, ., -).');
      return;
    }
    setSavingProfile(true);
    try {
      const unique = await checkUsernameUnique(uname, firebaseUser.uid, isAdminCaller);
      if (!unique) {
        setError('That username is already assigned to another account.');
        return;
      }
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        username: uname,
        usernameLower: uname.toLowerCase(),
        fullName: fullName.trim() || userProfile?.fullName || 'User',
        version: (userProfile?.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: 'UPDATE_SELF_PROFILE',
        recordType: 'users',
        recordRef: firebaseUser.uid,
        summary: `Updated username to ${uname}.`,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', 'Username and profile updated.');
    } catch (err) {
      if (err instanceof FunctionsNotConfiguredError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to update profile.');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      if (!auth.currentUser) throw new Error('Not signed in');
      await updatePassword(auth.currentUser, newPassword);
      await writeAuditLog({
        action: 'CHANGE_PASSWORD',
        recordType: 'auth',
        recordRef: firebaseUser.uid,
        summary: 'User updated their account password.',
        userRole: userProfile?.roleId,
      });
      setNewPassword('');
      setConfirmPassword('');
      notify('success', 'Password updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to change password.';
      if (msg.includes('requires-recent-login')) {
        setError('Please sign out and sign back in recently before changing your password.');
      } else {
        setError(msg);
      }
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 id="account-modal-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
            Account & Session Security
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <div>
            Email: <span className="font-mono font-medium">{firebaseUser.email}</span>
          </div>
          <div>
            User ID: <span className="font-mono">{firebaseUser.uid}</span>
          </div>
        </div>

        {error && (
          <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-lg">
            {error}
          </p>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <User className="w-4 h-4" />
            <span>Change Username & Display Name</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Username
              </label>
              <input
                id="acc-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="acc-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                id="acc-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50"
          >
            {savingProfile ? 'Saving...' : 'Update Username'}
          </button>
        </form>

        <form onSubmit={handleChangePassword} className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <KeyRound className="w-4 h-4" />
            <span>Change Password</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-new-pw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Password
              </label>
              <input
                id="acc-new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="acc-confirm-pw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirm Password
              </label>
              <input
                id="acc-confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingPassword}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {savingPassword ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
