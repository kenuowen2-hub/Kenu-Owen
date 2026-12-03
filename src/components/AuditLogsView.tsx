import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useDars } from '../context/DarsContext';
import * as XLSX from 'xlsx';

function formatAuditTimestamp(val: unknown): string {
  if (!val) return 'Pending';
  if (typeof val === 'string') return val.replace('T', ' ').slice(0, 19);
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString().replace('T', ' ').slice(0, 19);
  }
  return String(val);
}

export function AuditLogsView() {
  const { auditLogs, can, notify } = useDars();
  const [search, setSearch] = useState('');
  const [recordTypeFilter, setRecordTypeFilter] = useState('All');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const recordTypes = useMemo(() => {
    const set = new Set(auditLogs.map((a) => a.recordType));
    return ['All', ...Array.from(set).sort()];
  }, [auditLogs]);

  const filtered = useMemo(() => {
    return auditLogs.filter((log) => {
      if (recordTypeFilter !== 'All' && log.recordType !== recordTypeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          log.action.toLowerCase().includes(q) ||
          log.recordType.toLowerCase().includes(q) ||
          log.recordRef.toLowerCase().includes(q) ||
          (log.userEmail ?? '').toLowerCase().includes(q) ||
          log.summary.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [auditLogs, recordTypeFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleExportAudit = () => {
    const ws = XLSX.utils.json_to_sheet(
      filtered.map((l) => ({
        Timestamp: formatAuditTimestamp(l.createdAt),
        Action: l.action,
        Module: l.recordType,
        Reference: l.recordRef,
        UserEmail: l.userEmail ?? l.userId,
        Role: l.userRole ?? '',
        Summary: l.summary,
        Device: l.deviceMeta ?? '',
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Audit Logs');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const blob = new Blob([new Uint8Array(out)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DARS2_AuditLogs_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'Audit log extract exported.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Immutable Audit Logs
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Chronological accountability trail across authentication, financial entries, approvals, backups, and security events.
          </p>
        </div>

        {(can('audit_logs', 'export') || can('reporting', 'export')) && (
          <button
            type="button"
            onClick={handleExportAudit}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export Audit Trail
          </button>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search action, user email, record ref, or summary..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={recordTypeFilter}
          onChange={(e) => {
            setRecordTypeFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by module"
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
        >
          {recordTypes.map((rt) => (
            <option key={rt} value={rt}>
              {rt === 'All' ? 'All Modules' : rt}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp (UTC)</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Module / Ref</th>
                <th className="px-4 py-3 font-semibold">Summary</th>
                <th className="px-4 py-3 font-semibold">Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                  >
                    No audit records match your filter.
                  </td>
                </tr>
              ) : (
                rows.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatAuditTimestamp(log.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {log.userEmail || log.userId}
                      </div>
                      {log.userRole && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                          {log.userRole}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-slate-900 dark:text-slate-100">{log.recordType}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {log.recordRef}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200 max-w-md">
                      <div>{log.summary}</div>
                      {(log.beforeSummary || log.afterSummary) && (
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {log.beforeSummary && <span>Before: {log.beforeSummary} </span>}
                          {log.afterSummary && <span>After: {log.afterSummary}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.deviceMeta || 'Web'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
          <span className="font-mono tabular-nums">
            Showing {rows.length} of {filtered.length} entries
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
