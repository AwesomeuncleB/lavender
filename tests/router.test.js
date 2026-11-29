import { ORIGIN } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GET, POST, ROUTES, routeName } from '../api/router.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('there is only one serverless function (Vercel Hobby allows 12)', () => {
  const files = readdirSync(join(root, 'api'));
  assert.deepEqual(files, ['router.js']);
});

test('every file in /routes is reachable through the router', () => {
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const names = walk(join(root, 'routes')).map((f) => relative(join(root, 'routes'), f).replace(/\\/g, '/').replace(/\.js$/, '')).sort();
  assert.deepEqual(Object.keys(ROUTES).sort(), names);
});

test('the route name comes from the address locally and from the rewrite on Vercel', () => {
  assert.equal(routeName(new Request(`${ORIGIN}/api/auth/login`)), 'auth/login');
  assert.equal(routeName(new Request(`${ORIGIN}/api/router?__route=reports/view&id=x`)), 'reports/view');
});

test('vercel.json sends every /api address to the router', () => {
  const v = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  assert.deepEqual(v.rewrites, [{ source: '/api/:path*', destination: '/api/router?__route=:path*' }]);
});

test('requests reach the right route through the router', async () => {
  const r = await GET(new Request(`${ORIGIN}/api/router?__route=config`));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).whatsappNumber, '2348175666957');
});

test('unknown routes, tricks and wrong methods are refused', async () => {
  for (const route of ['nope', '../lib/env', 'router', '__proto__', 'constructor', '']) {
    const r = await GET(new Request(`${ORIGIN}/api/router?__route=${encodeURIComponent(route)}`));
    assert.equal(r.status, 404, route);
  }
  const wrong = await POST(new Request(`${ORIGIN}/api/config`, { method: 'POST', body: '{}' }));
  assert.equal(wrong.status, 405);
});
