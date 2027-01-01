'use strict';

// Runs AltQuiz with a temporary public https address (Cloudflare quick tunnel,
// free, no account). Only the player page is reachable from the internet.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const local = path.join(__dirname, '..', 'tools', 'cloudflared.exe');
const bin = process.env.CLOUDFLARED || (fs.existsSync(local) ? local : 'cloudflared');
process.env.PORT = process.env.PORT || '3000';
process.env.TUNNEL_PORT = process.env.TUNNEL_PORT || String(Number(process.env.PORT) + 1);

const tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${process.env.TUNNEL_PORT}`], {
  stdio: ['ignore', 'ignore', 'pipe'],
});
const stop = () => tunnel.kill();
process.on('exit', stop);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));

let started = false;
let log = '';
tunnel.stderr.on('data', (d) => {
  if (started) return;
  log += d;
  const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(log);
  if (!m) return;
  started = true;
  process.env.PUBLIC_URL = `${m[0]}/`;
  require('../server.js');
});
tunnel.on('error', (e) => {
  console.error(`Could not start cloudflared: ${e.message}`);
  process.exit(1);
});
tunnel.on('exit', (code) => {
  console.error(`The public link stopped (cloudflared exit ${code}).${started ? '' : `\n${log}`}`);
  process.exit(1);
});
