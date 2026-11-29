// Server-side validation with allow-lists. Browser checks are only a
// convenience; these rules are the ones that count.
import { HttpError } from './http.js';
import { isValidTimeZone } from './tz.js';

export const GRADES = ['K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
export const SUBJECTS = ['English', 'Mathematics', 'Science', 'General Studies'];
export const ROLES = ['parent', 'tutor'];

export class ValidationError extends HttpError {
  constructor(field, message) {
    super(400, message);
    this.field = field;
  }
}

const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}' .\-]*$/u;
const EMAIL_RE = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function onlyKeys(body, allowed) {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new ValidationError(key, 'The form had an unexpected field. Please reload the page.');
  }
}

function str(v) {
  return typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
}

export function name(v, field, label, max = 80) {
  const s = str(v);
  if (s.length < 1 || s.length > max || !NAME_RE.test(s)) {
    throw new ValidationError(field, `Please enter ${label} using letters only.`);
  }
  return s;
}

export function email(v, field = 'email', required = true) {
  const s = str(v).toLowerCase();
  if (!s && !required) return '';
  if (s.length > 254 || !EMAIL_RE.test(s)) throw new ValidationError(field, 'Please enter a valid email address.');
  return s;
}

export function whatsapp(v, field = 'whatsapp') {
  const raw = str(v).replace(/[\s\-().]/g, '');
  if (!/^\+?[1-9]\d{7,14}$/.test(raw)) {
    throw new ValidationError(field, 'Please enter a WhatsApp number with the country code, for example +234 801 234 5678.');
  }
  return '+' + raw.replace(/^\+/, '');
}

export function oneOf(v, list, field, message) {
  if (typeof v !== 'string' || !list.includes(v)) throw new ValidationError(field, message);
  return v;
}

export function notes(v, field = 'notes', max = 500) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw new ValidationError(field, 'Please check your notes.');
  // Keep line breaks, drop every other control character.
  const s = v.normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim();
  if (s.length > max) throw new ValidationError(field, `Please keep notes under ${max} characters.`);
  return s;
}

export function password(v, field = 'password') {
  if (typeof v !== 'string' || v.length < 10 || v.length > 128) {
    throw new ValidationError(field, 'Please use a password of at least 10 characters.');
  }
  return v;
}

export function uuid(v, field = 'id') {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new ValidationError(field, 'That item was not found.');
  return v.toLowerCase();
}

export function shortToken(v, field, max = 4096) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > max || /[^\x21-\x7E]/.test(v)) {
    throw new ValidationError(field, 'Please reload the page and try again.');
  }
  return v;
}

export const BOOKING_FIELDS = ['start', 'timeZone', 'parentName', 'childName', 'grade', 'subject', 'whatsapp',
  'email', 'notes', 'guardian', 'website', 'formToken', 'turnstileToken'];

export function validateBooking(body) {
  onlyKeys(body, BOOKING_FIELDS);
  if (typeof body.start !== 'string' || body.start.length > 40 || !Number.isFinite(Date.parse(body.start))) {
    throw new ValidationError('start', 'Please choose a time.');
  }
  if (!isValidTimeZone(body.timeZone)) throw new ValidationError('timeZone', 'Please choose your time zone.');
  const out = {
    start: body.start,
    timeZone: body.timeZone,
    parentName: name(body.parentName, 'parentName', 'your name'),
    childName: name(body.childName, 'childName', "your child's first name", 40),
    grade: oneOf(body.grade, GRADES, 'grade', "Please choose your child's grade."),
    subject: oneOf(body.subject, SUBJECTS, 'subject', 'Please choose a subject.'),
    whatsapp: whatsapp(body.whatsapp),
    email: email(body.email, 'email', false),
    notes: notes(body.notes),
  };
  if (body.guardian !== true) {
    throw new ValidationError('guardian', 'Please confirm that you are the parent or guardian.');
  }
  return out;
}
