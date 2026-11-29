// Lesson reports: tutor notes in, AI draft, tutor checks, parent reads.
import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { ValidationError, onlyKeys } from './validate.js';
import { requireSession, getAuth } from './auth.js';
import { getCalendar, CalendarError } from './google.js';
import { GOOGLE_FAIL_MESSAGE } from './booking.js';
import { siteUrl } from './env.js';

// Fixed choices the tutor can tick. Anything else goes in the free-text notes.
export const SKILLS = [
  'Reading', 'Phonics', 'Spelling', 'Grammar', 'Writing', 'Comprehension', 'Vocabulary',
  'Number sense', 'Arithmetic', 'Times tables', 'Fractions', 'Problem solving', 'Algebra', 'Geometry',
  'Scientific thinking', 'Explaining ideas', 'Focus', 'Confidence', 'Asking questions', 'Following instructions', 'Neat work',
];
export const ENGAGEMENT = ['Very engaged', 'Engaged', 'Sometimes distracted', 'Needed lots of support'];
const EVENT_ID_RE = /^[a-zA-Z0-9_]{5,1024}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_DAYS = 60;

export function eventId(v) {
  if (typeof v !== 'string' || !EVENT_ID_RE.test(v)) throw new HttpError(404, 'We could not find that lesson.');
  return v;
}

export function reportId(v) {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(404, 'We could not find that report.');
  return v.toLowerCase();
}

function text(v, field, max, label) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw new ValidationError(field, `Please check ${label}.`);
  const s = v.normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim();
  if (s.length > max) throw new ValidationError(field, `Please keep ${label} under ${max} characters.`);
  return s;
}

function picks(v, field) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > SKILLS.length || !v.every((x) => SKILLS.includes(x))) {
    throw new ValidationError(field, 'Please choose from the list.');
  }
  return [...new Set(v)];
}

export function validateNotes(body) {
  onlyKeys(body, ['lessonId', 'topics', 'strengths', 'strengthsNote', 'improve', 'improveNote', 'engagement', 'extraNote', 'manual']);
  const n = {
    topics: text(body.topics, 'topics', 400, 'the topics'),
    strengths: picks(body.strengths, 'strengths'),
    strengthsNote: text(body.strengthsNote, 'strengthsNote', 600, 'the notes on strengths'),
    improve: picks(body.improve, 'improve'),
    improveNote: text(body.improveNote, 'improveNote', 600, 'the notes on what to work on'),
    engagement: body.engagement ? text(body.engagement, 'engagement', 40, 'engagement') : '',
    extraNote: text(body.extraNote, 'extraNote', 600, 'the extra notes'),
  };
  if (n.engagement && !ENGAGEMENT.includes(n.engagement)) throw new ValidationError('engagement', 'Please choose from the list.');
  if (!n.topics) throw new ValidationError('topics', 'Please write what you covered in the lesson.');
  if (!n.strengths.length && !n.strengthsNote) throw new ValidationError('strengthsNote', 'Please add at least one strength.');
  if (!n.improve.length && !n.improveNote) throw new ValidationError('improveNote', 'Please add at least one thing to work on.');
  return n;
}

// The final report the tutor sends (after editing the draft).
export function validateContent(body) {
  onlyKeys(body, ['id', 'summary', 'strengths', 'improve', 'nextSteps']);
  const list = (v, field, label) => {
    if (!Array.isArray(v) || v.length > 6) throw new ValidationError(field, `Please check ${label}.`);
    const out = v.map((x, i) => text(x, field, 400, `${label} (line ${i + 1})`)).filter(Boolean);
    if (!out.length) throw new ValidationError(field, `Please add at least one line to ${label}.`);
    return out;
  };
  const summary = text(body.summary, 'summary', 1200, 'the summary');
  if (summary.length < 20) throw new ValidationError('summary', 'Please write a short summary (at least one sentence).');
  return {
    summary,
    strengths: list(body.strengths, 'strengths', 'strengths'),
    improve: list(body.improve, 'improve', 'areas to work on'),
    nextSteps: list(body.nextSteps, 'nextSteps', 'next steps'),
  };
}

export async function requireTutor(request) {
  const s = await requireSession(request);
  if (s.profile.role !== 'tutor' || s.profile.tutor_status !== 'approved') {
    throw new HttpError(403, 'Only approved tutors can write lesson reports.');
  }
  return s;
}

export async function getLessonForReport(id, now = Date.now()) {
  let e;
  try {
    e = await getCalendar().getEvent(eventId(id));
  } catch (err) {
    if (err instanceof CalendarError && (err.status === 404 || err.status === 410)) throw new HttpError(404, 'We could not find that lesson.');
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, GOOGLE_FAIL_MESSAGE);
  }
  const p = e.extendedProperties?.private || {};
  if (p.lavender !== '1' || e.status === 'cancelled' || !e.start?.dateTime) throw new HttpError(404, 'We could not find that lesson.');
  return {
    id: e.id,
    start: e.start.dateTime,
    started: Date.parse(e.start.dateTime) <= now,
    child: p.child || 'your child',
    grade: p.grade || '',
    subject: p.subject || '',
    parentId: UUID_RE.test(p.parentId || '') ? p.parentId : null,
    isDemo: (p.kind || 'demo') === 'demo',
  };
}

export const hashCode = (code) => createHash('sha256').update(code).digest('hex');

// A one-time invite link for a parent who booked without an account.
export async function makeInvite(reportIdValue) {
  const code = randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + INVITE_DAYS * 86400000).toISOString();
  const row = await getAuth().setClaim(reportIdValue, hashCode(code), expires);
  if (!row) return null;
  return `${siteUrl()}/report?claim=${code}`;
}

// What a parent (or the tutor) sees.
export function publicReport(r) {
  return {
    id: r.id,
    child: r.child_name,
    grade: r.grade,
    subject: r.subject,
    lessonStart: r.lesson_start,
    isDemo: !!r.is_demo,
    status: r.status,
    sentAt: r.sent_at,
    content: r.content || {},
  };
}
