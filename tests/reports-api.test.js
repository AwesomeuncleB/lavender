import { request, freshIp, cookiesFrom, cookieHeader } from './helpers.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST as signup } from '../routes/auth/signup.js';
import { POST as login } from '../routes/auth/login.js';
import { GET as lessonRoute } from '../routes/reports/lesson.js';
import { POST as draft } from '../routes/reports/draft.js';
import { POST as send } from '../routes/reports/send.js';
import { POST as invite } from '../routes/reports/invite.js';
import { POST as claim } from '../routes/reports/claim.js';
import { GET as list } from '../routes/reports/list.js';
import { GET as view } from '../routes/reports/view.js';
import { GET as lessons } from '../routes/lessons.js';
import { createFakeAuth, setAuthForTests } from '../lib/auth.js';
import { createFakeCalendar, setCalendarForTests } from '../lib/google.js';
import { setAiForTests, AI_FAIL_MESSAGE, shapeReport, groqRequestBody } from '../lib/ai.js';
import { resetMemoryLimits } from '../lib/ratelimit.js';
import { issueFormToken } from '../lib/secrets.js';

let auth;
let cal;
let aiCalls;
beforeEach(() => {
  auth = createFakeAuth();
  cal = createFakeCalendar();
  setAuthForTests(auth);
  setCalendarForTests(cal);
  resetMemoryLimits();
  aiCalls = [];
  setAiForTests(async (notes) => {
    aiCalls.push(JSON.stringify(notes));
    return {
      summary: '{{child}} worked hard on fractions today — and asked great questions.',
      strengths: ['{{child}} explained their thinking clearly.'],
      areas_to_improve: ['Adding fractions with different denominators.'],
      next_steps: ['Practise with pizza fractions at home.'],
    };
  });
});

const post = (fn, path, body, jar) => fn(request('POST', path, body, { ip: freshIp(), cookie: jar ? cookieHeader(jar) : '' }));
const get = (fn, path, jar) => fn(request('GET', path, null, { ip: freshIp(), cookie: jar ? cookieHeader(jar) : '' }));

async function account(role, email, { approve = true } = {}) {
  const body = { role, fullName: role === 'tutor' ? 'Ms Tutor' : 'Pat Parent', email, password: 'a long password', website: '', formToken: issueFormToken(Date.now() - 5000) };
  if (role === 'parent') body.guardian = true;
  assert.equal((await post(signup, '/api/auth/signup', body)).status, 200);
  const jar = cookiesFrom(await post(login, '/api/auth/login', { email, password: 'a long password' }));
  await get(lessons, '/api/lessons', jar); // creates the profile on first use
  if (role === 'tutor' && approve) {
    const u = auth.users.get(email);
    auth.profiles.get(u.id).tutor_status = 'approved';
  }
  return { jar, id: auth.users.get(email).id };
}

function addLesson({ startOffsetMin = -60, parentId } = {}) {
  const start = new Date(Date.now() + startOffsetMin * 60000);
  const id = `lesson${cal.events.length + 1}abc`;
  cal.events.push({
    id, status: 'confirmed', created: new Date().toISOString(),
    start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + 30 * 60000).toISOString() },
    extendedProperties: { private: { lavender: '1', kind: 'demo', child: 'Zara', grade: '3', subject: 'Mathematics', ...(parentId ? { parentId } : {}) } },
  });
  return id;
}

const notes = (lessonId, extra = {}) => ({
  lessonId, topics: 'Adding fractions', strengths: ['Fractions', 'Asking questions'], strengthsNote: '',
  improve: ['Problem solving'], improveNote: 'Word problems', engagement: 'Very engaged', extraNote: '', ...extra,
});

test('only approved tutors can write reports', async () => {
  const lessonId = addLesson();
  const pending = await account('tutor', 'p@example.com', { approve: false });
  const parent = await account('parent', 'mum@example.com');
  assert.equal((await post(draft, '/api/reports/draft', notes(lessonId), pending.jar)).status, 403);
  assert.equal((await post(draft, '/api/reports/draft', notes(lessonId), parent.jar)).status, 403);
  assert.equal((await post(draft, '/api/reports/draft', notes(lessonId))).status, 401);
});

test('the AI draft never receives the child\'s name, and the name is filled in after', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  const r = await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar);
  assert.equal(r.status, 200);
  const { report } = await r.json();
  assert.equal(aiCalls.length, 1);
  assert.ok(!aiCalls[0].includes('Zara'), 'child name must not be sent to the AI');
  assert.match(report.content.summary, /^Zara worked hard on fractions today, and asked great questions\.$/);
  assert.ok(!/[—–]/.test(JSON.stringify(report.content)), 'no em or en dashes');
  assert.equal(report.status, 'draft');
});

test('a report cannot be written before the lesson starts', async () => {
  const lessonId = addLesson({ startOffsetMin: 120 });
  const tutor = await account('tutor', 't@example.com');
  assert.equal((await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar)).status, 400);
});

test('notes are checked against the allow-list', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  const bad = await post(draft, '/api/reports/draft', notes(lessonId, { strengths: ['<script>'] }), tutor.jar);
  assert.equal(bad.status, 400);
  const noTopics = await post(draft, '/api/reports/draft', notes(lessonId, { topics: '' }), tutor.jar);
  assert.equal((await noTopics.json()).field, 'topics');
  const extra = await post(draft, '/api/reports/draft', { ...notes(lessonId), parentId: 'x' }, tutor.jar);
  assert.equal(extra.status, 400);
  const fake = await post(draft, '/api/reports/draft', notes('not a real id!'), tutor.jar);
  assert.equal(fake.status, 404);
});

test('an AI failure shows a calm message and saves nothing', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  setAiForTests(async () => ({ summary: 'too short' }));
  const r = await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar);
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, AI_FAIL_MESSAGE);
  assert.equal(auth.reports.length, 0);
  setAiForTests(async () => { throw new Error('network down'); });
  assert.equal((await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar)).status, 500);
});

test('the tutor can write the report by hand', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  const r = await post(draft, '/api/reports/draft', notes(lessonId, { manual: true }), tutor.jar);
  assert.equal(r.status, 200);
  assert.equal(aiCalls.length, 0);
  const { report } = await r.json();
  const empty = await post(send, '/api/reports/send', { id: report.id, summary: '', strengths: [], improve: [], nextSteps: [] }, tutor.jar);
  assert.equal(empty.status, 400);
});

test('family without an account: invite link, parent signs up and claims it once', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  const { report } = await (await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar)).json();
  const content = { id: report.id, summary: 'Zara did really well with fractions today.', strengths: ['Clear thinking'], improve: ['Word problems'], nextSteps: ['Practise at home'] };
  const s = await post(send, '/api/reports/send', content, tutor.jar);
  assert.equal(s.status, 200);
  const { inviteUrl } = await s.json();
  assert.match(inviteUrl, /^https:\/\/lavender\.test\/report\?claim=[A-Za-z0-9_-]{20,}$/);
  assert.ok(!auth.reports[0].claim_hash.includes(inviteUrl.split('=')[1]), 'only a hash of the code is stored');
  assert.equal((await post(send, '/api/reports/send', content, tutor.jar)).status, 409, 'cannot send twice');

  const parent = await account('parent', 'mum@example.com');
  const code = inviteUrl.split('claim=')[1];
  const c = await post(claim, '/api/reports/claim', { code }, parent.jar);
  assert.equal(c.status, 200);
  const listed = (await (await get(list, '/api/reports/list', parent.jar)).json()).reports;
  assert.equal(listed.length, 1);
  const v = await get(view, `/api/reports/view?id=${listed[0].id}`, parent.jar);
  assert.equal((await v.json()).report.content.summary, 'Zara did really well with fractions today.');

  const other = await account('parent', 'dad@example.com');
  assert.equal((await post(claim, '/api/reports/claim', { code }, other.jar)).status, 410, 'a link works only once');
  assert.equal((await get(view, `/api/reports/view?id=${listed[0].id}`, other.jar)).status, 404, 'other parents cannot read it');
  assert.equal((await post(invite, '/api/reports/invite', { id: listed[0].id }, tutor.jar)).status, 409, 'no new link once claimed');
});

test('a new invite link replaces the old one', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  const { report } = await (await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar)).json();
  const { inviteUrl } = await (await post(send, '/api/reports/send', { id: report.id, summary: 'A lovely first lesson together today.', strengths: ['a'], improve: ['b'], nextSteps: ['c'] }, tutor.jar)).json();
  const fresh = (await (await post(invite, '/api/reports/invite', { id: report.id }, tutor.jar)).json()).inviteUrl;
  assert.notEqual(fresh, inviteUrl);
  const parent = await account('parent', 'mum@example.com');
  assert.equal((await post(claim, '/api/reports/claim', { code: inviteUrl.split('claim=')[1] }, parent.jar)).status, 410);
  assert.equal((await post(claim, '/api/reports/claim', { code: fresh.split('claim=')[1] }, parent.jar)).status, 200);
});

test('parent with an account linked to the lesson gets the report directly', async () => {
  const parent = await account('parent', 'mum@example.com');
  const lessonId = addLesson({ parentId: parent.id });
  const tutor = await account('tutor', 't@example.com');
  const { report } = await (await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar)).json();
  const s = await (await post(send, '/api/reports/send', { id: report.id, summary: 'Zara had a wonderful first lesson.', strengths: ['a'], improve: ['b'], nextSteps: ['c'] }, tutor.jar)).json();
  assert.equal(s.inviteUrl, null);
  assert.equal((await (await get(list, '/api/reports/list', parent.jar)).json()).reports.length, 1);
});

test('the tutor lesson list shows past lessons with their report status', async () => {
  const lessonId = addLesson();
  const tutor = await account('tutor', 't@example.com');
  await post(draft, '/api/reports/draft', notes(lessonId), tutor.jar);
  const out = (await (await get(lessons, '/api/lessons', tutor.jar)).json()).lessons;
  const l = out.find((x) => x.id === lessonId);
  assert.equal(l.started, true);
  assert.equal(l.reportStatus, 'draft');
  const page = await (await get(lessonRoute, `/api/reports/lesson?lessonId=${lessonId}`, tutor.jar)).json();
  assert.equal(page.lesson.child, 'Zara');
  assert.equal(page.report.status, 'draft');
});

test('the Groq request uses strict structured output on the default model', () => {
  const strict = groqRequestBody('openai/gpt-oss-120b', 'sys', 'user');
  assert.equal(strict.response_format.type, 'json_schema');
  assert.equal(strict.response_format.json_schema.strict, true);
  assert.deepEqual(strict.response_format.json_schema.schema.required, ['summary', 'strengths', 'areas_to_improve', 'next_steps']);
  assert.equal(strict.reasoning_effort, 'low');
  const other = groqRequestBody('some/other-model', 'sys', 'user');
  assert.deepEqual(other.response_format, { type: 'json_object' });
  assert.equal(other.reasoning_effort, undefined);
});

test('report output from the AI is checked and trimmed', () => {
  const r = shapeReport({ summary: 'A fine lesson for {{child}} today.', strengths: 'one\ntwo', areas_to_improve: ['x'.repeat(900)], next_steps: ['y'] }, 'Ali');
  assert.equal(r.summary, 'A fine lesson for Ali today.');
  assert.deepEqual(r.strengths, ['one', 'two']);
  assert.equal(r.improve[0].length, 400);
  assert.throws(() => shapeReport({ summary: 'A fine lesson for {{child}} today.', strengths: [], areas_to_improve: ['x'], next_steps: ['y'] }, 'Ali'));
  assert.throws(() => shapeReport('not json', 'Ali'));
});
