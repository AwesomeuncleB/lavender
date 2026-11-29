import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys, email, ValidationError } from '../../lib/validate.js';
import { getAuth, sessionCookies } from '../../lib/auth.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('login', clientIp(request), 10, 600);
  onlyKeys(body, ['email', 'password']);
  const mail = email(body.email);
  if (typeof body.password !== 'string' || !body.password || body.password.length > 128) {
    throw new ValidationError('password', 'Please enter your password.');
  }
  let session;
  try {
    session = await getAuth().signIn(mail, body.password);
  } catch (err) {
    if (err.code === 'email_not_confirmed') {
      throw new HttpError(400, 'Please confirm your email first. Look for our email in your inbox (or spam folder).');
    }
    if (err.code === 'invalid_credentials' || err.status === 400) {
      throw new HttpError(400, 'That email and password do not match. Please try again.');
    }
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'We could not log you in just now. Please try again in a minute.');
  }
  return json(200, { ok: true }, { 'Set-Cookie': sessionCookies(session) });
});
