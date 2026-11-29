import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedTimeToUtc, offsetMinutes, dateInZone, isValidTimeZone, addDays, weekdayOf, formatInZone } from '../lib/tz.js';

test('Lagos is UTC+1 all year (no daylight saving)', () => {
  assert.equal(zonedTimeToUtc('2026-12-01', '09:00', 'Africa/Lagos').toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-07-01', '09:00', 'Africa/Lagos').toISOString(), '2026-07-01T08:00:00.000Z');
  assert.equal(offsetMinutes(new Date('2026-07-01T00:00:00Z'), 'Africa/Lagos'), 60);
});

test('New York winter and summer offsets', () => {
  assert.equal(zonedTimeToUtc('2026-01-15', '09:00', 'America/New_York').toISOString(), '2026-01-15T14:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-07-15', '09:00', 'America/New_York').toISOString(), '2026-07-15T13:00:00.000Z');
});

test('Day of the US clock change (8 March 2026) is handled', () => {
  // 03:30 exists after clocks jump from 02:00 to 03:00; it is EDT (UTC-4).
  assert.equal(zonedTimeToUtc('2026-03-08', '03:30', 'America/New_York').toISOString(), '2026-03-08T07:30:00.000Z');
  // 01:30 is still EST (UTC-5).
  assert.equal(zonedTimeToUtc('2026-03-08', '01:30', 'America/New_York').toISOString(), '2026-03-08T06:30:00.000Z');
});

test('London summer time and Riyadh', () => {
  assert.equal(zonedTimeToUtc('2026-06-10', '12:00', 'Europe/London').toISOString(), '2026-06-10T11:00:00.000Z');
  assert.equal(zonedTimeToUtc('2026-06-10', '12:00', 'Asia/Riyadh').toISOString(), '2026-06-10T09:00:00.000Z');
});

test('the same moment falls on different dates in different zones', () => {
  const d = new Date('2026-12-01T23:30:00Z');
  assert.equal(dateInZone(d, 'Africa/Lagos'), '2026-12-02');
  assert.equal(dateInZone(d, 'America/Los_Angeles'), '2026-12-01');
});

test('time zone names are checked', () => {
  assert.equal(isValidTimeZone('Africa/Lagos'), true);
  assert.equal(isValidTimeZone('America/Argentina/Buenos_Aires'), true);
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
  assert.equal(isValidTimeZone('<script>'), false);
  assert.equal(isValidTimeZone(42), false);
});

test('date helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(weekdayOf('2026-11-29'), 'sunday');
  assert.match(formatInZone(new Date('2026-12-01T08:00:00Z'), 'Africa/Lagos'), /Tuesday.*1 December.*9:00.*Africa\/Lagos time/);
});
