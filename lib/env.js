// Reads settings from environment variables only. Nothing secret lives in files.

export function env(name) {
  const v = process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

// Local test mode: fake Google, fake Supabase and no Daily. Turned on by
// "npm run dev:fake". Refused on a Vercel production deploy as a safety net.
export function isFakeMode() {
  if (env('FAKE_SERVICES') !== '1') return false;
  if (env('VERCEL_ENV') === 'production') return false;
  return true;
}

export function siteUrl() {
  const fromEnv = env('SITE_URL').replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  return env('DEV_ORIGIN') || 'http://localhost:3000';
}

export function whatsappNumber() {
  return (env('WHATSAPP_NUMBER') || '2348175666957').replace(/\D/g, '');
}

export function dailyEnabled() {
  return !isFakeMode() && env('DAILY_API_KEY') !== '';
}
