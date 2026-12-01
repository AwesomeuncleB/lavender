// Account overview for parents and tutors.
import { api, el } from './common.js';
import { loadMe, setupNav, renderCompletion, maybeRemind } from './account.js';

const $ = (id) => document.getElementById(id);
const gradeName = (g) => (g === 'K' ? 'Kindergarten' : `Grade ${g}`);
const longDate = (d) => new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(d));

function stat(label, value, href) {
  const inner = [el('span', { class: 'stat-value', text: value }), el('span', { class: 'stat-label', text: label })];
  return el('li', { class: 'stat card' }, href ? el('a', { href }, ...inner) : el('div', {}, ...inner));
}

function lessonItem(l) {
  const info = el('div', {},
    el('strong', { text: `${l.child || 'Lesson'} · ${l.subject}` }),
    el('div', { class: 'meta', text: `${longDate(l.start)} · ${l.grade ? gradeName(l.grade) : ''}` }));
  const li = el('li', {}, info);
  const ended = Date.parse(l.end) < Date.now();
  let href = null;
  if (typeof l.joinUrl === 'string' && (l.joinUrl.startsWith('/classroom?') || l.joinUrl.startsWith('https://meet.google.com/'))) href = l.joinUrl;
  const actions = el('div', { class: 'btn-row' });
  if (href && !ended) actions.append(el('a', { class: 'btn btn-primary btn-small', href, text: 'Join', target: '_blank', rel: 'noopener' }));
  // Tutors: write or view the report once the lesson has started.
  if (l.started && typeof l.id === 'string') {
    const label = l.reportStatus === 'sent' ? 'Report sent' : l.reportStatus === 'draft' ? 'Finish report' : 'Write report';
    actions.append(el('a', { class: `btn btn-small ${l.reportStatus === 'sent' ? 'btn-ghost' : 'btn-olive'}`, href: `/report-write?lesson=${encodeURIComponent(l.id)}`, text: label }));
  }
  if (actions.childNodes.length) li.append(actions);
  return li;
}

async function loadLessons(listId, emptyId) {
  const r = await api('/api/lessons');
  const list = $(listId);
  list.replaceChildren();
  if (!r.ok) {
    list.append(el('li', { text: r.data.error || 'We could not load your lessons.' }));
    return [];
  }
  for (const l of r.data.lessons) list.append(lessonItem(l));
  $(emptyId).hidden = r.data.lessons.length > 0;
  return r.data.lessons;
}

async function loadReports() {
  const r = await api('/api/reports/list');
  const list = $('p-reports');
  list.replaceChildren();
  if (!r.ok) return [];
  for (const rep of r.data.reports) {
    const when = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(rep.lessonStart));
    list.append(el('li', {},
      el('div', {}, el('strong', { text: `${rep.child} · ${rep.subject}` }), el('div', { class: 'meta', text: when })),
      el('a', { class: 'btn btn-primary btn-small', href: `/report?id=${encodeURIComponent(rep.id)}`, text: 'Read report' })));
  }
  $('p-reports-empty').hidden = r.data.reports.length > 0;
  return r.data.reports;
}

const nextOf = (lessons) => lessons.filter((l) => Date.parse(l.end) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
const shortDate = (d) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(d));

async function start() {
  const r = await loadMe();
  if (!r) return;
  $('loading').hidden = true;
  if (!r.ok) {
    $('loading').hidden = false;
    $('loading').textContent = r.data.error || 'We could not load your account. Please refresh the page.';
    return;
  }
  const me = r.data;
  setupNav(me);
  const first = (me.fullName || '').split(' ')[0];
  $('hello').hidden = false;
  $('hello-title').textContent = first ? `Hello, ${first}` : 'Hello';
  renderCompletion($('completion'), me.profile);

  if (me.role === 'parent') {
    // A parent who came from a report invite link: finish adding that report.
    if (localStorage.getItem('lv_claim')) {
      location.replace('/report');
      return;
    }
    $('role-label').textContent = 'Parent account';
    $('hello-sub').textContent = 'Your lessons, reports and family details in one place.';
    $('parent-view').hidden = false;
    const [lessons, reports, kids] = await Promise.all([
      loadLessons('p-lessons', 'p-lessons-empty'), loadReports(), api('/api/children'),
    ]);
    const next = nextOf(lessons);
    $('stats').replaceChildren(
      stat('Next lesson', next ? shortDate(next.start) : 'None booked', next ? null : '/book'),
      stat('Lesson reports', String(reports.length)),
      stat('Children', String(kids.ok ? kids.data.children.length : 0), '/profile#children'));
    $('stats').hidden = false;
  } else if (me.tutorStatus === 'approved') {
    $('role-label').textContent = 'Tutor account';
    $('hello-sub').textContent = 'Your lessons, reports and teaching tools.';
    $('tutor-view').hidden = false;
    const lessons = await loadLessons('t-lessons', 't-lessons-empty');
    const next = nextOf(lessons);
    const toWrite = lessons.filter((l) => l.started && l.reportStatus !== 'sent').length;
    $('stats').replaceChildren(
      stat('Next lesson', next ? shortDate(next.start) : 'None booked'),
      stat('Reports to write', String(toWrite)),
      stat('Reports sent', String(lessons.filter((l) => l.reportStatus === 'sent').length)));
    $('stats').hidden = false;
  } else {
    $('role-label').textContent = 'Tutor account · pending approval';
    $('hello-sub').textContent = 'We are reviewing your account.';
    $('tutor-pending').hidden = false;
    // Once the profile is complete, say thank you instead of asking again.
    const complete = me.profile.percent >= 100;
    $('pending-todo').hidden = complete;
    $('pending-done').hidden = !complete;
    $('pending-btn').textContent = complete ? 'View my profile' : 'Go to my profile';
    $('pending-btn').className = complete ? 'btn btn-ghost' : 'btn btn-primary';
  }
  maybeRemind(me.profile);
}

start();
