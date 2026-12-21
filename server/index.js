// MINI ARENA server: HTTP (static files + /health) and WebSocket (rooms, game, WebRTC signalling).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './room.js';
import { DT, NAME_MAX, MAX_PLAYERS } from '../shared/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.map': 'application/json',
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O to avoid confusion with 1 / 0

function parseIce() {
  try {
    if (process.env.ICE_SERVERS) return JSON.parse(process.env.ICE_SERVERS);
  } catch (e) {
    console.warn('ICE_SERVERS is not valid JSON, using default STUN');
  }
  return [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
}

function sanitizeName(n) {
  let s = typeof n === 'string' ? n : '';
  s = s.replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, NAME_MAX);
  return s || 'Player';
}

export function startServer({ port = Number(process.env.PORT) || 3001, cfg = {}, quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  const ice = parseIce();
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const rooms = new Map();
  const clients = new Map();

  // ---------- HTTP ----------
  const server = http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }));
    }
    if (url === '/') url = '/index.html';
    const file = path.normalize(path.join(DIST, url));
    if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        if (url === '/sdk.js') { // not on Yandex hosting: serve an empty script so the page has no console error
          res.writeHead(200, { 'Content-Type': 'text/javascript' });
          return res.end('/* Yandex SDK is not available outside Yandex Games */');
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found. Run "npm run build" first.');
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      });
      fs.createReadStream(file).pipe(res);
    });
  });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

  const sendWs = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const makeId = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 4);
  const makeCode = () => {
    for (let n = 0; n < 200; n++) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
    return null;
  };

  function leaveRoom(c) {
    const room = c.room;
    if (!room) return;
    c.room = null;
    const empty = room.removePlayer(c.id);
    if (empty) { rooms.delete(room.code); log(`room ${room.code} closed`); }
  }

  function joinRoom(c, room, name) {
    const p = room.addPlayer(c.id, c.ws, name);
    if (!p) return sendWs(c.ws, { t: 'err', c: 'full' });
    c.room = room;
    sendWs(c.ws, { t: 'joined', code: room.code, you: c.id });
    room.broadcastRoom();
  }

  function handle(c, m) {
    const room = c.room;
    switch (m.t) {
      case 'ping':
        return sendWs(c.ws, { t: 'pong', c: m.c });
      case 'create': {
        if (room) leaveRoom(c);
        const code = makeCode();
        if (!code) return sendWs(c.ws, { t: 'err', c: 'busy' });
        const r = new Room(code, cfg);
        rooms.set(code, r);
        log(`room ${code} created`);
        return joinRoom(c, r, sanitizeName(m.name));
      }
      case 'quick': {
        if (room) leaveRoom(c);
        let best = null;
        for (const r of rooms.values()) {
          if (!r.isPublic || r.state !== 'lobby' || r.players.size >= MAX_PLAYERS) continue;
          if (!best || r.players.size > best.players.size) best = r; // fill the fullest lobby first
        }
        if (!best) {
          const code = makeCode();
          if (!code) return sendWs(c.ws, { t: 'err', c: 'busy' });
          best = new Room(code, { ...cfg, isPublic: true });
          rooms.set(code, best);
          log(`public room ${code} created`);
        }
        return joinRoom(c, best, sanitizeName(m.name));
      }
      case 'join': {
        const code = String(m.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return sendWs(c.ws, { t: 'err', c: 'no_room' });
        if (r.state !== 'lobby') return sendWs(c.ws, { t: 'err', c: 'started' });
        if (room) leaveRoom(c);
        return joinRoom(c, r, sanitizeName(m.name));
      }
      case 'leave':
        return leaveRoom(c);
      default:
    }
    if (!room) return;
    switch (m.t) {
      case 'in': return room.pushInputs(c.id, m.i);
      case 'mic': return room.setMic(c.id, m.on);
      case 'map': return room.setMap(c.id, m.map);
      case 'bot':
        if (c.id !== room.hostId || room.state !== 'lobby') return;
        return m.on ? room.addBot() : room.removeBot();
      case 'start':
      case 'again':
        if (c.id !== room.hostId) return;
        if (room.state === 'cd' || room.state === 'play') return;
        if (!room.beginMatch()) sendWs(c.ws, { t: 'err', c: 'need_players' });
        return;
      case 'lobby':
        if (c.id === room.hostId) room.backToLobby();
        return;
      case 'rtc': {
        const target = room.players.get(String(m.to));
        if (!target || target.id === c.id || typeof m.d !== 'object' || m.d === null) return;
        room.sendTo(target, { t: 'rtc', from: c.id, d: m.d });
        return;
      }
      default:
    }
  }

  wss.on('connection', (ws, req) => {
    if (allowed.length && req.headers.origin && !allowed.includes(req.headers.origin)) {
      ws.close(1008, 'origin');
      return;
    }
    const c = { id: makeId(), ws, room: null, alive: true, bucket: 150, last: Date.now() };
    clients.set(c.id, c);
    sendWs(ws, { t: 'welcome', id: c.id, ice, v: 1 });

    ws.on('pong', () => { c.alive = true; });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const now = Date.now();
      c.bucket = Math.min(150, c.bucket + ((now - c.last) / 1000) * 120) - 1;
      c.last = now;
      if (c.bucket < 0) { ws.terminate(); return; } // flooding
      let m;
      try { m = JSON.parse(data.toString()); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      try { handle(c, m); } catch (e) { console.error('handler error', e); }
    });
    ws.on('close', () => { leaveRoom(c); clients.delete(c.id); });
    ws.on('error', () => {});
  });

  // ---------- loops ----------
  let last = process.hrtime.bigint();
  let acc = 0;
  const loop = setInterval(() => {
    const now = process.hrtime.bigint();
    acc += Number(now - last) / 1e9;
    last = now;
    if (acc > 0.25) acc = 0.25;
    while (acc >= DT) {
      for (const r of rooms.values()) r.tick(DT);
      acc -= DT;
    }
  }, 4);

  const heartbeat = setInterval(() => {
    for (const c of clients.values()) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* ignore */ }
    }
  }, 20000);

  server.listen(port, () => log(`MINI ARENA server listening on :${port} (ws path /ws)`));

  return {
    server, wss, rooms, port,
    close() {
      clearInterval(loop); clearInterval(heartbeat);
      for (const c of clients.values()) c.ws.terminate();
      wss.close();
      return new Promise((res) => server.close(() => res()));
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) startServer();
