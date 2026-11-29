// A signed timestamp for the sign-up and forgot-password forms
// (used for the minimum fill time check).
import { handler, json, clientIp } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { issueFormToken } from '../lib/secrets.js';

export const GET = handler(async (request) => {
  await rateLimit('form', clientIp(request), 60, 60);
  return json(200, { formToken: issueFormToken() });
});
