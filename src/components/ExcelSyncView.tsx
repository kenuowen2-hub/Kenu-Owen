import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Monitor,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { db } from '../services/firebase';
import { makeDocId, writeAuditLog } from '../services/darsService';
import { useDars } from '../context/DarsContext';
import {
  buildDarsWorkbookBuffer,
  DARS_WORKBOOK_SHEETS,
  parseAndValidateDarsWorkbook,
  type ExcelImportPreview,
} from '../utils/excel';
import {
  buildDailyReportIdempotencyKey,
  hasDuplicateDailyReport,
} from '../utils/calculations';
import { formatGHS } from '../utils/money';
import type { DesktopExcelStatus } from '../types/electron';

export function ExcelSyncView() {
  const {
    users,
    zones,
    agents,
    dailyReports,
    bitSubscriptions,
    bitPayments,
    bitChanges,
    auditLogs,
    syncLogs,
    settings,
    firebaseUser,
    userProfile,
    isBootstrappedAdmin,
    can,
    refreshAllData,
    notify,
  } = useDars();

  const isAdmin = Boolean(isBootstrappedAdmin || userProfile?.roleId === 'administrator');

  const [preview, setPreview] = useState<ExcelImportPreview | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [importing, setImporting] = useState(false);
  const [desktopExcel, setDesktopExcel] = useState<DesktopExcelStatus | null>(null);
  const [loadingDesktopStatus, setLoadingDesktopStatus] = useState(false);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.darsDesktop);

  const fetchDesktopStatus = async () => {
    if (!window.darsDesktop) return;
    setLoadingDesktopStatus(true);
    try {
      const status = await window.darsDesktop.getExcelWatchStatus();
      setDesktopExcel(status);
    } catch {
      // Ignore bridge error
    } finally {
      setLoadingDesktopStatus(false);
    }
  };

  useEffect(() => {
    if (isDesktop) {
      fetchDesktopStatus();
    }
  }, [isDesktop]);

  const handleExportWorkbook = async () => {
    const buffer = buildDarsWorkbookBuffer({
      users,
      zones,
      agents,
      dailyReports: dailyReports.filter((r) => r.recordStatus === 'active'),
      bitSubscriptions: bitSubscriptions.filter((s) => s.recordStatus === 'active'),
      bitPayments: bitPayments.filter((p) => p.recordStatus === 'active'),
      bitChanges: bitChanges.filter((c) => c.recordStatus === 'active'),
      auditLogs,
      syncLogs,
    });
    const blob = new Blob([new Uint8Array(buffer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DARS2_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);

    await writeAuditLog({
      action: 'EXCEL_EXPORT',
      recordType: 'excel_sync',
      recordRef: `DARS2_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`,
      summary: `Exported 9-sheet Excel workbook (${dailyReports.length} reports, ${bitSubscriptions.length} subscriptions).`,
      userRole: userProfile?.roleId,
    }).catch(() => {});
    notify('success', '9-sheet Excel workbook exported.');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const buffer = await file.arrayBuffer();
    const existingReportCodes = new Set(dailyReports.map((r) => r.reportCode.toUpperCase()));
    const existingZoneCodes = new Set(zones.map((z) => z.code.toUpperCase()));
    const parsed = parseAndValidateDarsWorkbook(buffer, existingReportCodes, existingZoneCodes);
    setPreview(parsed);
  };

  const importReadiness = useMemo(() => {
    if (!preview) return null;
    const zoneByCodeOrId = new Map<string, { id: string; name: string; code: string }>();
    for (const z of zones) {
      zoneByCodeOrId.set(z.id, { id: z.id, name: z.name, code: z.code });
      zoneByCodeOrId.set(z.code.toUpperCase(), { id: z.id, name: z.name, code: z.code });
    }
    const pendingZoneCodes = new Set(preview.zones.map((z) => z.code.toUpperCase()));

    const agentByCodeOrId = new Map<
      string,
      {
        id: string;
        fullName: string;
        agentCode: string;
        zoneId: string;
        userId?: string;
        supervisorId?: string;
      }
    >();
    for (const a of agents) {
      agentByCodeOrId.set(a.id, a);
      agentByCodeOrId.set(a.agentCode.toUpperCase(), a);
    }

    const rowErrors: { row: number; message: string }[] = [];
    const validReports = preview.dailyReports.filter((r, idx) => {
      const matchedAgent =
        agentByCodeOrId.get(r.agentCodeOrId) ??
        agentByCodeOrId.get(r.agentCodeOrId.toUpperCase());
      if (!matchedAgent) {
        rowErrors.push({
          row: idx + 2,
          message: `Report ${r.reportCode}: Agent "${r.agentCodeOrId}" does not exist in active Agents.`,
        });
        return false;
      }
      const matchedZone =
        zoneByCodeOrId.get(r.zoneCodeOrId) ??
        zoneByCodeOrId.get(r.zoneCodeOrId.toUpperCase());
      if (!matchedZone && !pendingZoneCodes.has(r.zoneCodeOrId.toUpperCase())) {
        rowErrors.push({
          row: idx + 2,
          message: `Report ${r.reportCode}: Zone "${r.zoneCodeOrId}" does not exist.`,
        });
        return false;
      }
      if (matchedZone && matchedAgent.zoneId !== matchedZone.id) {
        rowErrors.push({
          row: idx + 2,
          message: `Report ${r.reportCode}: Agent "${matchedAgent.agentCode}" belongs to zone "${matchedAgent.zoneId}", not "${matchedZone.code}".`,
        });
        return false;
      }
      if (!isAdmin) {
        const callerZones = userProfile?.zoneIds ?? [];
        const inZone = callerZones.includes(matchedAgent.zoneId);
        const ownsAgent =
          (userProfile?.roleId === 'supervisor' &&
            matchedAgent.supervisorId === firebaseUser?.uid) ||
          (userProfile?.roleId === 'agent' && matchedAgent.userId === firebaseUser?.uid);
        if (!inZone || !ownsAgent) {
          rowErrors.push({
            row: idx + 2,
            message: `Report ${r.reportCode}: Agent "${matchedAgent.agentCode}" is outside your assigned zone or ownership scope.`,
          });
          return false;
        }
      }
      if (
        !settings.allowDuplicateDailyReports &&
        hasDuplicateDailyReport(dailyReports, matchedAgent.id, r.reportingDate)
      ) {
        rowErrors.push({
          row: idx + 2,
          message: `Report ${r.reportCode}: Duplicate daily report for ${matchedAgent.fullName} on ${r.reportingDate}.`,
        });
        return false;
      }
      return true;
    });

    return {
      zoneByCodeOrId,
      agentByCodeOrId,
      validReports,
      rowErrors,
    };
  }, [
    preview,
    zones,
    agents,
    dailyReports,
    settings.allowDuplicateDailyReports,
    isAdmin,
    userProfile?.roleId,
    userProfile?.zoneIds,
    firebaseUser?.uid,
  ]);

  const handleCommitImport = async () => {
    if (!preview || !importReadiness || !firebaseUser) return;
    setImporting(true);
    try {
      let zonesCreated = 0;
      let reportsCreated = 0;
      const createdZonesByCode = new Map<string, { id: string; name: string }>();

      if (preview.zones.length > 0 && can('zones', 'create')) {
        for (const z of preview.zones) {
          const zId = makeDocId('ZONE');
          await setDoc(doc(db, 'zones', zId), {
            code: z.code,
            name: z.name,
            region: z.region,
            supervisorIds: [],
            isActive: z.isActive,
            recordStatus: 'active',
            version: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: firebaseUser.uid,
            updatedBy: firebaseUser.uid,
          });
          createdZonesByCode.set(z.code.toUpperCase(), { id: zId, name: z.name });
          zonesCreated += 1;
        }
      }

      if (importReadiness.validReports.length > 0 && can('daily_reports', 'create')) {
        for (const r of importReadiness.validReports) {
          const matchedAgent =
            importReadiness.agentByCodeOrId.get(r.agentCodeOrId) ??
            importReadiness.agentByCodeOrId.get(r.agentCodeOrId.toUpperCase());
          const matchedZone =
            importReadiness.zoneByCodeOrId.get(r.zoneCodeOrId) ??
            importReadiness.zoneByCodeOrId.get(r.zoneCodeOrId.toUpperCase()) ??
            createdZonesByCode.get(r.zoneCodeOrId.toUpperCase());

          if (!matchedAgent || !matchedZone) continue;

          const rId = makeDocId('RPT');
          const idempotencyKey = buildDailyReportIdempotencyKey(
            matchedAgent.id,
            r.reportingDate,
            settings.allowDuplicateDailyReports,
            r.reportCode
          );

          await setDoc(doc(db, 'daily_reports', rId), {
            reportCode: r.reportCode,
            reportingDate: r.reportingDate,
            agentId: matchedAgent.id,
            agentName: matchedAgent.fullName,
            ...(matchedAgent.userId ? { agentUserId: matchedAgent.userId } : {}),
            zoneId: matchedZone.id,
            zoneName: matchedZone.name,
            ...(matchedAgent.supervisorId ? { supervisorId: matchedAgent.supervisorId } : {}),
            amountCollectedMinor: r.amountCollectedMinor,
            newCustomersCount: r.newCustomersCount,
            subscribersCount: r.subscribersCount,
            loanApplicantsCount: r.loanApplicantsCount,
            loanApplicantsAmountMinor: r.loanApplicantsAmountMinor,
            savingsAccountsCount: r.savingsAccountsCount,
            fixedDepositsCount: r.fixedDepositsCount,
            totalWithdrawalsMinor: r.totalWithdrawalsMinor,
            ...(r.notes ? { notes: r.notes } : {}),
            submittedAt: new Date().toISOString(),
            status: 'Submitted',
            idempotencyKey,
            recordStatus: 'active',
            version: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: firebaseUser.uid,
            updatedBy: firebaseUser.uid,
          });
          reportsCreated += 1;
        }
      }

      await writeAuditLog({
        action: 'EXCEL_IMPORT',
        recordType: 'excel_sync',
        recordRef: fileName || 'workbook.xlsx',
        summary: `Imported ${zonesCreated} zone(s) and ${reportsCreated} daily report(s) from Excel.`,
        userRole: userProfile?.roleId,
      });

      await refreshAllData();
      notify('success', `Imported ${zonesCreated} zone(s) and ${reportsCreated} daily report(s).`);
      setPreview(null);
      setFileName('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Excel import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleSelectDesktopFolder = async () => {
    if (!window.darsDesktop) return;
    const selected = await window.darsDesktop.selectExcelSyncFolder();
    if (selected) {
      await fetchDesktopStatus();
      notify('success', `Excel watch folder configured: ${selected}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Excel Import, Export & Controlled Synchronization
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Generate structured 9-sheet workbooks, validate imports before committing, and manage desktop folder watching.
          </p>
        </div>

        {can('excel_sync', 'export') && (
          <button
            type="button"
            onClick={handleExportWorkbook}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-sm font-medium hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export 9-Sheet Workbook
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Workbook Import & Validation Preview
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">.xlsx</span>
          </div>

          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-3">
            <Upload className="w-7 h-7 mx-auto text-slate-400" />
            <div className="text-sm text-slate-700 dark:text-slate-200 font-medium">
              Select a DARS 2.0 Excel workbook (.xlsx) to validate
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
              Validates sheet headers, YYYY-MM-DD dates, non-negative GHS monetary columns, duplicate report codes, and blocks deprecated DARS 1.x columns.
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{fileName ? `Selected: ${fileName}` : 'Choose .xlsx File'}</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          {preview && importReadiness && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Sheets Found</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {preview.foundSheets.length}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">New Zones</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {preview.zones.length}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Valid Reports</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {importReadiness.validReports.length}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Validation Issues</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    {preview.errors.length + importReadiness.rowErrors.length}
                  </div>
                </div>
              </div>

              {(preview.errors.length > 0 || importReadiness.rowErrors.length > 0) && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 space-y-2 max-h-56 overflow-y-auto">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Validation Findings</span>
                  </div>
                  <ul className="space-y-1 text-xs text-rose-700 dark:text-rose-300">
                    {preview.errors.map((err, i) => (
                      <li key={`pe_${i}`}>
                        [{err.sheet} row {err.row}] {err.field}: {err.message}
                      </li>
                    ))}
                    {importReadiness.rowErrors.map((err, i) => (
                      <li key={`re_${i}`}>
                        [Daily Reports row {err.row}] {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {importReadiness.validReports.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 font-medium">Report Code</th>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Agent</th>
                        <th className="px-3 py-2 font-medium">Zone</th>
                        <th className="px-3 py-2 font-medium text-right">Collected</th>
                        <th className="px-3 py-2 font-medium text-right">Withdrawals</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {importReadiness.validReports.slice(0, 12).map((r) => (
                        <tr key={r.reportCode}>
                          <td className="px-3 py-2 font-mono">{r.reportCode}</td>
                          <td className="px-3 py-2 font-mono tabular-nums">{r.reportingDate}</td>
                          <td className="px-3 py-2">{r.agentCodeOrId}</td>
                          <td className="px-3 py-2">{r.zoneCodeOrId}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatGHS(r.amountCollectedMinor)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatGHS(r.totalWithdrawalsMinor)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setFileName('');
                  }}
                  className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  Clear Preview
                </button>
                {(preview.zones.length > 0 || importReadiness.validReports.length > 0) &&
                  can('excel_sync', 'create') && (
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleCommitImport}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {importing ? 'Importing...' : 'Commit Validated Rows'}
                    </button>
                  )}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Windows Desktop Watch Service
                </h2>
              </div>
              {isDesktop && (
                <button
                  type="button"
                  onClick={fetchDesktopStatus}
                  aria-label="Refresh desktop Excel status"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDesktopStatus ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {isDesktop && desktopExcel ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Watcher State</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {desktopExcel.watching ? 'Active' : 'Idle'}
                  </span>
                </div>
                <div className="space-y-1 py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400 block">Watched Folder</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                    {desktopExcel.folderPath ?? 'Not configured'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Pending Workbooks</span>
                  <span className="font-mono tabular-nums">{desktopExcel.pendingWorkbookCount}</span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-500 dark:text-slate-400">Last Scan</span>
                  <span className="font-mono">{desktopExcel.lastScannedAt ?? 'Never'}</span>
                </div>
                {desktopExcel.lastError && (
                  <p className="text-rose-600 dark:text-rose-400">{desktopExcel.lastError}</p>
                )}
                <button
                  type="button"
                  onClick={handleSelectDesktopFolder}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-medium hover:opacity-90"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Select Watch Folder
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Controlled automatic folder watching runs inside the Windows Electron Desktop client using SHA-256 checksum deduplication and local SQLite staging.
                </p>
                <p>
                  In the web browser, use the upload validator on the left to inspect and commit Excel workbooks safely.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Standard 9-Sheet Schema
            </h3>
            <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside">
              {DARS_WORKBOOK_SHEETS.map((sheet) => (
                <li key={sheet}>{sheet}</li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
