export class FunctionsNotConfiguredError extends Error {
  constructor(
    message = 'Cloud Functions base URL (VITE_FUNCTIONS_BASE_URL) is not configured. Deploy /functions first or sign in with email or Google.'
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
