import { handler, json, clientIp } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireSession, getAuth } from '../lib/auth.js';
import { completeness } from '../lib/profile.js';

export const GET = handler(async (request) => {
  await rateLimit('me', clientIp(request), 120, 60);
  const s = await requireSession(request);
  const kids = s.profile.role === 'parent' ? (await getAuth().listChildren(s.user.id)).length : 0;
  return json(200, {
    email: s.user.email,
    fullName: s.profile.full_name || '',
    role: s.profile.role,
    tutorStatus: s.profile.tutor_status || null,
    profile: completeness(s.profile, kids),
  }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
