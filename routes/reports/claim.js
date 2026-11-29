// Parent: add a report to their account with the code from the invite link.
import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys } from '../../lib/validate.js';
import { requireSession, getAuth } from '../../lib/auth.js';
import { hashCode } from '../../lib/reports.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('report-claim', clientIp(request), 10, 600);
  onlyKeys(body, ['code']);
  if (typeof body.code !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(body.code)) {
    throw new HttpError(400, 'This report link is not complete. Please ask your tutor for a new one.');
  }
  const s = await requireSession(request);
  if (s.profile.role !== 'parent') throw new HttpError(403, 'Please log in with a parent account to see this report.');
  const row = await getAuth().claimReport(hashCode(body.code), s.user.id, Date.now());
  if (!row) throw new HttpError(410, 'This report link has already been used or has expired. Please ask your tutor for a new one.');
  return json(200, { id: row.id }, s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
});
