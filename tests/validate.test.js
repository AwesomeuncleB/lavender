import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBooking, whatsapp, email, ValidationError } from '../lib/validate.js';

const good = {
  start: '2026-12-01T08:00:00.000Z', timeZone: 'Europe/London', parentName: 'Aisha Bello', childName: 'Amara',
  grade: '3', subject: 'Mathematics', whatsapp: '+44 7700 900123', email: '', notes: '', guardian: true,
  website: '', formToken: 'x', turnstileToken: '',
};

const fieldOf = (fn) => {
  try { fn(); } catch (e) { assert.ok(e instanceof ValidationError); return e.field; }
  assert.fail('expected a validation error');
};

test('a good booking passes and is cleaned', () => {
  const out = validateBooking({ ...good, parentName: '  Aisha   Bello ' });
  assert.equal(out.parentName, 'Aisha Bello');
  assert.equal(out.whatsapp, '+447700900123');
});

test('names with accents and apostrophes are allowed', () => {
  assert.equal(validateBooking({ ...good, parentName: "Chloé O'Neil-Ádébáyọ̀" }).parentName, "Chloé O'Neil-Ádébáyọ̀");
});

test('only the allowed grades and subjects are accepted', () => {
  assert.equal(fieldOf(() => validateBooking({ ...good, grade: '13' })), 'grade');
  assert.equal(fieldOf(() => validateBooking({ ...good, grade: 3 })), 'grade');
  assert.equal(fieldOf(() => validateBooking({ ...good, subject: 'Art' })), 'subject');
});

test('unknown fields are refused', () => {
  assert.equal(fieldOf(() => validateBooking({ ...good, isAdmin: true })), 'isAdmin');
});

test('HTML or script in names is refused', () => {
  assert.equal(fieldOf(() => validateBooking({ ...good, childName: '<img src=x onerror=alert(1)>' })), 'childName');
  assert.equal(fieldOf(() => validateBooking({ ...good, parentName: '' })), 'parentName');
  assert.equal(fieldOf(() => validateBooking({ ...good, parentName: 'a'.repeat(81) })), 'parentName');
});

test('parent or guardian must be confirmed with a real true', () => {
  assert.equal(fieldOf(() => validateBooking({ ...good, guardian: false })), 'guardian');
  assert.equal(fieldOf(() => validateBooking({ ...good, guardian: 'true' })), 'guardian');
});

test('WhatsApp numbers need a country code', () => {
  assert.equal(whatsapp('+234 817 566 6957'), '+2348175666957');
  assert.equal(whatsapp('(+1) 555-123-4567'), '+15551234567');
  assert.throws(() => whatsapp('12345'));
  assert.throws(() => whatsapp('+0123456789'));
  assert.throws(() => whatsapp('call me'));
});

test('email is optional but must look right when given', () => {
  assert.equal(email('', 'email', false), '');
  assert.equal(email(' Parent@Example.COM ', 'email', false), 'parent@example.com');
  assert.throws(() => email('not-an-email', 'email', false));
  assert.throws(() => email('a@b', 'email', false));
});

test('notes keep line breaks, drop control characters, and have a limit', () => {
  const out = validateBooking({ ...good, notes: 'Line one\nLine two\u0007' });
  assert.equal(out.notes, 'Line one\nLine two');
  assert.equal(fieldOf(() => validateBooking({ ...good, notes: 'x'.repeat(501) })), 'notes');
  assert.equal(fieldOf(() => validateBooking({ ...good, notes: 5 })), 'notes');
});

test('time zone and start time are checked', () => {
  assert.equal(fieldOf(() => validateBooking({ ...good, timeZone: 'Nowhere/Land' })), 'timeZone');
  assert.equal(fieldOf(() => validateBooking({ ...good, start: 'tomorrow' })), 'start');
});
