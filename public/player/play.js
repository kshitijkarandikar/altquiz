/* global io, Avatar, Shapes */
// Phone page: join with a name and avatar, then answer with colored buttons.
// The player token is kept in localStorage, so a reload or a locked phone
// reconnects to the same player and keeps the score.

const socket = io();
const app = document.getElementById('app');
const banner = document.getElementById('banner');

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  },
  set(k, v) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {
      /* storage blocked: the player can still play, but not resume */
    }
  },
};

let token = store.get('quiz.token');
let profile = (() => {
  try {
    const p = JSON.parse(store.get('quiz.profile'));
    if (p && typeof p.name === 'string') {
      return { name: p.name, avatar: p.avatar && !Avatar.isBlob(p.avatar) ? p.avatar : Avatar.normalize(p.avatar) };
    }
  } catch (e) {
    /* no saved profile */
  }
  return { name: '', avatar: Avatar.random(), fresh: true };
})();

let mode = 'loading'; // loading, join, game, kicked, replaced
let S = null;
let viewKey = '';
let pending = null; // { qIndex, choice } sent but not yet confirmed by the server
let builderTab = 'st'; // 'st' = style picker, otherwise a part key
let styles = null; // avatar styles from the server, see avatars.js

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const vibrate = (p) => navigator.vibrate && navigator.vibrate(p);

// ---------- connection ----------

socket.on('connect', () => {
  banner.hidden = true;
  if (token) {
    socket.emit('player:resume', { token }, (res) => {
      if (res && res.ok) {
        mode = 'game';
        viewKey = '';
        if (pending) sendAnswer(); // tapped while the connection was down
      } else {
        token = null;
        store.set('quiz.token', null);
        showJoin();
      }
    });
  } else if (mode !== 'join') {
    showJoin();
  }
});

socket.on('disconnect', () => {
  banner.hidden = false;
});

socket.on('state', (s) => {
  S = s;
  if (mode === 'game') renderGame();
});

socket.on('kicked', () => {
  token = null;
  store.set('quiz.token', null);
  mode = 'kicked';
  app.innerHTML = message('&#128075;', 'The host removed you', 'You can join again if that was a mistake.', 'Join again');
  app.querySelector('.big').addEventListener('click', showJoin);
});

socket.on('replaced', () => {
  mode = 'replaced';
  app.innerHTML = message('&#128241;', 'Playing somewhere else', 'You opened the quiz in another tab or on another device.', 'Play here');
  app.querySelector('.big').addEventListener('click', () => {
    socket.emit('player:resume', { token }, (res) => {
      if (res && res.ok) {
        mode = 'game';
        viewKey = '';
      } else showJoin();
    });
  });
});

function message(icon, title, text, button) {
  return `
    <div class="center msg">
      <div class="msg-icon">${icon}</div>
      <h1>${title}</h1>
      <p>${text}</p>
      ${button ? `<button class="big">${button}</button>` : ''}
    </div>`;
}

// ---------- join: name and avatar builder ----------

const BLOB_STYLE = {
  key: 'blob',
  label: 'Blobs',
  parts: Avatar.PARTS.map((p) => ({
    key: p.key,
    label: p.label,
    kind: p.key === 'c' ? 'color' : 'variant',
    values: p.list.map((_, i) => i),
  })),
  sample: { c: 6, s: 0, e: 1, m: 1, h: 2 },
  credit: null,
};

async function loadStyles(tries = 3) {
  if (styles) return;
  try {
    styles = [BLOB_STYLE, ...(await fetch('/avatar-styles.json', { cache: 'no-cache' }).then((r) => r.json())).styles];
  } catch (e) {
    if (tries > 1) {
      await new Promise((r) => setTimeout(r, 1000));
      return loadStyles(tries - 1);
    }
    styles = [BLOB_STYLE];
  }
  const known = styles.some((s) => s.key === (profile.avatar.st || 'blob'));
  if (!known || profile.fresh) profile.avatar = randomAvatar(styles[Math.floor(Math.random() * styles.length)].key);
  delete profile.fresh;
}

const styleOf = (a) => styles.find((s) => s.key === (a.st || 'blob')) || BLOB_STYLE;
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const getPart = (a, key) => (Avatar.isBlob(a) ? a[key] : (a.o || {})[key]);
const withPart = (a, key, v) => (Avatar.isBlob(a) ? { ...a, [key]: v } : { ...a, o: { ...a.o, [key]: v } });

// The look shown on a style's tile. Picking the tile gives exactly this.
const sampleAvatar = (s) => (s.key === 'blob' ? { st: 'blob', ...s.sample } : { st: s.key, o: { ...s.sample } });

function randomAvatar(st) {
  if (st === 'blob') return Avatar.random();
  const style = styles.find((s) => s.key === st);
  const o = {};
  for (const p of style.parts) {
    const real = p.values.filter((v) => v !== 'none');
    o[p.key] = p.optional && Math.random() < 0.35 ? 'none' : pickOne(real);
  }
  return { st, o };
}

function showJoin() {
  mode = 'join';
  document.body.className = '';
  app.innerHTML = '<div class="center"><div class="spinner"></div></div>';
  loadStyles().then(() => {
    if (mode === 'join') drawJoin();
  });
}

function drawJoin() {
  app.innerHTML = `
    <div class="join">
      <div class="brand">Alt<span>Quiz</span></div>
      <div class="preview-wrap">
        <div class="preview" id="preview"></div>
        <button class="dice" id="dice" aria-label="Random look">&#127922;</button>
      </div>
      <div class="tabs" id="tabs"></div>
      <div class="choices" id="choices"></div>
      <div class="credit" id="credit"></div>
      <input id="name" class="name" maxlength="16" placeholder="Your name" autocomplete="off" autocapitalize="words" enterkeyhint="go" value="${esc(profile.name)}">
      <div class="err" id="err"></div>
      <button class="big" id="joinBtn">Join</button>
    </div>`;
  app.querySelector('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    builderTab = b.dataset.k;
    drawBuilder();
  });
  app.querySelector('#choices').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (builderTab === 'st') {
      if (b.dataset.v !== (profile.avatar.st || 'blob')) profile.avatar = sampleAvatar(styles.find((s) => s.key === b.dataset.v));
    } else {
      const part = styleOf(profile.avatar).parts.find((p) => p.key === builderTab);
      const v = part.values[Number(b.dataset.i)];
      profile.avatar = withPart(profile.avatar, builderTab, v);
    }
    drawBuilder();
  });
  app.querySelector('#dice').addEventListener('click', () => {
    profile.avatar = randomAvatar(profile.avatar.st || 'blob');
    drawBuilder(true);
  });
  app.querySelector('#name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });
  app.querySelector('#joinBtn').addEventListener('click', join);
  drawBuilder();
}

function drawBuilder(spin) {
  const a = profile.avatar;
  const style = styleOf(a);
  const preview = document.getElementById('preview');
  preview.innerHTML = Avatar.html(a);
  if (spin) {
    preview.classList.remove('spin');
    void preview.offsetWidth;
    preview.classList.add('spin');
  }
  if (builderTab !== 'st' && !style.parts.some((p) => p.key === builderTab)) builderTab = 'st';
  const tabs = [{ key: 'st', label: 'Style' }, ...style.parts];
  document.getElementById('tabs').innerHTML = tabs
    .map((t) => `<button data-k="${t.key}" class="${t.key === builderTab ? 'on' : ''}">${esc(t.label)}</button>`)
    .join('');
  const on = document.querySelector('#tabs .on');
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const choices = document.getElementById('choices');
  if (builderTab === 'st') {
    choices.className = 'choices styles';
    choices.innerHTML = styles
      .map((s) => {
        const img = Avatar.html(s.key === style.key ? a : sampleAvatar(s));
        return `<button class="choice${s.key === style.key ? ' on' : ''}" data-v="${s.key}">${img}<span>${esc(s.label)}</span></button>`;
      })
      .join('');
  } else {
    const part = style.parts.find((p) => p.key === builderTab);
    const cur = getPart(a, part.key);
    choices.className = `choices${part.kind === 'color' ? ' colors' : ''}`;
    choices.innerHTML = part.values
      .map((v, i) => {
        const sel = v === cur ? ' on' : '';
        if (part.kind === 'color') {
          const bg = style.key === 'blob' ? Avatar.COLORS[v] : `#${v}`;
          return `<button class="swatch${sel}" data-i="${i}" style="background:${bg}" aria-label="Color ${i + 1}"></button>`;
        }
        return `<button class="choice${sel}" data-i="${i}" aria-label="${esc(String(v))}">${Avatar.html(withPart(a, part.key, v))}</button>`;
      })
      .join('');
  }
  const c = style.credit;
  document.getElementById('credit').innerHTML = c
    ? `Art: ${c.source ? `<a href="${esc(c.source)}" target="_blank" rel="noopener">${esc(c.title)}</a>` : esc(c.title)} by ${esc(c.creator)}, ${
        c.licenseUrl ? `<a href="${esc(c.licenseUrl)}" target="_blank" rel="noopener">${esc(c.license)}</a>` : esc(c.license)
      }`
    : '';
}

const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

function join() {
  const nameEl = document.getElementById('name');
  const err = document.getElementById('err');
  const name = nameEl.value.replace(/\s+/g, ' ').trim();
  if (!name) {
    err.textContent = 'Pick a name first.';
    nameEl.focus();
    return;
  }
  const btn = document.getElementById('joinBtn');
  btn.disabled = true;
  err.textContent = '';
  profile.name = name;
  store.set('quiz.profile', JSON.stringify(profile));
  // Saved before the reply, so a reload while joining finds the same player.
  const joinToken = newToken();
  store.set('quiz.token', joinToken);
  sendJoin({ name, avatar: profile.avatar, token: joinToken }, btn, err, nameEl);
}

// Sends the join until the server replies. The token makes repeats harmless.
function sendJoin(data, btn, err, nameEl, wait = 4000) {
  socket.timeout(wait).emit('player:join', data, (lost, res) => {
    if (lost) {
      if (!btn.isConnected) return; // the join screen is gone
      err.textContent = 'Slow connection. Still trying to join...';
      return sendJoin(data, btn, err, nameEl, Math.min(wait * 2, 30000));
    }
    btn.disabled = false;
    if (!res || !res.ok) {
      store.set('quiz.token', null);
      err.textContent = (res && res.error) || 'Could not join. Try again.';
      return;
    }
    token = res.token;
    store.set('quiz.token', token);
    mode = 'game';
    viewKey = '';
    nameEl.blur();
    if (S) renderGame();
  });
}

function leaveAndEdit() {
  socket.emit('player:leave');
  token = null;
  store.set('quiz.token', null);
  showJoin();
}

// ---------- game ----------

function renderGame() {
  const s = S;
  const me = s.me;
  if (pending && pending.qIndex !== s.qIndex) pending = null;
  const chosen = s.answered !== null ? s.answered : pending ? pending.choice : null;
  const key = [s.state, s.qIndex, chosen, s.state === 'lobby' || s.state === 'idle' ? me.playerCount : '', me.score].join('|');
  if (key === viewKey) return;
  const prevState = viewKey.split('|')[0];
  viewKey = key;

  document.body.className = `st-${s.state}`;
  const head = `
    <header class="bar">
      <div class="me">${Avatar.html(me.avatar)}<span>${esc(me.name)}</span></div>
      <div class="score">${fmt(me.score)}</div>
    </header>`;

  if (s.state === 'idle' || s.state === 'lobby') {
    app.innerHTML = `${head}
      <div class="center waiting">
        <div class="big-av bounce">${Avatar.html(me.avatar)}</div>
        <h1>You're in!</h1>
        <p>${s.state === 'lobby' ? `See your name on the TV?<br><b>${esc(s.title)}</b> starts soon.` : 'Waiting for the host to pick a quiz.'}</p>
        <p class="small">${me.playerCount} player${me.playerCount === 1 ? '' : 's'} joined</p>
        <button class="link" id="edit">Change name or look</button>
      </div>`;
    app.querySelector('#edit').addEventListener('click', leaveAndEdit);
    return;
  }

  if (s.state === 'countdown') {
    app.innerHTML = `${head}
      <div class="center">
        <div class="pill">Question ${s.qIndex + 1} of ${s.total}</div>
        <h1 class="ready">Get ready!</h1>
        <div class="spinner"></div>
      </div>`;
    return;
  }

  if (s.state === 'question') {
    if (chosen !== null) {
      app.innerHTML = `${head}
        <div class="center">
          <div class="chosen" style="background:${Shapes.COLORS[chosen]}">${Shapes.svg(chosen)}</div>
          <h1>Answer locked in</h1>
          <p>Fingers crossed! Look at the TV.</p>
        </div>`;
      return;
    }
    if (s.remainingMs <= 0) {
      app.innerHTML = `${head}${message('&#9203;', "Time's up", 'Get ready for the next question.')}`;
      return;
    }
    const n = s.optionCount;
    app.innerHTML = `${head}
      <div class="answer-grid n${n}">
        ${Array.from({ length: n }, (_, i) => `<button class="ans" data-i="${i}" style="background:${Shapes.COLORS[i]}" aria-label="${Shapes.NAMES[i]}">${Shapes.svg(i)}</button>`).join('')}
      </div>`;
    app.querySelectorAll('.ans').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.i))));
    return;
  }

  if (s.state === 'reveal' || s.state === 'leaderboard') {
    const r = me.lastResult;
    const info = {
      correct: ['&#10003;', 'Correct!', `+${fmt(me.lastPoints)} points`],
      wrong: ['&#10007;', 'Not this time', 'No points for this one'],
      none: ['&#9203;', "Time's up", 'No answer, no points'],
    }[r] || ['&#128075;', 'Welcome!', 'You joined mid-quiz. Next question coming up.'];
    document.body.className = `st-${s.state} res-${r || 'new'}`;
    app.innerHTML = `${head}
      <div class="center result">
        <div class="res-icon">${info[0]}</div>
        <h1>${info[1]}</h1>
        <p class="res-points">${info[2]}</p>
        ${r === 'correct' && me.streak >= 2 ? `<div class="pill streak">&#128293; ${me.streak} in a row</div>` : ''}
        <div class="rank-card">
          <div>You are <b>${ordinal(me.rank)}</b> of ${me.playerCount}</div>
          <div class="small">${fmt(me.score)} points</div>
        </div>
      </div>`;
    if (prevState === 'question') vibrate(r === 'correct' ? [60, 40, 60] : [250]);
    return;
  }

  if (s.state === 'podium') {
    const medal = { 1: '&#129351;', 2: '&#129352;', 3: '&#129353;' }[me.rank] || '&#127881;';
    document.body.className = `st-podium${me.rank <= 3 ? ' top3' : ''}`;
    app.innerHTML = `${head}
      <div class="center result">
        <div class="res-icon medal">${medal}</div>
        <h1>You finished ${ordinal(me.rank)}</h1>
        <p>out of ${me.playerCount} player${me.playerCount === 1 ? '' : 's'}</p>
        <div class="rank-card">
          <div><b>${fmt(me.score)}</b> points</div>
          <div class="small">${me.correctCount} of ${s.total} answers right</div>
        </div>
        <p class="small">Thanks for playing!</p>
      </div>`;
    if (prevState !== 'podium') vibrate([80, 60, 80, 60, 200]);
  }
}

function answer(choice) {
  if (!S || S.state !== 'question') return;
  const qIndex = S.qIndex;
  pending = { qIndex, choice };
  vibrate(30);
  renderGame();
  sendAnswer();
}

// Sends the tapped answer until the server replies or the question changes.
function sendAnswer(wait = 3000) {
  const mine = pending;
  const { qIndex, choice } = mine;
  socket.timeout(wait).emit('player:answer', { qIndex, choice }, (lost, res) => {
    if (pending !== mine) return;
    if (lost) {
      // After a disconnect the answer is sent again once the player is resumed.
      if (socket.connected && mode === 'game' && S.state === 'question' && S.qIndex === qIndex) sendAnswer(wait * 2);
      return;
    }
    if (res && res.ok) return;
    pending = null;
    viewKey = '';
    if (S && S.state === 'question' && S.qIndex === qIndex && S.answered === null) {
      app.innerHTML = message('&#9203;', 'Too late', 'That answer came in after the timer.');
    }
  });
}
