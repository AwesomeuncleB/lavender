// Booking page: shows free times in the visitor's time zone and sends the form.
import { api, el, setStatus, clearFieldErrors, showFieldError, setupTurnstile, resetTurnstile } from './common.js';

const tzSelect = document.getElementById('tz');
const daysBox = document.getElementById('days');
const timesBox = document.getElementById('times');
const slotsStatus = document.getElementById('slots-status');
const details = document.getElementById('details');
const chosenText = document.getElementById('chosen-text');
const form = document.getElementById('book-form');
const formStatus = document.getElementById('form-status');
const button = document.getElementById('book-btn');
const done = document.getElementById('done');

let slots = [];
let formToken = '';
let selectedDay = '';
let selectedSlot = '';
let getTurnstile = () => '';

const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
let tz = deviceTz;

function fillTimeZones() {
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = []; }
  if (!zones.includes(deviceTz)) zones.unshift(deviceTz);
  const frag = document.createDocumentFragment();
  for (const z of zones) frag.append(el('option', { value: z, text: z.replace(/_/g, ' ') }));
  tzSelect.append(frag);
  tzSelect.value = deviceTz;
  tzSelect.addEventListener('change', () => {
    tz = tzSelect.value;
    render();
    if (selectedSlot) chosenText.textContent = describe(selectedSlot);
  });
}

const dayKey = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const timeLabel = (iso) => new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
function describe(iso) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const end = new Date(d.getTime() + 30 * 60000);
  return `${day}, ${timeLabel(iso)} to ${timeLabel(end.toISOString())} (${tz.replace(/_/g, ' ')} time)`;
}

async function loadSlots() {
  setStatus(slotsStatus, 'Loading free times…', 'ok');
  const r = await api('/api/slots');
  if (!r.ok) {
    setStatus(slotsStatus, r.data.error || 'We could not load the free times. Please refresh the page.');
    return;
  }
  slots = r.data.slots;
  formToken = r.data.formToken;
  setStatus(slotsStatus, slots.length ? '' : 'There are no free times right now. Please message us on WhatsApp and we will find a time for you.', 'ok');
  render();
}

function render() {
  const byDay = new Map();
  for (const s of slots) {
    const k = dayKey(s);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(s);
  }
  if (!byDay.has(selectedDay)) selectedDay = byDay.keys().next().value || '';

  daysBox.replaceChildren();
  for (const [k, list] of byDay) {
    const d = new Date(list[0]);
    const btn = el('button', { type: 'button', class: 'day-btn', 'aria-pressed': String(k === selectedDay) },
      el('span', { text: new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'short' }).format(d) }),
      el('strong', { text: new Intl.DateTimeFormat(undefined, { timeZone: tz, day: 'numeric' }).format(d) }),
      el('small', { text: new Intl.DateTimeFormat(undefined, { timeZone: tz, month: 'short' }).format(d) }));
    btn.setAttribute('aria-label', `${new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(d)}, ${list.length} free times`);
    btn.addEventListener('click', () => { selectedDay = k; render(); });
    daysBox.append(btn);
  }

  timesBox.replaceChildren();
  for (const s of byDay.get(selectedDay) || []) {
    const btn = el('button', { type: 'button', class: 'time-btn', 'aria-pressed': String(s === selectedSlot), text: timeLabel(s) });
    btn.addEventListener('click', () => choose(s));
    timesBox.append(btn);
  }
}

function choose(iso) {
  selectedSlot = iso;
  render();
  chosenText.textContent = describe(iso);
  details.hidden = false;
  details.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('parentName').focus({ preventScroll: true });
}

function safeJoinUrl(url) {
  if (typeof url !== 'string') return null;
  if (url.startsWith('https://meet.google.com/')) return url;
  try {
    const u = new URL(url, location.origin);
    if (u.origin === location.origin && u.pathname === '/classroom') return u.toString();
  } catch { /* ignore */ }
  return null;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFieldErrors(form);
  setStatus(formStatus, '');
  if (!selectedSlot) {
    setStatus(formStatus, 'Please choose a time first.');
    return;
  }
  // Quick checks in the browser; the server checks everything again.
  const f = form.elements;
  const required = [['parentName', 'Please enter your name.'], ['childName', "Please enter your child's first name."],
    ['grade', "Please choose your child's grade."], ['subject', 'Please choose a subject.'], ['whatsapp', 'Please enter your WhatsApp number.']];
  for (const [name, msg] of required) {
    if (!f[name].value.trim()) { showFieldError(form, name, msg); return; }
  }
  if (!f.guardian.checked) { showFieldError(form, 'guardian', 'Please confirm that you are the parent or guardian.'); return; }

  button.disabled = true;
  button.textContent = 'Booking…';
  const r = await api('/api/book', {
    method: 'POST',
    body: {
      start: selectedSlot, timeZone: tz, parentName: f.parentName.value, childName: f.childName.value,
      grade: f.grade.value, subject: f.subject.value, whatsapp: f.whatsapp.value, email: f.email.value,
      notes: f.notes.value, guardian: f.guardian.checked, website: f.website.value, formToken,
      turnstileToken: getTurnstile(),
    },
  });
  button.disabled = false;
  button.textContent = 'Book my free demo';

  if (r.ok) return showDone(r.data);
  resetTurnstile();
  if (r.data.field && showFieldError(form, r.data.field, r.data.error)) return;
  setStatus(formStatus, r.data.error || 'Something went wrong. Please try again.');
  if (r.status === 409) {
    selectedSlot = '';
    details.hidden = true;
    await loadSlots();
    setStatus(slotsStatus, r.data.error);
    document.getElementById('pick').scrollIntoView({ behavior: 'smooth' });
  }
});

function showDone(data) {
  const join = safeJoinUrl(data.joinUrl);
  document.getElementById('pick').hidden = true;
  details.hidden = true;
  document.getElementById('done-when').textContent = describe(data.start);
  const link = document.getElementById('done-link');
  if (join) {
    link.href = join;
    link.textContent = join;
  }
  document.getElementById('done-link-label').textContent = data.joinType === 'meet' ? 'Your Google Meet link:' : 'Your classroom link:';
  const wa = document.getElementById('done-wa');
  if (typeof data.whatsappUrl === 'string' && data.whatsappUrl.startsWith('https://wa.me/')) wa.href = data.whatsappUrl;
  else wa.hidden = true;
  done.hidden = false;
  done.focus();
}

fillTimeZones();
loadSlots();
setupTurnstile(document.getElementById('turnstile')).then((fn) => { getTurnstile = fn; });
