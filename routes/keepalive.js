// Daily keep-alive: Supabase's free plan pauses a project after 7 days with
// no activity. Vercel Cron calls this once a day (see "crons" in vercel.json)
// and it makes one tiny database read.
// Only Vercel Cron can call it: Vercel sends "Authorization: Bearer <CRON_SECRET>".
import { handler, json, HttpError } from '../lib/http.js';
import { env } from '../lib/env.js';
import { safeEqual } from '../lib/secrets.js';
import { getAuth } from '../lib/auth.js';
import { logError } from '../lib/log.js';

export const GET = handler(async (request) => {
  const secret = env('CRON_SECRET');
  // Without a secret the job stays switched off, so this is never an open door.
  if (secret.length < 16) throw new HttpError(503, 'Not configured.');
  if (!safeEqual(request.headers.get('authorization') || '', `Bearer ${secret}`)) {
    throw new HttpError(401, 'Not allowed.');
  }
  try {
    await getAuth().ping();
  } catch (err) {
    logError('keepalive', err);
    throw new HttpError(502, 'Database did not answer.');
  }
  return json(200, { ok: true, at: new Date().toISOString() });
});
