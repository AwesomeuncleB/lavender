import { ORIGIN } from './helpers.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GET as keepalive } from '../routes/keepalive.js';
import { createFakeAuth, setAuthForTests } from '../lib/auth.js';

let auth;
beforeEach(() => {
  auth = createFakeAuth();
  setAuthForTests(auth);
  process.env.CRON_SECRET = 'a-test-cron-secret-1234567890';
});

const call = (authorization) => keepalive(new Request(`${ORIGIN}/api/keepalive`, { headers: authorization ? { authorization } : {} }));

test('Vercel Cron with the right secret touches the database', async () => {
  const r = await call('Bearer a-test-cron-secret-1234567890');
  assert.equal(r.status, 200);
  assert.equal(auth.pings, 1);
});

test('anyone else is refused and nothing is touched', async () => {
  assert.equal((await call()).status, 401);
  assert.equal((await call('Bearer wrong')).status, 401);
  assert.equal(auth.pings, 0);
});

test('without CRON_SECRET the job stays switched off', async () => {
  delete process.env.CRON_SECRET;
  assert.equal((await call('Bearer ')).status, 503);
  assert.equal(auth.pings, 0);
});

test('a database error gives a short message only', async () => {
  auth.ping = async () => { throw new Error('secret detail'); };
  const r = await call('Bearer a-test-cron-secret-1234567890');
  assert.equal(r.status, 502);
  assert.ok(!(await r.text()).includes('secret detail'));
});

test('vercel.json runs the job once a day', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const job = v.crons.find((c) => c.path === '/api/keepalive');
  assert.ok(job);
  assert.match(job.schedule, /^\d+ \d+ \* \* \*$/);
});
