// Accounts through Supabase Auth's REST API (no SDK). The browser never sees
// a token: the server keeps the session in HttpOnly cookies.
// In local test mode an in-memory stand-in is used instead.
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { env, isFakeMode } from './env.js';
import { HttpError } from './http.js';
import { logError } from './log.js';

export class AuthServiceError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code || '';
    this.status = status || 0;
  }
}

/* ---------- Supabase (real) ---------- */

function sbUrl(path) {
  return env('SUPABASE_URL').replace(/\/+$/, '') + path;
}

function adminHeaders(extra = {}) {
  const key = env('SUPABASE_SECRET_KEY');
  const h = { apikey: key, 'Content-Type': 'application/json', ...extra };
  // Older "service_role" keys are JWTs and also go in Authorization.
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}

async function sb(method, path, { body, token, admin = false, headers = {} } = {}) {
  const h = admin
    ? adminHeaders(headers)
    : { apikey: env('SUPABASE_PUBLISHABLE_KEY'), 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(sbUrl(path), { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  } catch (err) {
    logError(`supabase ${method} ${path.split('?')[0]}`, err);
    throw new AuthServiceError('network', 'network');
  }
  const out = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = out.error_code || out.code || out.error || '';
    // Log the detail on the server, keep it away from visitors.
    if (res.status >= 500 || !['invalid_credentials', 'email_not_confirmed', 'weak_password', 'user_already_exists',
      'over_email_send_rate_limit', 'over_request_rate_limit', 'bad_jwt', 'session_not_found', 'refresh_token_not_found',
      'same_password', '23505'].includes(code)) {
      logError(`supabase ${method} ${path.split('?')[0]}`, new Error(`status ${res.status}`), out);
    }
    throw new AuthServiceError('supabase', code, res.status);
  }
  return out;
}

const supabaseBackend = {
  async signUp({ email, password, metadata, redirectTo }) {
    await sb('POST', `/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, { body: { email, password, data: metadata } });
  },
  async signIn(email, password) {
    return sb('POST', '/auth/v1/token?grant_type=password', { body: { email, password } });
  },
  async refresh(refreshToken) {
    return sb('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: refreshToken } });
  },
  async getUser(accessToken) {
    return sb('GET', '/auth/v1/user', { token: accessToken });
  },
  async recover(email, redirectTo) {
    await sb('POST', `/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`, { body: { email } });
  },
  async updatePassword(accessToken, password) {
    await sb('PUT', '/auth/v1/user', { token: accessToken, body: { password } });
  },
  async signOut(accessToken) {
    await sb('POST', '/auth/v1/logout', { token: accessToken }).catch(() => {});
  },
  // Database (server only, with the secret key; row level security blocks everyone else).
  async getProfile(id) {
    const rows = await sb('GET', `/rest/v1/profiles?id=eq.${id}&select=id,role,full_name,tutor_status,whatsapp,time_zone,subjects,grades,bio`, { admin: true });
    return rows[0] || null;
  },
  // A tiny read so Supabase sees activity (used by the daily keep-alive job).
  async ping() {
    await sb('GET', '/rest/v1/profiles?select=id&limit=1', { admin: true });
  },
  async updateProfile(id, fields) {
    const rows = await sb('PATCH', `/rest/v1/profiles?id=eq.${id}`, { admin: true, body: fields, headers: { Prefer: 'return=representation' } });
    return rows[0] || null;
  },
  async createProfile(row) {
    try {
      const rows = await sb('POST', '/rest/v1/profiles', { admin: true, body: row, headers: { Prefer: 'return=representation' } });
      return rows[0];
    } catch (err) {
      if (err.code === '23505') return this.getProfile(row.id);
      throw err;
    }
  },
  async listChildren(parentId) {
    return sb('GET', `/rest/v1/children?parent_id=eq.${parentId}&select=id,first_name,grade&order=created_at.asc`, { admin: true });
  },
  async addChild(parentId, firstName, grade) {
    const rows = await sb('POST', '/rest/v1/children', {
      admin: true, body: { parent_id: parentId, first_name: firstName, grade }, headers: { Prefer: 'return=representation' },
    });
    return rows[0];
  },
  async deleteChild(parentId, id) {
    await sb('DELETE', `/rest/v1/children?id=eq.${id}&parent_id=eq.${parentId}`, { admin: true });
  },
  // Lesson reports. Every id put in a query here was checked by lib/validate.js first.
  async getReportByEvent(eventId) {
    return (await sb('GET', `/rest/v1/reports?event_id=eq.${eventId}&select=*`, { admin: true }))[0] || null;
  },
  async getReport(id) {
    return (await sb('GET', `/rest/v1/reports?id=eq.${id}&select=*`, { admin: true }))[0] || null;
  },
  async saveDraft(row) {
    const existing = await this.getReportByEvent(row.event_id);
    if (existing) {
      const rows = await sb('PATCH', `/rest/v1/reports?id=eq.${existing.id}&status=eq.draft`, {
        admin: true, body: { notes: row.notes, content: row.content, tutor_id: row.tutor_id }, headers: { Prefer: 'return=representation' },
      });
      return rows[0] || null;
    }
    const rows = await sb('POST', '/rest/v1/reports', { admin: true, body: row, headers: { Prefer: 'return=representation' } });
    return rows[0];
  },
  async markSent(id, fields) {
    const rows = await sb('PATCH', `/rest/v1/reports?id=eq.${id}&status=eq.draft`, {
      admin: true, body: { ...fields, status: 'sent' }, headers: { Prefer: 'return=representation' },
    });
    return rows[0] || null;
  },
  async setClaim(id, claimHash, claimExpires) {
    const rows = await sb('PATCH', `/rest/v1/reports?id=eq.${id}&status=eq.sent&parent_id=is.null`, {
      admin: true, body: { claim_hash: claimHash, claim_expires: claimExpires }, headers: { Prefer: 'return=representation' },
    });
    return rows[0] || null;
  },
  async claimReport(claimHash, parentId, now) {
    const r = (await sb('GET', `/rest/v1/reports?claim_hash=eq.${claimHash}&status=eq.sent&select=id,parent_id,claim_expires`, { admin: true }))[0];
    if (!r || r.parent_id || Date.parse(r.claim_expires) < now) return null;
    const rows = await sb('PATCH', `/rest/v1/reports?id=eq.${r.id}&parent_id=is.null`, {
      admin: true, body: { parent_id: parentId, claim_hash: null, claim_expires: null }, headers: { Prefer: 'return=representation' },
    });
    return rows[0] || null;
  },
  async listParentReports(parentId) {
    return sb('GET', `/rest/v1/reports?parent_id=eq.${parentId}&status=eq.sent&select=id,child_name,grade,subject,lesson_start,sent_at&order=lesson_start.desc`, { admin: true });
  },
  async reportStatusByEvents(eventIds) {
    if (!eventIds.length) return [];
    return sb('GET', `/rest/v1/reports?event_id=in.(${eventIds.join(',')})&select=id,event_id,status`, { admin: true });
  },
};

/* ---------- In-memory stand-in for local testing ---------- */

function hashPassword(pw, salt = randomBytes(16)) {
  return { salt, hash: scryptSync(pw, salt, 32) };
}

export function createFakeAuth() {
  const users = new Map(); // email -> user
  const access = new Map(); // token -> { userId, exp }
  const refresh = new Map(); // token -> userId
  const profiles = new Map();
  const children = [];
  const reports = [];
  const clone = (x) => (x ? structuredClone(x) : null);
  const issue = (u) => {
    const at = randomBytes(24).toString('hex');
    const rt = randomBytes(24).toString('hex');
    access.set(at, { userId: u.id, exp: Date.now() + 3600000 });
    refresh.set(rt, u.id);
    return { access_token: at, refresh_token: rt, expires_in: 3600, user: publicUser(u) };
  };
  const byId = (id) => [...users.values()].find((u) => u.id === id);
  const publicUser = (u) => ({ id: u.id, email: u.email, user_metadata: u.metadata });
  const fake = {
    lastResetLink: '',
    users, profiles, children,
    async signUp({ email, password, metadata }) {
      if (users.has(email)) return; // same quiet answer as Supabase
      users.set(email, { id: randomUUID(), email, metadata, ...hashPassword(password) });
    },
    async signIn(email, password) {
      const u = users.get(email);
      if (!u || !timingSafeEqual(hashPassword(password, u.salt).hash, u.hash)) {
        throw new AuthServiceError('supabase', 'invalid_credentials', 400);
      }
      return issue(u);
    },
    async refresh(rt) {
      const id = refresh.get(rt);
      if (!id) throw new AuthServiceError('supabase', 'refresh_token_not_found', 400);
      refresh.delete(rt);
      return issue(byId(id));
    },
    async getUser(at) {
      const s = access.get(at);
      if (!s || s.exp < Date.now()) throw new AuthServiceError('supabase', 'bad_jwt', 401);
      return publicUser(byId(s.userId));
    },
    async recover(email, redirectTo) {
      const u = users.get(email);
      if (!u) return;
      const t = issue(u);
      fake.lastResetLink = `${redirectTo}#access_token=${t.access_token}&refresh_token=${t.refresh_token}&type=recovery`;
      console.log(`[local mode] Password reset link for ${email}: ${fake.lastResetLink}`);
    },
    async updatePassword(at, password) {
      const u = byId((await fake.getUser(at)).id);
      Object.assign(u, hashPassword(password));
    },
    async signOut(at) {
      access.delete(at);
    },
    async getProfile(id) {
      return profiles.get(id) || null;
    },
    async createProfile(row) {
      if (!profiles.has(row.id)) profiles.set(row.id, { whatsapp: null, time_zone: null, subjects: [], grades: [], bio: null, ...row });
      return profiles.get(row.id);
    },
    pings: 0,
    async ping() {
      fake.pings += 1;
    },
    async updateProfile(id, fields) {
      const p = profiles.get(id);
      if (!p) return null;
      Object.assign(p, fields);
      return { ...p };
    },
    async listChildren(parentId) {
      return children.filter((c) => c.parent_id === parentId).map(({ id, first_name, grade }) => ({ id, first_name, grade }));
    },
    async addChild(parentId, firstName, grade) {
      const row = { id: randomUUID(), parent_id: parentId, first_name: firstName, grade };
      children.push(row);
      return row;
    },
    async deleteChild(parentId, id) {
      const i = children.findIndex((c) => c.id === id && c.parent_id === parentId);
      if (i >= 0) children.splice(i, 1);
    },
    reports,
    async getReportByEvent(eventId) {
      return clone(reports.find((r) => r.event_id === eventId));
    },
    async getReport(id) {
      return clone(reports.find((r) => r.id === id));
    },
    async saveDraft(row) {
      const existing = reports.find((r) => r.event_id === row.event_id);
      if (existing) {
        if (existing.status !== 'draft') return null;
        Object.assign(existing, { notes: row.notes, content: row.content, tutor_id: row.tutor_id });
        return clone(existing);
      }
      const r = { id: randomUUID(), status: 'draft', parent_id: null, claim_hash: null, claim_expires: null, created_at: new Date().toISOString(), sent_at: null, ...row };
      reports.push(r);
      return clone(r);
    },
    async markSent(id, fields) {
      const r = reports.find((x) => x.id === id && x.status === 'draft');
      if (!r) return null;
      Object.assign(r, fields, { status: 'sent' });
      return clone(r);
    },
    async setClaim(id, claimHash, claimExpires) {
      const r = reports.find((x) => x.id === id && x.status === 'sent' && !x.parent_id);
      if (!r) return null;
      Object.assign(r, { claim_hash: claimHash, claim_expires: claimExpires });
      return clone(r);
    },
    async claimReport(claimHash, parentId, now) {
      const r = reports.find((x) => x.claim_hash === claimHash && x.status === 'sent');
      if (!r || r.parent_id || Date.parse(r.claim_expires) < now) return null;
      Object.assign(r, { parent_id: parentId, claim_hash: null, claim_expires: null });
      return clone(r);
    },
    async listParentReports(parentId) {
      return reports.filter((r) => r.parent_id === parentId && r.status === 'sent')
        .sort((a, b) => Date.parse(b.lesson_start) - Date.parse(a.lesson_start))
        .map(({ id, child_name, grade, subject, lesson_start, sent_at }) => ({ id, child_name, grade, subject, lesson_start, sent_at }));
    },
    async reportStatusByEvents(ids) {
      return reports.filter((r) => ids.includes(r.event_id)).map(({ id, event_id, status }) => ({ id, event_id, status }));
    },
  };
  return fake;
}

let fakeSingleton = null;
let override = null;
export function setAuthForTests(a) {
  override = a;
}

export function getAuth() {
  if (override) return override;
  if (isFakeMode()) return (fakeSingleton ||= createFakeAuth());
  if (!env('SUPABASE_URL') || !env('SUPABASE_PUBLISHABLE_KEY') || !env('SUPABASE_SECRET_KEY')) {
    logError('auth', new Error('Supabase environment variables are missing'));
    throw new HttpError(503, 'Accounts are not switched on yet. Please message us on WhatsApp.');
  }
  return supabaseBackend;
}

/* ---------- Session cookies ---------- */

const AT = '__Host-lv_at';
const RT = '__Host-lv_rt';

export function parseCookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, maxAge, httpOnly = true) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax${httpOnly ? '; HttpOnly' : ''}`;
}

export function sessionCookies(session) {
  return [
    cookie(AT, session.access_token, Math.min(Number(session.expires_in) || 3600, 3600)),
    cookie(RT, session.refresh_token, 30 * 86400),
    // Not secret: only tells our pages to show "My account" instead of "Log in".
    cookie('lv_in', '1', 30 * 86400, false),
  ];
}

export function clearCookies() {
  return [cookie(AT, '', 0), cookie(RT, '', 0), cookie('lv_in', '', 0, false)];
}

// Returns { user, profile, accessToken, setCookies } or null.
export async function getSession(request) {
  const c = parseCookies(request);
  const auth = getAuth();
  let setCookies = [];
  let accessToken = c[AT];
  let user = null;
  if (accessToken) {
    user = await auth.getUser(accessToken).catch(() => null);
  }
  if (!user && c[RT]) {
    try {
      const s = await auth.refresh(c[RT]);
      accessToken = s.access_token;
      user = s.user || (await auth.getUser(accessToken));
      setCookies = sessionCookies(s);
    } catch {
      return { user: null, setCookies: clearCookies() };
    }
  }
  if (!user) return null;

  let profile = await auth.getProfile(user.id);
  if (!profile) {
    // First login: create the profile. Tutors always start as "pending"
    // until the owner approves them in Supabase.
    const meta = user.user_metadata || {};
    const role = meta.role === 'tutor' ? 'tutor' : 'parent';
    profile = await auth.createProfile({
      id: user.id,
      role,
      full_name: typeof meta.full_name === 'string' ? meta.full_name.slice(0, 80) : '',
      // LOCAL_AUTO_APPROVE is only set by "npm run dev:fake" for local testing.
      tutor_status: role === 'tutor' ? (isFakeMode() && env('LOCAL_AUTO_APPROVE') === '1' ? 'approved' : 'pending') : null,
    });
  }
  return { user, profile, accessToken, setCookies };
}

export async function requireSession(request) {
  const s = await getSession(request);
  if (!s || !s.user) throw new HttpError(401, 'Please log in.', s ? { 'Set-Cookie': s.setCookies } : {});
  return s;
}
