import type { Agent, DailyReport, ReportStatus, Zone } from '../types/dars';
import { addMinor } from './money';

export interface DashboardFilter {
  fromDate?: string;
  toDate?: string;
  agentId?: string;
  zoneId?: string;
  status?: ReportStatus | 'All';
  referenceDate: string; // YYYY-MM-DD for "today"
}

export interface DashboardSummary {
  totalAmountCollectedTodayMinor: number;
  totalAmountCollectedFilteredMinor: number;
  totalNewCustomersAndSubscribers: number;
  totalNewCustomers: number;
  totalSubscribers: number;
  totalLoanApplicants: number;
  totalLoanApplicantsAmountMinor: number;
  totalSavingsAccounts: number;
  totalFixedDeposits: number;
  totalWithdrawalsMinor: number;
  agentsSubmittedCount: number;
  agentsNotSubmittedCount: number;
  pendingApprovalsCount: number;
}

export interface PerformancePoint {
  label: string;
  key: string;
  collectedMinor: number;
  withdrawalsMinor: number;
  reportCount: number;
}

export interface EntityPerformance {
  id: string;
  name: string;
  collectedMinor: number;
  withdrawalsMinor: number;
  newCustomers: number;
  subscribers: number;
  reportCount: number;
}

/**
 * Counts a report toward financial totals only when active and not Rejected/Archived.
 * (Drafts are also excluded from authoritative financial totals unless explicitly selected).
 */
export function isCountableReport(report: DailyReport, includePending = true): boolean {
  if (report.recordStatus !== 'active') return false;
  if (report.status === 'Rejected' || report.status === 'Archived' || report.status === 'Draft') {
    return false;
  }
  if (!includePending && report.status !== 'Approved') return false;
  return true;
}

export function filterDailyReports(
  reports: DailyReport[],
  filter: DashboardFilter
): DailyReport[] {
  return reports.filter((r) => {
    if (r.recordStatus !== 'active') return false;
    if (filter.fromDate && r.reportingDate < filter.fromDate) return false;
    if (filter.toDate && r.reportingDate > filter.toDate) return false;
    if (filter.agentId && filter.agentId !== 'All' && r.agentId !== filter.agentId) return false;
    if (filter.zoneId && filter.zoneId !== 'All' && r.zoneId !== filter.zoneId) return false;
    if (filter.status && filter.status !== 'All' && r.status !== filter.status) return false;
    return true;
  });
}

export function computeDashboardSummary(
  reports: DailyReport[],
  agents: Agent[],
  filter: DashboardFilter
): DashboardSummary {
  const activeAgents = agents.filter((a) => {
    if (a.recordStatus !== 'active' || a.employmentStatus !== 'Active') return false;
    if (filter.zoneId && filter.zoneId !== 'All' && a.zoneId !== filter.zoneId) return false;
    if (filter.agentId && filter.agentId !== 'All' && a.id !== filter.agentId) return false;
    return true;
  });

  const filteredReports = filterDailyReports(reports, filter);
  const countableFiltered = filteredReports.filter((r) => isCountableReport(r, true));

  const todayCountable = reports.filter(
    (r) =>
      r.reportingDate === filter.referenceDate &&
      isCountableReport(r, true) &&
      (!filter.zoneId || filter.zoneId === 'All' || r.zoneId === filter.zoneId) &&
      (!filter.agentId || filter.agentId === 'All' || r.agentId === filter.agentId)
  );

  const submittedAgentIdsToday = new Set(todayCountable.map((r) => r.agentId));
  let agentsSubmittedCount = 0;
  let agentsNotSubmittedCount = 0;
  for (const agent of activeAgents) {
    if (submittedAgentIdsToday.has(agent.id)) {
      agentsSubmittedCount += 1;
    } else {
      agentsNotSubmittedCount += 1;
    }
  }

  let totalAmountCollectedTodayMinor = 0;
  for (const r of todayCountable) {
    totalAmountCollectedTodayMinor = addMinor(totalAmountCollectedTodayMinor, r.amountCollectedMinor);
  }

  let totalAmountCollectedFilteredMinor = 0;
  let totalNewCustomers = 0;
  let totalSubscribers = 0;
  let totalLoanApplicants = 0;
  let totalLoanApplicantsAmountMinor = 0;
  let totalSavingsAccounts = 0;
  let totalFixedDeposits = 0;
  let totalWithdrawalsMinor = 0;

  for (const r of countableFiltered) {
    totalAmountCollectedFilteredMinor = addMinor(
      totalAmountCollectedFilteredMinor,
      r.amountCollectedMinor
    );
    totalNewCustomers += r.newCustomersCount;
    totalSubscribers += r.subscribersCount;
    totalLoanApplicants += r.loanApplicantsCount;
    totalLoanApplicantsAmountMinor = addMinor(
      totalLoanApplicantsAmountMinor,
      r.loanApplicantsAmountMinor
    );
    totalSavingsAccounts += r.savingsAccountsCount;
    totalFixedDeposits += r.fixedDepositsCount;
    totalWithdrawalsMinor = addMinor(totalWithdrawalsMinor, r.totalWithdrawalsMinor);
  }

  const pendingApprovalsCount = reports.filter(
    (r) =>
      r.recordStatus === 'active' &&
      (r.status === 'Submitted' || r.status === 'Pending Approval')
  ).length;

  return {
    totalAmountCollectedTodayMinor,
    totalAmountCollectedFilteredMinor,
    totalNewCustomersAndSubscribers: totalNewCustomers + totalSubscribers,
    totalNewCustomers,
    totalSubscribers,
    totalLoanApplicants,
    totalLoanApplicantsAmountMinor,
    totalSavingsAccounts,
    totalFixedDeposits,
    totalWithdrawalsMinor,
    agentsSubmittedCount,
    agentsNotSubmittedCount,
    pendingApprovalsCount,
  };
}

export function aggregatePerformanceSeries(
  reports: DailyReport[],
  granularity: 'daily' | 'weekly' | 'monthly'
): PerformancePoint[] {
  const buckets = new Map<string, PerformancePoint>();
  for (const r of reports) {
    if (!isCountableReport(r, true)) continue;
    let key = r.reportingDate;
    let label = r.reportingDate.slice(5); // MM-DD
    if (granularity === 'monthly') {
      key = r.reportingDate.slice(0, 7); // YYYY-MM
      label = key;
    } else if (granularity === 'weekly') {
      const [y, m, d] = r.reportingDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const day = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() - day + 1); // Monday of ISO week
      key = dt.toISOString().slice(0, 10);
      label = `Wk ${key.slice(5)}`;
    }
    const existing = buckets.get(key) ?? {
      key,
      label,
      collectedMinor: 0,
      withdrawalsMinor: 0,
      reportCount: 0,
    };
    existing.collectedMinor = addMinor(existing.collectedMinor, r.amountCollectedMinor);
    existing.withdrawalsMinor = addMinor(existing.withdrawalsMinor, r.totalWithdrawalsMinor);
    existing.reportCount += 1;
    buckets.set(key, existing);
  }
  return Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function aggregateEntityPerformance(
  reports: DailyReport[],
  agents: Agent[],
  zones: Zone[],
  groupBy: 'agent' | 'zone'
): EntityPerformance[] {
  const map = new Map<string, EntityPerformance>();
  const agentLookup = new Map(agents.map((a) => [a.id, a.fullName]));
  const zoneLookup = new Map(zones.map((z) => [z.id, z.name]));

  for (const r of reports) {
    if (!isCountableReport(r, true)) continue;
    const id = groupBy === 'agent' ? r.agentId : r.zoneId;
    const name =
      groupBy === 'agent'
        ? agentLookup.get(id) ?? r.agentName
        : zoneLookup.get(id) ?? r.zoneName;
    const item = map.get(id) ?? {
      id,
      name,
      collectedMinor: 0,
      withdrawalsMinor: 0,
      newCustomers: 0,
      subscribers: 0,
      reportCount: 0,
    };
    item.collectedMinor = addMinor(item.collectedMinor, r.amountCollectedMinor);
    item.withdrawalsMinor = addMinor(item.withdrawalsMinor, r.totalWithdrawalsMinor);
    item.newCustomers += r.newCustomersCount;
    item.subscribers += r.subscribersCount;
    item.reportCount += 1;
    map.set(id, item);
  }

  return Array.from(map.values()).sort((a, b) => b.collectedMinor - a.collectedMinor);
}

export function buildDailyReportIdempotencyKey(
  agentId: string,
  reportingDate: string,
  allowDuplicate = false,
  uniqueSuffix?: string
): string {
  const base = `DR_${agentId}_${reportingDate}`;
  if (!allowDuplicate) return base;
  return `${base}_${uniqueSuffix ?? Date.now()}`;
}

export function hasDuplicateDailyReport(
  reports: DailyReport[],
  agentId: string,
  reportingDate: string,
  excludeReportId?: string
): boolean {
  return reports.some(
    (r) =>
      r.recordStatus === 'active' &&
      r.id !== excludeReportId &&
      r.agentId === agentId &&
      r.reportingDate === reportingDate &&
      r.status !== 'Rejected'
  );
}
