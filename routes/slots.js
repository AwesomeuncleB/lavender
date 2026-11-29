// Free 30-minute times, read live from the tutor's calendar.
import { handler, json, clientIp } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { getFreeSlots } from '../lib/booking.js';
import { issueFormToken } from '../lib/secrets.js';
import { SLOT_MINUTES, TUTOR_TIME_ZONE } from '../config/hours.js';

export const GET = handler(async (request) => {
  await rateLimit('slots', clientIp(request), 60, 60);
  const slots = await getFreeSlots();
  return json(200, {
    tutorTimeZone: TUTOR_TIME_ZONE,
    slotMinutes: SLOT_MINUTES,
    slots: slots.map((s) => s.start.toISOString()),
    formToken: issueFormToken(),
  });
});
