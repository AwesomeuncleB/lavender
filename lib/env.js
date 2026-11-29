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

// The site's own address, always as "https://host" (no slash, no path).
// Forgiving on purpose: "lavender.vercel.app" or a trailing slash still work.
export function siteUrl() {
  let raw = env('SITE_URL').replace(/^["']|["']$/g, '').trim();
  if (!raw) return env('DEV_ORIGIN') || 'http://localhost:3000';
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    return new URL(raw).origin;
  } catch {
    throw new Error(`SITE_URL is not a valid web address. Set it like https://your-site.vercel.app (it is now "${raw.slice(0, 80)}")`);
  }
}

export function whatsappNumber() {
  return (env('WHATSAPP_NUMBER') || '2348175666957').replace(/\D/g, '');
}

export function dailyEnabled() {
  return !isFakeMode() && env('DAILY_API_KEY') !== '';
}
