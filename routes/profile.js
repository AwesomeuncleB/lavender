// "My profile": read and update your own details.
import { handler, json, readPost, clientIp, HttpError } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireSession, getAuth } from '../lib/auth.js';
import { completeness, publicProfile, validateProfile } from '../lib/profile.js';

async function childCount(s) {
  return s.profile.role === 'parent' ? (await getAuth().listChildren(s.user.id)).length : 0;
}

const withCookies = (s) => (s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});

export const GET = handler(async (request) => {
  await rateLimit('profile', clientIp(request), 60, 60);
  const s = await requireSession(request);
  return json(200, { email: s.user.email, profile: publicProfile(s.profile), ...completeness(s.profile, await childCount(s)) }, withCookies(s));
});

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('profile-save', clientIp(request), 30, 600);
  const s = await requireSession(request);
  const fields = validateProfile(body, s.profile.role);
  const updated = await getAuth().updateProfile(s.user.id, fields);
  if (!updated) throw new HttpError(502, 'We could not save your profile just now. Please try again.');
  const merged = { ...s.profile, ...updated };
  return json(200, { profile: publicProfile(merged), ...completeness(merged, await childCount(s)) }, withCookies(s));
});
