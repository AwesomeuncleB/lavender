// Server-only logging. Details from Google, Supabase or Daily go here and are
// never sent to the visitor.
export function logError(where, err, extra) {
  const msg = err && err.message ? err.message : String(err);
  const detail = extra ? JSON.stringify(extra).slice(0, 2000) : '';
  console.error(`[lavender] ${where}: ${msg}`, detail);
}
