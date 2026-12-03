import React, { useMemo, useState } from 'react';
import { Banknote, Download, Plus, Printer } from 'lucide-react';
import { createOrQueueDocument, makeDocId } from '../services/darsService';
import {
  FunctionsNotConfiguredError,
  isFunctionsConfigured,
  recordBitPaymentRemote,
} from '../services/functionsClient';
import { formatGHS, toMinorUnits } from '../utils/money';
import { buildDarsWorkbookBuffer } from '../utils/excel';
import { useDars } from '../context/DarsContext';
import type { BitSubscription, PaymentFrequency, PaymentMethod } from '../types/dars';

export function BitSubscriptionsView() {
  const {
    bitSubscriptions,
    bitPayments,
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
  const [zoneFilter, setZoneFilter] = useState('All');
  const [showNewForm, setShowNewForm] = useState(false);
  const [selectedSub, setSelectedSub] = useState<BitSubscription | null>(null);

  // Registration state
  const [subscriberName, setSubscriberName] = useState('');
  const [subscriberPhone, setSubscriberPhone] = useState('');
  const [subscriberAddress, setSubscriberAddress] = useState('');
  const [agentId, setAgentId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [subscriptionDate, setSubscriptionDate] = useState(todayIso);
  const [planName, setPlanName] = useState('Standard Bit Plan');
  const [expectedMajor, setExpectedMajor] = useState('500');
  const [initialPaidMajor, setInitialPaidMajor] = useState('0');
  const [frequency, setFrequency] = useState<PaymentFrequency>('Daily');
  const [notes, setNotes] = useState('');

  // Record payment state
  const [payAmountMajor, setPayAmountMajor] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payReceipt, setPayReceipt] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleSubscriptions = useMemo(() => {
    return bitSubscriptions.filter((s) => {
      if (s.recordStatus !== 'active') return false;
      if (zoneFilter !== 'All' && s.zoneId !== zoneFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (
          !s.subscriptionRef.toLowerCase().includes(q) &&
          !s.subscriberName.toLowerCase().includes(q) &&
          !(s.subscriberPhone ?? '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [bitSubscriptions, zoneFilter, search]);

  const selectedPayments = useMemo(
    () =>
      selectedSub
        ? bitPayments.filter((p) => p.subscriptionId === selectedSub.id && p.recordStatus === 'active')
        : [],
    [bitPayments, selectedSub]
  );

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

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const agent = agents.find((a) => a.id === agentId);
    const zone = zones.find((z) => z.id === (agent?.zoneId ?? zoneId));
    if (!agent || !zone) {
      notify('error', 'Select a valid Agent and Zone.');
      return;
    }
    let expectedMinor = 0;
    let paidMinor = 0;
    try {
      expectedMinor = toMinorUnits(expectedMajor);
      paidMinor = toMinorUnits(initialPaidMajor);
    } catch {
      notify('error', 'Invalid GHS amount entered.');
      return;
    }

    if (paidMinor > 0) {
      if (paidMinor < settings.bitMinPaymentMinor) {
        notify(
          'error',
          `Initial payment must be 0 or at least ${formatGHS(settings.bitMinPaymentMinor)}.`
        );
        return;
      }
      if (!syncStatus.isOnline || !isFunctionsConfigured()) {
        notify(
          'error',
          'Initial payment requires online Cloud Functions (VITE_FUNCTIONS_BASE_URL). Set Initial Payment to 0 to register first, then record payment online.'
        );
        return;
      }
    }

    setBusy(true);
    try {
      const subId = makeDocId('BIT');
      const subscriptionRef = `BIT-${subscriptionDate.slice(0, 4)}-${subId.slice(-5)}`;

      // Firestore rules enforce initial paidAmountMinor == 0 on client create;
      // any initial payment is then processed transactionally via recordBitPayment.
      const payload = {
        subscriptionRef,
        subscriberName: subscriberName.trim(),
        subscriberPhone: subscriberPhone.trim(),
        subscriberAddress: subscriberAddress.trim(),
        agentId: agent.id,
        ...(agent.userId ? { agentUserId: agent.userId } : {}),
        zoneId: zone.id,
        ...(agent.supervisorId ? { supervisorId: agent.supervisorId } : {}),
        subscriptionDate,
        planName: planName.trim(),
        expectedAmountMinor: expectedMinor,
        paidAmountMinor: 0,
        outstandingBalanceMinor: expectedMinor,
        paymentFrequency: frequency,
        status: 'Active',
        notes: notes.trim(),
        idempotencyKey: `BIT_SUB_${subscriptionRef}`,
        recordStatus: 'active',
        version: 1,
        createdBy: firebaseUser.uid,
        updatedBy: firebaseUser.uid,
      };

      const res = await createOrQueueDocument({
        collectionName: 'bit_subscriptions',
        documentId: subId,
        operation: 'create',
        baseVersion: 1,
        idempotencyKey: `BIT_SUB_${subscriptionRef}`,
        payload,
        isOnline: syncStatus.isOnline,
        userId: firebaseUser.uid,
        audit: {
          action: 'CREATE_BIT_SUBSCRIPTION',
          recordType: 'bit_subscriptions',
          recordRef: subscriptionRef,
          summary: `Registered bit subscription ${subscriptionRef} for ${subscriberName.trim()} (${formatGHS(expectedMinor)}).`,
          userRole: userProfile?.roleId,
        },
      });

      if (!res.queuedOffline && paidMinor > 0) {
        await recordBitPaymentRemote({
          subscriptionId: subId,
          amountMinor: paidMinor,
          paymentDate: subscriptionDate,
          paymentMethod: 'Cash',
          idempotencyKey: `PAY_INIT_${subId}`,
        });
      }

      setShowNewForm(false);
      setSubscriberName('');
      setSubscriberPhone('');
      setSubscriberAddress('');
      setInitialPaidMajor('0');
      setNotes('');
      await refreshAllData();
      notify(
        res.queuedOffline ? 'info' : 'success',
        res.queuedOffline
          ? `Subscription ${subscriptionRef} saved offline.`
          : `Created subscription ${subscriptionRef}.`
      );
    } catch (err) {
      notify(
        'error',
        err instanceof FunctionsNotConfiguredError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to create subscription.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedSub) return;
    if (!syncStatus.isOnline) {
      notify('error', 'Recording Bit payments requires an online connection for server verification.');
      return;
    }
    let amtMinor = 0;
    try {
      amtMinor = toMinorUnits(payAmountMajor);
    } catch {
      notify('error', 'Enter a valid payment amount in GHS.');
      return;
    }
    if (amtMinor < settings.bitMinPaymentMinor) {
      notify(
        'error',
        `Minimum configured bit payment is ${formatGHS(settings.bitMinPaymentMinor)}.`
      );
      return;
    }

    setBusy(true);
    try {
      const idempotencyKey = `PAY_${selectedSub.id}_${makeDocId('KEY')}`;
      const res = await recordBitPaymentRemote({
        subscriptionId: selectedSub.id,
        amountMinor: amtMinor,
        paymentDate: payDate,
        paymentMethod: payMethod,
        receiptRef: payReceipt.trim(),
        idempotencyKey,
      });

      setPayAmountMajor('');
      setPayReceipt('');
      await refreshAllData();
      setSelectedSub({
        ...selectedSub,
        paidAmountMinor: res.paidAmountMinor,
        outstandingBalanceMinor: res.outstandingBalanceMinor,
        status: res.status as BitSubscription['status'],
        version: res.version,
      });
      notify('success', `Recorded payment of ${formatGHS(amtMinor)}.`);
    } catch (err) {
      notify(
        'error',
        err instanceof FunctionsNotConfiguredError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Payment failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () => {
    const buf = buildDarsWorkbookBuffer({
      users: [],
      zones,
      agents,
      dailyReports: [],
      bitSubscriptions: visibleSubscriptions,
      bitPayments,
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
    a.download = `DARS2_Bit_Subscriptions_${todayIso}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Bit Subscription Management
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Register subscriber contracts, track precision-safe GHS balances, and record bit payments. Configurable rules: min payment {formatGHS(settings.bitMinPaymentMinor)}, cycle {settings.bitDefaultCycleDays} days.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          {can('bit_subscriptions', 'export') && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          )}
          {can('bit_subscriptions', 'create') && (
            <button
              type="button"
              onClick={() => {
                const ag = creatableAgents[0];
                setAgentId(ag?.id ?? '');
                setZoneId(ag?.zoneId ?? '');
                setShowNewForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Subscription
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 no-print">
        <div>
          <label htmlFor="bit-search" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Search Subscription
          </label>
          <input
            id="bit-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Reference, subscriber name, or phone..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="bit-zone" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Zone
          </label>
          <select
            id="bit-zone"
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
      </div>

      {showNewForm && (
        <form
          onSubmit={handleCreateSubscription}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 no-print"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Register Bit Subscription
            </h2>
            <button type="button" onClick={() => setShowNewForm(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="sub-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subscriber Name
              </label>
              <input
                id="sub-name"
                type="text"
                required
                value={subscriberName}
                onChange={(e) => setSubscriberName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-phone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subscriber Phone
              </label>
              <input
                id="sub-phone"
                type="text"
                value={subscriberPhone}
                onChange={(e) => setSubscriberPhone(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-agent" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Agent
              </label>
              <select
                id="sub-agent"
                required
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
                {creatableAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sub-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Zone (locked to agent)
              </label>
              <select
                id="sub-zone"
                disabled
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">Select zone</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sub-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subscription Date
              </label>
              <input
                id="sub-date"
                type="date"
                required
                value={subscriptionDate}
                onChange={(e) => setSubscriptionDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-plan" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Plan Name
              </label>
              <input
                id="sub-plan"
                type="text"
                required
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-expected" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subscription Amount (GHS)
              </label>
              <input
                id="sub-expected"
                type="number"
                step="0.01"
                min="0"
                required
                value={expectedMajor}
                onChange={(e) => setExpectedMajor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-paid" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Initial Payment (GHS)
              </label>
              <input
                id="sub-paid"
                type="number"
                step="0.01"
                min="0"
                value={initialPaidMajor}
                onChange={(e) => setInitialPaidMajor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sub-freq" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Frequency
              </label>
              <select
                id="sub-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as PaymentFrequency)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
                <option value="Monthly">Monthly</option>
                <option value="Custom">Custom</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="sub-addr" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Address & Notes
              </label>
              <input
                id="sub-addr"
                type="text"
                value={subscriberAddress}
                onChange={(e) => setSubscriberAddress(e.target.value)}
                placeholder="Subscriber address / location"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white"
            >
              {busy ? 'Registering...' : 'Register Subscription'}
            </button>
          </div>
        </form>
      )}

      {/* Selected Subscription Payment & History Panel */}
      {selectedSub && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {selectedSub.subscriptionRef} — {selectedSub.subscriberName}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Expected: {formatGHS(selectedSub.expectedAmountMinor)} · Paid: {formatGHS(selectedSub.paidAmountMinor)} · Outstanding: {formatGHS(selectedSub.outstandingBalanceMinor)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSub(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close Details
            </button>
          </div>

          {can('bit_subscriptions', 'edit') && selectedSub.status !== 'Cancelled' && (
            <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end no-print">
              <div>
                <label htmlFor="pay-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payment Amount (GHS)
                </label>
                <input
                  id="pay-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payAmountMajor}
                  onChange={(e) => setPayAmountMajor(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="pay-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payment Date
                </label>
                <input
                  id="pay-date"
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="pay-method" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="Cash">Cash</option>
                  <option value="Mobile Money">Mobile Money</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="pay-receipt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Receipt Ref
                </label>
                <input
                  id="pay-receipt"
                  type="text"
                  value={payReceipt}
                  onChange={(e) => setPayReceipt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white whitespace-nowrap"
              >
                <Banknote className="w-3.5 h-3.5" />
                Record Payment
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Payment Date</th>
                  <th className="py-2 pr-4 font-medium">Method</th>
                  <th className="py-2 pr-4 font-medium">Receipt</th>
                  <th className="py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedPayments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">
                      No payments recorded for this subscription yet.
                    </td>
                  </tr>
                ) : (
                  selectedPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 pr-4 font-mono tabular-nums">{p.paymentDate}</td>
                      <td className="py-2 pr-4">{p.paymentMethod}</td>
                      <td className="py-2 pr-4 font-mono">{p.receiptRef || '-'}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-medium">
                        {formatGHS(p.amountMinor)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Subscriptions Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Reference</th>
              <th className="py-3 px-4 font-medium">Subscriber</th>
              <th className="py-3 px-4 font-medium">Plan / Freq</th>
              <th className="py-3 px-4 font-medium">Date</th>
              <th className="py-3 px-4 font-medium text-right">Expected</th>
              <th className="py-3 px-4 font-medium text-right">Paid</th>
              <th className="py-3 px-4 font-medium text-right">Outstanding</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right no-print">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleSubscriptions.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                  No bit subscriptions registered yet.
                </td>
              </tr>
            ) : (
              visibleSubscriptions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {s.subscriptionRef}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{s.subscriberName}</div>
                    <div className="font-mono text-[11px] text-slate-500">{s.subscriberPhone || '-'}</div>
                  </td>
                  <td className="py-3 px-4">
                    {s.planName} · {s.paymentFrequency}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">{s.subscriptionDate}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatGHS(s.expectedAmountMinor)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatGHS(s.paidAmountMinor)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatGHS(s.outstandingBalanceMinor)}
                  </td>
                  <td className="py-3 px-4 font-medium">{s.status}</td>
                  <td className="py-3 px-4 text-right no-print">
                    <button
                      type="button"
                      onClick={() => setSelectedSub(s)}
                      className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                    >
                      Payments & Ledger
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
