import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  aggregateEntityPerformance,
  aggregatePerformanceSeries,
  filterDailyReports,
} from '../utils/calculations';
import { formatGHS } from '../utils/money';
import { buildDarsWorkbookBuffer } from '../utils/excel';
import { writeAuditLog } from '../services/darsService';
import { useDars } from '../context/DarsContext';
import type { ReportStatus } from '../types/dars';

type ReportPreset =
  | 'daily_agent'
  | 'weekly'
  | 'monthly'
  | 'agent_perf'
  | 'zone_perf'
  | 'collection_summary'
  | 'subscriber_summary'
  | 'bit_subscriptions'
  | 'bit_changes'
  | 'submission_compliance'
  | 'user_activity';

export function ReportsAnalyticsView() {
  const {
    dailyReports,
    bitSubscriptions,
    bitPayments,
    bitChanges,
    agents,
    zones,
    users,
    auditLogs,
    syncLogs,
    userProfile,
    can,
  } = useDars();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [preset, setPreset] = useState<ReportPreset>('daily_agent');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [agentId, setAgentId] = useState('All');
  const [zoneId, setZoneId] = useState('All');
  const [status, setStatus] = useState<ReportStatus | 'All'>('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const filteredReports = useMemo(() => {
    return filterDailyReports(dailyReports, {
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      agentId,
      zoneId,
      status,
      referenceDate: todayIso,
    }).filter((r) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        r.reportCode.toLowerCase().includes(q) ||
        r.agentName.toLowerCase().includes(q) ||
        r.zoneName.toLowerCase().includes(q)
      );
    });
  }, [dailyReports, fromDate, toDate, agentId, zoneId, status, todayIso, search]);

  const tableRows = useMemo(() => {
    if (preset === 'weekly') {
      return aggregatePerformanceSeries(filteredReports, 'weekly').map((p) => ({
        c1: p.label,
        c2: String(p.reportCount),
        c3: formatGHS(p.collectedMinor),
        c4: formatGHS(p.withdrawalsMinor),
        c5: formatGHS(Math.max(0, p.collectedMinor - p.withdrawalsMinor)),
      }));
    }
    if (preset === 'monthly') {
      return aggregatePerformanceSeries(filteredReports, 'monthly').map((p) => ({
        c1: p.label,
        c2: String(p.reportCount),
        c3: formatGHS(p.collectedMinor),
        c4: formatGHS(p.withdrawalsMinor),
        c5: formatGHS(Math.max(0, p.collectedMinor - p.withdrawalsMinor)),
      }));
    }
    if (preset === 'agent_perf') {
      return aggregateEntityPerformance(filteredReports, agents, zones, 'agent').map((a) => ({
        c1: a.name,
        c2: String(a.reportCount),
        c3: formatGHS(a.collectedMinor),
        c4: formatGHS(a.withdrawalsMinor),
        c5: `${a.newCustomers} new / ${a.subscribers} subs`,
      }));
    }
    if (preset === 'zone_perf' || preset === 'collection_summary') {
      return aggregateEntityPerformance(filteredReports, agents, zones, 'zone').map((z) => ({
        c1: z.name,
        c2: String(z.reportCount),
        c3: formatGHS(z.collectedMinor),
        c4: formatGHS(z.withdrawalsMinor),
        c5: `${z.newCustomers} new / ${z.subscribers} subs`,
      }));
    }
    if (preset === 'subscriber_summary') {
      return filteredReports.map((r) => ({
        c1: r.reportingDate,
        c2: r.agentName,
        c3: String(r.newCustomersCount),
        c4: String(r.subscribersCount),
        c5: `${r.savingsAccountsCount} sav / ${r.fixedDepositsCount} FD`,
      }));
    }
    if (preset === 'bit_subscriptions') {
      return bitSubscriptions
        .filter((s) => (zoneId === 'All' || s.zoneId === zoneId) && (agentId === 'All' || s.agentId === agentId))
        .map((s) => ({
          c1: s.subscriptionRef,
          c2: s.subscriberName,
          c3: formatGHS(s.expectedAmountMinor),
          c4: formatGHS(s.paidAmountMinor),
          c5: `${formatGHS(s.outstandingBalanceMinor)} (${s.status})`,
        }));
    }
    if (preset === 'bit_changes') {
      return bitChanges
        .filter((c) => (zoneId === 'All' || c.zoneId === zoneId) && (agentId === 'All' || c.agentId === agentId))
        .map((c) => ({
          c1: c.changeRef,
          c2: c.subscriptionRef,
          c3: c.changeType,
          c4: c.requestDate,
          c5: c.approvalStatus,
        }));
    }
    if (preset === 'submission_compliance') {
      const targetDate = toDate || todayIso;
      const submittedSet = new Set(
        dailyReports
          .filter((r) => r.recordStatus === 'active' && r.reportingDate === targetDate)
          .map((r) => r.agentId)
      );
      return agents.map((a) => ({
        c1: a.agentCode,
        c2: a.fullName,
        c3: zones.find((z) => z.id === a.zoneId)?.name ?? a.zoneId,
        c4: targetDate,
        c5: submittedSet.has(a.id) ? 'Submitted' : 'Missing Return',
      }));
    }
    if (preset === 'user_activity') {
      return auditLogs.map((l) => ({
        c1: l.action,
        c2: l.userEmail ?? l.userId,
        c3: l.recordType,
        c4: l.recordRef,
        c5: l.summary,
      }));
    }

    return filteredReports.map((r) => ({
      c1: `${r.reportCode} (${r.reportingDate})`,
      c2: `${r.agentName} · ${r.zoneName}`,
      c3: formatGHS(r.amountCollectedMinor),
      c4: formatGHS(r.totalWithdrawalsMinor),
      c5: r.status,
    }));
  }, [preset, filteredReports, agents, zones, bitSubscriptions, bitChanges, auditLogs, zoneId, agentId, toDate, todayIso, dailyReports]);

  const totalPages = Math.max(1, Math.ceil(tableRows.length / pageSize));
  const pagedRows = tableRows.slice((page - 1) * pageSize, page * pageSize);

  const handleExport = () => {
    if (!can('reporting', 'export')) return;
    const buf = buildDarsWorkbookBuffer({
      users,
      zones,
      agents,
      dailyReports: filteredReports,
      bitSubscriptions,
      bitPayments,
      bitChanges,
      auditLogs,
      syncLogs,
    });
    const blob = new Blob([buf.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DARS2_Analytics_${preset}_${todayIso}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    writeAuditLog({
      action: 'EXPORT_ANALYTICS_REPORT',
      recordType: 'reporting',
      recordRef: preset,
      summary: `Exported ${preset} report workbook (${tableRows.length} rows).`,
      userRole: userProfile?.roleId,
    }).catch(() => {});
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Reports & Financial Analytics
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Generate authorized operational, compliance, bit subscription, and user activity reports with Excel & Print/PDF export.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          {can('reporting', 'export') && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          )}
        </div>
      </div>

      {/* Report Preset Selector & Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 no-print">
        <div className="lg:col-span-2">
          <label htmlFor="rep-preset" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Report Type
          </label>
          <select
            id="rep-preset"
            value={preset}
            onChange={(e) => {
              setPreset(e.target.value as ReportPreset);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="daily_agent">Daily Agent Reports</option>
            <option value="weekly">Weekly Performance</option>
            <option value="monthly">Monthly Performance</option>
            <option value="agent_perf">Agent Performance</option>
            <option value="zone_perf">Zone Performance</option>
            <option value="collection_summary">Collection Summaries</option>
            <option value="subscriber_summary">Subscriber Summaries</option>
            <option value="bit_subscriptions">Bit Subscription Reports</option>
            <option value="bit_changes">Bit Change Reports</option>
            <option value="submission_compliance">Submission Compliance Reports</option>
            <option value="user_activity">User Activity Reports</option>
          </select>
        </div>
        <div>
          <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            From Date
          </label>
          <input
            id="rep-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            To Date
          </label>
          <input
            id="rep-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="rep-zone" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Zone
          </label>
          <select
            id="rep-zone"
            value={zoneId}
            onChange={(e) => setZoneId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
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
          <label htmlFor="rep-search" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Search
          </label>
          <input
            id="rep-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter rows..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Reference / Period</th>
              <th className="py-3 px-4 font-medium">Entity / Scope</th>
              <th className="py-3 px-4 font-medium">Primary Metric</th>
              <th className="py-3 px-4 font-medium">Secondary Metric</th>
              <th className="py-3 px-4 font-medium">Status / Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                  No records match the selected report criteria.
                </td>
              </tr>
            ) : (
              pagedRows.map((row, i) => (
                <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {row.c1}
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.c2}</td>
                  <td className="py-3 px-4 font-mono tabular-nums">{row.c3}</td>
                  <td className="py-3 px-4 font-mono tabular-nums">{row.c4}</td>
                  <td className="py-3 px-4">{row.c5}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 no-print">
          <span>
            Showing {pagedRows.length} of {tableRows.length} rows (Page {page} of {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
