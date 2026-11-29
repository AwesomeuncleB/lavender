import { request, freshIp, cookiesFrom, cookieHeader } from './helpers.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST as signup } from '../routes/auth/signup.js';
import { POST as login } from '../routes/auth/login.js';
import { GET as getProfile, POST as saveProfile } from '../routes/profile.js';
import { GET as me } from '../routes/me.js';
import { POST as addKid } from '../routes/children.js';
import { createFakeAuth, setAuthForTests } from '../lib/auth.js';
import { resetMemoryLimits } from '../lib/ratelimit.js';
import { issueFormToken } from '../lib/secrets.js';

beforeEach(() => {
  setAuthForTests(createFakeAuth());
  resetMemoryLimits();
});

const post = (fn, path, body, jar, origin) => fn(request('POST', path, body, { ip: freshIp(), cookie: jar ? cookieHeader(jar) : '', ...(origin ? { origin } : {}) }));
const get = (fn, path, jar) => fn(request('GET', path, null, { ip: freshIp(), cookie: jar ? cookieHeader(jar) : '' }));

async function account(role) {
  const email = `${role}@example.com`;
  const body = { role, fullName: 'Ada Lovelace', email, password: 'a long password', website: '', formToken: issueFormToken(Date.now() - 5000) };
  if (role === 'parent') body.guardian = true;
  await post(signup, '/api/auth/signup', body);
  return cookiesFrom(await post(login, '/api/auth/login', { email, password: 'a long password' }));
}

test('a new parent sees what is missing, and it shrinks as they fill it in', async () => {
  const jar = await account('parent');
  let p = await (await get(getProfile, '/api/profile', jar)).json();
  assert.deepEqual(p.missing.map((m) => m.key), ['whatsapp', 'timeZone', 'children']);
  assert.equal(p.percent, 25);

  const r = await post(saveProfile, '/api/profile', { fullName: 'Ada Lovelace', whatsapp: '+44 7700 900123', timeZone: 'Europe/London' }, jar);
  assert.equal(r.status, 200);
  p = await r.json();
  assert.equal(p.profile.whatsapp, '+447700900123');
  assert.deepEqual(p.missing.map((m) => m.key), ['children']);

  await post(addKid, '/api/children', { firstName: 'Byron', grade: '2' }, jar);
  const m = await (await get(me, '/api/me', jar)).json();
  assert.equal(m.profile.percent, 100);
  assert.deepEqual(m.profile.missing, []);
});

test('a tutor needs subjects, grades and a bio', async () => {
  const jar = await account('tutor');
  const p = await (await get(getProfile, '/api/profile', jar)).json();
  assert.deepEqual(p.missing.map((m) => m.key), ['whatsapp', 'timeZone', 'subjects', 'grades', 'bio']);
  const r = await (await post(saveProfile, '/api/profile', {
    fullName: 'Ada Lovelace', whatsapp: '+2348012345678', timeZone: 'Africa/Lagos',
    subjects: ['Mathematics', 'Science'], grades: ['4', '5', '6'], bio: 'I love helping children enjoy numbers.',
  }, jar)).json();
  assert.equal(r.percent, 100);
  assert.deepEqual(r.profile.subjects, ['Mathematics', 'Science']);
});

test('profile fields are checked on the server', async () => {
  const jar = await account('tutor');
  const base = { fullName: 'Ada Lovelace', whatsapp: '', timeZone: '' };
  const cases = [
    [{ ...base, timeZone: 'Moon/Base' }, 'timeZone'],
    [{ ...base, whatsapp: '123' }, 'whatsapp'],
    [{ ...base, subjects: ['Art'] }, 'subjects'],
    [{ ...base, grades: ['13'] }, 'grades'],
    [{ ...base, bio: 'x'.repeat(601) }, 'bio'],
    [{ ...base, fullName: '<b>x</b>' }, 'fullName'],
    [{ ...base, role: 'tutor' }, 'role'],
    [{ ...base, tutorStatus: 'approved' }, 'tutorStatus'],
  ];
  for (const [body, field] of cases) {
    const r = await post(saveProfile, '/api/profile', body, jar);
    assert.equal(r.status, 400, field);
    assert.equal((await r.json()).field, field);
  }
});

test('a tutor cannot approve themselves through the profile form', async () => {
  const jar = await account('tutor');
  await post(saveProfile, '/api/profile', { fullName: 'Ada Lovelace', tutor_status: 'approved' }, jar);
  const m = await (await get(me, '/api/me', jar)).json();
  assert.equal(m.tutorStatus, 'pending');
});

test('the profile needs a login and our own Origin', async () => {
  assert.equal((await get(getProfile, '/api/profile')).status, 401);
  const jar = await account('parent');
  assert.equal((await post(saveProfile, '/api/profile', { fullName: 'Ada' }, jar, 'https://evil.example')).status, 403);
});
