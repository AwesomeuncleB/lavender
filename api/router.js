// The one serverless function. Vercel's Hobby plan allows 12 functions per
// deployment, so every /api/... address is sent here (see "rewrites" in
// vercel.json) and handed to the matching file in /routes.
// Only addresses in this fixed list can be reached.
import { json } from '../lib/http.js';

import * as config from '../routes/config.js';
import * as slots from '../routes/slots.js';
import * as formToken from '../routes/form-token.js';
import * as book from '../routes/book.js';
import * as me from '../routes/me.js';
import * as children from '../routes/children.js';
import * as lessons from '../routes/lessons.js';
import * as profile from '../routes/profile.js';
import * as keepalive from '../routes/keepalive.js';
import * as signup from '../routes/auth/signup.js';
import * as login from '../routes/auth/login.js';
import * as logout from '../routes/auth/logout.js';
import * as forgot from '../routes/auth/forgot.js';
import * as reset from '../routes/auth/reset.js';
import * as classJoin from '../routes/class/join.js';
import * as reportLesson from '../routes/reports/lesson.js';
import * as reportDraft from '../routes/reports/draft.js';
import * as reportSend from '../routes/reports/send.js';
import * as reportInvite from '../routes/reports/invite.js';
import * as reportClaim from '../routes/reports/claim.js';
import * as reportList from '../routes/reports/list.js';
import * as reportView from '../routes/reports/view.js';

export const ROUTES = {
  config, slots, 'form-token': formToken, book, me, children, lessons, profile, keepalive,
  'auth/signup': signup, 'auth/login': login, 'auth/logout': logout, 'auth/forgot': forgot, 'auth/reset': reset,
  'class/join': classJoin,
  'reports/lesson': reportLesson, 'reports/draft': reportDraft, 'reports/send': reportSend,
  'reports/invite': reportInvite, 'reports/claim': reportClaim, 'reports/list': reportList, 'reports/view': reportView,
};

// Works out which route was asked for. Locally the address is used as it is;
// on Vercel the rewrite passes it in the "__route" query value.
export function routeName(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/') && url.pathname !== '/api/router') {
    return url.pathname.slice(5).replace(/\/+$/, '');
  }
  return (url.searchParams.get('__route') || '').replace(/^\/+|\/+$/g, '');
}

async function dispatch(request) {
  const name = routeName(request);
  const mod = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
  if (!mod) return json(404, { error: 'Not found.' });
  const fn = mod[request.method];
  if (typeof fn !== 'function') return json(405, { error: 'Method not allowed.' }, { Allow: ['GET', 'POST', 'DELETE'].filter((m) => mod[m]).join(', ') });
  return fn(request);
}

export const GET = dispatch;
export const POST = dispatch;
export const DELETE = dispatch;
