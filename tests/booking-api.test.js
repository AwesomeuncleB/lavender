import { request, freshIp } from './helpers.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST as book } from '../routes/book.js';
import { GET as slotsRoute } from '../routes/slots.js';
import { createFakeCalendar, setCalendarForTests } from '../lib/google.js';
import { resetMemoryLimits } from '../lib/ratelimit.js';
import { issueFormToken } from '../lib/secrets.js';
import { GOOGLE_FAIL_MESSAGE } from '../lib/booking.js';

let cal;
beforeEach(() => {
  cal = createFakeCalendar();
  setCalendarForTests(cal);
  resetMemoryLimits();
  delete process.env.FAKE_VIDEO;
  delete process.env.TURNSTILE_SECRET;
});

async function freeSlots(ip = freshIp()) {
  const res = await slotsRoute(request('GET', '/api/slots', null, { ip }));
  assert.equal(res.status, 200);
  return (await res.json()).slots;
}

function bookingBody(start, extra = {}) {
  return {
    start, timeZone: 'America/New_York', parentName: 'Grace Okafor', childName: 'Tobi', grade: '4', subject: 'Science',
    whatsapp: '+1 555 123 4567', email: 'grace@example.com', notes: 'Likes experiments', guardian: true, website: '',
    formToken: issueFormToken(Date.now() - 5000), ...extra,
  };
}

const send = (body, opts = {}) => book(request('POST', '/api/book', body, { ip: freshIp(), ...opts }));

test('a booking creates one calendar event with a classroom link and a WhatsApp link', async () => {
  const [start] = await freeSlots();
  const res = await send(bookingBody(start));
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.joinType, 'classroom');
  assert.match(out.joinUrl, /^https:\/\/lavender\.test\/classroom\?r=lv-[a-f0-9]+&e=\d+&s=/);
  assert.match(out.whatsappUrl, /^https:\/\/wa\.me\/2348175666957\?text=/);
  assert.match(decodeURIComponent(out.whatsappUrl), /Tobi \(Grade 4, Science\)/);
  assert.equal(cal.events.length, 1);
  const ev = cal.events[0];
  assert.match(ev.description, /Whiteboard: https:\/\/lavender\.test\/board/);
  assert.match(ev.description, /Classroom \(video \+ whiteboard\): https:\/\/lavender\.test\/classroom/);
  assert.equal(ev.extendedProperties.private.lavender, '1');
});

test('Meet mode returns a Google Meet link and puts the board link in the event', async () => {
  process.env.FAKE_VIDEO = 'meet';
  const [start] = await freeSlots();
  const out = await (await send(bookingBody(start))).json();
  assert.equal(out.joinType, 'meet');
  assert.match(out.joinUrl, /^https:\/\/meet\.google\.com\//);
  assert.match(cal.events[0].description, /Whiteboard: https:\/\/lavender\.test\/board/);
});

test('VIDEO_PROVIDER=meet pauses the classroom video, even with a Daily key set', async () => {
  process.env.VIDEO_PROVIDER = 'meet';
  process.env.DAILY_API_KEY = 'kept-but-paused';
  try {
    const [start] = await freeSlots();
    const out = await (await send(bookingBody(start))).json();
    assert.equal(out.joinType, 'meet');
    assert.match(out.joinUrl, /^https:\/\/meet\.google\.com\//);
    const { joinRoom } = await import('../lib/daily.js');
    assert.deepEqual(await joinRoom('lv-abcdef0123456789', 9999999999), { url: null, paused: true });
  } finally {
    delete process.env.VIDEO_PROVIDER;
    delete process.env.DAILY_API_KEY;
  }
});

test('a link that is not a real Meet link is refused and the event is removed', async () => {
  process.env.FAKE_VIDEO = 'meet';
  const [start] = await freeSlots();
  const realInsert = cal.insertEvent;
  cal.insertEvent = async (ev, o) => {
    const e = await realInsert(ev, o);
    cal.events[cal.events.length - 1].hangoutLink = 'https://evil.example/meet';
    return { ...e, hangoutLink: 'https://evil.example/meet' };
  };
  const res = await book(request('POST', '/api/book', bookingBody(start), { ip: freshIp() }));
  assert.equal(res.status, 502);
  assert.equal(cal.events.length, 0);
}, { timeout: 15000 });

test('a booked time is not offered again', async () => {
  const before = await freeSlots();
  await send(bookingBody(before[0]));
  const after = await freeSlots();
  assert.ok(!after.includes(before[0]));
  assert.equal(after.length, before.length - 1);
});

test('busy events in the calendar hide those times', async () => {
  const before = await freeSlots();
  const s = new Date(before[2]);
  cal.events.push({ id: 'dentist', status: 'confirmed', created: '2025-01-01T00:00:00Z', start: { dateTime: s.toISOString() }, end: { dateTime: new Date(s.getTime() + 60 * 60000).toISOString() } });
  cal.events.push({ id: 'free-note', status: 'confirmed', transparency: 'transparent', created: '2025-01-01T00:00:00Z', start: { dateTime: before[0] }, end: { dateTime: before[1] } });
  const after = await freeSlots();
  assert.ok(!after.includes(before[2]));
  assert.ok(after.includes(before[0]), 'events marked "free" do not block times');
});

test('double booking: the second request for the same time gets 409', async () => {
  const [start] = await freeSlots();
  assert.equal((await send(bookingBody(start))).status, 200);
  const res = await send(bookingBody(start, { childName: 'Second' }));
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /someone has just booked/);
  assert.equal(cal.events.length, 1);
});

test('double booking race: when a rival was created first, our later event is deleted', async () => {
  const [start] = await freeSlots();
  const end = new Date(Date.parse(start) + 30 * 60000).toISOString();
  // Between our create and our re-check, a rival booking appears that Google
  // recorded earlier than ours.
  cal.afterInsert = async () => {
    cal.events.push({
      id: 'rival', status: 'confirmed', created: '2025-12-31T23:59:00.000Z',
      start: { dateTime: start }, end: { dateTime: end }, extendedProperties: { private: { lavender: '1' } },
    });
  };
  const res = await send(bookingBody(start));
  assert.equal(res.status, 409);
  assert.deepEqual(cal.events.map((e) => e.id), ['rival']);
});

test('double booking race: when the rival came later, our booking stays', async () => {
  const [start] = await freeSlots();
  const end = new Date(Date.parse(start) + 30 * 60000).toISOString();
  cal.afterInsert = async () => {
    cal.events.push({
      id: 'zz-later', status: 'confirmed', created: '2030-01-01T00:00:00.000Z',
      start: { dateTime: start }, end: { dateTime: end }, extendedProperties: { private: { lavender: '1' } },
    });
  };
  const res = await send(bookingBody(start));
  assert.equal(res.status, 200);
});

test('a bad Origin header is refused', async () => {
  const [start] = await freeSlots();
  const res = await send(bookingBody(start), { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  const none = await send(bookingBody(start), { origin: '' });
  assert.equal(none.status, 403);
  assert.equal(cal.events.length, 0);
});

test('a bad content type is refused', async () => {
  const [start] = await freeSlots();
  const res = await send(null, { type: 'text/plain', raw: JSON.stringify(bookingBody(start)) });
  assert.equal(res.status, 415);
  const form = await send(null, { type: 'application/x-www-form-urlencoded', raw: 'a=b' });
  assert.equal(form.status, 415);
});

test('a body that is too large is refused', async () => {
  const [start] = await freeSlots();
  const res = await send(null, { raw: JSON.stringify(bookingBody(start, { notes: 'x'.repeat(20000) })) });
  assert.equal(res.status, 413);
});

test('broken JSON is refused', async () => {
  const res = await send(null, { raw: '{"start": ' });
  assert.equal(res.status, 400);
});

test('a honeypot hit is refused and nothing is booked', async () => {
  const [start] = await freeSlots();
  const res = await send(bookingBody(start, { website: 'http://spam.example' }));
  assert.equal(res.status, 400);
  assert.equal(cal.events.length, 0);
});

test('a form sent too quickly is refused', async () => {
  const [start] = await freeSlots();
  const res = await send(bookingBody(start, { formToken: issueFormToken(Date.now()) }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /quick/);
});

test('a forged form token is refused', async () => {
  const [start] = await freeSlots();
  const res = await send(bookingBody(start, { formToken: `${Date.now() - 10000}.forged` }));
  assert.equal(res.status, 400);
});

test('a rate limit hit returns 429 with Retry-After', async () => {
  const [start] = await freeSlots();
  const ip = '203.0.113.7';
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const res = await book(request('POST', '/api/book', bookingBody(start, { website: 'bot' }), { ip }));
    statuses.push(res.status);
    if (res.status === 429) assert.ok(Number(res.headers.get('retry-after')) > 0);
  }
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

test('a Google failure shows a calm message and no Google details', async () => {
  const [start] = await freeSlots();
  cal.failNext = 1;
  const res = await send(bookingBody(start));
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.equal(JSON.parse(text).error, GOOGLE_FAIL_MESSAGE);
  assert.ok(!/internal detail|simulated|google request failed/i.test(text));
});

test('a Google failure while loading times shows a calm message', async () => {
  cal.failNext = 1;
  const res = await slotsRoute(request('GET', '/api/slots', null, { ip: freshIp() }));
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, GOOGLE_FAIL_MESSAGE);
});

test('a Google failure after the event is created removes the event', async () => {
  const [start] = await freeSlots();
  cal.afterInsert = async () => { cal.failNext = 1; };
  const res = await send(bookingBody(start));
  assert.equal(res.status, 502);
  assert.equal(cal.events.length, 0);
});

test('a time that is not on the schedule is refused', async () => {
  const [start] = await freeSlots();
  const off = new Date(Date.parse(start) + 7 * 60000).toISOString();
  const res = await send(bookingBody(off));
  assert.equal(res.status, 409);
});

test('with Turnstile switched on, a missing token is refused', async () => {
  process.env.TURNSTILE_SECRET = 'test-secret';
  const [start] = await freeSlots();
  const res = await send(bookingBody(start, { turnstileToken: '' }));
  assert.equal(res.status, 400);
  assert.equal(cal.events.length, 0);
});

test('API responses carry no-store and noindex headers', async () => {
  const res = await slotsRoute(request('GET', '/api/slots', null, { ip: freshIp() }));
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
});
