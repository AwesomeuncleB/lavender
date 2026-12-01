// Log in, sign up, forgot password and reset password forms.
import { api, el, setStatus, clearFieldErrors, showFieldError, setupTurnstile, resetTurnstile, passwordToggles, formToken } from './common.js';

const form = document.querySelector('form[data-form]');
const kind = form.dataset.form;
const status = document.getElementById('form-status');
const button = form.querySelector('button[type="submit"]');
const params = new URLSearchParams(location.search);
let getTurnstile = () => '';
let token = '';

passwordToggles(form);

async function send(path, body, busyText) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  const r = await api(path, { method: 'POST', body });
  button.disabled = false;
  button.textContent = label;
  if (!r.ok) {
    resetTurnstile();
    if (!(r.data.field && showFieldError(form, r.data.field, r.data.error))) {
      setStatus(status, r.data.error || 'Something went wrong. Please try again.');
    }
  }
  return r;
}

function need(name, message) {
  if (form.elements[name].value.trim()) return true;
  showFieldError(form, name, message);
  return false;
}

if (kind === 'login') {
  if (params.get('confirmed') === '1') setStatus(status, 'Thank you! Your email is confirmed. Please log in.', 'ok');
  // The confirmation link may carry tokens after "#"; we never use them here, so remove them from the address bar.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    setStatus(status, '');
    if (!need('email', 'Please enter your email.') || !need('password', 'Please enter your password.')) return;
    const r = await send('/api/auth/login', { email: form.elements.email.value, password: form.elements.password.value }, 'Logging in…');
    if (r.ok) location.assign('/dashboard');
  });
}

if (kind === 'signup') {
  const guardianField = document.getElementById('guardian-field');
  const tutorNote = document.getElementById('tutor-note');
  const syncRole = () => {
    const tutor = form.elements.role.value === 'tutor';
    guardianField.hidden = tutor;
    tutorNote.hidden = !tutor;
  };
  if (params.get('role') === 'tutor') form.querySelector('input[value="tutor"]').checked = true;
  for (const r of form.elements.role) r.addEventListener('change', syncRole);
  syncRole();
  formToken().then((t) => { token = t; });
  setupTurnstile(document.getElementById('turnstile')).then((fn) => { getTurnstile = fn; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    setStatus(status, '');
    const f = form.elements;
    if (!need('fullName', 'Please enter your full name.') || !need('email', 'Please enter your email.')) return;
    if (f.password.value.length < 10) { showFieldError(form, 'password', 'Please use a password of at least 10 characters.'); return; }
    const role = f.role.value;
    if (role === 'parent' && !f.guardian.checked) { showFieldError(form, 'guardian', 'Please confirm that you are a parent or guardian.'); return; }
    const body = { role, fullName: f.fullName.value, email: f.email.value, password: f.password.value, website: f.website.value, formToken: token, turnstileToken: getTurnstile() };
    if (role === 'parent') body.guardian = true;
    const r = await send('/api/auth/signup', body, 'Creating your account…');
    if (r.ok) {
      form.hidden = true;
      setStatus(status, r.data.message, 'ok');
      form.before(status);
      // Same answer whether or not the email already has an account (so the form
      // cannot be used to find out who uses Lavender), with help for both cases.
      const help = el('div', { class: 'notice signup-next' },
        el('p', { text: 'No email after a few minutes? Check your spam folder.' }),
        el('p', { text: 'Already have an account with this email? We will not send a new link. Please log in, or reset your password if you have forgotten it.' }),
        el('p', { class: 'btn-row' },
          el('a', { class: 'btn btn-primary btn-small', href: '/login', text: 'Log in' }),
          el('a', { class: 'btn btn-ghost btn-small', href: '/forgot-password', text: 'Reset my password' })));
      status.after(help);
      status.focus?.();
    }
  });
}

if (kind === 'forgot') {
  formToken().then((t) => { token = t; });
  setupTurnstile(document.getElementById('turnstile')).then((fn) => { getTurnstile = fn; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    setStatus(status, '');
    if (!need('email', 'Please enter your email.')) return;
    const r = await send('/api/auth/forgot', {
      email: form.elements.email.value, website: form.elements.website.value, formToken: token, turnstileToken: getTurnstile(),
    }, 'Sending…');
    if (r.ok) {
      form.hidden = true;
      form.before(status);
      setStatus(status, r.data.message, 'ok');
    }
  });
}

if (kind === 'reset') {
  // Supabase puts a one-time token after "#" in the link. Read it once, then
  // remove it from the address bar and history.
  const hash = new URLSearchParams(location.hash.slice(1));
  const accessToken = hash.get('access_token') || '';
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (hash.get('error') || !accessToken) {
    form.hidden = true;
    form.before(status);
    setStatus(status, 'This reset link has expired or is not complete. Please ask for a new one on the "Forgot password" page.');
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    setStatus(status, '');
    const f = form.elements;
    if (f.password.value.length < 10) { showFieldError(form, 'password', 'Please use a password of at least 10 characters.'); return; }
    if (f.password.value !== f.password2.value) { showFieldError(form, 'password2', 'The two passwords are not the same.'); return; }
    const r = await send('/api/auth/reset', { accessToken, password: f.password.value }, 'Saving…');
    if (r.ok) {
      form.hidden = true;
      form.before(status);
      setStatus(status, r.data.message, 'ok');
    }
  });
}
