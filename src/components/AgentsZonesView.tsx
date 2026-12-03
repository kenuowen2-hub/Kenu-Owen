import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import { db } from '../services/firebase';
import { makeDocId, writeAuditLog } from '../services/darsService';
import { aggregateEntityPerformance } from '../utils/calculations';
import { formatGHS } from '../utils/money';
import { useDars } from '../context/DarsContext';
import type { Agent, EmploymentStatus, Zone } from '../types/dars';

export function AgentsZonesView() {
  const {
    agents,
    zones,
    assignments,
    users,
    dailyReports,
    firebaseUser,
    userProfile,
    isBootstrappedAdmin,
    can,
    refreshAllData,
    notify,
  } = useDars();

  const isAdmin = Boolean(isBootstrappedAdmin || userProfile?.roleId === 'administrator');

  const [tab, setTab] = useState<'agents' | 'zones' | 'supervisors'>('agents');

  // Agent form
  const [showAgentForm, setShowAgentForm] = useState(false);
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null);
  const [agentCode, setAgentCode] = useState('');
  const [agentName, setAgentName] = useState('');
  const [agentUsername, setAgentUsername] = useState('');
  const [agentUserId, setAgentUserId] = useState('');
  const [agentPhone, setAgentPhone] = useState('');
  const [agentZoneId, setAgentZoneId] = useState('');
  const [agentSupId, setAgentSupId] = useState('');
  const [agentStatus, setAgentStatus] = useState<EmploymentStatus>('Active');

  // Zone form
  const [showZoneForm, setShowZoneForm] = useState(false);
  const [editingZone, setEditingZone] = useState<Zone | null>(null);
  const [zoneCode, setZoneCode] = useState('');
  const [zoneName, setZoneName] = useState('');
  const [zoneRegion, setZoneRegion] = useState('');
  const [zoneDesc, setZoneDesc] = useState('');
  const [zoneActive, setZoneActive] = useState(true);

  // Assignment form
  const [assignSupId, setAssignSupId] = useState('');
  const [assignAgentId, setAssignAgentId] = useState('');
  const [assignZoneId, setAssignZoneId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const supervisors = useMemo(
    () => users.filter((u) => u.roleId === 'supervisor' && u.isActive),
    [users]
  );

  const assignableZones = useMemo(
    () =>
      zones.filter(
        (z) => z.isActive && (isAdmin || (userProfile?.zoneIds ?? []).includes(z.id))
      ),
    [zones, isAdmin, userProfile?.zoneIds]
  );

  const zonePerformanceMap = useMemo(() => {
    const list = aggregateEntityPerformance(dailyReports, agents, zones, 'zone');
    return new Map(list.map((i) => [i.id, i]));
  }, [dailyReports, agents, zones]);

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const code = zoneCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,24}$/.test(code)) {
      notify('error', 'Zone code must be 2–24 uppercase letters, numbers, _ or -.');
      return;
    }
    setBusy(true);
    try {
      if (editingZone) {
        await updateDoc(doc(db, 'zones', editingZone.id), {
          code,
          name: zoneName.trim(),
          region: zoneRegion.trim(),
          description: zoneDesc.trim(),
          isActive: zoneActive,
          version: (editingZone.version ?? 1) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        });
        await writeAuditLog({
          action: 'UPDATE_ZONE',
          recordType: 'zones',
          recordRef: code,
          summary: `Updated zone ${zoneName} (${code}).`,
          userRole: userProfile?.roleId,
        });
      } else {
        const id = makeDocId('ZON');
        await setDoc(doc(db, 'zones', id), {
          code,
          name: zoneName.trim(),
          region: zoneRegion.trim(),
          description: zoneDesc.trim(),
          supervisorIds: [],
          isActive: zoneActive,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: firebaseUser.uid,
          updatedBy: firebaseUser.uid,
        });
        await writeAuditLog({
          action: 'CREATE_ZONE',
          recordType: 'zones',
          recordRef: code,
          summary: `Created zone ${zoneName} (${code}).`,
          userRole: userProfile?.roleId,
        });
      }
      setShowZoneForm(false);
      await refreshAllData();
      notify('success', 'Zone saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save zone.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const code = agentCode.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,32}$/.test(code)) {
      notify('error', 'Agent code must be 2–32 uppercase characters.');
      return;
    }
    if (!agentZoneId) {
      notify('error', 'Select an operational zone.');
      return;
    }
    const resolvedSupervisorId = isAdmin ? agentSupId.trim() : firebaseUser.uid;
    setBusy(true);
    try {
      if (editingAgent) {
        if (isAdmin) {
          await updateDoc(doc(db, 'agents', editingAgent.id), {
            agentCode: code,
            fullName: agentName.trim(),
            username: agentUsername.trim(),
            userId: agentUserId.trim(),
            phone: agentPhone.trim(),
            zoneId: agentZoneId,
            supervisorId: resolvedSupervisorId,
            employmentStatus: agentStatus,
            version: (editingAgent.version ?? 1) + 1,
            updatedAt: serverTimestamp(),
            updatedBy: firebaseUser.uid,
          });
        } else {
          // Supervisors can only update phone & employmentStatus under Firestore Rules
          await updateDoc(doc(db, 'agents', editingAgent.id), {
            phone: agentPhone.trim(),
            employmentStatus: agentStatus,
            version: (editingAgent.version ?? 1) + 1,
            updatedAt: serverTimestamp(),
            updatedBy: firebaseUser.uid,
          });
        }
        await writeAuditLog({
          action: 'UPDATE_AGENT',
          recordType: 'agents',
          recordRef: editingAgent.agentCode,
          summary: `Updated agent ${editingAgent.fullName} (${editingAgent.agentCode}).`,
          userRole: userProfile?.roleId,
        });
      } else {
        const id = makeDocId('AGT');
        await setDoc(doc(db, 'agents', id), {
          agentCode: code,
          fullName: agentName.trim(),
          username: agentUsername.trim(),
          userId: agentUserId.trim(),
          phone: agentPhone.trim(),
          zoneId: agentZoneId,
          supervisorId: resolvedSupervisorId,
          employmentStatus: agentStatus,
          recordStatus: 'active',
          version: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: firebaseUser.uid,
          updatedBy: firebaseUser.uid,
        });
        await writeAuditLog({
          action: 'CREATE_AGENT',
          recordType: 'agents',
          recordRef: code,
          summary: `Registered agent ${agentName} (${code}) in zone ${agentZoneId}.`,
          userRole: userProfile?.roleId,
        });
      }
      setShowAgentForm(false);
      await refreshAllData();
      notify('success', 'Agent saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save agent.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !assignSupId || !assignAgentId || !assignZoneId) {
      notify('error', 'Supervisor, Agent, and Zone are required.');
      return;
    }
    setBusy(true);
    try {
      const nowIso = new Date().toISOString().slice(0, 10);
      // End previous active assignment for this agent
      const prevActive = assignments.filter(
        (a) => a.agentId === assignAgentId && a.status === 'Active'
      );
      for (const prev of prevActive) {
        await updateDoc(doc(db, 'supervisor_assignments', prev.id), {
          status: 'Ended',
          effectiveTo: nowIso,
          version: (prev.version ?? 1) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        });
      }

      const id = makeDocId('ASG');
      await setDoc(doc(db, 'supervisor_assignments', id), {
        supervisorId: assignSupId,
        agentId: assignAgentId,
        zoneId: assignZoneId,
        effectiveFrom: nowIso,
        status: 'Active',
        notes: assignNotes.trim(),
        recordStatus: 'active',
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: firebaseUser.uid,
        updatedBy: firebaseUser.uid,
      });

      const targetAgent = agents.find((a) => a.id === assignAgentId);
      if (targetAgent) {
        await updateDoc(doc(db, 'agents', targetAgent.id), {
          supervisorId: assignSupId,
          zoneId: assignZoneId,
          version: (targetAgent.version ?? 1) + 1,
          updatedAt: serverTimestamp(),
          updatedBy: firebaseUser.uid,
        });
      }

      await writeAuditLog({
        action: 'ASSIGN_SUPERVISOR',
        recordType: 'supervisor_assignments',
        recordRef: id,
        summary: `Assigned agent ${assignAgentId} to supervisor ${assignSupId} in zone ${assignZoneId}.`,
        userRole: userProfile?.roleId,
      });
      setAssignNotes('');
      await refreshAllData();
      notify('success', 'Supervisor assignment recorded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to assign supervisor.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Agents, Zones & Supervisors
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Configure operational zones, field agent records, and historical supervisor assignments.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(['agents', 'zones', 'supervisors'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                  tab === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'agents' && can('agents', 'create') && (
            <button
              type="button"
              onClick={() => {
                setEditingAgent(null);
                setAgentCode('');
                setAgentName('');
                setAgentUsername('');
                setAgentUserId('');
                setAgentPhone('');
                setAgentZoneId(assignableZones[0]?.id ?? '');
                setAgentSupId(isAdmin ? '' : (firebaseUser?.uid ?? ''));
                setAgentStatus('Active');
                setShowAgentForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Agent
            </button>
          )}
          {tab === 'zones' && can('zones', 'create') && (
            <button
              type="button"
              onClick={() => {
                setEditingZone(null);
                setZoneCode('');
                setZoneName('');
                setZoneRegion('');
                setZoneDesc('');
                setZoneActive(true);
                setShowZoneForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Zone
            </button>
          )}
        </div>
      </div>

      {tab === 'agents' && (
        <div className="space-y-4">
          {showAgentForm && (
            <form
              onSubmit={handleSaveAgent}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {editingAgent ? `Edit Agent ${editingAgent.agentCode}` : 'Register Field Agent'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAgentForm(false)}
                  className="text-xs text-slate-500"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ag-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Agent Code
                  </label>
                  <input
                    id="ag-code"
                    type="text"
                    required
                    disabled={Boolean(editingAgent && !isAdmin)}
                    value={agentCode}
                    onChange={(e) => setAgentCode(e.target.value)}
                    placeholder="AG-001"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label htmlFor="ag-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Name
                  </label>
                  <input
                    id="ag-name"
                    type="text"
                    required
                    disabled={Boolean(editingAgent && !isAdmin)}
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label htmlFor="ag-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="ag-phone"
                    type="text"
                    value={agentPhone}
                    onChange={(e) => setAgentPhone(e.target.value)}
                    placeholder="+233..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="ag-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Zone
                  </label>
                  <select
                    id="ag-zone"
                    required
                    disabled={Boolean(editingAgent && !isAdmin)}
                    value={agentZoneId}
                    onChange={(e) => setAgentZoneId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  >
                    <option value="">Select zone</option>
                    {assignableZones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} ({z.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ag-sup" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supervisor
                  </label>
                  <select
                    id="ag-sup"
                    disabled={!isAdmin}
                    value={agentSupId}
                    onChange={(e) => setAgentSupId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  >
                    {isAdmin ? (
                      <>
                        <option value="">Unassigned</option>
                        {supervisors.map((s) => (
                          <option key={s.uid} value={s.uid}>
                            {s.fullName}
                          </option>
                        ))}
                      </>
                    ) : (
                      <option value={firebaseUser?.uid ?? ''}>
                        {userProfile?.fullName ?? 'Assigned Supervisor'}
                      </option>
                    )}
                  </select>
                </div>
                <div>
                  <label htmlFor="ag-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Employment Status
                  </label>
                  <select
                    id="ag-status"
                    value={agentStatus}
                    onChange={(e) => setAgentStatus(e.target.value as EmploymentStatus)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="Active">Active</option>
                    <option value="Suspended">Suspended</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ag-user" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Linked User Account (optional)
                  </label>
                  <select
                    id="ag-user"
                    disabled={Boolean(editingAgent && !isAdmin)}
                    value={agentUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setAgentUserId(uid);
                      const matched = users.find((u) => u.uid === uid);
                      if (matched) setAgentUsername(matched.username);
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                  >
                    <option value="">None</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.fullName} ({u.username})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white disabled:opacity-50"
                >
                  {busy ? 'Saving...' : 'Save Agent'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Agent ID</th>
                  <th className="py-3 px-4 font-medium">Full Name</th>
                  <th className="py-3 px-4 font-medium">Phone</th>
                  <th className="py-3 px-4 font-medium">Zone</th>
                  <th className="py-3 px-4 font-medium">Supervisor</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {agents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No agents registered yet. Create a Zone first, then add your field agents.
                    </td>
                  </tr>
                ) : (
                  agents.map((a) => {
                    const zone = zones.find((z) => z.id === a.zoneId);
                    const sup = users.find((u) => u.uid === a.supervisorId);
                    return (
                      <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {a.agentCode}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {a.fullName}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                          {a.phone || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {zone ? `${zone.name} (${zone.code})` : a.zoneId}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {sup?.fullName ?? (a.supervisorId || 'Unassigned')}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-medium ${
                              a.employmentStatus === 'Active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {a.employmentStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {can('agents', 'edit') && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAgent(a);
                                setAgentCode(a.agentCode);
                                setAgentName(a.fullName);
                                setAgentUsername(a.username ?? '');
                                setAgentUserId(a.userId ?? '');
                                setAgentPhone(a.phone ?? '');
                                setAgentZoneId(a.zoneId);
                                setAgentSupId(a.supervisorId ?? '');
                                setAgentStatus(a.employmentStatus);
                                setShowAgentForm(true);
                              }}
                              className="text-slate-700 dark:text-slate-200 hover:underline font-medium"
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'zones' && (
        <div className="space-y-4">
          {showZoneForm && (
            <form
              onSubmit={handleSaveZone}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {editingZone ? `Edit Zone ${editingZone.code}` : 'Create Operational Zone'}
                </h2>
                <button type="button" onClick={() => setShowZoneForm(false)} className="text-xs text-slate-500">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="zn-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Zone Code
                  </label>
                  <input
                    id="zn-code"
                    type="text"
                    required
                    value={zoneCode}
                    onChange={(e) => setZoneCode(e.target.value)}
                    placeholder="ACC-NORTH"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="zn-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Zone Name
                  </label>
                  <input
                    id="zn-name"
                    type="text"
                    required
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    placeholder="Accra North"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="zn-region" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Region
                  </label>
                  <input
                    id="zn-region"
                    type="text"
                    value={zoneRegion}
                    onChange={(e) => setZoneRegion(e.target.value)}
                    placeholder="Greater Accra"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="zn-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <input
                  id="zn-desc"
                  type="text"
                  value={zoneDesc}
                  onChange={(e) => setZoneDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={zoneActive}
                    onChange={(e) => setZoneActive(e.target.checked)}
                  />
                  Zone Active
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white"
                >
                  {busy ? 'Saving...' : 'Save Zone'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Zone Name</th>
                  <th className="py-3 px-4 font-medium">Region</th>
                  <th className="py-3 px-4 font-medium text-right">Agents</th>
                  <th className="py-3 px-4 font-medium text-right">Total Collected</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {zones.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No operational zones configured yet.
                    </td>
                  </tr>
                ) : (
                  zones.map((z) => {
                    const perf = zonePerformanceMap.get(z.id);
                    const agentCount = agents.filter((a) => a.zoneId === z.id && a.recordStatus === 'active').length;
                    return (
                      <tr key={z.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {z.code}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {z.name}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {z.region || '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {agentCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatGHS(perf?.collectedMinor ?? 0)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={z.isActive ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-500'}>
                            {z.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {can('zones', 'edit') && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingZone(z);
                                setZoneCode(z.code);
                                setZoneName(z.name);
                                setZoneRegion(z.region ?? '');
                                setZoneDesc(z.description ?? '');
                                setZoneActive(z.isActive);
                                setShowZoneForm(true);
                              }}
                              className="text-slate-700 dark:text-slate-200 hover:underline font-medium"
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'supervisors' && (
        <div className="space-y-6">
          {can('users', 'edit') && (
            <form
              onSubmit={handleCreateAssignment}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Assign Agent to Supervisor
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="asg-sup" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supervisor
                  </label>
                  <select
                    id="asg-sup"
                    required
                    value={assignSupId}
                    onChange={(e) => setAssignSupId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select supervisor</option>
                    {supervisors.map((s) => (
                      <option key={s.uid} value={s.uid}>
                        {s.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="asg-agent" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Agent
                  </label>
                  <select
                    id="asg-agent"
                    required
                    value={assignAgentId}
                    onChange={(e) => setAssignAgentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select agent</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.agentCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="asg-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Zone
                  </label>
                  <select
                    id="asg-zone"
                    required
                    value={assignZoneId}
                    onChange={(e) => setAssignZoneId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select zone</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="asg-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Assignment Notes
                  </label>
                  <input
                    id="asg-notes"
                    type="text"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Optional note"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white"
                >
                  Record Assignment
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Supervisor</th>
                  <th className="py-3 px-4 font-medium">Agent</th>
                  <th className="py-3 px-4 font-medium">Zone</th>
                  <th className="py-3 px-4 font-medium">Effective From</th>
                  <th className="py-3 px-4 font-medium">Effective To</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No supervisor assignment history recorded.
                    </td>
                  </tr>
                ) : (
                  assignments.map((asg) => {
                    const sup = users.find((u) => u.uid === asg.supervisorId);
                    const ag = agents.find((a) => a.id === asg.agentId);
                    const zn = zones.find((z) => z.id === asg.zoneId);
                    return (
                      <tr key={asg.id}>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {sup?.fullName ?? asg.supervisorId}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {ag ? `${ag.fullName} (${ag.agentCode})` : asg.agentId}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {zn?.name ?? asg.zoneId}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">{asg.effectiveFrom}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">{asg.effectiveTo || '-'}</td>
                        <td className="py-3 px-4">
                          <span className={asg.status === 'Active' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-500'}>
                            {asg.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
