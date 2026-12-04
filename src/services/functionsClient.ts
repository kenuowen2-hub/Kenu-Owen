import { auth } from './firebase';

export class FunctionsNotConfiguredError extends Error {
  constructor(
    message = 'Cloud Functions base URL (VITE_FUNCTIONS_BASE_URL) is not configured. Deploy /functions first or contact an Administrator.'
  ) {
    super(message);
    this.name = 'FunctionsNotConfiguredError';
  }
}

export function normalizeFunctionsBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.includes('\\')) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getFunctionsBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_FUNCTIONS_BASE_URL
      : undefined;
  return normalizeFunctionsBaseUrl(raw);
}

export function isFunctionsConfigured(): boolean {
  return getFunctionsBaseUrl().length > 0;
}

export async function callCloudFunction<TReq, TRes>(
  functionName: string,
  payload: TReq,
  baseUrlOverride?: string
): Promise<TRes> {
  const baseUrl =
    baseUrlOverride !== undefined
      ? normalizeFunctionsBaseUrl(baseUrlOverride)
      : getFunctionsBaseUrl();
  if (!baseUrl) {
    throw new FunctionsNotConfiguredError();
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required before invoking Cloud Functions.');
  }
  const idToken = await currentUser.getIdToken();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseUrl}/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ data: payload }),
      signal: controller.signal,
    });

    const json = (await response.json().catch(() => ({}))) as {
      result?: TRes;
      data?: TRes;
      error?: { status?: string; message?: string };
    };

    if (!response.ok || json.error) {
      throw new Error(
        json.error?.message || `Cloud Function ${functionName} failed (${response.status}).`
      );
    }
    return (json.result ?? json.data) as TRes;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function resolveEmailForUsername(
  username: string,
  baseUrlOverride?: string
): Promise<string> {
  const cleanUsername = username.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,48}$/.test(cleanUsername)) {
    throw new Error('Username must be 3–48 characters (letters, numbers, _, ., -).');
  }

  const baseUrl =
    baseUrlOverride !== undefined
      ? normalizeFunctionsBaseUrl(baseUrlOverride)
      : getFunctionsBaseUrl();
  if (!baseUrl) {
    throw new FunctionsNotConfiguredError();
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${baseUrl}/resolveUsername`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username: cleanUsername }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      email?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || `Username lookup failed (${response.status}).`);
    }
    if (!data.email || !data.email.includes('@')) {
      throw new Error('Account lookup did not return a valid email address.');
    }
    return data.email;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function checkUsernameAvailabilityRemote(
  username: string,
  excludeUid?: string
): Promise<boolean> {
  const res = await callCloudFunction<
    { username: string; excludeUid?: string },
    { available: boolean }
  >('checkUsernameAvailability', { username: username.trim().toLowerCase(), excludeUid });
  return Boolean(res?.available);
}

export async function recordBitPaymentRemote(payload: {
  subscriptionId: string;
  amountMinor: number;
  paymentDate: string;
  paymentMethod: string;
  receiptRef?: string;
  notes?: string;
  idempotencyKey: string;
}): Promise<{
  paymentId: string;
  paidAmountMinor: number;
  outstandingBalanceMinor: number;
  status: string;
  version: number;
}> {
  return callCloudFunction('recordBitPayment', payload);
}

export async function reviewBitChangeRemote(payload: {
  changeId: string;
  decision: 'approve' | 'reject' | 'reverse';
  reason?: string;
}): Promise<{ ok: boolean; approvalStatus: string }> {
  return callCloudFunction('reviewBitChange', payload);
}

export async function bootstrapInitialAdminRemote(payload: {
  fullName: string;
  username: string;
  organizationName: string;
}): Promise<{ ok: boolean; uid: string; email: string }> {
  return callCloudFunction('bootstrapInitialAdmin', payload);
}
