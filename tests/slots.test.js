import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSlots, removeBusy, findSlot, minNotice } from '../lib/slots.js';

const hours = {
  monday: [['09:00', '11:00']], tuesday: [['15:00', '16:00']], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [],
};
// Sunday 29 Nov 2026, 12:00 in Lagos.
const now = new Date('2026-11-29T11:00:00Z');

test('slots follow the weekly hours in the tutor time zone', () => {
  const slots = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 7, minNoticeHours: 0 });
  const iso = slots.map((s) => s.start.toISOString());
  // Monday 30 Nov 09:00-11:00 Lagos = 08:00-10:00 UTC, four 30-minute slots.
  assert.deepEqual(iso.slice(0, 4), ['2026-11-30T08:00:00.000Z', '2026-11-30T08:30:00.000Z', '2026-11-30T09:00:00.000Z', '2026-11-30T09:30:00.000Z']);
  // Tuesday 15:00-16:00 Lagos = 14:00-15:00 UTC, two slots.
  assert.deepEqual(iso.slice(4, 6), ['2026-12-01T14:00:00.000Z', '2026-12-01T14:30:00.000Z']);
  for (const s of slots) assert.equal(s.end - s.start, 30 * 60000);
});

test('minimum notice removes slots that are too soon', () => {
  const slots = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 7, minNoticeHours: 21 });
  // now + 21h = Monday 08:00 UTC exactly, so 08:00 stays.
  assert.equal(slots[0].start.toISOString(), '2026-11-30T08:00:00.000Z');
  const later = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 7, minNoticeHours: 22 });
  assert.equal(later[0].start.toISOString(), '2026-11-30T09:00:00.000Z');
});

test('the booking window limits how far ahead slots go', () => {
  const slots = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 1, minNoticeHours: 0 });
  assert.ok(slots.every((s) => s.start < new Date(now.getTime() + 86400000 + 1)));
  assert.equal(slots.length, 4);
});

test('busy times are removed, including partial overlaps', () => {
  const slots = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 7, minNoticeHours: 0 });
  const busy = [{ start: new Date('2026-11-30T08:15:00Z'), end: new Date('2026-11-30T08:45:00Z') }];
  const free = removeBusy(slots, busy, 0).map((s) => s.start.toISOString());
  assert.ok(!free.includes('2026-11-30T08:00:00.000Z'));
  assert.ok(!free.includes('2026-11-30T08:30:00.000Z'));
  assert.ok(free.includes('2026-11-30T09:00:00.000Z'));
  // A busy block that only touches the edge does not remove the slot.
  const edge = removeBusy(slots, [{ start: new Date('2026-11-30T09:30:00Z'), end: new Date('2026-11-30T10:00:00Z') }], 0);
  assert.ok(edge.some((s) => s.start.toISOString() === '2026-11-30T09:00:00.000Z'));
});

test('a buffer keeps free time around busy events', () => {
  const slots = generateSlots({ now, hours, timeZone: 'Africa/Lagos', slotMinutes: 30, windowDays: 7, minNoticeHours: 0 });
  const busy = [{ start: new Date('2026-11-30T09:30:00Z'), end: new Date('2026-11-30T10:00:00Z') }];
  const free = removeBusy(slots, busy, 15).map((s) => s.start.toISOString());
  assert.ok(!free.includes('2026-11-30T09:00:00.000Z'));
});

test('BOOKING_MIN_NOTICE_HOURS overrides the notice only with a sensible number', () => {
  const before = process.env.BOOKING_MIN_NOTICE_HOURS;
  try {
    process.env.BOOKING_MIN_NOTICE_HOURS = '0';
    assert.equal(minNotice(), 0);
    for (const bad of ['-1', 'abc', '999', '']) {
      process.env.BOOKING_MIN_NOTICE_HOURS = bad;
      assert.equal(minNotice(), 12, bad);
    }
  } finally {
    if (before === undefined) delete process.env.BOOKING_MIN_NOTICE_HOURS;
    else process.env.BOOKING_MIN_NOTICE_HOURS = before;
  }
});

test('BOOKING_TEST_ALL_DAY=1 opens every half hour, with no gap at midnight', () => {
  const before = process.env.BOOKING_TEST_ALL_DAY;
  try {
    process.env.BOOKING_TEST_ALL_DAY = '1';
    const slots = generateSlots({ now, windowDays: 1, minNoticeHours: 0 });
    assert.equal(slots.length, 48 + 1);
    for (let i = 1; i < slots.length; i++) assert.equal(slots[i].start - slots[i - 1].start, 30 * 60000);
    process.env.BOOKING_TEST_ALL_DAY = '';
    assert.ok(generateSlots({ now, windowDays: 1, minNoticeHours: 0 }).length < 48);
  } finally {
    if (before === undefined) delete process.env.BOOKING_TEST_ALL_DAY;
    else process.env.BOOKING_TEST_ALL_DAY = before;
  }
});

test('findSlot accepts only real slots from the config', () => {
  const real = generateSlots({ now })[0];
  assert.ok(findSlot(real.start.toISOString(), now));
  assert.equal(findSlot(new Date(real.start.getTime() + 60000).toISOString(), now), null);
  assert.equal(findSlot('not a date', now), null);
  assert.equal(findSlot('2020-01-01T08:00:00.000Z', now), null);
});
