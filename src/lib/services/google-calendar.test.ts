/**
 * Tests for src/lib/services/google-calendar.ts
 *
 * crypto.subtle is NOT available in vitest's default node environment, so:
 * - A real RSA key is generated so the JWT signing path runs for real; fetch is
 *   mocked and routed by URL (token endpoint vs Calendar API).
 * - We test the missing-env-var paths directly (they short-circuit before JWT
 *   signing, so they work without crypto.subtle).
 * - We verify the event payload structure by asserting on the fetch body passed
 *   by createCalendarEvent when env vars are present and getAccessToken is mocked.
 */

import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock @/config/env — same pattern used throughout this codebase.
// ---------------------------------------------------------------------------

const testEnv: Record<string, unknown> = {};
vi.mock('@/config/env', () => ({ env: testEnv }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CALENDAR_ID = 'gowithjoeyo@gmail.com';
const SA_EMAIL = 'joeyo-booking-calendar@lyrical-caster-513614-b3.iam.gserviceaccount.com';
const SA_KEY = '-----BEGIN PRIVATE KEY-----\nFAKEKEYBODY\n-----END PRIVATE KEY-----\n';
const ACCESS_TOKEN = 'fake-access-token-for-tests';
const EVENT_ID = 'google-event-id-abc123';

const BASE_PARAMS = {
  leadName: 'Sarah Chen',
  leadEmail: 'sarah@example.com',
  leadPhone: '404-555-0199',
  intent: 'buy',
  startsAt: new Date('2026-06-15T14:00:00.000Z'),
  endsAt: new Date('2026-06-15T14:15:00.000Z'),
  channel: 'phone',
  notes: 'First-time buyer, budget ~450k',
};

/** Re-import the module under test after mocking so the mock takes effect. */
async function importCalendar() {
  return import('./google-calendar');
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  for (const key of Object.keys(testEnv)) delete testEnv[key];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

// ---------------------------------------------------------------------------
// Missing env vars — no crypto.subtle needed
// ---------------------------------------------------------------------------

describe('createCalendarEvent — missing env vars', () => {
  it('returns null without throwing when all three vars are absent', async () => {
    // testEnv has no GOOGLE_* keys set
    const { createCalendarEvent } = await importCalendar();
    const result = await createCalendarEvent(BASE_PARAMS);
    expect(result).toBeNull();
  });

  it('returns null when only GOOGLE_CALENDAR_ID is absent', async () => {
    testEnv.GOOGLE_SERVICE_ACCOUNT_EMAIL = SA_EMAIL;
    testEnv.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = SA_KEY;
    const { createCalendarEvent } = await importCalendar();
    const result = await createCalendarEvent(BASE_PARAMS);
    expect(result).toBeNull();
  });

  it('returns null when only GOOGLE_SERVICE_ACCOUNT_EMAIL is absent', async () => {
    testEnv.GOOGLE_CALENDAR_ID = CALENDAR_ID;
    testEnv.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = SA_KEY;
    const { createCalendarEvent } = await importCalendar();
    const result = await createCalendarEvent(BASE_PARAMS);
    expect(result).toBeNull();
  });

  it('returns null when only GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is absent', async () => {
    testEnv.GOOGLE_CALENDAR_ID = CALENDAR_ID;
    testEnv.GOOGLE_SERVICE_ACCOUNT_EMAIL = SA_EMAIL;
    const { createCalendarEvent } = await importCalendar();
    const result = await createCalendarEvent(BASE_PARAMS);
    expect(result).toBeNull();
  });

  it('logs once and does not throw on missing vars', async () => {
    const spy = vi.spyOn(console, 'log');
    const { createCalendarEvent } = await importCalendar();
    await createCalendarEvent(BASE_PARAMS);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy.mock.calls[0]![0]).toContain('[google-calendar]');
  });
});

describe('cancelCalendarEvent — missing env vars', () => {
  it('returns false without throwing when all three vars are absent', async () => {
    const { cancelCalendarEvent } = await importCalendar();
    const result = await cancelCalendarEvent(EVENT_ID);
    expect(result).toBe(false);
  });

  it('returns false when only GOOGLE_CALENDAR_ID is absent', async () => {
    testEnv.GOOGLE_SERVICE_ACCOUNT_EMAIL = SA_EMAIL;
    testEnv.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = SA_KEY;
    const { cancelCalendarEvent } = await importCalendar();
    const result = await cancelCalendarEvent(EVENT_ID);
    expect(result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Event payload structure — real signing, mocked fetch
// ---------------------------------------------------------------------------

const REAL_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString()
  .replace(/\n/g, '\\n'); // env stores literal \n sequences

type Call = [string, RequestInit];
interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

/** Routes the token endpoint and the Calendar API; returns calendar-only calls. */
function stubFetch(opts: { tokenOk?: boolean; calendarOk?: boolean } = {}) {
  const { tokenOk = true, calendarOk = true } = opts;
  const fetchMock = vi.fn(async (url: string): Promise<FakeResponse> => {
    if (url === 'https://oauth2.googleapis.com/token') {
      return {
        ok: tokenOk,
        status: tokenOk ? 200 : 401,
        json: async () => ({ access_token: ACCESS_TOKEN }),
        text: async () => 'denied',
      };
    }
    return {
      ok: calendarOk,
      status: calendarOk ? 200 : 403,
      json: async () => ({ id: EVENT_ID }),
      text: async () => 'Forbidden',
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  const calendarCalls = () =>
    (fetchMock.mock.calls as unknown as Call[]).filter(
      ([url]) => url !== 'https://oauth2.googleapis.com/token',
    );
  return { fetchMock, calendarCalls };
}

function configure() {
  testEnv.GOOGLE_CALENDAR_ID = CALENDAR_ID;
  testEnv.GOOGLE_SERVICE_ACCOUNT_EMAIL = SA_EMAIL;
  testEnv.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = REAL_KEY;
}

describe('token exchange', () => {
  it('posts a signed RS256 JWT with the required claims', async () => {
    configure();
    const { fetchMock } = stubFetch();
    const { createCalendarEvent } = await importCalendar();

    await createCalendarEvent(BASE_PARAMS);

    const [url, init] = (fetchMock.mock.calls as unknown as Call[])[0]!;
    expect(url).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(String(init.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [h, c, sig] = form.get('assertion')!.split('.');
    expect(sig!.length).toBeGreaterThan(0);
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(c!, 'base64url').toString());
    expect(claims).toMatchObject({
      iss: SA_EMAIL,
      scope: 'https://www.googleapis.com/auth/calendar',
      aud: 'https://oauth2.googleapis.com/token',
    });
    expect(claims.exp - claims.iat).toBe(3600);
  });

  it('returns null and skips the Calendar API when the exchange fails', async () => {
    configure();
    const { calendarCalls } = stubFetch({ tokenOk: false });
    const { createCalendarEvent } = await importCalendar();

    expect(await createCalendarEvent(BASE_PARAMS)).toBeNull();
    expect(calendarCalls()).toHaveLength(0);
  });

  it('returns null without throwing for an unusable private key', async () => {
    configure();
    testEnv.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = SA_KEY;
    stubFetch();
    const { createCalendarEvent } = await importCalendar();

    expect(await createCalendarEvent(BASE_PARAMS)).toBeNull();
  });
});

describe('createCalendarEvent — event payload structure', () => {
  beforeEach(configure);

  it('posts the event with summary, description, times and attendee', async () => {
    const { calendarCalls } = stubFetch();
    const { createCalendarEvent } = await importCalendar();

    expect(await createCalendarEvent(BASE_PARAMS)).toBe(EVENT_ID);

    const [url, options] = calendarCalls()[0]!;
    expect(url).toBe(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events`,
    );
    expect(options.method).toBe('POST');
    expect((options.headers as Record<string, string>)['Authorization']).toBe(
      `Bearer ${ACCESS_TOKEN}`,
    );

    const body = JSON.parse(options.body as string);
    expect(body.summary).toBe('Consultation: buy — Sarah Chen');
    expect(body.description).toContain('phone');
    expect(body.description).toContain('404-555-0199');
    expect(body.description).toContain('First-time buyer');
    expect(body.start).toMatchObject({ timeZone: 'America/New_York' });
    expect(body.end).toMatchObject({ timeZone: 'America/New_York' });
    expect(body.attendees[0].email).toBe('sarah@example.com');
  });

  it('handles a null leadName in the summary', async () => {
    const { calendarCalls } = stubFetch();
    const { createCalendarEvent } = await importCalendar();

    await createCalendarEvent({ ...BASE_PARAMS, leadName: null });

    const body = JSON.parse(calendarCalls()[0]![1].body as string);
    expect(body.summary).toBe('Consultation: buy — Unknown');
  });

  it('omits phone and notes lines when absent', async () => {
    const { calendarCalls } = stubFetch();
    const { createCalendarEvent } = await importCalendar();

    await createCalendarEvent({ ...BASE_PARAMS, leadPhone: null, notes: null });

    const body = JSON.parse(calendarCalls()[0]![1].body as string);
    expect(body.description).not.toContain('Phone:');
    expect(body.description).not.toContain('Notes:');
  });

  it('returns null when the Calendar API refuses', async () => {
    stubFetch({ calendarOk: false });
    const { createCalendarEvent } = await importCalendar();

    expect(await createCalendarEvent(BASE_PARAMS)).toBeNull();
  });
});

describe('cancelCalendarEvent — payload structure', () => {
  beforeEach(configure);

  it('sends PATCH with status=cancelled to the event URL', async () => {
    const { calendarCalls } = stubFetch();
    const { cancelCalendarEvent } = await importCalendar();

    expect(await cancelCalendarEvent(EVENT_ID)).toBe(true);

    const [url, options] = calendarCalls()[0]!;
    expect(url).toBe(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events/${EVENT_ID}`,
    );
    expect(options.method).toBe('PATCH');
    expect(JSON.parse(options.body as string)).toEqual({ status: 'cancelled' });
  });

  it('returns false when the Calendar API refuses', async () => {
    stubFetch({ calendarOk: false });
    const { cancelCalendarEvent } = await importCalendar();

    expect(await cancelCalendarEvent(EVENT_ID)).toBe(false);
  });

  it('returns false when the token exchange fails', async () => {
    const { calendarCalls } = stubFetch({ tokenOk: false });
    const { cancelCalendarEvent } = await importCalendar();

    expect(await cancelCalendarEvent(EVENT_ID)).toBe(false);
    expect(calendarCalls()).toHaveLength(0);
  });
});
