// Lessons for the dashboard. A parent sees their upcoming lessons. An
// approved tutor sees all lessons from the last 14 days and upcoming ones,
// with the report status of each.
import { handler, json, clientIp } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { requireSession, getAuth } from '../lib/auth.js';
import { listLessons } from '../lib/booking.js';

export const GET = handler(async (request) => {
  await rateLimit('lessons', clientIp(request), 30, 60);
  const s = await requireSession(request);
  let lessons = [];
  if (s.profile.role === 'parent') {
    lessons = (await listLessons({ parentId: s.user.id })).map(({ id, ...rest }) => rest);
  } else if (s.profile.role === 'tutor' && s.profile.tutor_status === 'approved') {
    lessons = await listLessons({ pastDays: 14 });
    const status = new Map((await getAuth().reportStatusByEvents(lessons.map((l) => l.id).filter((id) => /^[a-zA-Z0-9_]+$/.test(id))))
      .map((r) => [r.event_id, r.status]));
    const now = Date.now();
    lessons = lessons.map((l) => ({ ...l, started: Date.parse(l.start) <= now, reportStatus: status.get(l.id) || null }));
  }
  return json(200, { lessons }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
