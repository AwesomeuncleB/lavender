// Shared by the account pages: navigation, log out, and the friendly
// "complete your profile" reminder.
import { api, el } from './common.js';

export async function loadMe() {
  const r = await api('/api/me');
  if (r.status === 401) {
    location.replace('/login');
    return null;
  }
  return r;
}

export function setupNav(me) {
  for (const n of document.querySelectorAll('[data-role-only]')) n.hidden = n.dataset.roleOnly !== me.role;
  const here = location.pathname;
  for (const a of document.querySelectorAll('.account-nav a')) {
    if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page');
  }
  const out = document.getElementById('logout');
  if (out) {
    out.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST', body: {} });
      location.assign('/');
    });
  }
  const toggle = document.querySelector('[data-nav-toggle]');
  const nav = document.getElementById('account-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    });
  }
}

// Progress bar and the list of missing details.
export function renderCompletion(box, completion) {
  box.hidden = completion.percent >= 100;
  if (box.hidden) return;
  box.querySelector('[data-percent]').textContent = `${completion.percent}%`;
  const bar = box.querySelector('[data-bar]');
  bar.style.width = `${completion.percent}%`;
  box.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', String(completion.percent));
  const list = box.querySelector('[data-missing]');
  if (list) list.replaceChildren(...completion.missing.map((m) => el('li', { text: m.label })));
}

// The pop-up. "Remind me later" hides it until the browser is closed.
export function maybeRemind(completion) {
  const dialog = document.getElementById('profile-reminder');
  if (!dialog || !completion.missing.length || sessionStorage.getItem('lv_profile_later') === '1') return;
  dialog.querySelector('[data-missing]').replaceChildren(...completion.missing.map((m) => el('li', { text: m.label })));
  const later = () => {
    sessionStorage.setItem('lv_profile_later', '1');
    dialog.close();
  };
  dialog.querySelector('[data-later]').addEventListener('click', later);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); later(); });
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}
