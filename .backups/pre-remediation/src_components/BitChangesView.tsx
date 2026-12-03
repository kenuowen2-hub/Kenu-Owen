import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { Check, Plus, RotateCcw, XCircle } from 'lucide-react';
import { db } from '../services/firebase';
import { makeDocId, writeAuditLog } from '../services/darsService';
import { computeOutstandingBalance, formatGHS, fromMinorUnits, toMinorUnits } from '../utils/money';
import { useDars } from '../context/DarsContext';
import { ConfirmDialog } from './ConfirmDialog';
import type { BitChange, BitChangeType, SubscriptionStatus } from '../types/dars';

export function BitChangesView() {
  const {
    bitChanges,
    bitSubscriptions,
    agents,
    zones,
    firebaseUser,
    userProfile,
    can,
    refreshAllData,
    notify,
  } = useDars();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [showForm, setShowForm] = useState(false);
  const [subscriptionId, setSubscriptionId] = useState('');
  const [changeType, setChangeType] = useState<BitChangeType>('PlanAdjustment');
  const [newExpectedMajor, setNewExpectedMajor] = useState('');
  const [newPlanName, setNewPlanName] = useState('');
  const [newAgentId, setNewAgentId] = useState('');
  const [newZoneId, setNewZoneId] = useState('');
  const [newStatus, setNewStatus] = useState<SubscriptionStatus>('Active');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<BitChange | null>(null);
  const [reverseTarget, setReverseTarget] = useState<BitChange | null>(null);

  const selectedSub = useMemo(
    () => bitSubscriptions.find((s) => s.id === subscriptionId),
    [bitSubscriptions, subscriptionId]
  );

  const handleSelectSubscription = (id: string) => {
    setSubscriptionId(id);
    const sub = bitSubscriptions.find((s) => s.id === id);
    if (sub) {
      setNewExpectedMajor(String(fromMinorUnits(sub.expectedAmountMinor)));
      setNewPlanName(sub.planName);
      setNewAgentId(sub.agentId);
      setNewZoneId(sub.zoneId);
      setNewStatus(sub.status);
    }
  };

  const handleSubmitChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedSub) return;
    if (reason.trim().length < 3) {
      notify('error', 'Enter a clear reason for the bit change.');
      return;
    }

    let nextExpectedMinor = selectedSub.expectedAmountMinor;
    try {
      nextExpectedMinor = toMinorUnits(newExpectedMajor || fromMinorUnits(selectedSub.expectedAmountMinor));
    } catch {
      notify('error', 'Invalid GHS amount.');
      return;
    }

    setBusy(true);
    try {
      const changeId = makeDocId('BCH');
      const changeRef = `BCH-${todayIso.replace(/-/g, '')}-${changeId.slice(-4)}`;

      const previousDetails: Record<string, unknown> = {
        planName: selectedSub.planName,
        expectedAmountMinor: selectedSub.expectedAmountMinor,
        agentId: selectedSub.agentId,
        zoneId: selectedSub.zoneId,
        status: selectedSub.status,
      };
      const newDetails: Record<string, unknown> = {
        planName: newPlanName.trim() || selectedSub.planName,
        expectedAmountMinor: nextExpectedMinor,
        agentId: newAgentId || selectedSub.agentId,
        zoneId: newZoneId || selectedSub.zoneId,
        status: newStatus,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'bit_changes', changeId), {
        changeRef,
        subscriptionId: selectedSub.id,
        subscriptionRef: selectedSub.subscriptionRef,
        changeType,
        previousDetails,
        newDetails,
        reason: reason.trim(),
        agentId: selectedSub.agentId,
        ...(selectedSub.agentUserId ? { agentUserId: selectedSub.agentUserId } : {}),
        zoneId: selectedSub.zoneId,
        ...(selectedSub.supervisorId ? { supervisorId: selectedSub.supervisorId } : {}),
        requestDate: todayIso,
        approvalStatus: 'Pending',
        idempotencyKey: `BCH_${selectedSub.id}_${changeId}`,
        recordStatus: 'active',
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: firebaseUser.uid,
        updatedBy: firebaseUser.uid,
      });

      await batch.commit();
      await writeAuditLog({
        action: 'REQUEST_BIT_CHANGE',
        recordType: 'bit_changes',
        recordRef: changeRef,
        summary: `Requested ${changeType} on ${selectedSub.subscriptionRef}: ${reason.trim()}`,
        userRole: userProfile?.roleId,
      });

      setShowForm(false);
      setReason('');
      await refreshAllData();
      notify('success', `Submitted bit change ${changeRef} for approval.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit bit change.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveChange = async (c: BitChange) => {
    if (!firebaseUser) return;
    const sub = bitSubscriptions.find((s) => s.id === c.subscriptionId);
    if (!sub) {
      notify('error', 'Referenced subscription not found.');
      return;
    }

    setBusy(true);
    try {
      const batch = writeBatch(db);
      const historyId = makeDocId('BPH');
      // Never overwrite financial history: archive previous snapshot first
      batch.set(doc(db, 'bit_previous_history', historyId), {
        subscriptionId: sub.id,
        changeId: c.id,
        zoneId: sub.zoneId,
        snapshot: {
          planName: sub.planName,
          expectedAmountMinor: sub.expectedAmountMinor,
          paidAmountMinor: sub.paidAmountMinor,
          outstandingBalanceMinor: sub.outstandingBalanceMinor,
          agentId: sub.agentId,
          zoneId: sub.zoneId,
          status: sub.status,
        },
        recordedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        createdBy: firebaseUser.uid,
      });

      const nextExpected = Number(c.newDetails.expectedAmountMinor ?? sub.expectedAmountMinor);
      const nextOutstanding = computeOutstandingBalance(nextExpected, sub.paidAmountMinor);

      batch.update(doc(db, 'bit_subscriptions', sub.id), {
        planName: String(c.newDetails.planName ?? sub.planName),
        expectedAmountMinor: nextExpected,
        outstandingBalanceMinor: nextOutstanding,
        agentId: String(c.newDetails.agentId ?? sub.agentId),
        zoneId: String(c.newDetails.zoneId ?? sub.zoneId),
        status: String(c.newDetails.status ?? sub.status),
        version: (sub.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      batch.update(doc(db, 'bit_changes', c.id), {
        approvalStatus: 'Approved',
        reviewedBy: firebaseUser.uid,
        reviewedAt: new Date().toISOString(),
        version: (c.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      await batch.commit();
      await writeAuditLog({
        action: 'APPROVE_BIT_CHANGE',
        recordType: 'bit_changes',
        recordRef: c.changeRef,
        summary: `Approved bit change ${c.changeRef} on ${c.subscriptionRef} and archived prior snapshot.`,
        beforeSummary: JSON.stringify(c.previousDetails),
        afterSummary: JSON.stringify(c.newDetails),
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', `Approved bit change ${c.changeRef}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectChange = async (rejectionReason?: string) => {
    if (!firebaseUser || !rejectTarget) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'bit_changes', rejectTarget.id), {
        approvalStatus: 'Rejected',
        reviewedBy: firebaseUser.uid,
        reviewedAt: new Date().toISOString(),
        rejectionReason: rejectionReason ?? 'Rejected',
        version: (rejectTarget.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: 'REJECT_BIT_CHANGE',
        recordType: 'bit_changes',
        recordRef: rejectTarget.changeRef,
        summary: `Rejected bit change ${rejectTarget.changeRef}. Reason: ${rejectionReason}`,
        userRole: userProfile?.roleId,
      });
      setRejectTarget(null);
      await refreshAllData();
      notify('info', `Rejected ${rejectTarget.changeRef}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReverseApprovedChange = async (reversalReason?: string) => {
    if (!firebaseUser || !reverseTarget) return;
    const sub = bitSubscriptions.find((s) => s.id === reverseTarget.subscriptionId);
    if (!sub) {
      notify('error', 'Referenced subscription not found.');
      return;
    }

    setBusy(true);
    try {
      const batch = writeBatch(db);
      const prevExpected = Number(reverseTarget.previousDetails.expectedAmountMinor ?? sub.expectedAmountMinor);
      const prevOutstanding = computeOutstandingBalance(prevExpected, sub.paidAmountMinor);

      batch.update(doc(db, 'bit_subscriptions', sub.id), {
        planName: String(reverseTarget.previousDetails.planName ?? sub.planName),
        expectedAmountMinor: prevExpected,
        outstandingBalanceMinor: prevOutstanding,
        agentId: String(reverseTarget.previousDetails.agentId ?? sub.agentId),
        zoneId: String(reverseTarget.previousDetails.zoneId ?? sub.zoneId),
        status: String(reverseTarget.previousDetails.status ?? sub.status),
        version: (sub.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      batch.update(doc(db, 'bit_changes', reverseTarget.id), {
        approvalStatus: 'Reversed',
        reversalReason: reversalReason ?? 'Controlled reversal',
        reversedBy: firebaseUser.uid,
        reversedAt: new Date().toISOString(),
        version: (reverseTarget.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });

      await batch.commit();
      await writeAuditLog({
        action: 'REVERSE_BIT_CHANGE',
        recordType: 'bit_changes',
        recordRef: reverseTarget.changeRef,
        summary: `Reversed approved bit change ${reverseTarget.changeRef}. Reason: ${reversalReason}`,
        userRole: userProfile?.roleId,
      });
      setReverseTarget(null);
      await refreshAllData();
      notify('success', `Reversed ${reverseTarget.changeRef} and restored prior state.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Bit Changes & Controlled Reversals
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Every modification captures previous and new details, archives an immutable snapshot before applying, and supports audited reversal.
          </p>
        </div>
        {can('bit_changes', 'create') && (
          <button
            type="button"
            onClick={() => {
              if (bitSubscriptions[0]) handleSelectSubscription(bitSubscriptions[0].id);
              setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Bit Change
          </button>
        )}
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmitChange}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Request Bit Change
            </h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="bc-sub" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bit Subscription
              </label>
              <select
                id="bc-sub"
                required
                value={subscriptionId}
                onChange={(e) => handleSelectSubscription(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select subscription</option>
                {bitSubscriptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.subscriptionRef} — {s.subscriberName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bc-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Change Type
              </label>
              <select
                id="bc-type"
                value={changeType}
                onChange={(e) => setChangeType(e.target.value as BitChangeType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="PlanAdjustment">Plan Adjustment</option>
                <option value="AgentReassignment">Agent Reassignment</option>
                <option value="ZoneTransfer">Zone Transfer</option>
                <option value="SubscriberCorrection">Subscriber Correction</option>
                <option value="StatusUpdate">Status Update</option>
              </select>
            </div>
            <div>
              <label htmlFor="bc-plan" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Plan Name
              </label>
              <input
                id="bc-plan"
                type="text"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="bc-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Expected Amount (GHS)
              </label>
              <input
                id="bc-amt"
                type="number"
                step="0.01"
                min="0"
                value={newExpectedMajor}
                onChange={(e) => setNewExpectedMajor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="bc-agent" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Agent
              </label>
              <select
                id="bc-agent"
                value={newAgentId}
                onChange={(e) => setNewAgentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bc-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Zone
              </label>
              <select
                id="bc-zone"
                value={newZoneId}
                onChange={(e) => setNewZoneId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bc-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                New Subscription Status
              </label>
              <select
                id="bc-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as SubscriptionStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
                <option value="Suspended">Suspended</option>
                <option value="Defaulted">Defaulted</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="bc-reason" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Reason for Change
              </label>
              <input
                id="bc-reason"
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this adjustment is required..."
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
              {busy ? 'Submitting...' : 'Submit Change Request'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Change Ref</th>
              <th className="py-3 px-4 font-medium">Subscription</th>
              <th className="py-3 px-4 font-medium">Type</th>
              <th className="py-3 px-4 font-medium">Previous → New</th>
              <th className="py-3 px-4 font-medium">Reason</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {bitChanges.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                  No bit changes recorded yet.
                </td>
              </tr>
            ) : (
              bitChanges.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {c.changeRef}
                    <div className="text-[11px] text-slate-500">{c.requestDate}</div>
                  </td>
                  <td className="py-3 px-4 font-mono">{c.subscriptionRef}</td>
                  <td className="py-3 px-4">{c.changeType}</td>
                  <td className="py-3 px-4 font-mono text-[11px]">
                    <div>
                      {formatGHS(Number(c.previousDetails.expectedAmountMinor ?? 0))} →{' '}
                      {formatGHS(Number(c.newDetails.expectedAmountMinor ?? 0))}
                    </div>
                    <div className="text-slate-500">
                      {String(c.previousDetails.status ?? '')} → {String(c.newDetails.status ?? '')}
                    </div>
                  </td>
                  <td className="py-3 px-4 max-w-[220px] truncate" title={c.reason}>
                    {c.reason}
                  </td>
                  <td className="py-3 px-4 font-medium">
                    <span
                      className={
                        c.approvalStatus === 'Approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : c.approvalStatus === 'Rejected' || c.approvalStatus === 'Reversed'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }
                    >
                      {c.approvalStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    {c.approvalStatus === 'Pending' && can('bit_changes', 'approve') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApproveChange(c)}
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                    )}
                    {c.approvalStatus === 'Pending' && can('bit_changes', 'reject') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRejectTarget(c)}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline font-medium"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                    {c.approvalStatus === 'Approved' && can('bit_changes', 'restore') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setReverseTarget(c)}
                        className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline font-medium"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title={`Reject Bit Change ${rejectTarget?.changeRef ?? ''}`}
        description="Rejecting leaves the original subscription untouched and records the rejection reason."
        confirmLabel="Reject Change"
        requireReason
        reasonLabel="Rejection Reason"
        busy={busy}
        onConfirm={handleRejectChange}
        onCancel={() => setRejectTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title={`Reverse Approved Bit Change ${reverseTarget?.changeRef ?? ''}`}
        description="Controlled reversal restores the archived previous subscription state and marks this change Reversed in the audit trail."
        confirmLabel="Confirm Reversal"
        destructive
        requireReason
        reasonLabel="Reversal Reason"
        busy={busy}
        onConfirm={handleReverseApprovedChange}
        onCancel={() => setReverseTarget(null)}
      />
    </div>
  );
}
