import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys, name, email, password, oneOf, ROLES, ValidationError } from '../../lib/validate.js';
import { checkFormToken, checkHoneypot, checkTurnstile } from '../../lib/secrets.js';
import { getAuth } from '../../lib/auth.js';
import { siteUrl } from '../../lib/env.js';

const DONE = 'Almost there! If this email is new to us, we have sent you a link. Please open it to confirm your account.';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  const ip = clientIp(request);
  await rateLimit('signup', ip, 5, 3600);
  onlyKeys(body, ['role', 'fullName', 'email', 'password', 'guardian', 'website', 'formToken', 'turnstileToken']);
  checkHoneypot(body.website);
  const role = oneOf(body.role, ROLES, 'role', 'Please choose parent or tutor.');
  const fullName = name(body.fullName, 'fullName', 'your full name');
  const mail = email(body.email);
  const pw = password(body.password);
  if (role === 'parent' && body.guardian !== true) {
    throw new ValidationError('guardian', 'Please confirm that you are the parent or guardian.');
  }
  checkFormToken(body.formToken);
  await checkTurnstile(body.turnstileToken, ip);

  try {
    await getAuth().signUp({
      email: mail, password: pw, metadata: { role, full_name: fullName }, redirectTo: `${siteUrl()}/login?confirmed=1`,
    });
  } catch (err) {
    if (err.code === 'weak_password') throw new ValidationError('password', 'That password is too easy to guess. Please choose a stronger one.');
    if (err.code === 'over_email_send_rate_limit' || err.status === 429) {
      throw new HttpError(429, 'We are sending a lot of emails right now. Please try again in a few minutes.');
    }
    // "Already registered" gets the same answer as success, so nobody can
    // use this form to find out who has an account.
    if (err.code !== 'user_already_exists') {
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, 'We could not create your account just now. Please try again in a minute.');
    }
  }
  return json(200, { message: DONE });
});
