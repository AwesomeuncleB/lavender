// Fixed-window rate limits per IP. Uses Upstash Redis when it is configured,
// so limits hold across all Vercel instances. Falls back to memory otherwise.
import { env } from './env.js';
import { HttpError } from './http.js';
import { logError } from './log.js';

const memory = new Map();

export function resetMemoryLimits() {
  memory.clear();
}

function memoryHit(key, windowSec, now) {
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowSec * 1000 };
    memory.set(key, fresh);
    if (memory.size > 5000) {
      for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    }
    return fresh;
  }
  entry.count += 1;
  return entry;
}

async function upstashHit(key, windowSec) {
  const url = env('UPSTASH_REDIS_REST_URL').replace(/\/+$/, '');
  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('UPSTASH_REDIS_REST_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['INCR', key], ['EXPIRE', key, String(windowSec), 'NX'], ['PTTL', key]]),
  });
  if (!res.ok) throw new Error(`Upstash status ${res.status}`);
  const out = await res.json();
  const count = Number(out[0] && out[0].result);
  const ttl = Number(out[2] && out[2].result);
  return { count, resetAt: Date.now() + (ttl > 0 ? ttl : windowSec * 1000) };
}

export async function rateLimit(bucket, ip, limit, windowSec) {
  const key = `rl:${bucket}:${ip}`;
  const now = Date.now();
  let hit;
  if (env('UPSTASH_REDIS_REST_URL') && env('UPSTASH_REDIS_REST_TOKEN')) {
    try {
      hit = await upstashHit(key, windowSec);
    } catch (err) {
      logError('upstash', err);
      hit = memoryHit(key, windowSec, now);
    }
  } else {
    hit = memoryHit(key, windowSec, now);
  }
  if (hit.count > limit) {
    const retry = Math.max(1, Math.ceil((hit.resetAt - now) / 1000));
    throw new HttpError(429, 'Too many tries. Please wait a little and try again.', { 'Retry-After': String(retry) });
  }
}
