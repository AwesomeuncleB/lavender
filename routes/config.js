// Public, non-secret settings the pages need.
import { handler, json } from '../lib/http.js';
import { env, isFakeMode, whatsappNumber } from '../lib/env.js';
import { videoProvider } from '../lib/daily.js';

export const GET = handler(async () => json(200, {
  whatsappNumber: whatsappNumber(),
  turnstileSiteKey: env('TURNSTILE_SECRET') ? env('TURNSTILE_SITE_KEY') : '',
  video: videoProvider(),
  localMode: isFakeMode(),
}));
