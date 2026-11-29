// Tutor: make a fresh invite link (the old one stops working).
import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys } from '../../lib/validate.js';
import { requireTutor, reportId, makeInvite } from '../../lib/reports.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('report-invite', clientIp(request), 20, 3600);
  await requireTutor(request);
  onlyKeys(body, ['id']);
  const url = await makeInvite(reportId(body.id));
  if (!url) throw new HttpError(409, 'This report is already in the parent\'s account.');
  return json(200, { inviteUrl: url });
});
