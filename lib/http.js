// Small helpers shared by every API route: JSON responses, Origin checks,
// body limits and a safe error wrapper.
import { env, siteUrl } from './env.js';
import { logError } from './log.js';

export class HttpError extends Error {
  constructor(status, publicMessage, extraHeaders) {
    super(publicMessage);
    this.status = status;
    this.publicMessage = publicMessage;
    this.extraHeaders = extraHeaders || {};
  }
}

export function json(status, body, headers = {}) {
  const h = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  for (const [k, v] of Object.entries(headers)) {
    if (Array.isArray(v)) v.forEach((x) => h.append(k, x));
    else h.set(k, v);
  }
  return new Response(JSON.stringify(body), { status, headers: h });
}

export function allowedOrigins() {
  const list = new Set([new URL(siteUrl()).origin]);
  const dev = env('DEV_ORIGIN');
  if (dev) list.add(new URL(dev).origin);
  return list;
}

// Every state-changing request must come from our own pages.
export function checkOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins().has(origin)) {
    throw new HttpError(403, 'This request was blocked.');
  }
}

export const MAX_BODY_BYTES = 8 * 1024;

export async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Please send JSON.');

  const declared = Number(request.headers.get('content-length') || '0');
  if (declared > maxBytes) throw new HttpError(413, 'That request is too large.');

  // Read the stream ourselves so a missing or false Content-Length cannot
  // push past the limit.
  const chunks = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        reader.cancel().catch(() => {});
        throw new HttpError(413, 'That request is too large.');
      }
      chunks.push(Buffer.from(value));
    }
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'We could not read that request.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'We could not read that request.');
  }
  return data;
}

// A POST route: Origin check, then JSON body.
export async function readPost(request, maxBytes) {
  checkOrigin(request);
  return readJson(request, maxBytes);
}

export function clientIp(request) {
  const real = request.headers.get('x-real-ip');
  if (real) return real.trim();
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return 'unknown';
}

// Wraps a route so unexpected errors become a calm, generic message.
export function handler(fn) {
  return async (request) => {
    try {
      return await fn(request);
    } catch (err) {
      if (err instanceof HttpError) {
        const body = { error: err.publicMessage };
        if (err.field) body.field = err.field;
        return json(err.status, body, err.extraHeaders);
      }
      logError('unhandled', err);
      return json(500, { error: 'Something went wrong on our side. Please try again, or message us on WhatsApp.' });
    }
  };
}
