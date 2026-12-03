import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildDarsWorkbookBuffer,
  DARS_WORKBOOK_SHEETS,
  parseAndValidateDarsWorkbook,
} from './excel';
import type { DailyReport, Zone } from '../types/dars';

test('Excel export generates all 9 DARS worksheets and round-trips valid import preview', () => {
  const zones: Zone[] = [
    {
      id: 'z1',
      code: 'KUM-C',
      name: 'Kumasi Central',
      region: 'Ashanti',
      isActive: true,
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
  ];
  const dailyReports: DailyReport[] = [
    {
      id: 'r1',
      reportCode: 'DR-20261202-001',
      reportingDate: '2026-12-02',
      agentId: 'ag1',
      agentName: 'Kojo Appiah',
      zoneId: 'z1',
      zoneName: 'Kumasi Central',
      amountCollectedMinor: 150050,
      newCustomersCount: 4,
      subscribersCount: 6,
      loanApplicantsCount: 2,
      loanApplicantsAmountMinor: 500000,
      savingsAccountsCount: 3,
      fixedDepositsCount: 1,
      totalWithdrawalsMinor: 25000,
      status: 'Approved',
      idempotencyKey: 'DR_ag1_2026-12-02',
      recordStatus: 'active',
      version: 1,
      createdBy: 'u1',
      updatedBy: 'u1',
    },
  ];

  const buffer = buildDarsWorkbookBuffer({
    users: [],
    zones,
    agents: [],
    dailyReports,
    bitSubscriptions: [],
    bitPayments: [],
    bitChanges: [],
    auditLogs: [],
    syncLogs: [],
  });

  const preview = parseAndValidateDarsWorkbook(buffer);
  assert.equal(preview.isValidStructure, true);
  assert.deepEqual(preview.foundSheets, [...DARS_WORKBOOK_SHEETS]);
  assert.equal(preview.errors.length, 0);
  assert.equal(preview.zones.length, 1);
  assert.equal(preview.zones[0].code, 'KUM-C');
  assert.equal(preview.dailyReports.length, 1);
  assert.equal(preview.dailyReports[0].amountCollectedMinor, 150050);

  // Duplicate detection against existing server references
  const dupPreview = parseAndValidateDarsWorkbook(
    buffer,
    new Set(['DR-20261202-001']),
    new Set(['KUM-C'])
  );
  assert.equal(dupPreview.errors.length, 2);
});

test('Excel import rejects invalid workbooks, bad dates, and deprecated fields', () => {
  const wb = XLSX.utils.book_new();
  const badSheet = XLSX.utils.json_to_sheet([
    {
      ReportCode: 'DR-BAD-1',
      ReportingDate: 'not-a-date',
      AgentID: 'ag1',
      ZoneID: 'z1',
      AmountCollectedGHS: 100,
      cashReturned: 50,
    },
  ]);
  XLSX.utils.book_append_sheet(wb, badSheet, 'Daily Reports');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const preview = parseAndValidateDarsWorkbook(buf);
  assert.equal(preview.isValidStructure, false); // missing Zones sheet
  assert.ok(preview.errors.some((e) => e.field === 'cashReturned'));
  assert.ok(preview.errors.some((e) => e.field === 'ReportingDate'));
});
