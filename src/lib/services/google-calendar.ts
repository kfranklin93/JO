/**
 * Google Calendar sync for consultation bookings.
 *
 * Uses the Google Calendar REST API directly with a service-account JWT — no
 * googleapis SDK, no oauth2 flows. The heavy lifting is a one-way push: when a
 * booking row commits, we create an event on Joey's calendar; when it is
 * cancelled, we cancel the event.
 *
 * ## Auth model
 *
 * Service account JWT (RFC 7519) signed with RS256, exchanged at Google's token
 * endpoint for a short-lived bearer token. No refresh token, no caching — every
 * booking is infrequent enough that a fresh token per call is simpler and safer
 * in a serverless context.
 *
 * ## Failure model
 *
 * Calendar sync is optional, not load-bearing. `createCalendarEvent` returns
 * `null` and `cancelCalendarEvent` returns `false` on any failure. The callers
 * in booking.ts log the result but do not propagate it. A booking whose event
 * failed to sync is still a real booking; the row is committed either way.
 *
 * ## Signing without googleapis
 *
 * `crypto.subtle` (Web Crypto API) is available in Node 18+ and in Next.js App
 * Router server components. It is NOT available in vitest's default node env,
 * so callers that need to test the payload shape must mock `fetch` and the
 * exported `getAccessToken` function.
 */

import { env } from '@/config/env';

/** Joey is in Atlanta. */
const TIMEZONE = 'America/New_York';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars';

export interface CreateEventParams {
  leadName: string | null;
  leadEmail: string;
  leadPhone: string | null;
  intent: string; // 'buy' | 'sell' | 'both' | 'unknown'
  startsAt: Date;
  endsAt: Date;
  channel: string; // 'phone' | 'video' | 'in_person'
  notes: string | null;
}

// ---------------------------------------------------------------------------
// JWT / access-token helpers
// ---------------------------------------------------------------------------

/** Encode bytes as base64url (no padding, URL-safe characters). */
function base64url(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Encode a JSON value as a base64url string. */
function base64urlJson(value: unknown): string {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  return base64url(bytes);
}

/**
 * Build and sign a JWT for a Google service-account token exchange.
 *
 * Returns `null` when `crypto.subtle` is unavailable (e.g. vitest's node env
 * without the `--experimental-vm-modules` flag), so callers can short-circuit
 * cleanly in tests.
 */
export async function buildServiceAccountJwt(
  serviceAccountEmail: string,
  privateKeyPem: string,
): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);

  const header = base64urlJson({ alg: 'RS256', typ: 'JWT' });
  const payload = base64urlJson({
    iss: serviceAccountEmail,
    scope: 'https://www.googleapis.com/auth/calendar',
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  });

  const signingInput = `${header}.${payload}`;

  // The PEM stored in env has literal \n escape sequences — replace them with
  // real newlines before stripping headers.
  const pem = privateKeyPem.replace(/\\n/g, '\n');
  const pemBody = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');

  // atob decodes base64 to a binary string; we need a Uint8Array for importKey.
  const binaryStr = atob(pemBody);
  const keyBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    keyBytes[i] = binaryStr.charCodeAt(i);
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      'pkcs8',
      keyBytes.buffer,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
  } catch (err) {
    console.error('[google-calendar] could not import private key:', err);
    return null;
  }

  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput),
  );

  return `${signingInput}.${base64url(signatureBuffer)}`;
}

/**
 * Exchange a service-account JWT for a bearer access token.
 *
 * Exported so tests can mock it.
 */
export async function getAccessToken(): Promise<string | null> {
  const { GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY } = env;

  if (!GOOGLE_SERVICE_ACCOUNT_EMAIL || !GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    return null;
  }

  const jwt = await buildServiceAccountJwt(
    GOOGLE_SERVICE_ACCOUNT_EMAIL,
    GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
  );

  if (!jwt) return null;

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error(`[google-calendar] token exchange failed ${response.status}: ${text}`);
    return null;
  }

  const data = (await response.json()) as { access_token?: string };
  return data.access_token ?? null;
}

// ---------------------------------------------------------------------------
// Calendar event helpers
// ---------------------------------------------------------------------------

function buildSummary(intent: string, leadName: string | null): string {
  const displayName = leadName ?? 'Unknown';
  return `Consultation: ${intent} — ${displayName}`;
}

function buildDescription(params: CreateEventParams): string {
  const lines: string[] = [];
  const channelLabel = params.channel.replace('_', ' ');
  lines.push(`Channel: ${channelLabel}`);
  if (params.leadPhone) lines.push(`Phone: ${params.leadPhone}`);
  if (params.notes) lines.push(`Notes: ${params.notes}`);
  return lines.join('\n');
}

/** Format a Date as an ISO 8601 datetime with the Atlanta timezone offset. */
function toCalendarDateTime(date: Date): { dateTime: string; timeZone: string } {
  return {
    dateTime: date.toISOString(),
    timeZone: TIMEZONE,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Create a Google Calendar event for a consultation booking.
 *
 * Returns the Google event ID on success, `null` on any failure. Failures are
 * logged but never thrown — calendar sync is optional.
 */
export async function createCalendarEvent(
  params: CreateEventParams,
): Promise<string | null> {
  const { GOOGLE_CALENDAR_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY } =
    env;

  if (!GOOGLE_CALENDAR_ID || !GOOGLE_SERVICE_ACCOUNT_EMAIL || !GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    console.log('[google-calendar] env vars not set; skipping calendar sync');
    return null;
  }

  let token: string | null;
  try {
    token = await getAccessToken();
  } catch (err) {
    console.error('[google-calendar] getAccessToken threw:', err);
    return null;
  }

  if (!token) {
    console.error('[google-calendar] could not obtain access token');
    return null;
  }

  const event = {
    summary: buildSummary(params.intent, params.leadName),
    description: buildDescription(params),
    start: toCalendarDateTime(params.startsAt),
    end: toCalendarDateTime(params.endsAt),
    attendees: [{ email: params.leadEmail }],
  };

  const url = `${CALENDAR_API_BASE}/${encodeURIComponent(GOOGLE_CALENDAR_ID)}/events`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    });
  } catch (err) {
    console.error('[google-calendar] event creation fetch threw:', err);
    return null;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error(`[google-calendar] event creation failed ${response.status}: ${text}`);
    return null;
  }

  const created = (await response.json()) as { id?: string };
  return created.id ?? null;
}

/**
 * Cancel a Google Calendar event.
 *
 * Uses PATCH with `{ status: 'cancelled' }` rather than DELETE so it appears
 * as cancelled on Joey's calendar rather than simply vanishing.
 *
 * Returns `true` on success, `false` on any failure.
 */
export async function cancelCalendarEvent(eventId: string): Promise<boolean> {
  const { GOOGLE_CALENDAR_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY } =
    env;

  if (!GOOGLE_CALENDAR_ID || !GOOGLE_SERVICE_ACCOUNT_EMAIL || !GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    console.log('[google-calendar] env vars not set; skipping calendar event cancellation');
    return false;
  }

  let token: string | null;
  try {
    token = await getAccessToken();
  } catch (err) {
    console.error('[google-calendar] getAccessToken threw:', err);
    return false;
  }

  if (!token) {
    console.error('[google-calendar] could not obtain access token');
    return false;
  }

  const url = `${CALENDAR_API_BASE}/${encodeURIComponent(GOOGLE_CALENDAR_ID)}/events/${encodeURIComponent(eventId)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'cancelled' }),
    });
  } catch (err) {
    console.error('[google-calendar] event cancellation fetch threw:', err);
    return false;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error(`[google-calendar] event cancellation failed ${response.status}: ${text}`);
    return false;
  }

  return true;
}
