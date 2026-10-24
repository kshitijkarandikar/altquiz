/* global io, Avatar, Shapes, Sound */
// Host screen: runs on the laptop and is cast to the TV. The server owns the
// game; this page renders whatever state the server sends.

const socket = io();
const app = document.getElementById('app');
const controls = document.getElementById('controls');
const toastEl = document.getElementById('toast');

let S = null; // latest state from the server
let screenKey = '';
let deadline = 0; // Date.now() value when the current timer runs out
let timerInterval = null;
let lastSecond = null;
let screenTimers = [];
let controlsHidden = false;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const imgSrc = (p) => (!p ? '' : /^(https?:|data:)/i.test(p) ? p : `/media?path=${encodeURIComponent(p)}`);
const later = (ms, fn) => screenTimers.push(setTimeout(fn, ms));

socket.on('connect', () => socket.emit('host:hello'));
socket.on('disconnect', () => toast('Lost the connection to the quiz server. Retrying...'));
socket.on('state', (s) => {
  S = s;
  deadline = Date.now() + s.remainingMs;
  render();
});

function cmd(action, extra = {}) {
  Sound.unlock();
  socket.emit('host:cmd', { action, ...extra }, (res) => {
    if (!res || !res.ok) toast((res && res.error) || 'Something went wrong.');
  });
}

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 4000);
}

// ---------- rendering ----------

function render() {
  const key = `${S.state}|${S.qIndex}|${S.quizId}`;
  if (key !== screenKey) {
    screenKey = key;
    enter();
  } else {
    update();
  }
  renderControls();
}

function enter() {
  clearInterval(timerInterval);
  screenTimers.forEach(clearTimeout);
  screenTimers = [];
  const screens = {
    idle: enterIdle,
    lobby: enterLobby,
    countdown: enterCountdown,
    question: enterQuestion,
    reveal: enterReveal,
    leaderboard: enterLeaderboard,
    podium: enterPodium,
  };
  (screens[S.state] || enterIdle)();
  syncMusic();
}

function update() {
  if (S.state === 'lobby') updateLobby(false);
  if (S.state === 'question' || S.state === 'reveal') {
    const el = document.getElementById('acount');
    if (el) el.textContent = S.answered;
  }
}

function syncMusic() {
  const song = { idle: 'lobby', lobby: 'lobby', question: 'question', leaderboard: 'lobby' }[S.state];
  if (song) Sound.music(song);
  else Sound.stopMusic();
}

// ---------- idle: pick a quiz ----------

async function enterIdle() {
  const key = screenKey;
  app.innerHTML = `
    <div class="screen idle">
      <header class="idle-head">
        <div class="logo">Quiz<span>Cast</span></div>
        <p>Pick a quiz to open the lobby.</p>
      </header>
      <div class="quiz-grid" id="quizGrid"><div class="muted">Loading quizzes...</div></div>
    </div>`;
  let list = [];
  try {
    list = await fetch('/api/quizzes').then((r) => r.json());
  } catch (e) {
    toast('Could not load the quiz list.');
  }
  if (key !== screenKey) return;
  const cards = list.map((q) => {
    const bad = q.errors && q.errors.length;
    return `
      <button class="quiz-card" data-id="${esc(q.id)}" ${bad ? 'disabled' : ''}>
        <div class="quiz-thumb" ${q.image ? `style="background-image:url('${esc(imgSrc(q.image))}')"` : ''}></div>
        <div class="quiz-info">
          <div class="quiz-title">${esc(q.title)}</div>
          <div class="quiz-meta">${bad ? esc(q.errors[0]) : `${q.count} question${q.count === 1 ? '' : 's'}`}</div>
        </div>
      </button>`;
  });
  cards.push(`<a class="quiz-card new" href="/editor/" target="_blank"><div class="plus">+</div><div class="quiz-title">Create or edit quizzes</div></a>`);
  const grid = document.getElementById('quizGrid');
  grid.innerHTML = cards.join('');
  grid.querySelectorAll('button.quiz-card').forEach((b) => b.addEventListener('click', () => cmd('load', { id: b.dataset.id })));
}

// ---------- lobby ----------

async function enterLobby() {
  app.innerHTML = `
    <div class="screen lobby">
      <div class="lobby-join">
        <div class="join-card">
          <div class="join-step">Scan to join</div>
          <img id="qr" class="qr" alt="QR code to join">
          <div class="join-url" id="joinUrl">${esc(S.joinUrl)}</div>
          <div class="join-note">Same wifi as the TV</div>
        </div>
      </div>
      <div class="lobby-main">
        <h1 class="lobby-title">${esc(S.title)}</h1>
        <div class="lobby-meta">${S.total} question${S.total === 1 ? '' : 's'}</div>
        <div class="player-count"><b id="pcount">0</b> <span id="plabel">players</span></div>
        <div class="player-grid" id="pgrid"></div>
        <div class="lobby-empty" id="pempty">Waiting for players...</div>
      </div>
    </div>`;
  updateLobby(true);
  try {
    const info = await fetch('/api/join-info').then((r) => r.json());
    const qr = document.getElementById('qr');
    if (qr) {
      qr.src = info.qr;
      document.getElementById('joinUrl').textContent = info.url.replace(/^http:\/\//, '').replace(/\/$/, '');
    }
  } catch (e) {
    toast('Could not make the QR code.');
  }
}

function updateLobby(initial) {
  const grid = document.getElementById('pgrid');
  if (!grid) return;
  const ids = new Set(S.players.map((p) => p.id));
  grid.querySelectorAll('.ptile').forEach((t) => {
    if (!ids.has(t.dataset.id)) t.remove();
  });
  for (const p of S.players) {
    let tile = grid.querySelector(`.ptile[data-id="${p.id}"]`);
    if (!tile) {
      tile = document.createElement('button');
      tile.className = `ptile${initial ? '' : ' pop'}`;
      tile.dataset.id = p.id;
      tile.title = 'Click to remove this player';
      tile.innerHTML = `${Avatar.html(p.avatar)}<span class="pname">${esc(p.name)}</span>`;
      tile.addEventListener('click', () => {
        if (confirm(`Remove ${p.name} from the game?`)) cmd('kick', { id: p.id });
      });
      grid.appendChild(tile);
      if (!initial) Sound.play('pop');
    }
    tile.classList.toggle('offline', !p.connected);
  }
  const n = S.players.length;
  document.getElementById('pcount').textContent = n;
  document.getElementById('plabel').textContent = n === 1 ? 'player' : 'players';
  document.getElementById('pempty').hidden = n > 0;
}

// ---------- countdown ----------

function enterCountdown() {
  const q = S.question;
  app.innerHTML = `
    <div class="screen countdown">
      <div class="cd-count">Question ${S.qIndex + 1} of ${S.total}</div>
      <h1 class="cd-text">${esc(q.question)}</h1>
      <div class="cd-bar"><div style="animation-duration:${S.remainingMs}ms"></div></div>
    </div>`;
  Sound.play('whoosh');
}

// ---------- question and reveal ----------

function questionLayout(reveal) {
  const q = S.question;
  const opts = q.options
    .map((o, i) => {
      const cls = reveal ? (i === q.correct ? 'right' : 'dim') : '';
      return `
        <div class="opt ${cls}" style="--c:${Shapes.COLORS[i]}">
          ${Shapes.svg(i)}
          <span class="opt-text">${esc(o)}</span>
          ${reveal && i === q.correct ? '<span class="opt-mark">&#10003;</span>' : ''}
        </div>`;
    })
    .join('');
  const center = reveal
    ? bars(q)
    : q.image
      ? `<img class="q-img" src="${esc(imgSrc(q.image))}" alt="" onerror="this.remove()">`
      : '';
  const left = reveal
    ? '<div class="side-label">Answers<br>are in</div>'
    : `<div class="timer" id="timer">
         <svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="45"/><circle class="ring" id="ring" cx="50" cy="50" r="45"/></svg>
         <span id="tnum"></span>
       </div>`;
  return `
    <div class="screen qscreen${reveal ? ' is-reveal' : ''}">
      <div class="q-top">
        <div class="q-count">${S.qIndex + 1} / ${S.total}</div>
        <h1 class="q-text">${esc(q.question)}</h1>
      </div>
      <div class="q-mid">
        <div class="q-side">${left}</div>
        <div class="q-center">${center}</div>
        <div class="q-side"><div class="answers"><b id="acount">${S.answered}</b><span>answer${S.answered === 1 ? '' : 's'}</span></div></div>
      </div>
      <div class="opts n${q.options.length}">${opts}</div>
    </div>`;
}

function bars(q) {
  const max = Math.max(1, ...S.counts);
  return `<div class="bars">${S.counts
    .map(
      (c, i) => `
      <div class="bar${i === q.correct ? ' right' : ''}" style="--c:${Shapes.COLORS[i]};--h:${c / max}">
        <div class="bar-num">${c}</div>
        <div class="bar-fill"></div>
        <div class="bar-label">${Shapes.svg(i)}${i === q.correct ? '<span>&#10003;</span>' : ''}</div>
      </div>`
    )
    .join('')}</div>`;
}

function enterQuestion() {
  app.innerHTML = questionLayout(false);
  lastSecond = null;
  Sound.play('go');
  tickTimer();
  timerInterval = setInterval(tickTimer, 100);
}

function tickTimer() {
  const total = S.question.time * 1000;
  const left = Math.max(0, deadline - Date.now());
  const sec = Math.ceil(left / 1000);
  const num = document.getElementById('tnum');
  const ring = document.getElementById('ring');
  if (!num || !ring) return;
  num.textContent = sec;
  ring.style.strokeDashoffset = String(283 * (1 - left / total));
  document.getElementById('timer').classList.toggle('urgent', sec <= 5);
  if (sec !== lastSecond && sec > 0 && sec <= 5) Sound.play('tick', sec <= 3);
  lastSecond = sec;
  if (left <= 0) clearInterval(timerInterval);
}

function enterReveal() {
  app.innerHTML = questionLayout(true);
  Sound.play('reveal');
}

// ---------- leaderboard ----------

function enterLeaderboard() {
  const last = S.qIndex + 1 >= S.total;
  const rows = S.leaderboard
    .map((p, i) => {
      const move = p.prevRank ? p.prevRank - p.rank : 0;
      return `
        <div class="lb-row" style="--d:${i * 110}ms">
          <div class="lb-rank">${p.rank}</div>
          ${Avatar.html(p.avatar, 'avatar lb-av')}
          <div class="lb-name">${esc(p.name)}${p.streak >= 2 ? `<span class="streak">&#128293; ${p.streak}</span>` : ''}</div>
          <div class="lb-move ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? `&#9650; ${move}` : move < 0 ? `&#9660; ${-move}` : ''}</div>
          <div class="lb-delta">${p.lastPoints ? `+${fmt(p.lastPoints)}` : ''}</div>
          <div class="lb-score" data-from="${p.score - p.lastPoints}" data-to="${p.score}">${fmt(p.score - p.lastPoints)}</div>
        </div>`;
    })
    .join('');
  app.innerHTML = `
    <div class="screen lb">
      <h1 class="lb-title">Top 5</h1>
      <div class="lb-sub">${last ? 'After the last question' : `After question ${S.qIndex + 1} of ${S.total}`}</div>
      <div class="lb-list">${rows || '<div class="muted">No players</div>'}</div>
    </div>`;
  Sound.play('whoosh');
  later(700, () => countUp(document.querySelectorAll('.lb-score'), 1000));
}

function countUp(els, ms) {
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    els.forEach((el) => {
      const from = Number(el.dataset.from);
      const to = Number(el.dataset.to);
      el.textContent = fmt(Math.round(from + (to - from) * e));
    });
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- podium ----------

function enterPodium() {
  const top = S.leaderboard;
  const place = (p, n) =>
    p
      ? `<div class="pod pod${n}">
          <div class="pod-player">
            ${n === 1 ? '<div class="crown">&#128081;</div>' : ''}
            ${Avatar.html(p.avatar, 'avatar pod-av')}
            <div class="pod-name">${esc(p.name)}</div>
            <div class="pod-score">${fmt(p.score)}</div>
            <div class="pod-stats">${p.correctCount} of ${S.total} right</div>
          </div>
          <div class="pod-block"><span>${n}</span></div>
        </div>`
      : `<div class="pod pod${n} empty"><div class="pod-block"><span>${n}</span></div></div>`;
  const rest = top
    .slice(3)
    .map((p) => `<div class="rest-row"><b>${p.rank}</b>${Avatar.html(p.avatar, 'avatar rest-av')}<span>${esc(p.name)}</span><em>${fmt(p.score)}</em></div>`)
    .join('');
  app.innerHTML = `
    <div class="screen podium">
      <h1 class="pod-title">${esc(S.title)}</h1>
      <div class="pod-stage">${place(top[1], 2)}${place(top[0], 1)}${place(top[2], 3)}</div>
      <div class="pod-rest">${rest}</div>
      <canvas id="confetti"></canvas>
    </div>`;
  const show = (sel) => {
    const el = document.querySelector(sel);
    if (el) el.classList.add('show');
  };
  Sound.play('drumroll', 3.4);
  later(700, () => {
    show('.pod3');
    if (top[2]) Sound.play('medal', 64);
  });
  later(2000, () => {
    show('.pod2');
    if (top[1]) Sound.play('medal', 67);
  });
  later(3600, () => {
    show('.pod1');
    Sound.play('fanfare');
    confetti(document.getElementById('confetti'));
  });
  later(4600, () => show('.pod-rest'));
}

function confetti(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#ffd43b', '#ff6b6b', '#4dabf7', '#69db7c', '#f783ac', '#ffffff', '#9775fa'];
  const parts = Array.from({ length: 260 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.3,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 16,
    vy: -Math.random() * 16 - 6,
    w: 6 + Math.random() * 8,
    h: 8 + Math.random() * 10,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  const frame = (now) => {
    if (!canvas.isConnected) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      ctx.restore();
    }
    if (now - start < 7000) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  };
  requestAnimationFrame(frame);
}

// ---------- controls ----------

function primaryAction() {
  if (!S) return null;
  const last = S.qIndex + 1 >= S.total;
  switch (S.state) {
    case 'lobby':
      return { action: 'next', label: 'Start quiz', disabled: !S.players.length };
    case 'countdown':
      return { action: 'next', label: 'Skip' };
    case 'question':
      return { action: 'next', label: 'End question' };
    case 'reveal':
      return { action: 'next', label: 'Show top 5' };
    case 'leaderboard':
      return { action: 'next', label: last ? 'Final results' : 'Next question' };
    case 'podium':
      return { action: 'again', label: 'Play again' };
    default:
      return null;
  }
}

function renderControls() {
  const p = primaryAction();
  const extra = [];
  if (S.state === 'lobby' || S.state === 'podium') extra.push({ action: 'idle', label: S.state === 'lobby' ? 'Change quiz' : 'Other quiz' });
  if (['countdown', 'question', 'reveal', 'leaderboard'].includes(S.state)) extra.push({ action: 'idle', label: 'Stop quiz', confirm: 'Stop this quiz and go back to the quiz list?' });
  controls.hidden = controlsHidden;
  controls.innerHTML = `
    ${extra.map((b, i) => `<button class="ctl ghost" data-extra="${i}">${b.label}</button>`).join('')}
    <button class="ctl icon" id="muteBtn" title="Sound on or off (M)">${Sound.isMuted() ? '&#128263;' : '&#128266;'}</button>
    <button class="ctl icon" id="fsBtn" title="Full screen (F)">&#x26F6;</button>
    ${p ? `<button class="ctl primary" id="primaryBtn" ${p.disabled ? 'disabled' : ''}>${p.label} <kbd>Space</kbd></button>` : ''}`;
  controls.querySelectorAll('[data-extra]').forEach((b) =>
    b.addEventListener('click', () => {
      const x = extra[Number(b.dataset.extra)];
      if (!x.confirm || confirm(x.confirm)) cmd(x.action);
    })
  );
  document.getElementById('muteBtn').addEventListener('click', toggleMute);
  document.getElementById('fsBtn').addEventListener('click', toggleFullscreen);
  const pb = document.getElementById('primaryBtn');
  if (pb) pb.addEventListener('click', () => cmd(p.action));
}

function toggleMute() {
  Sound.unlock();
  Sound.setMuted(!Sound.isMuted());
  renderControls();
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  Sound.unlock();
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter' || k === 'arrowright') {
    const p = primaryAction();
    if (p && !p.disabled) cmd(p.action);
    e.preventDefault();
  } else if (k === 'm') toggleMute();
  else if (k === 'f') toggleFullscreen();
  else if (k === 'h') {
    controlsHidden = !controlsHidden;
    controls.hidden = controlsHidden;
  }
});

// The first click or key press allows the browser to play sound.
document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });

// Keep focus off the control buttons, so Space never "clicks" a focused button.
controls.addEventListener('mousedown', (e) => e.preventDefault());
