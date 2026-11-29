import { handler, json, readPost } from '../../lib/http.js';
import { getAuth, parseCookies, clearCookies } from '../../lib/auth.js';

export const POST = handler(async (request) => {
  await readPost(request);
  const at = parseCookies(request)['__Host-lv_at'];
  if (at) await getAuth().signOut(at).catch(() => {});
  return json(200, { ok: true }, { 'Set-Cookie': clearCookies() });
});
