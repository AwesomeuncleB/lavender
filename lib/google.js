// Google Calendar over plain HTTPS (no Google SDK). Uses only the
// calendar.events permission. Errors are logged here and never shown to visitors.
import { randomUUID } from 'node:crypto';
import { env, isFakeMode } from './env.js';
import { logError } from './log.js';

export class CalendarError extends Error {}

const API = 'https://www.googleapis.com/calendar/v3';
let cachedToken = null;

async function accessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60000) return cachedToken.value;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      refresh_token: env('GOOGLE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) {
    logError('google token', new Error(`status ${res.status}`), out);
    throw new CalendarError('google token failed');
  }
  cachedToken = { value: out.access_token, expiresAt: Date.now() + (out.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

async function call(method, path, { query, body } = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(query || {})) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else if (v !== undefined) url.searchParams.set(k, String(v));
  }
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    if (err instanceof CalendarError) throw err;
    logError(`google ${method} ${path}`, err);
    throw new CalendarError('google request failed');
  }
  if (method === 'DELETE' && (res.status === 204 || res.status === 410 || res.status === 404)) return null;
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    logError(`google ${method} ${path}`, new Error(`status ${res.status}`), out);
    const e = new CalendarError('google request failed');
    e.status = res.status;
    throw e;
  }
  return out;
}

function calId() {
  return encodeURIComponent(env('GOOGLE_CALENDAR_ID') || 'primary');
}

export const googleCalendar = {
  async listEvents(timeMin, timeMax, { privateProps = [] } = {}) {
    const items = [];
    let pageToken;
    for (let i = 0; i < 20; i++) {
      const out = await call('GET', `/calendars/${calId()}/events`, {
        query: {
          timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: 'true',
          orderBy: 'startTime', maxResults: 250, pageToken, privateExtendedProperty: privateProps,
        },
      });
      items.push(...(out.items || []));
      pageToken = out.nextPageToken;
      if (!pageToken) break;
    }
    return items;
  },
  async insertEvent(event, { withMeet }) {
    if (withMeet) {
      event.conferenceData = { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
    }
    return call('POST', `/calendars/${calId()}/events`, {
      query: { conferenceDataVersion: withMeet ? 1 : 0, sendUpdates: 'none' },
      body: event,
    });
  },
  async getEvent(id) {
    return call('GET', `/calendars/${calId()}/events/${encodeURIComponent(id)}`);
  },
  async deleteEvent(id) {
    return call('DELETE', `/calendars/${calId()}/events/${encodeURIComponent(id)}`, { query: { sendUpdates: 'none' } });
  },
};

// An in-memory calendar for local testing ("npm run dev:fake") and tests.
// It behaves like the parts of Google Calendar we use.
export function createFakeCalendar() {
  const events = [];
  let clock = 0;
  const fake = {
    events,
    failNext: 0,
    // Lets a test slip a rival booking in between our create and re-check.
    afterInsert: null,
    maybeFail() {
      if (fake.failNext > 0) {
        fake.failNext -= 1;
        logError('fake google', new Error('simulated Google failure'), { secret: 'internal detail' });
        throw new CalendarError('google request failed');
      }
    },
    async listEvents(timeMin, timeMax, { privateProps = [] } = {}) {
      fake.maybeFail();
      return events.filter((e) => {
        if (e.status === 'cancelled') return false;
        const s = Date.parse(e.start.dateTime || e.start.date);
        const en = Date.parse(e.end.dateTime || e.end.date);
        if (!(s < timeMax.getTime() && timeMin.getTime() < en)) return false;
        return privateProps.every((p) => {
          const [k, v] = p.split('=');
          return e.extendedProperties?.private?.[k] === v;
        });
      }).map((e) => structuredClone(e));
    },
    async insertEvent(event, { withMeet }) {
      fake.maybeFail();
      clock += 1;
      const e = structuredClone(event);
      e.id = `fake${Date.now().toString(36)}${clock}`;
      // Spaced-out "created" times so the order of bookings is clear.
      e.created = new Date(Date.UTC(2026, 0, 1) + clock * 1000).toISOString();
      e.status = 'confirmed';
      if (withMeet) {
        const code = () => Math.random().toString(36).slice(2, 6).replace(/[^a-z]/g, 'x').padEnd(4, 'q');
        e.hangoutLink = `https://meet.google.com/${code().slice(0, 3)}-${code()}-${code().slice(0, 3)}`;
      }
      events.push(e);
      if (fake.afterInsert) {
        const hook = fake.afterInsert;
        fake.afterInsert = null;
        await hook(e);
      }
      return structuredClone(e);
    },
    async getEvent(id) {
      fake.maybeFail();
      const e = events.find((x) => x.id === id);
      if (!e) throw Object.assign(new CalendarError('not found'), { status: 404 });
      return structuredClone(e);
    },
    async deleteEvent(id) {
      const i = events.findIndex((x) => x.id === id);
      if (i >= 0) events.splice(i, 1);
      return null;
    },
  };
  return fake;
}

let fakeSingleton = null;
let override = null;

// Tests can swap in their own calendar.
export function setCalendarForTests(cal) {
  override = cal;
}

export function getCalendar() {
  if (override) return override;
  if (isFakeMode()) return (fakeSingleton ||= createFakeCalendar());
  return googleCalendar;
}
