// Local server that behaves like Vercel: serves /public with clean URLs,
// runs /api/*.js route files, and applies the headers from vercel.json.
// Use "npm run dev:fake" for local test mode (fake Google and accounts).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const PORT = Number(process.env.PORT || 3000);

if (process.argv.includes('--fake')) process.env.FAKE_SERVICES = '1';
process.env.DEV_ORIGIN = `http://localhost:${PORT}`;

const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const headerRules = vercel.headers.map((r) => ({ re: new RegExp(`^${r.source}$`), headers: r.headers }));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.txt': 'text/plain',
  '.webmanifest': 'application/manifest+json',
};

function applyHeaders(res, path) {
  for (const rule of headerRules) {
    if (rule.re.test(path)) for (const { key, value } of rule.headers) res.setHeader(key, value);
  }
}

async function serveApi(req, res, path) {
  const name = path.replace(/^\/api\//, '').replace(/\/+$/, '');
  if (!/^[a-z0-9\-/]+$/.test(name)) return notFound(res);
  const file = join(root, 'api', `${name}.js`);
  let mod;
  try {
    await stat(file);
    mod = await import(pathToFileURL(file).href);
  } catch {
    return notFound(res);
  }
  const fn = mod[req.method];
  if (typeof fn !== 'function') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    return res.end('{"error":"Method not allowed"}');
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  headers.set('x-real-ip', req.socket.remoteAddress || 'local');
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: 'half',
  });
  const response = await fn(request);
  const out = {};
  response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) out['set-cookie'] = cookies;
  for (const [k, v] of Object.entries(out)) res.setHeader(k, v);
  res.writeHead(response.status);
  res.end(Buffer.from(await response.arrayBuffer()));
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

async function serveStatic(req, res, path) {
  if (path.endsWith('.html')) {
    res.writeHead(308, { Location: path.replace(/(index)?\.html$/, '') || '/' });
    return res.end();
  }
  const candidates = path === '/' ? ['index.html'] : [path.slice(1), `${path.slice(1)}.html`];
  for (const rel of candidates) {
    const file = normalize(join(pub, decodeURIComponent(rel)));
    if (!file.startsWith(pub + sep)) return notFound(res);
    try {
      const s = await stat(file);
      if (!s.isFile()) continue;
      res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
      res.writeHead(200);
      return res.end(await readFile(file));
    } catch { /* try next */ }
  }
  const page404 = join(pub, '404.html');
  res.setHeader('Content-Type', TYPES['.html']);
  res.writeHead(404);
  res.end(await readFile(page404).catch(() => 'Not found'));
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  applyHeaders(res, path);
  try {
    if (path.startsWith('/api/')) await serveApi(req, res, path);
    else await serveStatic(req, res, path);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, () => {
  console.log(`Lavender is running at http://localhost:${PORT}`);
  if (process.env.FAKE_SERVICES === '1') {
    console.log('Local test mode: fake Google Calendar, fake accounts, no real video, no real AI. Nothing is sent anywhere.');
    console.log('Tutor accounts are approved at once, and a sample lesson (Zara, 40 minutes ago) is ready for a report.');
  }
});

// Local test mode extras: approve tutors at once, and add one lesson that has
// already happened so the report flow can be tried.
if (process.env.FAKE_SERVICES === '1') {
  process.env.LOCAL_AUTO_APPROVE = '1';
  const { getCalendar } = await import('../lib/google.js');
  const start = new Date(Date.now() - 40 * 60000);
  getCalendar().events.push({
    id: 'samplelesson01', status: 'confirmed', created: new Date().toISOString(),
    start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + 30 * 60000).toISOString() },
    extendedProperties: { private: { lavender: '1', kind: 'demo', child: 'Zara', grade: '3', subject: 'Mathematics' } },
  });
}
