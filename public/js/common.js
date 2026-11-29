// Helpers shared by the form pages. Visitor text is always set with
// textContent and never parsed as HTML.

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, data };
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c) node.append(c);
  return node;
}

export function setStatus(node, message, kind = 'error') {
  node.textContent = message || '';
  node.className = `form-status ${message ? kind : ''}`;
}

export function clearFieldErrors(form) {
  for (const f of form.querySelectorAll('[aria-invalid]')) f.removeAttribute('aria-invalid');
  for (const e of form.querySelectorAll('.field-error')) e.textContent = '';
}

// Shows a message under one field; returns true if the field exists.
export function showFieldError(form, field, message) {
  const input = form.querySelector(`[name="${CSS.escape(field)}"]`);
  const err = form.querySelector(`#${CSS.escape(field)}-err`);
  if (!input || !err) return false;
  input.setAttribute('aria-invalid', 'true');
  err.textContent = message;
  input.focus();
  return true;
}

// Cloudflare Turnstile, only when the site owner turned it on.
let turnstileWidget = null;
export async function setupTurnstile(container) {
  if (!container) return () => '';
  const cfg = await api('/api/config');
  const key = cfg.ok ? cfg.data.turnstileSiteKey : '';
  if (!key) return () => '';
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  }).catch(() => {});
  if (window.turnstile) turnstileWidget = window.turnstile.render(container, { sitekey: key, theme: 'light' });
  return () => (window.turnstile && turnstileWidget !== null ? window.turnstile.getResponse(turnstileWidget) || '' : '');
}

export function resetTurnstile() {
  if (window.turnstile && turnstileWidget !== null) window.turnstile.reset(turnstileWidget);
}

export function passwordToggles(root = document) {
  for (const btn of root.querySelectorAll('[data-pw-toggle]')) {
    const input = document.getElementById(btn.getAttribute('aria-controls'));
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  }
}

export async function formToken() {
  const r = await api('/api/form-token');
  return r.ok ? r.data.formToken : '';
}
