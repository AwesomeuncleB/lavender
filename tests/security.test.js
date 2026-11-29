import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const global = Object.fromEntries(vercel.headers.find((r) => r.source === '/(.*)').headers.map((h) => [h.key, h.value]));

test('all required security headers are set for every page', () => {
  for (const name of ['Content-Security-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options',
    'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy', 'Cross-Origin-Resource-Policy']) {
    assert.ok(global[name], `${name} is missing`);
  }
});

test('the Content-Security-Policy blocks inline scripts and eval', () => {
  const csp = global['Content-Security-Policy'];
  const script = csp.split(';').map((s) => s.trim()).find((s) => s.startsWith('script-src'));
  assert.ok(script);
  assert.ok(!/unsafe-inline|unsafe-eval|wasm-unsafe-eval|data:|\*/.test(script.replace('https://challenges.cloudflare.com', '')));
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /base-uri 'none'/);
});

test('/board and /api are marked noindex', () => {
  const rule = (src) => vercel.headers.find((r) => new RegExp(`^${r.source}$`).test(src) && r.headers.some((h) => h.key === 'X-Robots-Tag'));
  assert.ok(rule('/board'));
  assert.ok(rule('/api/book'));
});

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'vendor') continue; // third-party build files, checked separately
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

test('no secrets in files the browser can read', () => {
  const patterns = [/GOCSPX-/, /sb_secret_/, /service_role/, /eyJhbGciOi/, /AKIA[0-9A-Z]{16}/, /refresh_token"\s*:\s*"1\/\//, /process\.env/];
  for (const file of walk(join(root, 'public'))) {
    if (!/\.(html|js|css|txt|json|svg)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const p of patterns) assert.ok(!p.test(text), `${file} matches ${p}`);
  }
});

test('no inline scripts, inline styles or innerHTML in our pages', () => {
  for (const file of walk(join(root, 'public'))) {
    const text = readFileSync(file, 'utf8');
    if (file.endsWith('.html')) {
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(text), `${file} has an inline script`);
      assert.ok(!/\sstyle="/i.test(text), `${file} has an inline style`);
      assert.ok(!/\son[a-z]+="/i.test(text), `${file} has an inline event handler`);
    }
    if (file.endsWith('.js')) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(text), `${file} writes HTML or uses eval`);
  }
});

test('no .env file is in the project, and .env.example has only empty values', () => {
  assert.ok(!existsSync(join(root, '.env')));
  const lines = readFileSync(join(root, '.env.example'), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l));
  assert.ok(lines.length >= 10);
  for (const l of lines) assert.match(l, /^[A-Z_]+=$/, `${l} should be empty`);
});

test('the bundled PDF.js is a fixed, patched version', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const v = pkg.devDependencies['pdfjs-dist'];
  assert.match(v, /^\d+\.\d+\.\d+$/, 'version is pinned exactly');
  const [major, minor] = v.split('.').map(Number);
  // CVE-2024-4367 was fixed in 4.2.67.
  assert.ok(major > 4 || (major === 4 && minor >= 2));
});
