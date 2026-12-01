import { ORIGIN, freshIp } from './helpers.js';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { livekitToken, livekitConfigured } from '../lib/livekit.js';
import { videoProvider, classroomPath } from '../lib/daily.js';
import { POST as join } from '../routes/class/join.js';
import { resetMemoryLimits } from '../lib/ratelimit.js';

const KEYS = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'VIDEO_PROVIDER', 'DAILY_API_KEY', 'FAKE_SERVICES'];
let saved;
beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  process.env.LIVEKIT_URL = 'wss://lavender-test.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'APIkey123';
  process.env.LIVEKIT_API_SECRET = 'a-very-long-livekit-test-secret-value';
  resetMemoryLimits();
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function decode(token) {
  const [h, p, s] = token.split('.');
  const expected = createHmac('sha256', process.env.LIVEKIT_API_SECRET).update(`${h}.${p}`).digest('base64url');
  assert.equal(s, expected, 'signature must verify with the API secret');
  return { header: JSON.parse(Buffer.from(h, 'base64url')), body: JSON.parse(Buffer.from(p, 'base64url')) };
}

test('a student join pass is signed, limited to the room, and cannot share a screen', () => {
  const now = Date.UTC(2026, 11, 1, 12);
  const roomExp = Math.floor(now / 1000) + 1800;
  const { header, body } = decode(livekitToken('lv-abc123def456', roomExp, { now }));
  assert.deepEqual(header, { alg: 'HS256', typ: 'JWT' });
  assert.equal(body.iss, 'APIkey123');
  assert.match(body.sub, /^guest-[a-f0-9]{12}$/);
  assert.equal(body.name, 'Student');
  assert.equal(body.exp, roomExp);
  assert.equal(body.video.room, 'lv-abc123def456');
  assert.equal(body.video.roomJoin, true);
  assert.deepEqual(body.video.canPublishSources, ['camera', 'microphone']);
  assert.equal(body.video.roomAdmin, undefined);
});

test('the tutor pass can share a screen and manage the room, and lasts at most 4 hours', () => {
  const now = Date.UTC(2026, 11, 1, 12);
  const { body } = decode(livekitToken('lv-abc123def456', Math.floor(now / 1000) + 24 * 3600, { isOwner: true, now }));
  assert.equal(body.name, 'Tutor');
  assert.match(body.sub, /^tutor-/);
  assert.ok(body.video.canPublishSources.includes('screen_share'));
  assert.equal(body.video.roomAdmin, true);
  assert.equal(body.exp, Math.floor(now / 1000) + 4 * 3600);
});

test('only LiveKit Cloud addresses are accepted', () => {
  assert.equal(livekitConfigured(), true);
  for (const bad of ['https://lavender-test.livekit.cloud', 'wss://evil.example', 'wss://x.livekit.cloud.evil.example', '']) {
    process.env.LIVEKIT_URL = bad;
    assert.equal(livekitConfigured(), false, bad);
  }
});

test('VIDEO_PROVIDER picks the video, and Daily can stay paused', () => {
  delete process.env.FAKE_SERVICES;
  process.env.DAILY_API_KEY = 'paused-daily-key';
  process.env.VIDEO_PROVIDER = 'livekit';
  assert.equal(videoProvider(), 'livekit');
  process.env.VIDEO_PROVIDER = 'meet';
  assert.equal(videoProvider(), 'meet');
  process.env.VIDEO_PROVIDER = '';
  assert.equal(videoProvider(), 'daily');
  delete process.env.DAILY_API_KEY;
  assert.equal(videoProvider(), 'livekit');
  process.env.VIDEO_PROVIDER = 'livekit';
  process.env.LIVEKIT_API_SECRET = '';
  assert.equal(videoProvider(), 'meet', 'falls back to Meet when LiveKit is not fully set up');
});

test('the classroom join route hands out a LiveKit pass for a valid link', async () => {
  delete process.env.FAKE_SERVICES;
  process.env.VIDEO_PROVIDER = 'livekit';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const q = new URLSearchParams(classroomPath('lv-0123456789abcdef', exp).split('?')[1]);
  const res = await join(new Request(`${ORIGIN}/api/class/join`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-real-ip': freshIp() },
    body: JSON.stringify({ r: q.get('r'), e: q.get('e'), s: q.get('s') }),
  }));
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.provider, 'livekit');
  assert.equal(out.serverUrl, 'wss://lavender-test.livekit.cloud');
  assert.equal(decode(out.token).body.video.room, 'lv-0123456789abcdef');
  assert.ok(!JSON.stringify(out).includes(process.env.LIVEKIT_API_SECRET), 'the secret never leaves the server');
});

test('the security policy allows LiveKit Cloud and the camera on our own pages only as needed', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const h = Object.fromEntries(v.headers[0].headers.map((x) => [x.key, x.value]));
  assert.match(h['Content-Security-Policy'], /connect-src 'self' https:\/\/\*\.livekit\.cloud wss:\/\/\*\.livekit\.cloud;/);
  assert.match(h['Permissions-Policy'], /camera=\(self /);
  assert.match(h['Permissions-Policy'], /geolocation=\(\)/);
});
