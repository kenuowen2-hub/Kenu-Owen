import React, { useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { KeyRound, Plus, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { auth, db } from '../services/firebase';
import { checkUsernameUnique, writeAuditLog } from '../services/darsService';
import { ALL_ACTIONS, ALL_MODULES } from '../utils/permissions';
import { useDars } from '../context/DarsContext';
import type { ModuleKey, PermissionAction, RoleId, UserAccount } from '../types/dars';

export function UsersRolesView() {
  const {
    users,
    zones,
    rolesMap,
    firebaseUser,
    userProfile,
    isBootstrappedAdmin,
    can,
    refreshAllData,
    notify,
  } = useDars();

  const [subTab, setSubTab] = useState<'users' | 'roles'>('users');
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);

  const [uidInput, setUidInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState<RoleId>('agent');
  const [selectedZones, setSelectedZones] = useState<string[]>([]);
  const [supervisorId, setSupervisorId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [selectedRoleEdit, setSelectedRoleEdit] = useState<RoleId>('supervisor');
  const [savingRole, setSavingRole] = useState(false);

  const supervisors = users.filter(
    (u) => u.roleId === 'supervisor' && u.isActive && u.recordStatus === 'active'
  );

  const openCreateForm = () => {
    setEditingUser(null);
    setUidInput('');
    setFullName('');
    setUsername('');
    setEmail('');
    setRoleId('agent');
    setSelectedZones([]);
    setSupervisorId('');
    setIsActive(true);
    setShowForm(true);
  };

  const openEditForm = (u: UserAccount) => {
    setEditingUser(u);
    setUidInput(u.uid);
    setFullName(u.fullName);
    setUsername(u.username);
    setEmail(u.email);
    setRoleId(u.roleId);
    setSelectedZones(u.zoneIds ?? []);
    setSupervisorId(u.supervisorId ?? '');
    setIsActive(u.isActive);
    setShowForm(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const cleanUid = uidInput.trim();
    const cleanUsername = username.trim();
    const cleanEmail = email.trim();

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
      notify('error', 'Firebase Auth UID must be alphanumeric/hyphen/underscore.');
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{3,48}$/.test(cleanUsername)) {
      notify('error', 'Username must be 3–48 characters.');
      return;
    }
    if (!cleanEmail.includes('@')) {
      notify('error', 'Enter a valid email address.');
      return;
    }

    // Prevent self-role escalation or self-deactivation in UI as well as Firestore rules
    if (editingUser && editingUser.uid === firebaseUser.uid) {
      if (roleId !== editingUser.roleId) {
        notify('error', 'You cannot modify your own role.');
        return;
      }
      if (!isActive) {
        notify('error', 'You cannot deactivate your own account.');
        return;
      }
    }

    const isAdminCaller = Boolean(isBootstrappedAdmin || userProfile?.roleId === 'administrator');
    setSaving(true);
    try {
      const unique = await checkUsernameUnique(cleanUsername, cleanUid, isAdminCaller);
      if (!unique) {
        notify('error', `Username "${cleanUsername}" is already in use.`);
        return;
      }

      if (editingUser) {
        await updateDoc(doc(db, 'users', editingUser.uid), {
          fullName: fullName.trim(),
          username: cleanUsername,
          usernameLower: cleanUsername.toLowerCase(),
          email: cleanEmail,
          roleId,
          zoneIds: selectedZones,
          supervisorId: supervisorId || '',
          isActive,
          version: (editingUser.version ?? 1) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        });
        await writeAuditLog({
          action: 'UPDATE_USER',
          recordType: 'users',
          recordRef: cleanUsername,
          summary: `Updated user ${cleanUsername} (Role: ${roleId}, Active: ${isActive}).`,
          beforeSummary: `Role=${editingUser.roleId}, Active=${editingUser.isActive}`,
          afterSummary: `Role=${roleId}, Active=${isActive}`,
          userRole: userProfile?.roleId,
        });
        notify('success', `Updated user ${cleanUsername}.`);
      } else {
        await setDoc(doc(db, 'users', cleanUid), {
          uid: cleanUid,
          fullName: fullName.trim(),
          username: cleanUsername,
          usernameLower: cleanUsername.toLowerCase(),
          email: cleanEmail,
          roleId,
          zoneIds: selectedZones,
          supervisorId: supervisorId || '',
          isActive,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: firebaseUser.uid,
          updatedBy: firebaseUser.uid,
        });
        await writeAuditLog({
          action: 'CREATE_USER',
          recordType: 'users',
          recordRef: cleanUsername,
          summary: `Provisioned user ${cleanUsername} with role ${roleId}.`,
          userRole: userProfile?.roleId,
        });
        notify('success', `Created user ${cleanUsername}.`);
      }
      setShowForm(false);
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save user.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    if (!firebaseUser || u.uid === firebaseUser.uid) {
      notify('error', 'You cannot deactivate your own session account.');
      return;
    }
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        isActive: !u.isActive,
        version: (u.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: u.isActive ? 'DEACTIVATE_USER' : 'ACTIVATE_USER',
        recordType: 'users',
        recordRef: u.username,
        summary: `${u.isActive ? 'Deactivated' : 'Activated'} user ${u.username}.`,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', `User ${u.username} ${u.isActive ? 'deactivated' : 'activated'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleTriggerPasswordReset = async (u: UserAccount) => {
    try {
      await sendPasswordResetEmail(auth, u.email);
      await writeAuditLog({
        action: 'ADMIN_PASSWORD_RESET',
        recordType: 'users',
        recordRef: u.username,
        summary: `Triggered password reset email for ${u.email}.`,
        userRole: userProfile?.roleId,
      });
      notify('success', `Password reset link sent to ${u.email}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send reset email.');
    }
  };

  const handleToggleRolePermission = async (
    moduleKey: ModuleKey,
    action: PermissionAction
  ) => {
    if (!firebaseUser || selectedRoleEdit === 'administrator') return;
    if (selectedRoleEdit === 'accountant' && action !== 'view' && action !== 'export') {
      notify('error', 'Accountant role is strictly read-only for financial auditing and exports.');
      return;
    }
    const currentRole = rolesMap[selectedRoleEdit];
    if (!currentRole) return;
    setSavingRole(true);
    try {
      const nextPermissions = {
        ...currentRole.permissions,
        [moduleKey]: {
          ...(currentRole.permissions?.[moduleKey] ?? {}),
          [action]: !(currentRole.permissions?.[moduleKey]?.[action] === true),
        },
      };
      await updateDoc(doc(db, 'roles', selectedRoleEdit), {
        permissions: nextPermissions,
        version: (currentRole.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: 'UPDATE_ROLE_PERMISSION',
        recordType: 'roles',
        recordRef: selectedRoleEdit,
        summary: `Toggled ${moduleKey}.${action} for role ${selectedRoleEdit}.`,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update role permission.');
    } finally {
      setSavingRole(false);
    }
  };

  const activeRoleObj = rolesMap[selectedRoleEdit];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Users, Roles & Permissions
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage staff accounts, zone scopes, activation status, and role-based permissions. Existing passwords are never viewable.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'users'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              User Accounts ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('roles')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === 'roles'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Roles & Permissions
            </button>
          </div>
          {subTab === 'users' && can('users', 'create') && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add User
            </button>
          )}
        </div>
      </div>

      {subTab === 'users' && (
        <>
          {showForm && (
            <form
              onSubmit={handleSaveUser}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {editingUser ? `Edit User: ${editingUser.username}` : 'Provision User Profile'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="usr-uid" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Firebase Auth UID
                  </label>
                  <input
                    id="usr-uid"
                    type="text"
                    required
                    disabled={Boolean(editingUser)}
                    value={uidInput}
                    onChange={(e) => setUidInput(e.target.value)}
                    placeholder="Firebase user UID"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label htmlFor="usr-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    id="usr-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="usr-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Unique Username
                  </label>
                  <input
                    id="usr-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    id="usr-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Role
                  </label>
                  <select
                    id="usr-role"
                    disabled={Boolean(editingUser && firebaseUser && editingUser.uid === firebaseUser.uid)}
                    value={roleId}
                    onChange={(e) => setRoleId(e.target.value as RoleId)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  >
                    <option value="administrator">Administrator</option>
                    <option value="supervisor">Supervisor</option>
                    <option value="agent">Agent</option>
                    <option value="accountant">Accountant</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="usr-sup" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supervisor (if Agent)
                  </label>
                  <select
                    id="usr-sup"
                    value={supervisorId}
                    onChange={(e) => setSupervisorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="">None</option>
                    {supervisors.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.fullName} ({s.username})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Assigned Zones
                </span>
                <div className="flex flex-wrap gap-2">
                  {zones.length === 0 ? (
                    <span className="text-xs text-slate-500">No zones created yet.</span>
                  ) : (
                    zones.map((z) => {
                      const checked = selectedZones.includes(z.id);
                      return (
                        <label
                          key={z.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedZones((prev) =>
                                checked ? prev.filter((id) => id !== z.id) : [...prev, z.id]
                              )
                            }
                          />
                          <span>{z.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    disabled={Boolean(editingUser && firebaseUser && editingUser.uid === firebaseUser.uid)}
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                  />
                  Account Active
                </label>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingUser ? 'Save User Changes' : 'Save User'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Email</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Zones</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No user accounts found.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{u.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{u.username}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                        {u.email}
                      </td>
                      <td className="py-3 px-4 capitalize font-medium text-slate-800 dark:text-slate-200">
                        {u.roleId}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {(u.zoneIds ?? []).length > 0
                          ? (u.zoneIds ?? [])
                              .map((zid) => zones.find((z) => z.id === zid)?.code ?? zid)
                              .join(', ')
                          : 'Unassigned'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-medium ${
                            u.isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {can('users', 'edit') && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(u)}
                              className="text-slate-700 dark:text-slate-200 hover:underline font-medium"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              aria-label={`${u.isActive ? 'Deactivate' : 'Activate'} ${u.username}`}
                              className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline"
                            >
                              {u.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                              {u.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTriggerPasswordReset(u)}
                              aria-label={`Send password reset to ${u.email}`}
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              Reset Password
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {subTab === 'roles' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Role Permission Matrix
              </h2>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['administrator', 'supervisor', 'agent', 'accountant'] as RoleId[]).map((rId) => (
                <button
                  key={rId}
                  type="button"
                  onClick={() => setSelectedRoleEdit(rId)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                    selectedRoleEdit === rId
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {rId}
                </button>
              ))}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {activeRoleObj?.description}
            {selectedRoleEdit === 'administrator' && ' (Administrator permissions are locked to full access.)'}
            {selectedRoleEdit === 'accountant' && ' (Accountant role is strictly read-only for financial auditing and exports.)'}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Module</th>
                  {ALL_ACTIONS.map((a) => (
                    <th key={a.key} className="py-2.5 px-2 font-medium text-center whitespace-nowrap">
                      {a.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ALL_MODULES.map((m) => (
                  <tr key={m.key}>
                    <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {m.label}
                    </td>
                    {ALL_ACTIONS.map((a) => {
                      const isAccountantLockedAction =
                        selectedRoleEdit === 'accountant' && a.key !== 'view' && a.key !== 'export';
                      const allowed =
                        selectedRoleEdit === 'administrator' ||
                        (!isAccountantLockedAction &&
                          activeRoleObj?.permissions?.[m.key]?.[a.key] === true);
                      return (
                        <td key={a.key} className="py-2.5 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${selectedRoleEdit} ${m.label} ${a.label}`}
                            checked={allowed}
                            disabled={
                              savingRole ||
                              selectedRoleEdit === 'administrator' ||
                              isAccountantLockedAction ||
                              !can('roles', 'edit')
                            }
                            onChange={() => handleToggleRolePermission(m.key, a.key)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
