import { handler, json, readPost, clientIp } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys, email } from '../../lib/validate.js';
import { checkFormToken, checkHoneypot, checkTurnstile } from '../../lib/secrets.js';
import { getAuth } from '../../lib/auth.js';
import { siteUrl } from '../../lib/env.js';
import { logError } from '../../lib/log.js';

const DONE = 'If there is an account with that email, we have sent a link to reset the password. Please check your inbox (and spam folder).';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  const ip = clientIp(request);
  await rateLimit('forgot', ip, 5, 3600);
  onlyKeys(body, ['email', 'website', 'formToken', 'turnstileToken']);
  checkHoneypot(body.website);
  const mail = email(body.email);
  checkFormToken(body.formToken);
  await checkTurnstile(body.turnstileToken, ip);
  const auth = getAuth();
  try {
    await auth.recover(mail, `${siteUrl()}/reset-password`);
  } catch (err) {
    // Same answer either way, so the form cannot reveal who has an account.
    logError('forgot', err);
  }
  return json(200, { message: DONE });
});
