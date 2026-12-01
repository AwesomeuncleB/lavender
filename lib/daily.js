// Daily.co video rooms for the in-site classroom. Each lesson gets its own
// private room. People join through a signed link; the server hands out a
// short-lived Daily meeting token only for a valid link.
import { env, isFakeMode } from './env.js';
import { sign, safeEqual } from './secrets.js';
import { logError } from './log.js';
import { HttpError } from './http.js';

const API = 'https://api.daily.co/v1';
const ROOM_RE = /^lv-[a-z0-9]{8,40}$/;
const ROOM_URL_RE = /^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+$/;

// "daily" = classroom inside the site, "meet" = Google Meet link.
// VIDEO_PROVIDER=meet pauses Daily (bookings get Google Meet links) without
// removing the Daily key or code. Leave it empty to use Daily when a key is set.
export function videoProvider() {
  if (env('VIDEO_PROVIDER').toLowerCase() === 'meet') return 'meet';
  if (env('DAILY_API_KEY') && !isFakeMode()) return 'daily';
  if (isFakeMode()) return env('FAKE_VIDEO') === 'meet' ? 'meet' : 'daily';
  return 'meet';
}

export function classroomPath(room, exp) {
  const q = new URLSearchParams({ r: room, e: String(exp), s: sign(`room.${room}.${exp}`) });
  return `/classroom?${q}`;
}

export function verifyClassroom(r, e, s, now = Date.now()) {
  const exp = Number(e);
  if (typeof r !== 'string' || !ROOM_RE.test(r) || !Number.isInteger(exp) || typeof s !== 'string' || s.length > 100) {
    throw new HttpError(400, 'This classroom link is not complete. Please use the link from your booking.');
  }
  if (!safeEqual(s, sign(`room.${r}.${exp}`))) {
    throw new HttpError(403, 'This classroom link is not valid. Please use the link from your booking.');
  }
  if (now / 1000 > exp) throw new HttpError(410, 'This lesson has ended. Book another time whenever you like.');
  return { room: r, exp };
}

async function daily(method, path, body) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${env('DAILY_API_KEY')}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    logError(`daily ${method} ${path}`, err);
    throw new HttpError(502, 'We could not open the video room just now. Please try again in a minute.');
  }
  const out = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, out };
}

export async function joinRoom(room, exp, { isOwner = false, userName = '' } = {}) {
  if (isFakeMode() && videoProvider() === 'daily') return { url: null, fake: true };
  // Classroom video is paused (VIDEO_PROVIDER=meet, or no Daily key): the page
  // explains this and keeps the whiteboard.
  if (videoProvider() !== 'daily' || isFakeMode()) return { url: null, paused: true };
  const fail = () => new HttpError(502, 'We could not open the video room just now. Please try again in a minute.');

  let r = await daily('GET', `/rooms/${room}`);
  if (r.status === 404) {
    r = await daily('POST', '/rooms', {
      name: room,
      privacy: 'private',
      properties: { exp, eject_at_room_exp: true, enable_prejoin_ui: true, enable_screenshare: true, enable_chat: true, max_participants: 6 },
    });
  }
  if (!r.ok || typeof r.out.url !== 'string' || !ROOM_URL_RE.test(r.out.url)) {
    logError('daily room', new Error(`status ${r.status}`), r.out);
    throw fail();
  }
  const tokenExp = Math.min(exp, Math.floor(Date.now() / 1000) + 4 * 3600);
  const t = await daily('POST', '/meeting-tokens', {
    properties: { room_name: room, exp: tokenExp, is_owner: isOwner, enable_screenshare: true, ...(userName ? { user_name: userName.slice(0, 60) } : {}) },
  });
  if (!t.ok || typeof t.out.token !== 'string') {
    logError('daily token', new Error(`status ${t.status}`), t.out);
    throw fail();
  }
  return { url: `${r.out.url}?t=${encodeURIComponent(t.out.token)}` };
}
