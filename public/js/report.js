// Parent: read a lesson report, or add one to the account from an invite link.
import { api, el, setStatus } from './common.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const loggedIn = document.cookie.split(';').some((c) => c.trim() === 'lv_in=1');
const gradeName = (g) => (g === 'K' ? 'Kindergarten' : `Grade ${g}`);

function fillList(ul, items) {
  ul.replaceChildren(...(items || []).map((t) => el('li', { text: t })));
}

function show(r) {
  const c = r.content || {};
  $('report-kind').textContent = r.isDemo ? 'Demo lesson report' : 'Lesson report';
  $('report-title').textContent = `${r.child}'s ${r.subject} lesson`;
  const when = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(r.lessonStart));
  $('report-meta').textContent = `${gradeName(r.grade)} · ${when}`;
  $('report-summary').textContent = c.summary || '';
  fillList($('report-strengths'), c.strengths);
  fillList($('report-improve'), c.improve);
  fillList($('report-next'), c.nextSteps);
  $('report').hidden = false;
}

async function start() {
  const claim = params.get('claim');
  if (claim) {
    // Keep the code on this device only until the parent is logged in, then
    // remove it from the address bar.
    if (/^[A-Za-z0-9_-]{20,64}$/.test(claim)) localStorage.setItem('lv_claim', claim);
    history.replaceState(null, '', '/report');
  }
  const pending = localStorage.getItem('lv_claim');
  if (pending) {
    if (!loggedIn) {
      $('loading').hidden = true;
      $('join-card').hidden = false;
      return;
    }
    const r = await api('/api/reports/claim', { method: 'POST', body: { code: pending } });
    if (r.status === 401) {
      $('loading').hidden = true;
      $('join-card').hidden = false;
      return;
    }
    localStorage.removeItem('lv_claim');
    if (!r.ok) {
      $('loading').hidden = true;
      setStatus($('page-status'), r.data.error || 'We could not open this report.');
      return;
    }
    history.replaceState(null, '', `/report?id=${encodeURIComponent(r.data.id)}`);
    return load(r.data.id);
  }
  const id = params.get('id');
  if (!id) {
    location.replace('/dashboard');
    return;
  }
  load(id);
}

async function load(id) {
  const r = await api(`/api/reports/view?id=${encodeURIComponent(id)}`);
  $('loading').hidden = true;
  if (r.status === 401) return location.replace('/login');
  if (!r.ok) return setStatus($('page-status'), r.data.error || 'We could not load this report.');
  show(r.data.report);
}

start();
