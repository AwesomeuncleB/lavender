// Tutor: notes, AI draft, check and send.
import { api, el, setStatus, clearFieldErrors, showFieldError } from './common.js';

const $ = (id) => document.getElementById(id);
const lessonId = new URLSearchParams(location.search).get('lesson') || '';
let reportId = '';
let childName = '';

const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const gradeName = (g) => (g === 'K' ? 'Kindergarten' : `Grade ${g}`);

function chips(box, name, options, selected = []) {
  box.replaceChildren();
  for (const opt of options) {
    const input = el('input', { type: 'checkbox', name, value: opt });
    input.checked = selected.includes(opt);
    box.append(el('label', { class: 'chip' }, input, el('span', { text: opt })));
  }
}

function showEditor(content) {
  $('summary').value = content.summary || '';
  $('strengths').value = (content.strengths || []).join('\n');
  $('improve').value = (content.improve || []).join('\n');
  $('nextSteps').value = (content.nextSteps || []).join('\n');
  $('notes-card').hidden = true;
  $('edit-card').hidden = false;
  $('summary').focus();
}

function showInvite(url) {
  if (typeof url !== 'string' || !url.startsWith(`${location.origin}/report?claim=`)) return;
  $('invite-box').hidden = false;
  $('invite-url').value = url;
  const msg = `Hello! Here is ${childName}'s lesson report from Lavender. Please open this private link to read it (you'll be asked to create a free account or log in): ${url}`;
  $('wa-share').href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

async function start() {
  const r = await api(`/api/reports/lesson?lessonId=${encodeURIComponent(lessonId)}`);
  $('loading').hidden = true;
  if (r.status === 401) return location.replace('/login');
  if (!r.ok) return setStatus($('page-status'), r.data.error || 'We could not load this lesson.');
  const { lesson, report, skills, engagement, aiAvailable } = r.data;
  childName = lesson.child;
  $('lesson-head').hidden = false;
  $('lesson-title').textContent = `${lesson.child}: ${lesson.subject}`;
  const when = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(lesson.start));
  $('lesson-meta').textContent = `${lesson.isDemo ? 'Demo lesson' : 'Lesson'} · ${gradeName(lesson.grade)} · ${when}`;

  const notes = report?.notes || {};
  chips($('strengths-chips'), 'strengthsPick', skills, notes.strengths || []);
  chips($('improve-chips'), 'improvePick', skills, notes.improve || []);
  for (const e of engagement) $('engagement').append(el('option', { value: e, text: e }));
  const f = $('notes-form').elements;
  f.topics.value = notes.topics || '';
  f.strengthsNote.value = notes.strengthsNote || '';
  f.improveNote.value = notes.improveNote || '';
  f.engagement.value = notes.engagement || '';
  f.extraNote.value = notes.extraNote || '';
  if (!aiAvailable) {
    $('draft-btn').hidden = true;
    $('manual-btn').className = 'btn btn-primary';
  }

  if (report?.status === 'sent') {
    $('sent-card').hidden = false;
    $('sent-text').textContent = report.hasParent
      ? `This report was sent. ${lesson.child}'s parent can read it in their account.`
      : 'This report was sent, but the family has not opened it in an account yet. You can make a new invite link below.';
    if (!report.hasParent) $('invite-box').hidden = false;
    reportId = report.id;
    return;
  }
  if (!lesson.started) {
    setStatus($('page-status'), 'This lesson has not started yet. You can write the report once it has started.', 'ok');
    return;
  }
  $('notes-card').hidden = false;
  if (report && report.content && report.content.summary) {
    reportId = report.id;
    showEditor(report.content);
  }
}

async function makeDraft(manual) {
  const form = $('notes-form');
  clearFieldErrors(form);
  setStatus($('notes-status'), '');
  const f = form.elements;
  const picked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value);
  const body = {
    lessonId, topics: f.topics.value, strengths: picked('strengthsPick'), strengthsNote: f.strengthsNote.value,
    improve: picked('improvePick'), improveNote: f.improveNote.value, engagement: f.engagement.value, extraNote: f.extraNote.value,
  };
  if (manual) body.manual = true;
  const btn = manual ? $('manual-btn') : $('draft-btn');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = manual ? 'Opening…' : 'Writing the draft…';
  const r = await api('/api/reports/draft', { method: 'POST', body });
  btn.disabled = false;
  btn.textContent = label;
  if (!r.ok) {
    if (!(r.data.field && showFieldError(form, r.data.field, r.data.error))) setStatus($('notes-status'), r.data.error || 'Please try again.');
    return;
  }
  reportId = r.data.report.id;
  showEditor(r.data.report.content);
}

$('notes-form').addEventListener('submit', (e) => { e.preventDefault(); makeDraft(false); });
$('manual-btn').addEventListener('click', () => makeDraft(true));
$('back-btn').addEventListener('click', () => { $('edit-card').hidden = true; $('notes-card').hidden = false; });

$('edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = $('edit-form');
  clearFieldErrors(form);
  setStatus($('edit-status'), '');
  const body = { id: reportId, summary: $('summary').value, strengths: lines($('strengths').value), improve: lines($('improve').value), nextSteps: lines($('nextSteps').value) };
  const btn = $('send-btn');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  const r = await api('/api/reports/send', { method: 'POST', body });
  btn.disabled = false;
  btn.textContent = 'Send to parent';
  if (!r.ok) {
    if (!(r.data.field && showFieldError(form, r.data.field, r.data.error))) {
      setStatus($('edit-status'), r.data.error || 'Please try again.');
    }
    return;
  }
  $('edit-card').hidden = true;
  $('sent-card').hidden = false;
  $('sent-text').textContent = r.data.inviteUrl
    ? 'Thank you! The report is saved.'
    : `Thank you! ${childName}'s parent can now read the report in their account.`;
  showInvite(r.data.inviteUrl);
  $('sent-card').focus();
});

$('copy-btn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('invite-url').value);
    $('copy-btn').textContent = 'Copied!';
  } catch {
    $('invite-url').select();
  }
});

$('new-invite-btn').addEventListener('click', async () => {
  const r = await api('/api/reports/invite', { method: 'POST', body: { id: reportId } });
  if (r.ok) {
    showInvite(r.data.inviteUrl);
    $('copy-btn').textContent = 'Copy link';
  } else {
    $('sent-text').textContent = r.data.error || 'Please try again.';
  }
});

start();
