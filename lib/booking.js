// Booking logic: free slots from the calendar, creating a lesson, and the
// double-booking guard.
import { randomBytes } from 'node:crypto';
import { generateSlots, removeBusy, findSlot, overlaps } from './slots.js';
import { zonedTimeToUtc, formatInZone } from './tz.js';
import { getCalendar, CalendarError } from './google.js';
import { classroomPath, videoProvider, isClassroom } from './daily.js';
import { siteUrl, whatsappNumber } from './env.js';
import { HttpError } from './http.js';
import { logError } from './log.js';
import { TUTOR_TIME_ZONE, BUFFER_MINUTES } from '../config/hours.js';

export const GOOGLE_FAIL_MESSAGE = 'We could not finish this just now. Please try again in a minute, or message us on WhatsApp.';
export const TAKEN_MESSAGE = 'Sorry, someone has just booked that time. Please choose another time.';

const MEET_RE = /^https:\/\/meet\.google\.com\/[a-z0-9-]{3,40}$/i;

// Only accept a real Google Meet address.
export function meetLinkOf(event) {
  const candidates = [event.hangoutLink];
  for (const ep of event.conferenceData?.entryPoints || []) {
    if (ep.entryPointType === 'video') candidates.push(ep.uri);
  }
  return candidates.find((u) => typeof u === 'string' && u.startsWith('https://meet.google.com/') && MEET_RE.test(u)) || null;
}

function declinedBySelf(e) {
  return (e.attendees || []).some((a) => a.self && a.responseStatus === 'declined');
}

export function busyFromEvents(events, timeZone = TUTOR_TIME_ZONE) {
  return events
    .filter((e) => e.status !== 'cancelled' && e.transparency !== 'transparent' && !declinedBySelf(e))
    .map((e) => ({
      id: e.id,
      created: e.created,
      ours: e.extendedProperties?.private?.lavender === '1',
      start: e.start?.dateTime ? new Date(e.start.dateTime) : zonedTimeToUtc(e.start.date, '00:00', timeZone),
      end: e.end?.dateTime ? new Date(e.end.dateTime) : zonedTimeToUtc(e.end.date, '00:00', timeZone),
    }));
}

function calendarFailure(err) {
  if (err instanceof HttpError) return err;
  if (!(err instanceof CalendarError)) logError('booking', err);
  return new HttpError(502, GOOGLE_FAIL_MESSAGE);
}

export async function getFreeSlots(now = new Date()) {
  const slots = generateSlots({ now });
  if (!slots.length) return [];
  const pad = BUFFER_MINUTES * 60000;
  try {
    const events = await getCalendar().listEvents(
      new Date(slots[0].start.getTime() - pad), new Date(slots[slots.length - 1].end.getTime() + pad));
    return removeBusy(slots, busyFromEvents(events));
  } catch (err) {
    throw calendarFailure(err);
  }
}

export function gradeLabel(g) {
  return g === 'K' ? 'Kindergarten' : `Grade ${g}`;
}

// Google shows some HTML in descriptions, so visitor text is escaped.
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isEarlier(a, b) {
  const ta = Date.parse(a.created) || 0;
  const tb = Date.parse(b.created) || 0;
  return ta < tb || (ta === tb && String(a.id) < String(b.id));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function createBooking(input, { now = new Date(), parentId = '', meetWaitMs = 800 } = {}) {
  const slot = findSlot(input.start, now);
  if (!slot) throw new HttpError(409, 'Sorry, that time is not available. Please choose another time.');

  const cal = getCalendar();
  const pad = BUFFER_MINUTES * 60000;
  const from = new Date(slot.start.getTime() - pad);
  const to = new Date(slot.end.getTime() + pad);
  const clash = (b) => overlaps(from.getTime(), to.getTime(), b.start.getTime(), b.end.getTime());

  try {
    const before = busyFromEvents(await cal.listEvents(from, to));
    if (before.some(clash)) throw new HttpError(409, TAKEN_MESSAGE);
  } catch (err) {
    throw calendarFailure(err);
  }

  const provider = videoProvider();
  const room = `lv-${randomBytes(10).toString('hex')}`;
  // The room closes one hour after the lesson ends.
  const roomExp = Math.floor(slot.end.getTime() / 1000) + 3600;
  const classroomUrl = isClassroom(provider) ? siteUrl() + classroomPath(room, roomExp) : null;
  const boardUrl = `${siteUrl()}/board`;

  const lines = [
    'Free 30-minute demo lesson, booked on the Lavender website.',
    '',
    `Child: ${esc(input.childName)} (${gradeLabel(input.grade)})`,
    `Subject: ${input.subject}`,
    `Parent or guardian: ${esc(input.parentName)}`,
    `WhatsApp: ${input.whatsapp}`,
    `Email: ${input.email ? esc(input.email) : 'not given'}`,
    `Parent's time zone: ${input.timeZone}`,
    `Notes: ${input.notes ? esc(input.notes) : 'none'}`,
    '',
    classroomUrl ? `Classroom (video + whiteboard): ${classroomUrl}` : 'Video call: use the Google Meet link on this event.',
    `Whiteboard: ${boardUrl}`,
  ];
  const priv = {
    lavender: '1', kind: 'demo', child: input.childName, grade: input.grade, subject: input.subject,
    ...(parentId ? { parentId } : {}),
    ...(classroomUrl ? { room, roomExp: String(roomExp) } : {}),
  };
  const event = {
    summary: `Lavender demo: ${input.childName} (${gradeLabel(input.grade)}, ${input.subject})`,
    description: lines.join('\n'),
    location: classroomUrl || undefined,
    start: { dateTime: slot.start.toISOString(), timeZone: TUTOR_TIME_ZONE },
    end: { dateTime: slot.end.toISOString(), timeZone: TUTOR_TIME_ZONE },
    extendedProperties: { private: priv },
    reminders: { useDefault: true },
  };

  let created;
  try {
    created = await cal.insertEvent(event, { withMeet: provider === 'meet' });
  } catch (err) {
    throw calendarFailure(err);
  }

  try {
    let joinUrl = classroomUrl;
    if (provider === 'meet') {
      // Google sometimes needs a moment to attach the Meet link.
      joinUrl = meetLinkOf(created);
      for (let i = 0; !joinUrl && i < 5; i++) {
        await sleep(meetWaitMs);
        created = await cal.getEvent(created.id);
        joinUrl = meetLinkOf(created);
      }
      if (!joinUrl) {
        logError('booking', new Error('no valid Meet link on event'), { id: created.id });
        throw new CalendarError('no meet link');
      }
    }

    // Check again now that our event exists. If anyone else holds this time,
    // the later booking (by creation time) is removed.
    const after = busyFromEvents(await cal.listEvents(from, to)).filter((b) => b.id !== created.id && clash(b));
    const me = { id: created.id, created: created.created };
    if (after.some((b) => !b.ours || isEarlier(b, me))) {
      throw new HttpError(409, TAKEN_MESSAGE);
    }

    const msg = `Hello Lavender! I just booked a free 30-minute demo lesson for ${input.childName} `
      + `(${gradeLabel(input.grade)}, ${input.subject}) on ${formatInZone(slot.start, input.timeZone)}. `
      + `My name is ${input.parentName}.`;
    return {
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
      joinType: isClassroom(provider) ? 'classroom' : 'meet',
      joinUrl,
      whatsappUrl: `https://wa.me/${whatsappNumber()}?text=${encodeURIComponent(msg)}`,
    };
  } catch (err) {
    try {
      await cal.deleteEvent(created.id);
    } catch (delErr) {
      logError('booking cleanup', delErr, { id: created.id });
    }
    throw calendarFailure(err);
  }
}

// Upcoming lessons for the account pages.
export async function listLessons({ parentId = '', now = new Date(), days = 30, pastDays = 0 } = {}) {
  const props = ['lavender=1'];
  if (parentId) props.push(`parentId=${parentId}`);
  const from = new Date(now.getTime() - Math.max(pastDays * 86400000, 3600000));
  let events;
  try {
    events = await getCalendar().listEvents(from, new Date(now.getTime() + days * 86400000), { privateProps: props });
  } catch (err) {
    throw calendarFailure(err);
  }
  return events
    .filter((e) => e.status !== 'cancelled' && e.extendedProperties?.private?.lavender === '1' && e.end?.dateTime)
    .filter((e) => pastDays > 0 || Date.parse(e.end.dateTime) > now.getTime())
    .map((e) => {
      const p = e.extendedProperties.private;
      const exp = Number(p.roomExp);
      let joinUrl = null;
      if (p.room && Number.isInteger(exp)) joinUrl = classroomPath(p.room, exp);
      else joinUrl = meetLinkOf(e);
      return {
        id: e.id, start: e.start.dateTime, end: e.end.dateTime,
        child: p.child || '', grade: p.grade || '', subject: p.subject || '', joinUrl,
        isDemo: (p.kind || 'demo') === 'demo',
      };
    })
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
