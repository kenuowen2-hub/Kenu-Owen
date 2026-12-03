import { toMinorUnits } from './money';

const BLOCKED_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const REMOVED_DAILY_REPORT_FIELDS = [
  'newBitSubscriptions',
  'bitChanges',
  'cashReturned',
  'cashRemitted',
] as const;

export function sanitizeId(input: string, maxLen = 128): string {
  const cleaned = input.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  if (!cleaned) throw new Error('Invalid identifier');
  return cleaned;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function sanitizePlainObject<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (BLOCKED_PROTO_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out as T;
}

export function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function validateDailyReportInput(input: {
  reportingDate: string;
  agentId: string;
  zoneId: string;
  amountCollectedMajor: number | string;
  newCustomersCount: number;
  subscribersCount: number;
  loanApplicantsCount: number;
  loanApplicantsAmountMajor: number | string;
  savingsAccountsCount: number;
  fixedDepositsCount: number;
  totalWithdrawalsMajor: number | string;
  notes?: string;
  requireLoanApplicantsAmount?: boolean;
}): { valid: boolean; errors: string[]; normalized?: {
  amountCollectedMinor: number;
  loanApplicantsAmountMinor: number;
  totalWithdrawalsMinor: number;
  newCustomersCount: number;
  subscribersCount: number;
  loanApplicantsCount: number;
  savingsAccountsCount: number;
  fixedDepositsCount: number;
  notes: string;
} } {
  const errors: string[] = [];
  if (!isValidIsoDate(input.reportingDate)) {
    errors.push('Reporting date must use YYYY-MM-DD format.');
  }
  if (!input.agentId || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.agentId)) {
    errors.push('A valid Agent must be selected.');
  }
  if (!input.zoneId || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.zoneId)) {
    errors.push('A valid Zone must be selected.');
  }

  let amountCollectedMinor = 0;
  let loanApplicantsAmountMinor = 0;
  let totalWithdrawalsMinor = 0;
  try {
    amountCollectedMinor = toMinorUnits(input.amountCollectedMajor);
  } catch {
    errors.push('Amount Collected (GHS) must be a valid non-negative number.');
  }
  try {
    loanApplicantsAmountMinor = toMinorUnits(input.loanApplicantsAmountMajor);
  } catch {
    errors.push('Amount of Loan Applicants (GHS) must be a valid non-negative number.');
  }
  try {
    totalWithdrawalsMinor = toMinorUnits(input.totalWithdrawalsMajor);
  } catch {
    errors.push('Total Withdrawals (GHS) must be a valid non-negative number.');
  }

  const counts = [
    ['Number of New Customers', input.newCustomersCount],
    ['Number of Subscribers', input.subscribersCount],
    ['Number of Loan Applicants', input.loanApplicantsCount],
    ['Number of Savings Accounts', input.savingsAccountsCount],
    ['Number of Fixed Deposits', input.fixedDepositsCount],
  ] as const;

  for (const [label, count] of counts) {
    if (!Number.isInteger(count) || count < 0) {
      errors.push(`${label} must be a non-negative whole integer.`);
    }
  }

  if (
    input.requireLoanApplicantsAmount &&
    input.loanApplicantsCount > 0 &&
    loanApplicantsAmountMinor <= 0
  ) {
    errors.push('Loan Applicants Amount is required when loan applicants count > 0.');
  }

  const notes = clampString(input.notes ?? '', 2000);
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    normalized: {
      amountCollectedMinor,
      loanApplicantsAmountMinor,
      totalWithdrawalsMinor,
      newCustomersCount: input.newCustomersCount,
      subscribersCount: input.subscribersCount,
      loanApplicantsCount: input.loanApplicantsCount,
      savingsAccountsCount: input.savingsAccountsCount,
      fixedDepositsCount: input.fixedDepositsCount,
      notes,
    },
  };
}
