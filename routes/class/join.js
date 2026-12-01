// Opens the video room for a signed classroom link.
import { handler, json, readPost, clientIp } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys } from '../../lib/validate.js';
import { verifyClassroom, joinRoom } from '../../lib/daily.js';
import { getSession } from '../../lib/auth.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('join', clientIp(request), 20, 600);
  onlyKeys(body, ['r', 'e', 's']);
  const { room, exp } = verifyClassroom(body.r, body.e, body.s);

  // An approved tutor joins as the room owner (can mute and remove people).
  let isOwner = false;
  let userName = '';
  if ((request.headers.get('cookie') || '').includes('lv_in=1')) {
    const s = await getSession(request).catch(() => null);
    if (s?.profile?.role === 'tutor' && s.profile.tutor_status === 'approved') {
      isOwner = true;
      userName = s.profile.full_name || 'Tutor';
    }
  }
  const out = await joinRoom(room, exp, { isOwner, userName });
  if (out.provider === 'livekit' && out.token) {
    return json(200, { provider: 'livekit', serverUrl: out.serverUrl, token: out.token, isTutor: isOwner });
  }
  return json(200, { provider: out.provider || 'daily', url: out.url || null, localMode: !!out.fake, videoPaused: !!out.paused, isTutor: isOwner });
});
