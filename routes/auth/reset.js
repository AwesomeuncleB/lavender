// Sets a new password, using the one-time token from the reset email link.
import { handler, json, readPost, clientIp, HttpError } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';
import { onlyKeys, password, shortToken, ValidationError } from '../../lib/validate.js';
import { getAuth, clearCookies } from '../../lib/auth.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  await rateLimit('reset', clientIp(request), 10, 3600);
  onlyKeys(body, ['accessToken', 'password']);
  const token = shortToken(body.accessToken, 'accessToken');
  if (!token) throw new HttpError(400, 'This reset link is not complete. Please ask for a new one.');
  const pw = password(body.password);
  try {
    await getAuth().updatePassword(token, pw);
  } catch (err) {
    if (err.code === 'weak_password') throw new ValidationError('password', 'That password is too easy to guess. Please choose a stronger one.');
    if (err.code === 'same_password') throw new ValidationError('password', 'Please choose a password you have not used before.');
    if (err.status === 401 || err.status === 403 || err.code === 'bad_jwt') {
      throw new HttpError(400, 'This reset link has expired. Please ask for a new one.');
    }
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'We could not change your password just now. Please try again in a minute.');
  }
  // Ask for a fresh log in with the new password.
  return json(200, { message: 'Your password has been changed. You can now log in.' }, { 'Set-Cookie': clearCookies() });
});
