/**
 * Precision-safe currency utilities for GHS (Ghana Cedis).
 * All monetary amounts are stored as integer minor units (pesewas: 1 GHS = 100 pesewas)
 * to eliminate IEEE-754 floating-point drift.
 */

export function toMinorUnits(majorAmount: number | string): number {
  if (typeof majorAmount === 'string') {
    const cleaned = majorAmount.replace(/,/g, '').replace(/GHS/gi, '').trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error('Invalid monetary amount');
    }
    return Math.round(parsed * 100);
  }
  if (!Number.isFinite(majorAmount) || majorAmount < 0) {
    throw new Error('Invalid monetary amount');
  }
  return Math.round(majorAmount * 100);
}

export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isFinite(minorUnits)) return 0;
  return Math.round(minorUnits) / 100;
}

export function formatGHS(minorUnits: number, includeCode = true): string {
  const safeMinor = Number.isFinite(minorUnits) ? Math.round(minorUnits) : 0;
  const major = safeMinor / 100;
  const formatted = major.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return includeCode ? `GHS ${formatted}` : formatted;
}

export function addMinor(...values: number[]): number {
  return values.reduce((acc, val) => acc + (Number.isFinite(val) ? Math.round(val) : 0), 0);
}

export function subtractMinor(a: number, b: number): number {
  const left = Number.isFinite(a) ? Math.round(a) : 0;
  const right = Number.isFinite(b) ? Math.round(b) : 0;
  return Math.max(0, left - right);
}

export function computeOutstandingBalance(expectedMinor: number, paidMinor: number): number {
  return subtractMinor(expectedMinor, paidMinor);
}
