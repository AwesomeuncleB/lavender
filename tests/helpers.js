// Shared test setup: a fake site address, fake Google, fake accounts.
process.env.NODE_ENV = 'test';
process.env.SITE_URL = 'https://lavender.test';
process.env.FAKE_SERVICES = '1';
process.env.WHATSAPP_NUMBER = '2348175666957';
delete process.env.DEV_ORIGIN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.TURNSTILE_SECRET;

export const ORIGIN = 'https://lavender.test';
let ipCounter = 1;
export const freshIp = () => `10.0.0.${ipCounter++}`;

export function request(method, path, body, { origin = ORIGIN, type = 'application/json', ip = '10.9.9.9', cookie = '', raw } = {}) {
  const headers = new Headers({ 'x-real-ip': ip });
  if (origin) headers.set('origin', origin);
  if (type) headers.set('content-type', type);
  if (cookie) headers.set('cookie', cookie);
  const init = { method, headers };
  if (method !== 'GET') init.body = raw !== undefined ? raw : JSON.stringify(body ?? {});
  return new Request(`${ORIGIN}${path}`, init);
}

// Turns Set-Cookie headers into a Cookie header for the next request.
export function cookiesFrom(res, jar = new Map()) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    const name = pair.slice(0, i);
    const value = pair.slice(i + 1);
    if (/Max-Age=0/.test(c)) jar.delete(name);
    else jar.set(name, value);
  }
  return jar;
}

export const cookieHeader = (jar) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
