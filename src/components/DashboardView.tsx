import React, { useMemo, useState } from 'react';
import {
  aggregateEntityPerformance,
  aggregatePerformanceSeries,
  computeDashboardSummary,
  filterDailyReports,
} from '../utils/calculations';
import { formatGHS, fromMinorUnits } from '../utils/money';
import { useDars } from '../context/DarsContext';
import type { ReportStatus } from '../types/dars';

function getIsoOffsetDate(daysOffset: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  return dt.toISOString().slice(0, 10);
}

export function DashboardView({
  onNavigate,
}: {
  onNavigate: (tab: 'daily_reports' | 'data_management') => void;
}) {
  const {
    dailyReports,
    agents,
    zones,
    notifications,
    syncStatus,
    loadingData,
  } = useDars();

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [period, setPeriod] = useState<'today' | '7d' | '30d' | 'all' | 'custom'>('30d');
  const [fromDate, setFromDate] = useState(getIsoOffsetDate(-30));
  const [toDate, setToDate] = useState(todayIso);
  const [agentId, setAgentId] = useState('All');
  const [zoneId, setZoneId] = useState('All');
  const [status, setStatus] = useState<ReportStatus | 'All'>('All');
  const [chartGranularity, setChartGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const handlePeriodChange = (next: 'today' | '7d' | '30d' | 'all' | 'custom') => {
    setPeriod(next);
    if (next === 'today') {
      setFromDate(todayIso);
      setToDate(todayIso);
    } else if (next === '7d') {
      setFromDate(getIsoOffsetDate(-7));
      setToDate(todayIso);
    } else if (next === '30d') {
      setFromDate(getIsoOffsetDate(-30));
      setToDate(todayIso);
    } else if (next === 'all') {
      setFromDate('');
      setToDate('');
    }
  };

  const filter = useMemo(
    () => ({
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      agentId,
      zoneId,
      status,
      referenceDate: todayIso,
    }),
    [fromDate, toDate, agentId, zoneId, status, todayIso]
  );

  const summary = useMemo(
    () => computeDashboardSummary(dailyReports, agents, filter),
    [dailyReports, agents, filter]
  );

  const filteredReports = useMemo(
    () => filterDailyReports(dailyReports, filter),
    [dailyReports, filter]
  );

  const trendSeries = useMemo(
    () => aggregatePerformanceSeries(filteredReports, chartGranularity).slice(-14),
    [filteredReports, chartGranularity]
  );

  const agentComparison = useMemo(
    () => aggregateEntityPerformance(filteredReports, agents, zones, 'agent').slice(0, 6),
    [filteredReports, agents, zones]
  );

  const zoneComparison = useMemo(
    () => aggregateEntityPerformance(filteredReports, agents, zones, 'zone').slice(0, 6),
    [filteredReports, agents, zones]
  );

  const pendingReports = useMemo(
    () =>
      dailyReports.filter(
        (r) =>
          r.recordStatus === 'active' &&
          (r.status === 'Submitted' || r.status === 'Pending Approval')
      ),
    [dailyReports]
  );

  const maxTrendMinor = Math.max(
    100,
    ...trendSeries.map((p) => Math.max(p.collectedMinor, p.withdrawalsMinor))
  );

  const kpiCards = [
    {
      label: 'Total Amount Collected Today',
      value: formatGHS(summary.totalAmountCollectedTodayMinor),
      sub: `Filtered total: ${formatGHS(summary.totalAmountCollectedFilteredMinor)}`,
    },
    {
      label: 'New Customers / Subscribers',
      value: summary.totalNewCustomersAndSubscribers.toLocaleString(),
      sub: `${summary.totalNewCustomers} new · ${summary.totalSubscribers} subscribers`,
    },
    {
      label: 'Total Loan Applicants',
      value: summary.totalLoanApplicants.toLocaleString(),
      sub: `Volume: ${formatGHS(summary.totalLoanApplicantsAmountMinor)}`,
    },
    {
      label: 'Total Savings Accounts',
      value: summary.totalSavingsAccounts.toLocaleString(),
      sub: 'Reported in period',
    },
    {
      label: 'Total Fixed Deposits',
      value: summary.totalFixedDeposits.toLocaleString(),
      sub: 'Reported in period',
    },
    {
      label: 'Total Withdrawals',
      value: formatGHS(summary.totalWithdrawalsMinor),
      sub: 'Approved & submitted reports',
    },
    {
      label: 'Agents Submitted Today',
      value: summary.agentsSubmittedCount.toLocaleString(),
      sub: `Out of ${summary.agentsSubmittedCount + summary.agentsNotSubmittedCount} active agents`,
    },
    {
      label: 'Agents Not Submitted Today',
      value: summary.agentsNotSubmittedCount.toLocaleString(),
      sub: 'Pending daily field return',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Financial Operations Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live aggregates computed from authorized Firestore daily reports (GHS). Rejected and deleted records are excluded.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('daily_reports')}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 whitespace-nowrap shrink-0"
        >
          Open Daily Reports
        </button>
      </div>

      {/* Filters Bar */}
      <section
        aria-label="Dashboard Filters"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
      >
        <div>
          <label htmlFor="dash-period" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Reporting Period
          </label>
          <select
            id="dash-period"
            value={period}
            onChange={(e) => handlePeriodChange(e.target.value as typeof period)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="all">All Time</option>
            <option value="custom">Custom Range</option>
          </select>
        </div>
        <div>
          <label htmlFor="dash-from" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            From Date
          </label>
          <input
            id="dash-from"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setPeriod('custom');
              setFromDate(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="dash-to" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            To Date
          </label>
          <input
            id="dash-to"
            type="date"
            value={toDate}
            onChange={(e) => {
              setPeriod('custom');
              setToDate(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="dash-zone" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Zone
          </label>
          <select
            id="dash-zone"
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
          <label htmlFor="dash-agent" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Agent
          </label>
          <select
            id="dash-agent"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="All">All Agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dash-status" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Report Status
          </label>
          <select
            id="dash-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ReportStatus | 'All')}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="All">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Submitted">Submitted</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
            <option value="Archived">Archived</option>
          </select>
        </div>
      </section>

      {/* 8 Summary KPI Cards */}
      <section aria-label="Key Performance Metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {card.label}
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {loadingData ? '...' : card.value}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {card.sub}
            </div>
          </div>
        ))}
      </section>

      {/* Performance Chart + Sync & Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Collections vs. Withdrawals Performance
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily, weekly, and monthly GHS cashflow summary
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setChartGranularity(g)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                    chartGranularity === g
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {trendSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400">
              No countable daily report figures in the selected filter range.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-56 w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${Math.max(420, trendSeries.length * 56)} 200`}
                  className="w-full h-full"
                  role="img"
                  aria-label="Performance bar chart"
                >
                  {trendSeries.map((pt, i) => {
                    const xBase = i * 56 + 18;
                    const colH = Math.max(4, Math.round((pt.collectedMinor / maxTrendMinor) * 145));
                    const wdH = Math.max(2, Math.round((pt.withdrawalsMinor / maxTrendMinor) * 145));
                    return (
                      <g key={pt.key}>
                        <rect
                          x={xBase}
                          y={165 - colH}
                          width={16}
                          height={colH}
                          rx={3}
                          className="fill-emerald-600 dark:fill-emerald-500"
                        >
                          <title>{`${pt.label} Collected: ${formatGHS(pt.collectedMinor)}`}</title>
                        </rect>
                        <rect
                          x={xBase + 19}
                          y={165 - wdH}
                          width={12}
                          height={wdH}
                          rx={3}
                          className="fill-slate-400 dark:fill-slate-600"
                        >
                          <title>{`${pt.label} Withdrawals: ${formatGHS(pt.withdrawalsMinor)}`}</title>
                        </rect>
                        <text
                          x={xBase + 14}
                          y={184}
                          textAnchor="middle"
                          className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              <div className="flex items-center gap-6 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  <span className="inline-block w-2.5 h-2.5 bg-emerald-600 rounded-sm mr-1.5" />
                  Amount Collected (GHS)
                </span>
                <span>
                  <span className="inline-block w-2.5 h-2.5 bg-slate-400 rounded-sm mr-1.5" />
                  Withdrawals (GHS)
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Sync & Pending Approvals Side Column */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Synchronization Status
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('data_management')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Details
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Connection</span>
                <span className={syncStatus.isOnline ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                  {syncStatus.isOnline ? 'Online' : 'Offline'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Pending Queue</span>
                <span className="font-mono tabular-nums">{syncStatus.pendingCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Failed Items</span>
                <span className="font-mono tabular-nums">{syncStatus.failedCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Open Conflicts</span>
                <span className="font-mono tabular-nums">{syncStatus.conflictCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Last Sync</span>
                <span className="font-mono text-[11px]">
                  {syncStatus.lastSyncAt ? syncStatus.lastSyncAt.slice(0, 16).replace('T', ' ') : 'Not yet synced'}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pending Approvals ({pendingReports.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('daily_reports')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Review
              </button>
            </div>
            {pendingReports.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No reports awaiting approval.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {pendingReports.slice(0, 4).map((r) => (
                  <li key={r.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {r.agentName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {r.reportingDate} · {r.reportCode}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                      {formatGHS(r.amountCollectedMinor)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Agent & Zone Performance Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Agent Performance Comparison
          </h2>
          {agentComparison.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No agent activity in selected range.</p>
          ) : (
            <div className="space-y-3">
              {agentComparison.map((ag) => {
                const maxVal = agentComparison[0]?.collectedMinor || 1;
                const pct = Math.max(4, Math.round((ag.collectedMinor / maxVal) * 100));
                return (
                  <div key={ag.id} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{ag.name}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatGHS(ag.collectedMinor)} ({ag.reportCount} reports)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-600 dark:bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Zone Performance Comparison
          </h2>
          {zoneComparison.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No zone activity in selected range.</p>
          ) : (
            <div className="space-y-3">
              {zoneComparison.map((zn) => {
                const maxVal = zoneComparison[0]?.collectedMinor || 1;
                const pct = Math.max(4, Math.round((zn.collectedMinor / maxVal) * 100));
                return (
                  <div key={zn.id} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{zn.name}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatGHS(zn.collectedMinor)} ({fromMinorUnits(zn.withdrawalsMinor).toFixed(2)} wd)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-slate-800 dark:bg-slate-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recent Daily Reports & Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Daily Reports
            </h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-4 font-medium">Report ID</th>
                <th className="py-2.5 px-4 font-medium">Date</th>
                <th className="py-2.5 px-4 font-medium">Agent</th>
                <th className="py-2.5 px-4 font-medium">Zone</th>
                <th className="py-2.5 px-4 font-medium text-right">Collected</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredReports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No daily reports match your filter.
                  </td>
                </tr>
              ) : (
                filteredReports.slice(0, 8).map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono text-slate-900 dark:text-slate-100">{r.reportCode}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{r.reportingDate}</td>
                    <td className="py-2.5 px-4">{r.agentName}</td>
                    <td className="py-2.5 px-4">{r.zoneName}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatGHS(r.amountCollectedMinor)}
                    </td>
                    <td className="py-2.5 px-4 font-medium">{r.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recent Notifications
          </h2>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No system notifications.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {notifications.slice(0, 5).map((n) => (
                <li key={n.id} className="py-2 space-y-0.5">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{n.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{n.message}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
