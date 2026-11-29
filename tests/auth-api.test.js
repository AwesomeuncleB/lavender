import { request, freshIp, cookiesFrom, cookieHeader } from './helpers.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST as signup } from '../routes/auth/signup.js';
import { POST as login } from '../routes/auth/login.js';
import { POST as logout } from '../routes/auth/logout.js';
import { POST as forgot } from '../routes/auth/forgot.js';
import { POST as reset } from '../routes/auth/reset.js';
import { GET as me } from '../routes/me.js';
import { GET as listKids, POST as addKid, DELETE as delKid } from '../routes/children.js';
import { GET as lessons } from '../routes/lessons.js';
import { POST as book } from '../routes/book.js';
import { GET as slotsRoute } from '../routes/slots.js';
import { POST as join } from '../routes/class/join.js';
import { createFakeAuth, setAuthForTests } from '../lib/auth.js';
import { createFakeCalendar, setCalendarForTests } from '../lib/google.js';
import { resetMemoryLimits } from '../lib/ratelimit.js';
import { issueFormToken } from '../lib/secrets.js';

let auth;
beforeEach(() => {
  auth = createFakeAuth();
  setAuthForTests(auth);
  setCalendarForTests(createFakeCalendar());
  resetMemoryLimits();
});

const token = () => issueFormToken(Date.now() - 5000);
const post = (fn, path, body, opts = {}) => fn(request('POST', path, body, { ip: freshIp(), ...opts }));
const get = (fn, path, jar) => fn(request('GET', path, null, { ip: freshIp(), cookie: cookieHeader(jar) }));

async function makeParent(email = 'mum@example.com', password = 'a long password') {
  const r = await post(signup, '/api/auth/signup', { role: 'parent', fullName: 'Ngozi Eze', email, password, guardian: true, website: '', formToken: token() });
  assert.equal(r.status, 200);
  const l = await post(login, '/api/auth/login', { email, password });
  assert.equal(l.status, 200);
  return cookiesFrom(l);
}

test('sign up, log in, see my account, log out', async () => {
  const jar = await makeParent();
  assert.ok(jar.get('__Host-lv_at'));
  const setCookie = (await post(login, '/api/auth/login', { email: 'mum@example.com', password: 'a long password' })).headers.getSetCookie().join('\n');
  assert.match(setCookie, /__Host-lv_at=.*HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);

  const m = await get(me, '/api/me', jar);
  assert.equal(m.status, 200);
  const meData = await m.json();
  assert.deepEqual({ ...meData, profile: undefined }, { email: 'mum@example.com', fullName: 'Ngozi Eze', role: 'parent', tutorStatus: null, profile: undefined });
  assert.deepEqual(meData.profile.missing.map((x) => x.key), ['whatsapp', 'timeZone', 'children']);
  assert.equal(meData.profile.percent, 25);

  const out = await post(logout, '/api/auth/logout', {}, { cookie: cookieHeader(jar) });
  cookiesFrom(out, jar);
  assert.equal(jar.size, 0);
  assert.equal((await get(me, '/api/me', jar)).status, 401);
});

test('parents must confirm they are the parent or guardian', async () => {
  const r = await post(signup, '/api/auth/signup', { role: 'parent', fullName: 'A B', email: 'x@example.com', password: 'a long password', website: '', formToken: token() });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).field, 'guardian');
});

test('a role other than parent or tutor is refused', async () => {
  const r = await post(signup, '/api/auth/signup', { role: 'admin', fullName: 'A B', email: 'x@example.com', password: 'a long password', website: '', formToken: token() });
  assert.equal(r.status, 400);
});

test('signing up twice gives the same answer (no account fishing)', async () => {
  await makeParent();
  const r = await post(signup, '/api/auth/signup', { role: 'parent', fullName: 'Someone Else', email: 'mum@example.com', password: 'another password', guardian: true, website: '', formToken: token() });
  assert.equal(r.status, 200);
});

test('a wrong password gets a friendly message', async () => {
  await makeParent();
  const r = await post(login, '/api/auth/login', { email: 'mum@example.com', password: 'wrong password' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /do not match/);
});

test('tutors start as pending and cannot see lessons', async () => {
  await post(signup, '/api/auth/signup', { role: 'tutor', fullName: 'Mr Ade', email: 't@example.com', password: 'a long password', website: '', formToken: token() });
  const jar = cookiesFrom(await post(login, '/api/auth/login', { email: 't@example.com', password: 'a long password' }));
  const m = await (await get(me, '/api/me', jar)).json();
  assert.equal(m.role, 'tutor');
  assert.equal(m.tutorStatus, 'pending');
  assert.deepEqual((await (await get(lessons, '/api/lessons', jar)).json()).lessons, []);
  assert.equal((await get(listKids, '/api/children', jar)).status, 403);
});

test('forgot password sends a link, and the link sets a new password', async () => {
  await makeParent();
  const unknown = await post(forgot, '/api/auth/forgot', { email: 'nobody@example.com', website: '', formToken: token() });
  const known = await post(forgot, '/api/auth/forgot', { email: 'mum@example.com', website: '', formToken: token() });
  assert.equal(unknown.status, 200);
  assert.equal((await unknown.json()).message, (await known.json()).message);
  assert.match(auth.lastResetLink, /^https:\/\/lavender\.test\/reset-password#access_token=/);

  const accessToken = new URLSearchParams(auth.lastResetLink.split('#')[1]).get('access_token');
  const r = await post(reset, '/api/auth/reset', { accessToken, password: 'a brand new password' });
  assert.equal(r.status, 200);
  assert.equal((await post(login, '/api/auth/login', { email: 'mum@example.com', password: 'a long password' })).status, 400);
  assert.equal((await post(login, '/api/auth/login', { email: 'mum@example.com', password: 'a brand new password' })).status, 200);
});

test('a bad reset token is refused', async () => {
  const r = await post(reset, '/api/auth/reset', { accessToken: 'not-real', password: 'a brand new password' });
  assert.equal(r.status, 400);
});

test('parents can add, list and remove children; others cannot touch them', async () => {
  const jar = await makeParent();
  const add = await post(addKid, '/api/children', { firstName: 'Zara', grade: 'K' }, { cookie: cookieHeader(jar) });
  assert.equal(add.status, 200);
  const { child } = await add.json();
  assert.deepEqual((await (await get(listKids, '/api/children', jar)).json()).children, [{ id: child.id, firstName: 'Zara', grade: 'K' }]);

  const other = await makeParent('dad@example.com');
  await post(delKid, '/api/children', { id: child.id }, { cookie: cookieHeader(other) });
  assert.equal((await (await get(listKids, '/api/children', jar)).json()).children.length, 1, 'another parent cannot delete it');

  await post(delKid, '/api/children', { id: child.id }, { cookie: cookieHeader(jar) });
  assert.equal((await (await get(listKids, '/api/children', jar)).json()).children.length, 0);
});

test('children routes need a login and a correct Origin', async () => {
  assert.equal((await get(listKids, '/api/children', new Map())).status, 401);
  const jar = await makeParent();
  const r = await post(addKid, '/api/children', { firstName: 'Zara', grade: 'K' }, { cookie: cookieHeader(jar), origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('a lesson booked while logged in shows on the parent dashboard and opens the classroom', async () => {
  const jar = await makeParent();
  const slots = await (await slotsRoute(request('GET', '/api/slots', null, { ip: freshIp() }))).json();
  const b = await post(book, '/api/book', {
    start: slots.slots[0], timeZone: 'Africa/Lagos', parentName: 'Ngozi Eze', childName: 'Zara', grade: 'K', subject: 'English',
    whatsapp: '+2348012345678', guardian: true, website: '', formToken: token(),
  }, { cookie: `${cookieHeader(jar)}; lv_in=1` });
  assert.equal(b.status, 200);
  const list = (await (await get(lessons, '/api/lessons', jar)).json()).lessons;
  assert.equal(list.length, 1);
  assert.equal(list[0].child, 'Zara');
  assert.match(list[0].joinUrl, /^\/classroom\?r=lv-/);

  const q = new URLSearchParams(list[0].joinUrl.split('?')[1]);
  const j = await post(join, '/api/class/join', { r: q.get('r'), e: q.get('e'), s: q.get('s') });
  assert.equal(j.status, 200);
  assert.equal((await j.json()).localMode, true);

  const bad = await post(join, '/api/class/join', { r: q.get('r'), e: q.get('e'), s: 'forged' });
  assert.equal(bad.status, 403);
  const expired = await post(join, '/api/class/join', { r: q.get('r'), e: '1000', s: q.get('s') });
  assert.equal(expired.status, 403, 'changing the end time breaks the signature');
});
