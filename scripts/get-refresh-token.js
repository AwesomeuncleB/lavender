// Gets a GOOGLE_REFRESH_TOKEN for the booking calendar.
// Run it on your own computer:  npm run get-token
// It uses PKCE and a random "state" value, asks only for the
// calendar.events permission, and never sends anything anywhere except Google.
import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer;
}

const clientId = process.env.GOOGLE_CLIENT_ID || (await ask('Paste your GOOGLE_CLIENT_ID: '));
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || (await ask('Paste your GOOGLE_CLIENT_SECRET: '));
if (!clientId || !clientSecret) {
  console.error('Both values are needed. See the README, step "Google Calendar".');
  process.exit(1);
}

const verifier = randomBytes(48).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(24).toString('base64url');

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;

const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.search = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: 'code',
  scope: SCOPE,
  access_type: 'offline',
  prompt: 'consent',
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state,
}).toString();

console.log('\n1. Open this address in your web browser:\n');
console.log(authUrl.toString());
console.log('\n2. Sign in with the Google account that owns the tutor calendar, and allow access.');
console.log('   (If Google says the app is not verified, click "Advanced", then "Go to ... (unsafe)". It is your own app.)\n');
console.log('Waiting for Google… (this window stops waiting after 10 minutes)');

const timer = setTimeout(() => {
  console.error('\nTimed out. Please run the script again.');
  process.exit(1);
}, 10 * 60 * 1000);

server.on('request', async (req, res) => {
  const url = new URL(req.url, redirectUri);
  if (url.pathname !== '/callback') {
    res.writeHead(404).end();
    return;
  }
  const page = (msg) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(msg);
  };
  if (url.searchParams.get('state') !== state) {
    page('This sign-in did not match. Please run the script again.');
    console.error('State did not match. Stopping for safety.');
    process.exit(1);
  }
  const code = url.searchParams.get('code');
  if (!code) {
    page('Google did not give permission. You can close this tab.');
    console.error(`Google said: ${url.searchParams.get('error') || 'no code'}`);
    process.exit(1);
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
      grant_type: 'authorization_code', code_verifier: verifier,
    }),
  });
  const out = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !out.refresh_token) {
    page('Something went wrong. Please look at the terminal window.');
    console.error('Google did not return a refresh token:', out.error || tokenRes.status, out.error_description || '');
    process.exit(1);
  }
  page('All done! You can close this tab and go back to the terminal.');
  clearTimeout(timer);
  console.log('\nSuccess! Copy this value into GOOGLE_REFRESH_TOKEN (keep it secret):\n');
  console.log(out.refresh_token);
  console.log('');
  server.close();
  process.exit(0);
});
