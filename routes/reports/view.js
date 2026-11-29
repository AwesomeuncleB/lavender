// One report: the parent it belongs to, or an approved tutor.
import { handler, json, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { requireSession, getAuth } from '../../lib/auth.js';
import { reportId, publicReport } from '../../lib/reports.js';

export const GET = handler(async (request) => {
  await rateLimit('reports', clientIp(request), 60, 60);
  const s = await requireSession(request);
  const id = reportId(new URL(request.url).searchParams.get('id'));
  const r = await getAuth().getReport(id);
  const isTutor = s.profile.role === 'tutor' && s.profile.tutor_status === 'approved';
  const isOwner = r && r.status === 'sent' && r.parent_id === s.user.id;
  // Same answer for "not yours" and "not found", so ids cannot be probed.
  if (!r || (!isOwner && !isTutor)) throw new HttpError(404, 'We could not find that report.');
  return json(200, { report: publicReport(r) }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
