// Parent: their children's lesson reports.
import { handler, json, clientIp } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { requireSession, getAuth } from '../../lib/auth.js';

export const GET = handler(async (request) => {
  await rateLimit('reports', clientIp(request), 60, 60);
  const s = await requireSession(request);
  const rows = s.profile.role === 'parent' ? await getAuth().listParentReports(s.user.id) : [];
  return json(200, {
    reports: rows.map((r) => ({ id: r.id, child: r.child_name, grade: r.grade, subject: r.subject, lessonStart: r.lesson_start })),
  }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
