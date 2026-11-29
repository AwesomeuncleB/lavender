// Creates a booking: checks, then a Google Calendar event.
import { handler, json, readPost, clientIp } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { validateBooking } from '../lib/validate.js';
import { checkFormToken, checkHoneypot, checkTurnstile } from '../lib/secrets.js';
import { createBooking } from '../lib/booking.js';
import { getSession } from '../lib/auth.js';

export const POST = handler(async (request) => {
  const body = await readPost(request);
  const ip = clientIp(request);
  await rateLimit('book', ip, 5, 600);
  checkHoneypot(body.website);
  const input = validateBooking(body);
  checkFormToken(body.formToken);
  await checkTurnstile(body.turnstileToken, ip);

  // If a parent is logged in, link the lesson to their account so it shows
  // on their dashboard. Booking also works without an account.
  let parentId = '';
  let setCookies = [];
  if ((request.headers.get('cookie') || '').includes('lv_in=1')) {
    const s = await getSession(request).catch(() => null);
    if (s?.user && s.profile?.role === 'parent') parentId = s.user.id;
    if (s?.setCookies) setCookies = s.setCookies;
  }

  const result = await createBooking(input, { parentId });
  return json(200, result, setCookies.length ? { 'Set-Cookie': setCookies } : {});
});
