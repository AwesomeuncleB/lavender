// Classroom video with LiveKit: our own simple call screen.
// The LiveKit library is bundled in /vendor (no CDN). Names shown come only
// from the server ("Tutor" / "Student"); everything is set with textContent.
import { el } from './common.js';

const LIB = '/vendor/livekit/livekit-client.esm.mjs';

const ICON = {
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  cam: 'M3 7h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3zM16 10l5-3v10l-5-3',
  screen: 'M3 4h18v12H3zM8 20h8M12 16v4',
  leave: 'M10 17l-5-5 5-5M5 12h11M14 4h5v16h-5',
};

function svg(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICON[name]);
  s.append(p);
  return s;
}

function button(icon, label, extra = {}) {
  return el('button', { type: 'button', class: 'lk-btn', 'aria-label': label, title: label, ...extra }, svg(icon), el('span', { text: label }));
}

export async function startLivekitCall(container, { serverUrl, token, isTutor }) {
  const lib = await import(LIB);
  const { Room, RoomEvent, Track } = lib;

  const stage = el('div', { class: 'lk-stage' });
  const grid = el('div', { class: 'lk-grid', role: 'list', 'aria-label': 'People in the lesson' });
  const audioBox = el('div', { class: 'lk-audio', 'aria-hidden': 'true' });
  const status = el('p', { class: 'lk-status', role: 'status', 'aria-live': 'polite' });
  const micBtn = button('mic', 'Mute', { 'aria-pressed': 'false' });
  const camBtn = button('cam', 'Turn camera off', { 'aria-pressed': 'false' });
  const shareBtn = button('screen', 'Share screen', { 'aria-pressed': 'false' });
  const leaveBtn = button('leave', 'Leave');
  leaveBtn.classList.add('lk-leave');
  const controls = el('div', { class: 'lk-controls', role: 'toolbar', 'aria-label': 'Call controls' }, micBtn, camBtn, isTutor ? shareBtn : null, leaveBtn);

  // Before joining: one click lets the browser start sound and ask for the camera.
  const joinBtn = el('button', { type: 'button', class: 'btn btn-light', text: 'Join lesson' });
  const lobby = el('div', { class: 'video-placeholder' }, el('div', {},
    el('h2', { class: 'h3', text: 'Ready to join?' }),
    el('p', { text: 'When you join, your browser will ask to use your camera and microphone. Please press Allow.' }),
    joinBtn));
  container.replaceChildren(lobby);

  const room = new Room({ adaptiveStream: true, dynacast: true });
  const tiles = new Map();
  let joined = false;

  const say = (msg) => { status.textContent = msg; };

  function tileFor(key, label, isLocal) {
    let t = tiles.get(key);
    if (!t) {
      const name = el('span', { class: 'lk-name', text: isLocal ? `${label} (you)` : label });
      const muted = el('span', { class: 'lk-muted', text: 'Muted', hidden: '' });
      const media = el('div', { class: 'lk-media' }, el('span', { class: 'lk-initial', text: label.charAt(0) }));
      t = { node: el('div', { class: `lk-tile${isLocal ? ' lk-local' : ''}`, role: 'listitem' }, media, name, muted), media, muted };
      tiles.set(key, t);
      grid.append(t.node);
    }
    return t;
  }

  function removeTile(key) {
    const t = tiles.get(key);
    if (t) { t.node.remove(); tiles.delete(key); }
  }

  function showVideo(track, participant, isLocal) {
    const screen = track.source === Track.Source.ScreenShare;
    const key = `${participant.identity}${screen ? ':screen' : ''}`;
    const label = screen ? `${participant.name || 'Someone'}'s screen` : (participant.name || 'Guest');
    const t = tileFor(key, label, isLocal && !screen);
    t.node.classList.toggle('lk-screen', screen);
    const video = track.attach();
    video.setAttribute('playsinline', '');
    if (isLocal) video.muted = true;
    t.media.replaceChildren(video);
  }

  function hideVideo(track, participant) {
    const screen = track.source === Track.Source.ScreenShare;
    const key = `${participant.identity}${screen ? ':screen' : ''}`;
    track.detach();
    if (screen) { removeTile(key); return; }
    const t = tiles.get(key);
    if (t) t.media.replaceChildren(el('span', { class: 'lk-initial', text: (participant.name || 'G').charAt(0) }));
  }

  function setMuted(participant, isMuted) {
    const t = tiles.get(participant.identity);
    if (t) t.muted.hidden = !isMuted;
  }

  room
    .on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
      if (track.kind === Track.Kind.Video) showVideo(track, participant, false);
      else if (track.kind === Track.Kind.Audio) audioBox.append(track.attach());
    })
    .on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
      if (track.kind === Track.Kind.Video) hideVideo(track, participant);
      else track.detach().forEach((n) => n.remove());
    })
    .on(RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.track && pub.track.kind === Track.Kind.Video) showVideo(pub.track, room.localParticipant, true);
    })
    .on(RoomEvent.LocalTrackUnpublished, (pub) => {
      if (pub.track && pub.track.kind === Track.Kind.Video) hideVideo(pub.track, room.localParticipant);
    })
    .on(RoomEvent.ParticipantConnected, (p) => { tileFor(p.identity, p.name || 'Guest', false); say(`${p.name || 'Someone'} joined.`); })
    .on(RoomEvent.ParticipantDisconnected, (p) => { removeTile(p.identity); removeTile(`${p.identity}:screen`); say(`${p.name || 'Someone'} left.`); })
    .on(RoomEvent.TrackMuted, (pub, p) => { if (pub.kind === Track.Kind.Audio) setMuted(p, true); })
    .on(RoomEvent.TrackUnmuted, (pub, p) => { if (pub.kind === Track.Kind.Audio) setMuted(p, false); })
    .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const ids = new Set(speakers.map((s) => s.identity));
      for (const [key, t] of tiles) t.node.classList.toggle('lk-speaking', ids.has(key));
    })
    .on(RoomEvent.Reconnecting, () => say('Connection lost. Reconnecting…'))
    .on(RoomEvent.Reconnected, () => say('Connected again.'))
    // A failed first connection also fires "Disconnected"; only show "left" after a real join.
    .on(RoomEvent.Disconnected, () => { if (joined) showLeft(); });

  function showLeft() {
    for (const key of [...tiles.keys()]) removeTile(key);
    audioBox.replaceChildren();
    const again = el('button', { type: 'button', class: 'btn btn-light', text: 'Rejoin' });
    again.addEventListener('click', () => location.reload());
    container.replaceChildren(el('div', { class: 'video-placeholder' }, el('div', {},
      el('h2', { class: 'h3', text: 'You have left the lesson' }),
      el('p', { text: 'You can rejoin at any time while the lesson room is open.' }), again)));
  }

  async function toggle(btn, enabled, fn, onText, offText) {
    btn.disabled = true;
    try {
      await fn(enabled);
      btn.setAttribute('aria-pressed', String(!enabled));
      btn.querySelector('span').textContent = enabled ? onText : offText;
      btn.setAttribute('aria-label', btn.querySelector('span').textContent);
    } catch (err) {
      console.error(err);
      say('That did not work. Please check your browser allows this site to use the camera and microphone.');
    }
    btn.disabled = false;
  }

  micBtn.addEventListener('click', () => {
    const on = !room.localParticipant.isMicrophoneEnabled;
    toggle(micBtn, on, (v) => room.localParticipant.setMicrophoneEnabled(v), 'Mute', 'Unmute').then(() => setMuted(room.localParticipant, !on));
  });
  camBtn.addEventListener('click', () => {
    const on = !room.localParticipant.isCameraEnabled;
    toggle(camBtn, on, (v) => room.localParticipant.setCameraEnabled(v), 'Turn camera off', 'Turn camera on');
  });
  shareBtn.addEventListener('click', async () => {
    const on = !room.localParticipant.isScreenShareEnabled;
    shareBtn.disabled = true;
    try {
      await room.localParticipant.setScreenShareEnabled(on, { audio: false });
      shareBtn.setAttribute('aria-pressed', String(on));
      shareBtn.querySelector('span').textContent = on ? 'Stop sharing' : 'Share screen';
    } catch (err) {
      // Cancelling the browser's share picker lands here too.
      console.error(err);
    }
    shareBtn.disabled = false;
  });
  leaveBtn.addEventListener('click', () => room.disconnect());

  joinBtn.addEventListener('click', async () => {
    joinBtn.disabled = true;
    joinBtn.textContent = 'Joining…';
    try {
      await room.connect(serverUrl, token);
      await room.startAudio();
    } catch (err) {
      console.error(err);
      joinBtn.disabled = false;
      joinBtn.textContent = 'Try again';
      lobby.querySelector('p').textContent = 'We could not connect to the lesson. Please check your internet and try again.';
      return;
    }
    joined = true;
    stage.append(grid);
    container.replaceChildren(stage, status, controls, audioBox);
    tileFor(room.localParticipant.identity, room.localParticipant.name || (isTutor ? 'Tutor' : 'Student'), true);
    for (const p of room.remoteParticipants.values()) tileFor(p.identity, p.name || 'Guest', false);
    try {
      await room.localParticipant.enableCameraAndMicrophone();
    } catch (err) {
      console.error(err);
      say('We could not turn on your camera or microphone. Please allow them in your browser settings, then use the buttons below.');
    }
    camBtn.setAttribute('aria-pressed', String(!room.localParticipant.isCameraEnabled));
    if (!room.localParticipant.isCameraEnabled) camBtn.querySelector('span').textContent = 'Turn camera on';
    micBtn.setAttribute('aria-pressed', String(!room.localParticipant.isMicrophoneEnabled));
    if (!room.localParticipant.isMicrophoneEnabled) micBtn.querySelector('span').textContent = 'Unmute';
  });

  // Leave cleanly when the tab closes.
  window.addEventListener('pagehide', () => room.disconnect());
}
