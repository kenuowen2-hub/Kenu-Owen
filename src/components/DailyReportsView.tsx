import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Check, Download, Plus, Printer, Trash2, XCircle } from 'lucide-react';
import { db } from '../services/firebase';
import {
  createNotification,
  createOrQueueDocument,
  makeDocId,
  softDeleteRecord,
  writeAuditLog,
} from '../services/darsService';
import {
  buildDailyReportIdempotencyKey,
  hasDuplicateDailyReport,
} from '../utils/calculations';
import { formatGHS, fromMinorUnits } from '../utils/money';
import { validateDailyReportInput } from '../utils/validation';
import { buildDarsWorkbookBuffer } from '../utils/excel';
import { useDars } from '../context/DarsContext';
import { ConfirmDialog } from './ConfirmDialog';
import type { DailyReport, ReportStatus } from '../types/dars';

export function DailyReportsView() {
  const {
    dailyReports,
    agents,
    zones,
    settings,
    firebaseUser,
    userProfile,
    isBootstrappedAdmin,
    syncStatus,
    can,
    refreshAllData,
    notify,
  } = useDars();

  const isAdmin = Boolean(isBootstrappedAdmin || userProfile?.roleId === 'administrator');

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ReportStatus | 'All'>('All');
  const [zoneFilter, setZoneFilter] = useState('All');

  const [showForm, setShowForm] = useState(false);
  const [editingReport, setEditingReport] = useState<DailyReport | null>(null);
  const [reportingDate, setReportingDate] = useState(todayIso);
  const [agentId, setAgentId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [amountCollected, setAmountCollected] = useState('0');
  const [newCustomers, setNewCustomers] = useState(0);
  const [subscribers, setSubscribers] = useState(0);
  const [loanApplicants, setLoanApplicants] = useState(0);
  const [loanApplicantsAmount, setLoanApplicantsAmount] = useState('0');
  const [savingsAccounts, setSavingsAccounts] = useState(0);
  const [fixedDeposits, setFixedDeposits] = useState(0);
  const [totalWithdrawals, setTotalWithdrawals] = useState('0');
  const [notes, setNotes] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<DailyReport | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DailyReport | null>(null);
  const [printTarget, setPrintTarget] = useState<DailyReport | null>(null);

  const visibleReports = useMemo(() => {
    return dailyReports.filter((r) => {
      if (r.recordStatus !== 'active') return false;
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (zoneFilter !== 'All' && r.zoneId !== zoneFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          r.reportCode.toLowerCase().includes(q) ||
          r.agentName.toLowerCase().includes(q) ||
          r.zoneName.toLowerCase().includes(q) ||
          r.reportingDate.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [dailyReports, statusFilter, zoneFilter, search]);

  const creatableAgents = useMemo(() => {
    return agents.filter((a) => {
      if (a.recordStatus !== 'active' || a.employmentStatus !== 'Active') return false;
      if (isAdmin) return true;
      if (userProfile?.roleId === 'supervisor') {
        return (
          a.supervisorId === firebaseUser?.uid &&
          (userProfile?.zoneIds ?? []).includes(a.zoneId)
        );
      }
      if (userProfile?.roleId === 'agent') {
        return a.userId === firebaseUser?.uid && (userProfile?.zoneIds ?? []).includes(a.zoneId);
      }
      return false;
    });
  }, [agents, isAdmin, userProfile?.roleId, userProfile?.zoneIds, firebaseUser?.uid]);

  const openCreate = () => {
    setEditingReport(null);
    setReportingDate(todayIso);
    const defaultAgent = creatableAgents[0];
    setAgentId(defaultAgent?.id ?? '');
    setZoneId(defaultAgent?.zoneId ?? '');
    setAmountCollected('0');
    setNewCustomers(0);
    setSubscribers(0);
    setLoanApplicants(0);
    setLoanApplicantsAmount('0');
    setSavingsAccounts(0);
    setFixedDeposits(0);
    setTotalWithdrawals('0');
    setNotes('');
    setFormErrors([]);
    setShowForm(true);
  };

  const openEdit = (r: DailyReport) => {
    setEditingReport(r);
    setReportingDate(r.reportingDate);
    setAgentId(r.agentId);
    setZoneId(r.zoneId);
    setAmountCollected(String(fromMinorUnits(r.amountCollectedMinor)));
    setNewCustomers(r.newCustomersCount);
    setSubscribers(r.subscribersCount);
    setLoanApplicants(r.loanApplicantsCount);
    setLoanApplicantsAmount(String(fromMinorUnits(r.loanApplicantsAmountMinor)));
    setSavingsAccounts(r.savingsAccountsCount);
    setFixedDeposits(r.fixedDepositsCount);
    setTotalWithdrawals(String(fromMinorUnits(r.totalWithdrawalsMinor)));
    setNotes(r.notes ?? '');
    setFormErrors([]);
    setShowForm(true);
  };

  const handleSaveReport = async (targetStatus: 'Draft' | 'Submitted') => {
    if (!firebaseUser) return;
    setFormErrors([]);

    const check = validateDailyReportInput({
      reportingDate,
      agentId,
      zoneId,
      amountCollectedMajor: amountCollected,
      newCustomersCount: Number(newCustomers),
      subscribersCount: Number(subscribers),
      loanApplicantsCount: Number(loanApplicants),
      loanApplicantsAmountMajor: loanApplicantsAmount,
      savingsAccountsCount: Number(savingsAccounts),
      fixedDepositsCount: Number(fixedDeposits),
      totalWithdrawalsMajor: totalWithdrawals,
      notes,
      requireLoanApplicantsAmount: settings.requireLoanApplicantsAmount,
    });

    if (!check.valid || !check.normalized) {
      setFormErrors(check.errors);
      return;
    }

    if (
      !settings.allowDuplicateDailyReports &&
      hasDuplicateDailyReport(dailyReports, agentId, reportingDate, editingReport?.id)
    ) {
      setFormErrors([
        'A daily report already exists for this Agent on the selected date. Enable duplicate exceptions in Settings or edit the existing report.',
      ]);
      return;
    }

    const agent = agents.find((a) => a.id === agentId);
    const zone = zones.find((z) => z.id === (agent?.zoneId ?? zoneId));
    if (!agent || !zone) {
      setFormErrors(['Selected Agent or Zone could not be found.']);
      return;
    }

    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      if (editingReport) {
        const payload = {
          amountCollectedMinor: check.normalized.amountCollectedMinor,
          newCustomersCount: check.normalized.newCustomersCount,
          subscribersCount: check.normalized.subscribersCount,
          loanApplicantsCount: check.normalized.loanApplicantsCount,
          loanApplicantsAmountMinor: check.normalized.loanApplicantsAmountMinor,
          savingsAccountsCount: check.normalized.savingsAccountsCount,
          fixedDepositsCount: check.normalized.fixedDepositsCount,
          totalWithdrawalsMinor: check.normalized.totalWithdrawalsMinor,
          notes: check.normalized.notes,
          status: targetStatus,
          ...(targetStatus === 'Submitted' ? { submittedAt: nowIso } : {}),
          version: (editingReport.version ?? 1) + 1,
          updatedBy: firebaseUser.uid,
        };
        const res = await createOrQueueDocument({
          collectionName: 'daily_reports',
          documentId: editingReport.id,
          operation: 'update',
          baseVersion: editingReport.version ?? 1,
          idempotencyKey: editingReport.idempotencyKey,
          payload,
          isOnline: syncStatus.isOnline,
          userId: firebaseUser.uid,
          audit: {
            action: 'UPDATE_DAILY_REPORT',
            recordType: 'daily_reports',
            recordRef: editingReport.reportCode,
            summary: `Updated daily report ${editingReport.reportCode} (${targetStatus}).`,
            userRole: userProfile?.roleId,
          },
        });
        notify(
          res.queuedOffline ? 'info' : 'success',
          res.queuedOffline
            ? `Report ${editingReport.reportCode} queued offline for synchronization.`
            : `Report ${editingReport.reportCode} updated.`
        );
      } else {
        const docId = makeDocId('DR');
        const reportCode = `DR-${reportingDate.replace(/-/g, '')}-${agent.agentCode}-${docId.slice(-4)}`;
        const idempotencyKey = buildDailyReportIdempotencyKey(
          agent.id,
          reportingDate,
          settings.allowDuplicateDailyReports,
          docId.slice(-4)
        );
        const payload = {
          reportCode,
          reportingDate,
          agentId: agent.id,
          agentName: agent.fullName,
          ...(agent.userId ? { agentUserId: agent.userId } : {}),
          zoneId: zone.id,
          zoneName: zone.name,
          ...(agent.supervisorId ? { supervisorId: agent.supervisorId } : {}),
          amountCollectedMinor: check.normalized.amountCollectedMinor,
          newCustomersCount: check.normalized.newCustomersCount,
          subscribersCount: check.normalized.subscribersCount,
          loanApplicantsCount: check.normalized.loanApplicantsCount,
          loanApplicantsAmountMinor: check.normalized.loanApplicantsAmountMinor,
          savingsAccountsCount: check.normalized.savingsAccountsCount,
          fixedDepositsCount: check.normalized.fixedDepositsCount,
          totalWithdrawalsMinor: check.normalized.totalWithdrawalsMinor,
          notes: check.normalized.notes,
          submittedAt: targetStatus === 'Submitted' ? nowIso : '',
          status: targetStatus,
          idempotencyKey,
          recordStatus: 'active',
          version: 1,
          createdBy: firebaseUser.uid,
          updatedBy: firebaseUser.uid,
        };
        const res = await createOrQueueDocument({
          collectionName: 'daily_reports',
          documentId: docId,
          operation: 'create',
          baseVersion: 1,
          idempotencyKey,
          payload,
          isOnline: syncStatus.isOnline,
          userId: firebaseUser.uid,
          audit: {
            action: 'CREATE_DAILY_REPORT',
            recordType: 'daily_reports',
            recordRef: reportCode,
            summary: `Created daily report ${reportCode} for ${agent.fullName} (${formatGHS(check.normalized.amountCollectedMinor)}).`,
            userRole: userProfile?.roleId,
          },
        });
        if (!res.queuedOffline && agent.supervisorId && targetStatus === 'Submitted') {
          await createNotification({
            recipientUid: agent.supervisorId,
            zoneId: zone.id,
            title: 'Daily Report Submitted',
            message: `${agent.fullName} submitted report ${reportCode} for ${reportingDate}.`,
            category: 'approval',
            userId: firebaseUser.uid,
          });
        }
        notify(
          res.queuedOffline ? 'info' : 'success',
          res.queuedOffline
            ? `Saved offline: ${reportCode} will synchronize when online.`
            : `Report ${reportCode} saved.`
        );
      }
      setShowForm(false);
      await refreshAllData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save daily report.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (r: DailyReport) => {
    if (!firebaseUser) return;
    if (!isAdmin && (r.createdBy === firebaseUser.uid || r.agentUserId === firebaseUser.uid)) {
      notify('error', 'Supervisors cannot approve their own daily reports.');
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db, 'daily_reports', r.id), {
        status: 'Approved',
        approvedBy: firebaseUser.uid,
        approvedAt: new Date().toISOString(),
        version: (r.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: 'APPROVE_DAILY_REPORT',
        recordType: 'daily_reports',
        recordRef: r.reportCode,
        summary: `Approved daily report ${r.reportCode}.`,
        userRole: userProfile?.roleId,
      });
      await refreshAllData();
      notify('success', `Approved ${r.reportCode}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (reason?: string) => {
    if (!firebaseUser || !rejectTarget) return;
    if (
      !isAdmin &&
      (rejectTarget.createdBy === firebaseUser.uid || rejectTarget.agentUserId === firebaseUser.uid)
    ) {
      notify('error', 'Supervisors cannot reject their own daily reports.');
      setRejectTarget(null);
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db, 'daily_reports', rejectTarget.id), {
        status: 'Rejected',
        rejectionReason: reason ?? 'Rejected by reviewer',
        rejectedBy: firebaseUser.uid,
        rejectedAt: new Date().toISOString(),
        version: (rejectTarget.version ?? 1) + 1,
        updatedAt: serverTimestamp(),
        updatedBy: firebaseUser.uid,
      });
      await writeAuditLog({
        action: 'REJECT_DAILY_REPORT',
        recordType: 'daily_reports',
        recordRef: rejectTarget.reportCode,
        summary: `Rejected daily report ${rejectTarget.reportCode}. Reason: ${reason}`,
        userRole: userProfile?.roleId,
      });
      setRejectTarget(null);
      await refreshAllData();
      notify('info', `Rejected ${rejectTarget.reportCode}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (reason?: string) => {
    if (!firebaseUser || !deleteTarget) return;
    setBusy(true);
    try {
      await softDeleteRecord({
        collectionName: 'daily_reports',
        documentId: deleteTarget.id,
        entityType: 'DailyReport',
        recordRef: deleteTarget.reportCode,
        snapshot: deleteTarget as unknown as Record<string, unknown>,
        reason: reason ?? 'Deleted by authorized user',
        userId: firebaseUser.uid,
        userRole: userProfile?.roleId,
      });
      setDeleteTarget(null);
      await refreshAllData();
      notify('success', `Moved ${deleteTarget.reportCode} to Recycle Bin.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = () => {
    const buf = buildDarsWorkbookBuffer({
      users: [],
      zones,
      agents,
      dailyReports: visibleReports,
      bitSubscriptions: [],
      bitPayments: [],
      bitChanges: [],
      auditLogs: [],
      syncLogs: [],
    });
    const blob = new Blob([buf.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DARS2_Daily_Reports_${todayIso}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    writeAuditLog({
      action: 'EXPORT_DAILY_REPORTS',
      recordType: 'daily_reports',
      recordRef: `count:${visibleReports.length}`,
      summary: `Exported ${visibleReports.length} daily reports to Excel.`,
      userRole: userProfile?.roleId,
    }).catch(() => {});
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Daily Agent Reporting
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Submit and verify daily field agent collection summaries in GHS. Duplicate reports per agent and date are controlled by policy.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {can('daily_reports', 'export') && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          )}
          {can('daily_reports', 'create') && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Daily Report
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
        <div>
          <label htmlFor="dr-search" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Search
          </label>
          <input
            id="dr-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Report ID, agent, zone, date..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="dr-zone-filter" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Zone
          </label>
          <select
            id="dr-zone-filter"
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="All">All Zones</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dr-status-filter" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Status
          </label>
          <select
            id="dr-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReportStatus | 'All')}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="All">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Submitted">Submitted</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 no-print">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {editingReport ? `Edit Daily Report ${editingReport.reportCode}` : 'New Daily Agent Report'}
            </h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>

          {formErrors.length > 0 && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1">
              {formErrors.map((err) => (
                <div key={err}>{err}</div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="dr-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Reporting Date
              </label>
              <input
                id="dr-date"
                type="date"
                disabled={Boolean(editingReport)}
                value={reportingDate}
                onChange={(e) => setReportingDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-agent" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Agent
              </label>
              <select
                id="dr-agent"
                disabled={Boolean(editingReport)}
                value={agentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAgentId(id);
                  const ag = agents.find((a) => a.id === id);
                  if (ag) setZoneId(ag.zoneId);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select agent</option>
                {(editingReport ? agents : creatableAgents).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.agentCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dr-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Zone (locked to agent)
              </label>
              <select
                id="dr-zone"
                disabled
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">Select zone</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dr-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Amount Collected (GHS)
              </label>
              <input
                id="dr-amount"
                type="number"
                step="0.01"
                min="0"
                value={amountCollected}
                onChange={(e) => setAmountCollected(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="dr-new-cust" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Number of New Customers
              </label>
              <input
                id="dr-new-cust"
                type="number"
                min="0"
                value={newCustomers}
                onChange={(e) => setNewCustomers(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-subs" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Number of Subscribers
              </label>
              <input
                id="dr-subs"
                type="number"
                min="0"
                value={subscribers}
                onChange={(e) => setSubscribers(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-loan-cnt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Number of Loan Applicants
              </label>
              <input
                id="dr-loan-cnt"
                type="number"
                min="0"
                value={loanApplicants}
                onChange={(e) => setLoanApplicants(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-loan-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Amount of Loan Applicants (GHS)
              </label>
              <input
                id="dr-loan-amt"
                type="number"
                step="0.01"
                min="0"
                value={loanApplicantsAmount}
                onChange={(e) => setLoanApplicantsAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="dr-savings" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Number of Savings Accounts
              </label>
              <input
                id="dr-savings"
                type="number"
                min="0"
                value={savingsAccounts}
                onChange={(e) => setSavingsAccounts(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-fd" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Number of Fixed Deposits
              </label>
              <input
                id="dr-fd"
                type="number"
                min="0"
                value={fixedDeposits}
                onChange={(e) => setFixedDeposits(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="dr-wd" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Total Withdrawals (GHS)
              </label>
              <input
                id="dr-wd"
                type="number"
                step="0.01"
                min="0"
                value={totalWithdrawals}
                onChange={(e) => setTotalWithdrawals(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dr-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notes / Field Remarks
            </label>
            <textarea
              id="dr-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSaveReport('Draft')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSaveReport('Submitted')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90"
            >
              {busy ? 'Saving...' : 'Submit Report'}
            </button>
          </div>
        </section>
      )}

      {/* Printable Preview Banner when selected */}
      {printTarget && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Daily Agent Report — {printTarget.reportCode}
              </h2>
              <p className="text-xs text-slate-500">
                Date: {printTarget.reportingDate} · Agent: {printTarget.agentName} · Zone: {printTarget.zoneName} · Status: {printTarget.status}
              </p>
            </div>
            <div className="flex items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white"
              >
                Print Now
              </button>
              <button
                type="button"
                onClick={() => setPrintTarget(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300"
              >
                Close
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-slate-500">Amount Collected</div>
              <div className="font-mono font-bold text-sm">{formatGHS(printTarget.amountCollectedMinor)}</div>
            </div>
            <div>
              <div className="text-slate-500">Total Withdrawals</div>
              <div className="font-mono font-bold text-sm">{formatGHS(printTarget.totalWithdrawalsMinor)}</div>
            </div>
            <div>
              <div className="text-slate-500">New Customers / Subscribers</div>
              <div className="font-mono font-bold text-sm">
                {printTarget.newCustomersCount} / {printTarget.subscribersCount}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Loan Applicants (Amount)</div>
              <div className="font-mono font-bold text-sm">
                {printTarget.loanApplicantsCount} ({formatGHS(printTarget.loanApplicantsAmountMinor)})
              </div>
            </div>
            <div>
              <div className="text-slate-500">Savings Accounts</div>
              <div className="font-mono font-bold text-sm">{printTarget.savingsAccountsCount}</div>
            </div>
            <div>
              <div className="text-slate-500">Fixed Deposits</div>
              <div className="font-mono font-bold text-sm">{printTarget.fixedDepositsCount}</div>
            </div>
          </div>
          {printTarget.notes && (
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Notes: {printTarget.notes}
            </div>
          )}
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto no-print">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Report ID</th>
              <th className="py-3 px-4 font-medium">Date</th>
              <th className="py-3 px-4 font-medium">Agent</th>
              <th className="py-3 px-4 font-medium">Zone</th>
              <th className="py-3 px-4 font-medium text-right">Collected</th>
              <th className="py-3 px-4 font-medium text-right">Withdrawals</th>
              <th className="py-3 px-4 font-medium text-right">New/Subs</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleReports.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                  No daily reports recorded yet.
                </td>
              </tr>
            ) : (
              visibleReports.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {r.reportCode}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">{r.reportingDate}</td>
                  <td className="py-3 px-4">{r.agentName}</td>
                  <td className="py-3 px-4">{r.zoneName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                    {formatGHS(r.amountCollectedMinor)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatGHS(r.totalWithdrawalsMinor)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {r.newCustomersCount} / {r.subscribersCount}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-medium ${
                        r.status === 'Approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : r.status === 'Rejected'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {r.status}
                    </span>
                    {r.rejectionReason && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate max-w-[140px]" title={r.rejectionReason}>
                        {r.rejectionReason}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setPrintTarget(r)}
                      aria-label={`Print report ${r.reportCode}`}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                    {can('daily_reports', 'edit') && (r.status === 'Draft' || r.status === 'Rejected') && (
                      <button
                        type="button"
                        onClick={() => openEdit(r)}
                        className="text-slate-800 dark:text-slate-200 hover:underline font-medium"
                      >
                        Edit
                      </button>
                    )}
                    {can('daily_reports', 'approve') &&
                      (r.status === 'Submitted' || r.status === 'Pending Approval') &&
                      (isAdmin || (r.createdBy !== firebaseUser?.uid && r.agentUserId !== firebaseUser?.uid)) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApprove(r)}
                        aria-label={`Approve report ${r.reportCode}`}
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve
                      </button>
                    )}
                    {can('daily_reports', 'reject') &&
                      (r.status === 'Submitted' || r.status === 'Pending Approval') &&
                      (isAdmin || (r.createdBy !== firebaseUser?.uid && r.agentUserId !== firebaseUser?.uid)) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRejectTarget(r)}
                        aria-label={`Reject report ${r.reportCode}`}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline font-medium"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                    {can('daily_reports', 'delete') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeleteTarget(r)}
                        aria-label={`Delete report ${r.reportCode}`}
                        className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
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
        title={`Reject Report ${rejectTarget?.reportCode ?? ''}`}
        description="Provide a clear reason for rejecting this daily report. The agent will be able to edit and resubmit."
        confirmLabel="Reject Report"
        requireReason
        reasonLabel="Rejection Reason"
        busy={busy}
        onConfirm={handleReject}
        onCancel={() => setRejectTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Move ${deleteTarget?.reportCode ?? ''} to Recycle Bin`}
        description="Soft deletion preserves the full report snapshot in the Recycle Bin and logs this action in the audit trail."
        confirmLabel="Move to Recycle Bin"
        destructive
        requireReason
        reasonLabel="Deletion Reason"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
