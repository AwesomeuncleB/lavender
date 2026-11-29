// Shared page behaviour: mobile menu, header shadow, account link,
// world clocks and the WhatsApp number from settings.

const toggle = document.querySelector('[data-nav-toggle]');
const nav = document.getElementById('site-nav');
if (toggle && nav) {
  const setOpen = (open) => {
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('open')) { setOpen(false); toggle.focus(); }
  });
}

const header = document.querySelector('.site-header');
if (header) {
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

// "lv_in" only says someone is logged in; it holds no secret.
if (document.cookie.split(';').some((c) => c.trim() === 'lv_in=1')) {
  for (const a of document.querySelectorAll('[data-account-link]')) {
    a.textContent = 'My account';
    a.setAttribute('href', '/dashboard');
  }
}

for (const el of document.querySelectorAll('[data-year]')) el.textContent = String(new Date().getFullYear());

const clocks = [...document.querySelectorAll('[data-clock]')];
if (clocks.length) {
  const tick = () => {
    for (const el of clocks) {
      const zone = el.dataset.clock === 'local' ? undefined : el.dataset.clock;
      const time = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date());
      const place = el.dataset.place || (el.dataset.place = el.textContent);
      el.textContent = `${place} · ${time}`;
    }
  };
  tick();
  setInterval(tick, 30000);
}

const waLinks = document.querySelectorAll('[data-wa]');
if (waLinks.length) {
  fetch('/api/config').then((r) => (r.ok ? r.json() : null)).then((cfg) => {
    if (!cfg || !/^\d{8,15}$/.test(cfg.whatsappNumber)) return;
    for (const a of waLinks) {
      const url = new URL(a.href);
      url.pathname = `/${cfg.whatsappNumber}`;
      a.href = url.toString();
    }
  }).catch(() => {});
}
