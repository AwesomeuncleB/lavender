// Builds the list of bookable 30-minute slots from the weekly hours.
import { zonedTimeToUtc, dateInZone, addDays, weekdayOf } from './tz.js';
import * as cfg from '../config/hours.js';
import { env } from './env.js';

// Minimum notice in hours. BOOKING_MIN_NOTICE_HOURS (0 to 168) overrides the
// value in config/hours.js, e.g. set it to 0 in Vercel to test a booking today.
export function minNotice() {
  const raw = env('BOOKING_MIN_NOTICE_HOURS');
  const n = Number(raw);
  if (raw !== '' && Number.isFinite(n) && n >= 0 && n <= 168) return n;
  return cfg.MIN_NOTICE_HOURS;
}

// Testing only: BOOKING_TEST_ALL_DAY=1 opens every day from 00:00 to 24:00.
// Remove it from Vercel when you are done testing.
const ALL_DAY = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [d, [['00:00', '24:00']]]));

export function weeklyHours() {
  return env('BOOKING_TEST_ALL_DAY') === '1' ? ALL_DAY : cfg.WEEKLY_HOURS;
}

export function generateSlots({
  now = new Date(),
  hours = weeklyHours(),
  timeZone = cfg.TUTOR_TIME_ZONE,
  slotMinutes = cfg.SLOT_MINUTES,
  windowDays = cfg.BOOKING_WINDOW_DAYS,
  minNoticeHours = minNotice(),
} = {}) {
  const step = slotMinutes * 60000;
  const earliest = now.getTime() + minNoticeHours * 3600000;
  const latest = now.getTime() + windowDays * 86400000;
  const today = dateInZone(now, timeZone);
  const slots = [];
  for (let i = 0; i <= windowDays; i++) {
    const day = addDays(today, i);
    for (const [from, to] of hours[weekdayOf(day)] || []) {
      const blockStart = zonedTimeToUtc(day, from, timeZone).getTime();
      const blockEnd = zonedTimeToUtc(day, to, timeZone).getTime();
      for (let s = blockStart; s + step <= blockEnd; s += step) {
        if (s < earliest || s > latest) continue;
        slots.push({ start: new Date(s), end: new Date(s + step) });
      }
    }
  }
  return slots;
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

export function removeBusy(slots, busy, bufferMinutes = cfg.BUFFER_MINUTES) {
  const pad = bufferMinutes * 60000;
  return slots.filter((s) => !busy.some((b) =>
    overlaps(s.start.getTime() - pad, s.end.getTime() + pad, b.start.getTime(), b.end.getTime())));
}

// Returns the slot only if the time is one we would really offer.
export function findSlot(isoStart, now = new Date()) {
  if (typeof isoStart !== 'string' || isoStart.length > 40) return null;
  const t = Date.parse(isoStart);
  if (!Number.isFinite(t)) return null;
  return generateSlots({ now }).find((s) => s.start.getTime() === t) || null;
}
