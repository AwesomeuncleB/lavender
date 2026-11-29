// Tutor: send the checked report. If the parent has an account linked to the
// lesson it appears on their dashboard; otherwise the tutor gets an invite link.
import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { getAuth } from '../../lib/auth.js';
import { requireTutor, getLessonForReport, validateContent, reportId, makeInvite } from '../../lib/reports.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('report-send', clientIp(request), 30, 3600);
  await requireTutor(request);
  const id = reportId(body.id);
  const content = validateContent(body);
  const auth = getAuth();
  const draft = await auth.getReport(id);
  if (!draft) throw new HttpError(404, 'We could not find that report.');
  if (draft.status === 'sent') throw new HttpError(409, 'This report has already been sent.');

  // Look at the lesson again in case the parent's account was linked later.
  const lesson = await getLessonForReport(draft.event_id).catch(() => null);
  const parentId = lesson?.parentId || null;
  const sent = await auth.markSent(id, { content, parent_id: parentId, sent_at: new Date().toISOString() });
  if (!sent) throw new HttpError(409, 'This report has already been sent.');

  const inviteUrl = parentId ? null : await makeInvite(id);
  return json(200, { ok: true, inviteUrl, child: sent.child_name });
});
