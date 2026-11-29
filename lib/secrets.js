// Signing helpers (HMAC with APP_SECRET), the bot checks shared by all
// public forms: honeypot, minimum fill time and optional Turnstile.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env, isFakeMode } from './env.js';
import { HttpError } from './http.js';
import { logError } from './log.js';

let devSecret = null;

function secret() {
  const s = env('APP_SECRET');
  if (s.length >= 32) return s;
  if (isFakeMode() || env('NODE_ENV') === 'test') {
    devSecret ||= randomBytes(32).toString('hex');
    return devSecret;
  }
  throw new Error('APP_SECRET is missing or shorter than 32 characters');
}

export function sign(data) {
  return createHmac('sha256', secret()).update(data).digest('base64url');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// A form token records when the form was shown. People take a few seconds
// to fill a form; most bots do not.
export const MIN_FILL_MS = 3000;
const MAX_FORM_AGE_MS = 3 * 3600000;

export function issueFormToken(now = Date.now()) {
  return `${now}.${sign(`form.${now}`)}`;
}

export function checkFormToken(token, now = Date.now()) {
  const [ts, sig] = typeof token === 'string' ? token.split('.') : [];
  const t = Number(ts);
  if (!Number.isFinite(t) || !sig || !safeEqual(sig, sign(`form.${t}`))) {
    throw new HttpError(400, 'This form has expired. Please reload the page and try again.');
  }
  if (now - t < MIN_FILL_MS) throw new HttpError(400, 'That was very quick! Please check the form and try again.');
  if (now - t > MAX_FORM_AGE_MS) throw new HttpError(400, 'This form has expired. Please reload the page and try again.');
}

// Honeypot: a hidden "website" field that people never see or fill.
export function checkHoneypot(value) {
  if (value !== undefined && value !== '') throw new HttpError(400, 'We could not send this form. Please try again.');
}

export async function checkTurnstile(token, ip) {
  const key = env('TURNSTILE_SECRET');
  if (!key) return;
  if (typeof token !== 'string' || !token || token.length > 2048) {
    throw new HttpError(400, 'Please complete the quick check above the button.');
  }
  let ok = false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: key, response: token, remoteip: ip }),
    });
    const out = await res.json();
    ok = out.success === true;
    if (!ok) logError('turnstile', new Error('check failed'), out['error-codes']);
  } catch (err) {
    logError('turnstile', err);
  }
  if (!ok) throw new HttpError(400, 'The quick check did not pass. Please try again.');
}
