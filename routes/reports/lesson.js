// Tutor: the lesson details and any report already started for it.
import { handler, json, clientIp } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { getAuth } from '../../lib/auth.js';
import { requireTutor, getLessonForReport, eventId, publicReport, SKILLS, ENGAGEMENT } from '../../lib/reports.js';
import { aiConfigured } from '../../lib/ai.js';

export const GET = handler(async (request) => {
  await rateLimit('reports', clientIp(request), 60, 60);
  const s = await requireTutor(request);
  const id = eventId(new URL(request.url).searchParams.get('lessonId'));
  const lesson = await getLessonForReport(id);
  const report = await getAuth().getReportByEvent(id);
  return json(200, {
    lesson: { id: lesson.id, start: lesson.start, started: lesson.started, child: lesson.child, grade: lesson.grade, subject: lesson.subject, isDemo: lesson.isDemo, hasParentAccount: !!lesson.parentId },
    report: report ? { ...publicReport(report), notes: report.notes, hasParent: !!report.parent_id } : null,
    skills: SKILLS,
    engagement: ENGAGEMENT,
    aiAvailable: aiConfigured(),
  }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
