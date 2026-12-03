import * as XLSX from 'xlsx';
import type {
  Agent,
  AuditLog,
  BitChange,
  BitPayment,
  BitSubscription,
  DailyReport,
  SyncLog,
  UserAccount,
  Zone,
} from '../types/dars';
import { fromMinorUnits, toMinorUnits } from './money';
import { isValidIsoDate, REMOVED_DAILY_REPORT_FIELDS } from './validation';

export const DARS_WORKBOOK_SHEETS = [
  'Users',
  'Zones',
  'Agents',
  'Daily Reports',
  'Bit Subscriptions',
  'Bit Payments',
  'Bit Changes',
  'Audit Summary',
  'Synchronization Summary',
] as const;

export interface ExcelExportInput {
  users: UserAccount[];
  zones: Zone[];
  agents: Agent[];
  dailyReports: DailyReport[];
  bitSubscriptions: BitSubscription[];
  bitPayments: BitPayment[];
  bitChanges: BitChange[];
  auditLogs: AuditLog[];
  syncLogs: SyncLog[];
}

export interface ExcelValidationError {
  sheet: string;
  row: number;
  field: string;
  message: string;
}

export interface ParsedDailyReportImportRow {
  reportCode: string;
  reportingDate: string;
  agentCodeOrId: string;
  zoneCodeOrId: string;
  amountCollectedMinor: number;
  newCustomersCount: number;
  subscribersCount: number;
  loanApplicantsCount: number;
  loanApplicantsAmountMinor: number;
  savingsAccountsCount: number;
  fixedDepositsCount: number;
  totalWithdrawalsMinor: number;
  notes: string;
}

export interface ParsedZoneImportRow {
  code: string;
  name: string;
  region: string;
  isActive: boolean;
}

export interface ExcelImportPreview {
  isValidStructure: boolean;
  foundSheets: string[];
  missingSheets: string[];
  zones: ParsedZoneImportRow[];
  dailyReports: ParsedDailyReportImportRow[];
  errors: ExcelValidationError[];
}

export function buildDarsWorkbookBuffer(data: ExcelExportInput): Uint8Array {
  const wb = XLSX.utils.book_new();

  const usersRows = data.users.map((u) => ({
    UID: u.uid,
    Username: u.username,
    FullName: u.fullName,
    Email: u.email,
    Role: u.roleId,
    Active: u.isActive ? 'Yes' : 'No',
    Zones: (u.zoneIds ?? []).join(', '),
  }));

  const zonesRows = data.zones.map((z) => ({
    ZoneID: z.id,
    Code: z.code,
    Name: z.name,
    Region: z.region ?? '',
    Active: z.isActive ? 'Yes' : 'No',
  }));

  const agentsRows = data.agents.map((a) => ({
    AgentID: a.id,
    AgentCode: a.agentCode,
    FullName: a.fullName,
    Username: a.username ?? '',
    Phone: a.phone ?? '',
    ZoneID: a.zoneId,
    SupervisorID: a.supervisorId ?? '',
    Status: a.employmentStatus,
  }));

  const reportRows = data.dailyReports.map((r) => ({
    ReportCode: r.reportCode,
    ReportingDate: r.reportingDate,
    AgentID: r.agentId,
    AgentName: r.agentName,
    ZoneID: r.zoneId,
    ZoneName: r.zoneName,
    AmountCollectedGHS: fromMinorUnits(r.amountCollectedMinor),
    NewCustomers: r.newCustomersCount,
    Subscribers: r.subscribersCount,
    LoanApplicants: r.loanApplicantsCount,
    LoanApplicantsAmountGHS: fromMinorUnits(r.loanApplicantsAmountMinor),
    SavingsAccounts: r.savingsAccountsCount,
    FixedDeposits: r.fixedDepositsCount,
    TotalWithdrawalsGHS: fromMinorUnits(r.totalWithdrawalsMinor),
    Status: r.status,
    Notes: r.notes ?? '',
  }));

  const subRows = data.bitSubscriptions.map((s) => ({
    SubscriptionRef: s.subscriptionRef,
    SubscriberName: s.subscriberName,
    Phone: s.subscriberPhone ?? '',
    AgentID: s.agentId,
    ZoneID: s.zoneId,
    SubscriptionDate: s.subscriptionDate,
    Plan: s.planName,
    ExpectedGHS: fromMinorUnits(s.expectedAmountMinor),
    PaidGHS: fromMinorUnits(s.paidAmountMinor),
    OutstandingGHS: fromMinorUnits(s.outstandingBalanceMinor),
    Frequency: s.paymentFrequency,
    Status: s.status,
  }));

  const paymentRows = data.bitPayments.map((p) => ({
    PaymentID: p.id,
    SubscriptionRef: p.subscriptionRef,
    AgentID: p.agentId,
    ZoneID: p.zoneId,
    PaymentDate: p.paymentDate,
    AmountGHS: fromMinorUnits(p.amountMinor),
    Method: p.paymentMethod,
    ReceiptRef: p.receiptRef ?? '',
  }));

  const changeRows = data.bitChanges.map((c) => ({
    ChangeRef: c.changeRef,
    SubscriptionRef: c.subscriptionRef,
    ChangeType: c.changeType,
    RequestDate: c.requestDate,
    Reason: c.reason,
    ApprovalStatus: c.approvalStatus,
    AgentID: c.agentId,
    ZoneID: c.zoneId,
  }));

  const auditRows = data.auditLogs.map((l) => ({
    AuditID: l.id,
    UserID: l.userId,
    Role: l.userRole ?? '',
    Action: l.action,
    RecordType: l.recordType,
    RecordRef: l.recordRef,
    Summary: l.summary,
  }));

  const syncRows = data.syncLogs.map((s) => ({
    SyncID: s.id,
    Platform: s.platform,
    DeviceID: s.deviceId,
    Attempted: s.attemptedCount,
    Succeeded: s.succeededCount,
    Failed: s.failedCount,
    Conflicts: s.conflictCount,
    Status: s.status,
  }));

  const sheetsData: [string, Record<string, unknown>[]][] = [
    ['Users', usersRows],
    ['Zones', zonesRows],
    ['Agents', agentsRows],
    ['Daily Reports', reportRows],
    ['Bit Subscriptions', subRows],
    ['Bit Payments', paymentRows],
    ['Bit Changes', changeRows],
    ['Audit Summary', auditRows],
    ['Synchronization Summary', syncRows],
  ];

  for (const [name, rows] of sheetsData) {
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'No records' }]);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }

  const arr = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(arr);
}

export function parseAndValidateDarsWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  existingReportCodes: Set<string> = new Set(),
  existingZoneCodes: Set<string> = new Set()
): ExcelImportPreview {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const foundSheets = wb.SheetNames ?? [];
  const missingSheets = DARS_WORKBOOK_SHEETS.filter(
    (s) => !foundSheets.includes(s) && (s === 'Zones' || s === 'Daily Reports')
  );

  const errors: ExcelValidationError[] = [];
  const zones: ParsedZoneImportRow[] = [];
  const dailyReports: ParsedDailyReportImportRow[] = [];

  if (missingSheets.length > 0) {
    errors.push({
      sheet: 'Workbook',
      row: 0,
      field: 'Sheets',
      message: `Missing required worksheets: ${missingSheets.join(', ')}`,
    });
  }

  const seenZoneCodes = new Set(existingZoneCodes);
  if (foundSheets.includes('Zones')) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Zones']);
    rows.forEach((row, idx) => {
      const rowNum = idx + 2;
      if (row.Info === 'No records') return;
      const code = String(row.Code ?? '').trim().toUpperCase();
      const name = String(row.Name ?? '').trim();
      const region = String(row.Region ?? '').trim();
      const activeRaw = String(row.Active ?? 'Yes').trim().toLowerCase();

      if (!code || !/^[A-Z0-9_-]{2,24}$/.test(code)) {
        errors.push({
          sheet: 'Zones',
          row: rowNum,
          field: 'Code',
          message: 'Zone Code must be 2–24 uppercase alphanumeric/underscore/hyphen characters.',
        });
        return;
      }
      if (!name) {
        errors.push({ sheet: 'Zones', row: rowNum, field: 'Name', message: 'Zone Name is required.' });
        return;
      }
      if (seenZoneCodes.has(code)) {
        errors.push({
          sheet: 'Zones',
          row: rowNum,
          field: 'Code',
          message: `Duplicate Zone Code "${code}".`,
        });
        return;
      }
      seenZoneCodes.add(code);
      zones.push({
        code,
        name,
        region,
        isActive: activeRaw !== 'no' && activeRaw !== 'false',
      });
    });
  }

  const seenReportCodes = new Set(existingReportCodes);
  if (foundSheets.includes('Daily Reports')) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Daily Reports']);
    rows.forEach((row, idx) => {
      const rowNum = idx + 2;
      if (row.Info === 'No records') return;

      for (const removedField of REMOVED_DAILY_REPORT_FIELDS) {
        if (removedField in row) {
          errors.push({
            sheet: 'Daily Reports',
            row: rowNum,
            field: removedField,
            message: `Deprecated field "${removedField}" is not permitted in DARS 2.0.`,
          });
        }
      }

      const reportCode = String(row.ReportCode ?? '').trim().toUpperCase();
      const reportingDate = String(row.ReportingDate ?? '').trim();
      const agentCodeOrId = String(row.AgentID ?? row.AgentCode ?? '').trim();
      const zoneCodeOrId = String(row.ZoneID ?? row.ZoneCode ?? '').trim();

      if (!reportCode || !/^[A-Z0-9_-]{3,64}$/.test(reportCode)) {
        errors.push({
          sheet: 'Daily Reports',
          row: rowNum,
          field: 'ReportCode',
          message: 'Valid ReportCode is required.',
        });
        return;
      }
      if (seenReportCodes.has(reportCode)) {
        errors.push({
          sheet: 'Daily Reports',
          row: rowNum,
          field: 'ReportCode',
          message: `Duplicate ReportCode "${reportCode}".`,
        });
        return;
      }
      if (!isValidIsoDate(reportingDate)) {
        errors.push({
          sheet: 'Daily Reports',
          row: rowNum,
          field: 'ReportingDate',
          message: 'ReportingDate must be YYYY-MM-DD.',
        });
        return;
      }
      if (!agentCodeOrId || !zoneCodeOrId) {
        errors.push({
          sheet: 'Daily Reports',
          row: rowNum,
          field: 'AgentID/ZoneID',
          message: 'AgentID and ZoneID are required.',
        });
        return;
      }

      let amountCollectedMinor = 0;
      let loanApplicantsAmountMinor = 0;
      let totalWithdrawalsMinor = 0;
      try {
        amountCollectedMinor = toMinorUnits(Number(row.AmountCollectedGHS ?? 0));
        loanApplicantsAmountMinor = toMinorUnits(Number(row.LoanApplicantsAmountGHS ?? 0));
        totalWithdrawalsMinor = toMinorUnits(Number(row.TotalWithdrawalsGHS ?? 0));
      } catch {
        errors.push({
          sheet: 'Daily Reports',
          row: rowNum,
          field: 'Monetary',
          message: 'Monetary GHS values must be valid non-negative numbers.',
        });
        return;
      }

      const intFields = [
        ['NewCustomers', Number(row.NewCustomers ?? 0)],
        ['Subscribers', Number(row.Subscribers ?? 0)],
        ['LoanApplicants', Number(row.LoanApplicants ?? 0)],
        ['SavingsAccounts', Number(row.SavingsAccounts ?? 0)],
        ['FixedDeposits', Number(row.FixedDeposits ?? 0)],
      ] as const;

      for (const [fName, val] of intFields) {
        if (!Number.isInteger(val) || val < 0) {
          errors.push({
            sheet: 'Daily Reports',
            row: rowNum,
            field: fName,
            message: `${fName} must be a non-negative integer.`,
          });
          return;
        }
      }

      seenReportCodes.add(reportCode);
      dailyReports.push({
        reportCode,
        reportingDate,
        agentCodeOrId,
        zoneCodeOrId,
        amountCollectedMinor,
        newCustomersCount: Number(row.NewCustomers ?? 0),
        subscribersCount: Number(row.Subscribers ?? 0),
        loanApplicantsCount: Number(row.LoanApplicants ?? 0),
        loanApplicantsAmountMinor,
        savingsAccountsCount: Number(row.SavingsAccounts ?? 0),
        fixedDepositsCount: Number(row.FixedDeposits ?? 0),
        totalWithdrawalsMinor,
        notes: String(row.Notes ?? '').trim().slice(0, 2000),
      });
    });
  }

  return {
    isValidStructure: missingSheets.length === 0,
    foundSheets,
    missingSheets,
    zones,
    dailyReports,
    errors,
  };
}
