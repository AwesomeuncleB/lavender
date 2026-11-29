// Tutor: turn lesson notes into a report draft with AI, or save an empty
// draft to write by hand ("manual": true).
import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { getAuth } from '../../lib/auth.js';
import { requireTutor, getLessonForReport, validateNotes, publicReport } from '../../lib/reports.js';
import { writeReportDraft } from '../../lib/ai.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('report-draft', clientIp(request), 20, 3600);
  const s = await requireTutor(request);
  const notes = validateNotes(body);
  const lesson = await getLessonForReport(body.lessonId);
  if (!lesson.started) throw new HttpError(400, 'You can write the report once the lesson has started.');

  const auth = getAuth();
  const existing = await auth.getReportByEvent(lesson.id);
  if (existing && existing.status === 'sent') throw new HttpError(409, 'This report has already been sent to the parent.');

  const content = body.manual === true
    ? { summary: '', strengths: [], improve: [], nextSteps: [] }
    : await writeReportDraft({ ...notes, grade: lesson.grade, subject: lesson.subject, isDemo: lesson.isDemo }, lesson.child);
  const row = await auth.saveDraft({
    event_id: lesson.id, tutor_id: s.user.id, child_name: lesson.child, grade: lesson.grade, subject: lesson.subject,
    lesson_start: lesson.start, is_demo: lesson.isDemo, notes, content,
  });
  if (!row) throw new HttpError(409, 'This report has already been sent to the parent.');
  return json(200, { report: publicReport(row) }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
