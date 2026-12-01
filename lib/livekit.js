// LiveKit Cloud video for the classroom. The server makes a short-lived join
// pass (a JWT signed with the LiveKit API secret, using Node's own crypto).
// Privacy: LiveKit logs room names and participant ids, so both are random
// codes, and display names are only "Tutor" or "Student".
import { createHmac, randomBytes } from 'node:crypto';
import { env } from './env.js';

export function livekitConfigured() {
  // LiveKit Cloud only (the site's security policy allows *.livekit.cloud).
  return /^wss:\/\/[a-z0-9-]+\.livekit\.cloud$/i.test(env('LIVEKIT_URL').replace(/\/+$/, ''))
    && env('LIVEKIT_API_KEY') !== '' && env('LIVEKIT_API_SECRET') !== '';
}

export function livekitUrl() {
  return env('LIVEKIT_URL').replace(/\/+$/, '');
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function signJwt(payload, secret) {
  const head = b64url({ alg: 'HS256', typ: 'JWT' });
  const body = b64url(payload);
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

// A join pass for one room. It expires when the lesson room closes, and never
// lasts more than 4 hours.
export function livekitToken(room, roomExp, { isOwner = false, now = Date.now() } = {}) {
  const nowSec = Math.floor(now / 1000);
  const exp = Math.min(roomExp, nowSec + 4 * 3600);
  const identity = `${isOwner ? 'tutor' : 'guest'}-${randomBytes(6).toString('hex')}`;
  return signJwt({
    iss: env('LIVEKIT_API_KEY'),
    sub: identity,
    nbf: nowSec - 10,
    exp,
    name: isOwner ? 'Tutor' : 'Student',
    video: {
      room,
      roomJoin: true,
      canSubscribe: true,
      canPublish: true,
      canPublishData: true,
      // Only the tutor can share a screen or manage the room.
      canPublishSources: isOwner ? ['camera', 'microphone', 'screen_share', 'screen_share_audio'] : ['camera', 'microphone'],
      ...(isOwner ? { roomAdmin: true } : {}),
    },
  }, env('LIVEKIT_API_SECRET'));
}
