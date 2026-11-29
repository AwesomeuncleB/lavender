// A parent's child profiles. Children never get their own logins.
import { handler, json, readPost, clientIp, HttpError } from '../lib/http.js';
import { rateLimit } from '../lib/ratelimit.js';
import { onlyKeys, name, oneOf, uuid, GRADES } from '../lib/validate.js';
import { requireSession, getAuth } from '../lib/auth.js';

const MAX_CHILDREN = 10;

async function parentSession(request) {
  await rateLimit('children', clientIp(request), 60, 60);
  const s = await requireSession(request);
  if (s.profile.role !== 'parent') throw new HttpError(403, 'Only parent accounts can add children.');
  return s;
}

const withCookies = (s) => (s.setCookies.length ? { 'Set-Cookie': s.setCookies } : {});
const shape = (c) => ({ id: c.id, firstName: c.first_name, grade: c.grade });

export const GET = handler(async (request) => {
  const s = await parentSession(request);
  const rows = await getAuth().listChildren(s.user.id);
  return json(200, { children: rows.map(shape) }, withCookies(s));
});

export const POST = handler(async (request) => {
  const body = await readPost(request);
  const s = await parentSession(request);
  onlyKeys(body, ['firstName', 'grade']);
  const firstName = name(body.firstName, 'firstName', "your child's first name", 40);
  const grade = oneOf(body.grade, GRADES, 'grade', "Please choose your child's grade.");
  const auth = getAuth();
  if ((await auth.listChildren(s.user.id)).length >= MAX_CHILDREN) {
    throw new HttpError(400, `You can add up to ${MAX_CHILDREN} children.`);
  }
  const row = await auth.addChild(s.user.id, firstName, grade);
  return json(200, { child: shape(row) }, withCookies(s));
});

export const DELETE = handler(async (request) => {
  const body = await readPost(request);
  const s = await parentSession(request);
  onlyKeys(body, ['id']);
  await getAuth().deleteChild(s.user.id, uuid(body.id));
  return json(200, { ok: true }, withCookies(s));
});
