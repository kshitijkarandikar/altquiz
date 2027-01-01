'use strict';

// AltQuiz server: serves the host screen (laptop, cast to the TV), the
// player page (phones) and the quiz editor, and runs the live game over
// socket.io. The game state lives here, so pages can reload and reconnect.

const express = require('express');
const compression = require('compression');
const http = require('http');
const net = require('net');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const avatars = require('./avatars');

const PORT = Number(process.env.PORT) || 3000;
// Playing over the internet (scripts/start-online.js): the public address, and
// the extra port the tunnel connects to.
const PUBLIC_URL = process.env.PUBLIC_URL || '';
const TUNNEL_PORT = Number(process.env.TUNNEL_PORT) || 0;
const QUIZ_DIR = path.join(__dirname, 'quizzes');
const IMAGE_DIR = path.join(QUIZ_DIR, 'images');
const PUBLIC_DIR = path.join(__dirname, 'public');

const COUNTDOWN_MS = 3000; // "get ready" screen before the options appear
const GRACE_MS = 300; // late answers still count, to cover network delay
const AWAY_MS = 8000; // how long a question waits for a phone that lost its connection
const MAX_NAME = 16;
const MAX_PLAYERS = 100;
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif']);
const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

fs.mkdirSync(IMAGE_DIR, { recursive: true });

// ---------- network ----------

function ownAddresses() {
  const set = new Set(['127.0.0.1', '::1']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) set.add(n.address);
  }
  return set;
}

// Host pages and the host socket only work from the laptop running the server.
function isLocal(addr) {
  return ownAddresses().has(String(addr || '').replace(/^::ffff:/, ''));
}

// Tunnel traffic also comes from this laptop's own address, so the address alone
// is not enough: refuse the tunnel port, and anything a proxy passed on.
const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'forwarded'];
function isHostRequest(req) {
  if (req.socket.viaTunnel) return false;
  if (PROXY_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
  return isLocal(req.socket.remoteAddress);
}

function lanAddress() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const prefer = ['en0', 'en1', 'eth0', 'wlan0'];
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) found.push({ name, address: n.address });
    }
  }
  const rank = (name) => (prefer.includes(name) ? prefer.indexOf(name) : prefer.length);
  found.sort((a, b) => rank(a.name) - rank(b.name));
  return found[0] ? found[0].address : 'localhost';
}

function joinUrl() {
  if (PUBLIC_URL) return PUBLIC_URL;
  return `http://${lanAddress()}:${PORT}/`;
}

// ---------- quiz files ----------

function quizPath(id) {
  if (!ID_RE.test(id)) throw new Error('Bad quiz id');
  return path.join(QUIZ_DIR, `${id}.json`);
}

function readQuiz(id) {
  return JSON.parse(fs.readFileSync(quizPath(id), 'utf8'));
}

function validateQuiz(input) {
  const errors = [];
  const quiz = { title: String(input?.title ?? '').trim(), questions: [] };
  if (!quiz.title) errors.push('The quiz needs a title.');
  const list = Array.isArray(input?.questions) ? input.questions : [];
  if (!list.length) errors.push('The quiz needs at least one question.');
  list.forEach((q, i) => {
    const n = i + 1;
    const question = String(q?.question ?? '').trim();
    const options = Array.isArray(q?.options) ? q.options.map((o) => String(o ?? '').trim()) : [];
    const correct = Number(q?.correct);
    const time = Number(q?.time);
    const image = String(q?.image ?? '').trim();
    if (!question) errors.push(`Question ${n}: the question text is empty.`);
    if (options.length !== 2 && options.length !== 4) errors.push(`Question ${n}: needs 2 or 4 options.`);
    else if (options.some((o) => !o)) errors.push(`Question ${n}: an option is empty.`);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      errors.push(`Question ${n}: "correct" must be the position of the right option, counting from 0.`);
    }
    if (!Number.isFinite(time) || time < 5 || time > 240) errors.push(`Question ${n}: "time" must be 5 to 240 seconds.`);
    const out = { question, options, correct, time };
    if (image) out.image = image;
    quiz.questions.push(out);
  });
  return { quiz, errors };
}

function listQuizzes() {
  return fs
    .readdirSync(QUIZ_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const id = f.slice(0, -5);
      try {
        const q = JSON.parse(fs.readFileSync(path.join(QUIZ_DIR, f), 'utf8'));
        const questions = Array.isArray(q.questions) ? q.questions : [];
        return {
          id,
          title: q.title || id,
          count: questions.length,
          image: (questions.find((x) => x.image) || {}).image || '',
          errors: validateQuiz(q).errors,
        };
      } catch (e) {
        return { id, title: id, count: 0, image: '', errors: [`Not valid JSON: ${e.message}`] };
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

// Image paths are relative to quizzes/, or absolute, or start with ~/.
function resolveLocalImage(p) {
  if (!p) return null;
  const expanded = p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
  const full = path.isAbsolute(expanded) ? expanded : path.resolve(QUIZ_DIR, expanded);
  return IMAGE_EXT.has(path.extname(full).toLowerCase()) ? full : null;
}

// ---------- game ----------

const game = {
  quizId: null,
  quiz: null,
  state: 'idle', // idle, lobby, countdown, question, reveal, leaderboard, podium
  qIndex: -1,
  startAt: 0,
  endAt: 0,
  answers: new Map(), // playerId -> { choice, ms, correct, points }
  prevRanks: new Map(),
  timer: null,
};
const players = new Map(); // id -> player
const byToken = new Map(); // token -> id

function currentQuestion() {
  return game.quiz && game.qIndex >= 0 ? game.quiz.questions[game.qIndex] : null;
}

function sortedPlayers() {
  return [...players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
}

function rankMap() {
  const m = new Map();
  sortedPlayers().forEach((p, i) => m.set(p.id, i + 1));
  return m;
}

function clearTimer() {
  if (game.timer) clearTimeout(game.timer);
  game.timer = null;
}

function resetScore(p) {
  Object.assign(p, { score: 0, lastPoints: 0, lastResult: null, streak: 0, correctCount: 0 });
}

function removePlayer(id) {
  const p = players.get(id);
  if (!p) return;
  players.delete(id);
  byToken.delete(p.token);
  game.answers.delete(id);
}

function loadQuiz(id) {
  const { quiz, errors } = validateQuiz(readQuiz(id));
  if (errors.length) throw new Error(errors.join(' '));
  clearTimer();
  Object.assign(game, { quizId: id, quiz, state: 'lobby', qIndex: -1, answers: new Map(), prevRanks: new Map() });
  for (const p of [...players.values()]) {
    if (p.connected) resetScore(p);
    else removePlayer(p.id);
  }
}

function backToIdle() {
  clearTimer();
  Object.assign(game, { quizId: null, quiz: null, state: 'idle', qIndex: -1, answers: new Map(), prevRanks: new Map() });
  for (const p of [...players.values()]) {
    if (p.connected) resetScore(p);
    else removePlayer(p.id);
  }
}

function startQuestion(i) {
  clearTimer();
  game.qIndex = i;
  game.answers = new Map();
  game.state = 'countdown';
  game.endAt = Date.now() + COUNTDOWN_MS;
  game.timer = setTimeout(() => {
    openQuestion();
    broadcast();
  }, COUNTDOWN_MS);
}

function openQuestion() {
  clearTimer();
  const q = currentQuestion();
  game.state = 'question';
  game.startAt = Date.now();
  game.endAt = game.startAt + q.time * 1000;
  game.timer = setTimeout(() => {
    endQuestion();
    broadcast();
  }, q.time * 1000 + GRACE_MS);
}

function endQuestion() {
  if (game.state !== 'question') return;
  clearTimer();
  // Before the first question everyone has 0 points, so there is no rank to move from.
  game.prevRanks = game.qIndex === 0 ? new Map() : rankMap();
  for (const p of players.values()) {
    const a = game.answers.get(p.id);
    if (a && a.correct) {
      p.score += a.points;
      p.lastPoints = a.points;
      p.streak += 1;
      p.correctCount += 1;
      p.lastResult = 'correct';
    } else {
      p.lastPoints = 0;
      p.streak = 0;
      p.lastResult = a ? 'wrong' : 'none';
    }
  }
  game.state = 'reveal';
}

// Ends the question early once every player has answered. Someone who just
// dropped off gets AWAY_MS to come back before the question goes on without them.
function endIfAllAnswered() {
  if (game.state !== 'question') return;
  const active = [...players.values()].filter((p) => p.connected || Date.now() - p.leftAt < AWAY_MS);
  if (active.length && active.every((p) => game.answers.has(p.id))) endQuestion();
}

// Kahoot-style: a correct answer is worth 1000 points when instant,
// dropping linearly to 500 at the last moment. Wrong or no answer is 0.
function pointsFor(ms, timeMs) {
  return Math.round(1000 * (1 - Math.min(Math.max(ms, 0), timeMs) / timeMs / 2));
}

function submitAnswer(p, qIndex, choice) {
  const q = currentQuestion();
  if (game.state !== 'question' || qIndex !== game.qIndex || game.answers.has(p.id)) return false;
  if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return false;
  const now = Date.now();
  if (now > game.endAt + GRACE_MS) return false;
  const ms = now - game.startAt;
  const correct = choice === q.correct;
  game.answers.set(p.id, { choice, ms, correct, points: correct ? pointsFor(ms, q.time * 1000) : 0 });
  endIfAllAnswered();
  return true;
}

function next() {
  switch (game.state) {
    case 'lobby':
      if (!players.size) throw new Error('Nobody has joined yet.');
      startQuestion(0);
      break;
    case 'countdown':
      openQuestion();
      break;
    case 'question':
      endQuestion();
      break;
    case 'reveal':
      game.state = 'leaderboard';
      break;
    case 'leaderboard':
      if (game.qIndex + 1 < game.quiz.questions.length) startQuestion(game.qIndex + 1);
      else game.state = 'podium';
      break;
    default:
      break;
  }
}

const SHOW_ANSWER = new Set(['reveal', 'leaderboard', 'podium']);

function publicPlayer(p) {
  return { id: p.id, name: p.name, avatar: p.avatar, score: p.score, connected: p.connected };
}

function hostState() {
  const q = currentQuestion();
  const s = {
    state: game.state,
    quizId: game.quizId,
    title: game.quiz ? game.quiz.title : '',
    total: game.quiz ? game.quiz.questions.length : 0,
    qIndex: game.qIndex,
    remainingMs: Math.max(0, game.endAt - Date.now()),
    players: sortedPlayers().map(publicPlayer),
    answered: game.answers.size,
    joinUrl: joinUrl(),
  };
  if (q) {
    s.question = { question: q.question, options: q.options, time: q.time, image: q.image || '' };
    if (SHOW_ANSWER.has(game.state)) {
      s.question.correct = q.correct;
      s.counts = q.options.map((_, i) => [...game.answers.values()].filter((a) => a.choice === i).length);
    }
  }
  if (game.state === 'leaderboard' || game.state === 'podium') {
    s.leaderboard = sortedPlayers()
      .slice(0, game.state === 'podium' ? 10 : 5)
      .map((p, i) => ({
        ...publicPlayer(p),
        rank: i + 1,
        prevRank: game.prevRanks.get(p.id) || null,
        lastPoints: p.lastPoints,
        streak: p.streak,
        correctCount: p.correctCount,
      }));
  }
  return s;
}

function playerState(p, ranks) {
  const q = currentQuestion();
  const a = game.answers.get(p.id);
  const s = {
    state: game.state,
    title: game.quiz ? game.quiz.title : '',
    total: game.quiz ? game.quiz.questions.length : 0,
    qIndex: game.qIndex,
    optionCount: q ? q.options.length : 0,
    remainingMs: Math.max(0, game.endAt - Date.now()),
    answered: a ? a.choice : null,
    me: {
      ...publicPlayer(p),
      rank: ranks.get(p.id),
      playerCount: players.size,
      lastPoints: p.lastPoints,
      lastResult: p.lastResult,
      streak: p.streak,
      correctCount: p.correctCount,
    },
  };
  if (q && SHOW_ANSWER.has(game.state)) s.correct = q.correct;
  return s;
}

let io;

function broadcast() {
  io.to('host').emit('state', hostState());
  const ranks = rankMap();
  for (const p of players.values()) {
    if (p.socketId) io.to(p.socketId).emit('state', playerState(p, ranks));
  }
}

function handleHost(cmd) {
  switch (cmd.action) {
    case 'load':
      loadQuiz(String(cmd.id || ''));
      break;
    case 'again':
      if (!game.quizId) throw new Error('No quiz loaded.');
      loadQuiz(game.quizId);
      break;
    case 'next':
      next();
      break;
    case 'idle':
      backToIdle();
      break;
    case 'kick': {
      const p = players.get(cmd.id);
      if (p && p.socketId) io.to(p.socketId).emit('kicked');
      removePlayer(cmd.id);
      endIfAllAnswered();
      break;
    }
    default:
      throw new Error(`Unknown action: ${cmd.action}`);
  }
}

// An avatar is { st: 'blob', c, s, e, m, h } (drawn in the browser) or
// { st: <DiceBear style>, o: { part: value } } (drawn by /avatar/<style>.svg).
function cleanAvatar(a) {
  const st = a && a.st;
  if (st && st !== 'blob' && avatars.STYLES.has(st)) return { st, o: avatars.cleanOptions(st, a.o) };
  const out = { st: 'blob' };
  for (const k of ['c', 's', 'e', 'm', 'h']) {
    const v = Number(a && a[k]);
    out[k] = Number.isInteger(v) && v >= 0 && v < 100 ? v : 0;
  }
  return out;
}

// ---------- http ----------

const app = express();
app.disable('x-powered-by');
app.use(compression()); // many phones load the page at once over the same wifi

const localOnly = (req, res, next) =>
  isHostRequest(req)
    ? next()
    : res.status(403).send('This page only works on the laptop that runs the quiz server.');

app.use('/shared', express.static(path.join(PUBLIC_DIR, 'shared')));
app.use('/host', localOnly, express.static(path.join(PUBLIC_DIR, 'host')));
app.use('/editor', localOnly, express.static(path.join(PUBLIC_DIR, 'editor')));
app.use('/api', localOnly);
app.use('/media', localOnly);

app.get('/api/quizzes', (req, res) => res.json(listQuizzes()));

app.get('/api/quizzes/:id', (req, res) => {
  try {
    res.json(readQuiz(req.params.id));
  } catch (e) {
    res.status(404).json({ errors: [`Could not read quiz: ${e.message}`] });
  }
});

app.put('/api/quizzes/:id', express.json({ limit: '5mb' }), (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(400).json({ errors: ['File name may only use a to z, 0 to 9 and -.'] });
  const { quiz, errors } = validateQuiz(req.body);
  if (errors.length) return res.status(400).json({ errors });
  fs.writeFileSync(quizPath(id), `${JSON.stringify(quiz, null, 2)}\n`);
  res.json({ ok: true, id });
});

app.delete('/api/quizzes/:id', (req, res) => {
  try {
    fs.unlinkSync(quizPath(req.params.id));
    res.json({ ok: true });
  } catch (e) {
    res.status(404).json({ errors: [e.message] });
  }
});

app.post('/api/images', express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
  const original = String(req.get('x-filename') || 'image');
  const ext = path.extname(original).toLowerCase();
  if (!IMAGE_EXT.has(ext)) return res.status(400).json({ errors: ['Use a png, jpg, gif, webp, svg or avif image.'] });
  const base =
    path
      .basename(original, path.extname(original))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'image';
  const name = `${base}-${crypto.randomBytes(3).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, name), req.body);
  res.json({ path: `images/${name}` });
});

app.get('/media', (req, res) => {
  const full = resolveLocalImage(String(req.query.path || ''));
  if (!full || !fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full, { dotfiles: 'allow' });
});

app.get('/api/join-info', async (req, res) => {
  const url = joinUrl();
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 640, color: { dark: '#1d1140', light: '#ffffff' } });
  res.json({ url, qr });
});

app.get('/avatar-styles.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ styles: avatars.publicStyles() });
});

app.get('/avatar/:file', (req, res) => {
  const m = /^([A-Za-z]+)\.svg$/.exec(req.params.file);
  const svg = m && avatars.render(m[1], req.query);
  if (!svg) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400');
  res.type('image/svg+xml').send(svg);
});

app.get('/', (req, res, next) => {
  // The laptop opens the host screen by default; phones get the player page.
  if (isHostRequest(req) && req.query.play === undefined) return res.redirect('/host/');
  next();
});
app.use(express.static(path.join(PUBLIC_DIR, 'player')));

// ---------- sockets ----------

const server = http.createServer(app);
io = new Server(server);

io.on('connection', (socket) => {
  const local = isHostRequest(socket.request);
  let player = null;

  socket.on('host:hello', () => {
    if (!local) return;
    socket.join('host');
    socket.emit('state', hostState());
  });

  socket.on('host:cmd', (cmd, ack) => {
    if (!local) return;
    try {
      handleHost(cmd || {});
      broadcast();
      if (typeof ack === 'function') ack({ ok: true });
    } catch (e) {
      if (typeof ack === 'function') ack({ ok: false, error: e.message });
    }
  });

  function attach(p) {
    if (p.socketId && p.socketId !== socket.id) io.to(p.socketId).emit('replaced');
    p.socketId = socket.id;
    p.connected = true;
    player = p;
  }

  socket.on('player:resume', (data, ack) => {
    if (typeof ack !== 'function') return;
    const p = players.get(byToken.get(data && data.token));
    if (!p) return ack({ ok: false });
    attach(p);
    ack({ ok: true, id: p.id });
    broadcast();
  });

  socket.on('player:join', (data, ack) => {
    if (typeof ack !== 'function') return;
    // The phone picks its token and sends the join again if no reply came, so
    // a join that already worked must return the same player.
    const token = /^[0-9a-f]{32}$/.test(data && data.token) ? data.token : crypto.randomBytes(16).toString('hex');
    const existing = players.get(byToken.get(token));
    if (existing) {
      attach(existing);
      ack({ ok: true, id: existing.id, token });
      return broadcast();
    }
    const name = String((data && data.name) || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NAME);
    if (!name) return ack({ ok: false, error: 'Pick a name first.' });
    if (player && players.get(player.id) === player) removePlayer(player.id);
    if ([...players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return ack({ ok: false, error: 'Someone already has that name.' });
    }
    if (players.size >= MAX_PLAYERS) return ack({ ok: false, error: 'The game is full.' });
    const p = {
      id: crypto.randomBytes(6).toString('hex'),
      token,
      name,
      avatar: cleanAvatar(data.avatar),
      joinedAt: Date.now(),
      socketId: null,
      connected: false,
    };
    resetScore(p);
    players.set(p.id, p);
    byToken.set(p.token, p.id);
    attach(p);
    ack({ ok: true, id: p.id, token: p.token });
    broadcast();
  });

  socket.on('player:answer', (data, ack) => {
    if (!player || player.socketId !== socket.id || !players.has(player.id)) return;
    const ok = submitAnswer(player, Number(data && data.qIndex), Number(data && data.choice));
    if (typeof ack === 'function') ack({ ok });
    if (ok) broadcast();
  });

  socket.on('player:leave', () => {
    if (!player || player.socketId !== socket.id) return;
    removePlayer(player.id);
    player = null;
    endIfAllAnswered();
    broadcast();
  });

  socket.on('disconnect', () => {
    if (!player || player.socketId !== socket.id) return;
    player.connected = false;
    player.socketId = null;
    player.leftAt = Date.now();
    broadcast();
    setTimeout(() => {
      if (game.state !== 'question') return;
      endIfAllAnswered();
      if (game.state !== 'question') broadcast();
    }, AWAY_MS + 50);
  });
});

if (TUNNEL_PORT) {
  // Same server, but every connection is marked as coming from the internet.
  net
    .createServer({ allowHalfOpen: true, noDelay: true }, (s) => {
      s.viaTunnel = true;
      server.emit('connection', s);
    })
    .listen(TUNNEL_PORT, '127.0.0.1');
}

server.listen(PORT, () => {
  console.log('AltQuiz is running.');
  console.log(`  Host screen (open on this laptop, then cast the tab): http://localhost:${PORT}/host/`);
  console.log(`  Quiz editor:                                          http://localhost:${PORT}/editor/`);
  console.log(`  Players join at:                                      ${joinUrl()}`);
});
