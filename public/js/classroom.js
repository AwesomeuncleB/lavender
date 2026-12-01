// Classroom: the Daily video room and the whiteboard side by side.
import { mountBoard } from './board.js';
import { api } from './common.js';

const layout = document.getElementById('layout');
const video = document.getElementById('video');
const title = document.getElementById('video-title');
const text = document.getElementById('video-text');
const retry = document.getElementById('retry');

window.lavenderBoard = mountBoard(document.getElementById('board'), { helpText: 'classroom' });

// Phone view: switch between video and board.
for (const b of document.querySelectorAll('.class-tabs [data-show]')) {
  b.addEventListener('click', () => {
    layout.dataset.show = b.dataset.show;
    for (const x of document.querySelectorAll('.class-tabs [data-show]')) x.setAttribute('aria-pressed', String(x === b));
    window.dispatchEvent(new Event('resize'));
  });
}

const LIVEKIT_URL = /^wss:\/\/[a-z0-9-]+\.livekit\.cloud$/;
const DAILY_URL =/^https:\/\/[a-z0-9-]+\.daily\.co\/[A-Za-z0-9_-]+\?t=[A-Za-z0-9._~%-]+$/;

function message(head, body, canRetry = false) {
  title.textContent = head;
  text.textContent = body;
  retry.hidden = !canRetry;
}

async function join() {
  const q = new URLSearchParams(location.search);
  if (!q.get('r') || !q.get('s')) {
    message('This link is not complete', 'Please open the classroom link from your booking.');
    return;
  }
  message('Opening the classroom…', 'Please allow your camera and microphone when your browser asks.');
  const r = await api('/api/class/join', { method: 'POST', body: { r: q.get('r'), e: q.get('e'), s: q.get('s') } });
  if (!r.ok) {
    message('We could not open the classroom', r.data.error || 'Please try again in a moment.', r.status >= 500 || r.status === 429);
    return;
  }
  if (r.data.videoPaused) {
    message('Video is not available here right now', 'Your tutor will send you a Google Meet link for this lesson on WhatsApp. You can still use the whiteboard on this page.');
    return;
  }
  if (r.data.localMode) {
    message('Local test mode', 'The video call would appear here. Add the LiveKit or Daily keys to use real video.');
    return;
  }
  if (r.data.provider === 'livekit') {
    // Only connect to LiveKit Cloud addresses (also enforced by the security policy).
    if (typeof r.data.serverUrl !== 'string' || !LIVEKIT_URL.test(r.data.serverUrl) || typeof r.data.token !== 'string') {
      message('We could not open the classroom', 'Please try again in a moment.', true);
      return;
    }
    const { startLivekitCall } = await import('./livekit-call.js');
    await startLivekitCall(video, r.data);
    return;
  }
  if (typeof r.data.url !== 'string' || !DAILY_URL.test(r.data.url)) {
    message('We could not open the classroom', 'Please try again in a moment.', true);
    return;
  }
  const frame = document.createElement('iframe');
  frame.title = 'Video call';
  frame.allow = 'camera; microphone; fullscreen; display-capture; autoplay';
  frame.referrerPolicy = 'no-referrer';
  frame.src = r.data.url;
  video.replaceChildren(frame);
}

retry.addEventListener('click', join);
join();
