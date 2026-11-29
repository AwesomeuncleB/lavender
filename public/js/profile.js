// "My profile": details, tutor teaching info, and a parent's children.
import { api, el, setStatus, clearFieldErrors, showFieldError } from './common.js';
import { loadMe, setupNav, renderCompletion } from './account.js';

const $ = (id) => document.getElementById(id);
const SUBJECTS = ['English', 'Mathematics', 'Science', 'General Studies'];
const GRADES = ['K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const gradeName = (g) => (g === 'K' ? 'Kindergarten' : `Grade ${g}`);
let role = '';

function chips(box, name, options, selected, label = (x) => x) {
  box.replaceChildren(...options.map((opt) => {
    const input = el('input', { type: 'checkbox', name, value: opt });
    input.checked = selected.includes(opt);
    return el('label', { class: 'chip' }, input, el('span', { text: label(opt) }));
  }));
}

function fillTimeZones(current) {
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = []; }
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const z of [current, device]) if (z && !zones.includes(z)) zones.unshift(z);
  $('timeZone').append(...zones.map((z) => el('option', { value: z, text: z.replace(/_/g, ' ') })));
  // Suggest the device's zone when none is saved yet; the person still saves it.
  $('timeZone').value = current || device || '';
}

function showCompletion(c) {
  renderCompletion($('completion'), c);
  $('complete-note').hidden = c.percent < 100;
}

async function loadKids() {
  const r = await api('/api/children');
  const list = $('kids');
  list.replaceChildren();
  if (!r.ok) return;
  for (const c of r.data.children) {
    const remove = el('button', { type: 'button', class: 'btn btn-ghost btn-small', text: 'Remove' });
    remove.setAttribute('aria-label', `Remove ${c.firstName}`);
    remove.addEventListener('click', async () => {
      if (!confirm(`Remove ${c.firstName} from your account?`)) return;
      await api('/api/children', { method: 'DELETE', body: { id: c.id } });
      await loadKids();
      refreshCompletion();
    });
    list.append(el('li', {}, el('div', {}, el('strong', { text: c.firstName }), el('div', { class: 'meta', text: gradeName(c.grade) })), remove));
  }
  $('kids-empty').hidden = r.data.children.length > 0;
}

async function refreshCompletion() {
  const r = await api('/api/profile');
  if (r.ok) showCompletion(r.data);
}

$('profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = $('profile-form');
  clearFieldErrors(form);
  setStatus($('profile-status'), '');
  const f = form.elements;
  const body = { fullName: f.fullName.value, whatsapp: f.whatsapp.value, timeZone: f.timeZone.value };
  if (role === 'tutor') {
    body.subjects = [...form.querySelectorAll('input[name="subjects"]:checked')].map((i) => i.value);
    body.grades = [...form.querySelectorAll('input[name="grades"]:checked')].map((i) => i.value);
    body.bio = f.bio.value;
  }
  const btn = $('save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  const r = await api('/api/profile', { method: 'POST', body });
  btn.disabled = false;
  btn.textContent = 'Save my profile';
  if (!r.ok) {
    if (!(r.data.field && showFieldError(form, r.data.field, r.data.error))) setStatus($('profile-status'), r.data.error || 'Please try again.');
    return;
  }
  f.whatsapp.value = r.data.profile.whatsapp;
  setStatus($('profile-status'), 'Saved. Thank you!', 'ok');
  showCompletion(r.data);
});

const kidForm = $('kid-form');
kidForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFieldErrors(kidForm);
  setStatus($('kid-status'), '');
  const f = kidForm.elements;
  if (!f.firstName.value.trim()) return showFieldError(kidForm, 'firstName', "Please enter your child's first name.");
  if (!f.grade.value) return showFieldError(kidForm, 'grade', 'Please choose a grade.');
  const r = await api('/api/children', { method: 'POST', body: { firstName: f.firstName.value, grade: f.grade.value } });
  if (!r.ok) {
    if (!(r.data.field && showFieldError(kidForm, r.data.field, r.data.error))) setStatus($('kid-status'), r.data.error || 'Please try again.');
    return;
  }
  kidForm.reset();
  await loadKids();
  refreshCompletion();
});

async function start() {
  const me = await loadMe();
  if (!me) return;
  if (!me.ok) {
    $('loading').textContent = me.data.error || 'We could not load your profile. Please refresh the page.';
    return;
  }
  setupNav(me.data);
  const r = await api('/api/profile');
  $('loading').hidden = true;
  if (!r.ok) {
    $('loading').hidden = false;
    $('loading').textContent = r.data.error || 'We could not load your profile.';
    return;
  }
  const p = r.data.profile;
  role = p.role;
  $('head').hidden = false;
  $('role-label').textContent = role === 'tutor' ? 'Tutor account' : 'Parent account';
  $('details-card').hidden = false;
  const f = $('profile-form').elements;
  f.fullName.value = p.fullName;
  $('email').value = r.data.email;
  f.whatsapp.value = p.whatsapp;
  fillTimeZones(p.timeZone);
  if (role === 'tutor') {
    $('tutor-fields').hidden = false;
    chips($('subjects-chips'), 'subjects', SUBJECTS, p.subjects);
    chips($('grades-chips'), 'grades', GRADES, p.grades, gradeName);
    f.bio.value = p.bio;
  } else {
    $('children').hidden = false;
    loadKids();
  }
  showCompletion(r.data);
  if (location.hash === '#children' && role === 'parent') $('children').scrollIntoView();
}

start();
