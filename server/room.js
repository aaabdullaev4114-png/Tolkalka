// A game room: lobby, match flow and the authoritative 60 Hz simulation.

import {
  AUTO_START, AUTO_START_FULL, BOT_WAIT, BOT_TOTAL,
  DT, R, SNAPSHOT_EVERY, PUSH_RANGE, PUSH_CONE, PUSH_FORCE, DASH_FORCE, KNOCK_UP,
  RESPAWN_DELAY, INVULN_TIME, ROUND_TIME, COUNTDOWN_TIME, LAST_HIT_WINDOW,
  MAX_PLAYERS, MIN_PLAYERS, F_JUMP, F_DASH, F_PUSH,
} from '../shared/constants.js';
import { MAPS } from '../shared/maps.js';
import { stepPlayer, newPlayerState, hazardAt, groundTop, EV_JUMP, EV_DASH, EV_PUSH } from '../shared/sim.js';

const OPEN = 1;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const IDLE = { seq: 0, mx: 0, mz: 0, jump: false, dash: false, push: false };

export class Room {
  constructor(code, cfg = {}) {
    this.code = code;
    this.roundTime = cfg.roundTime || ROUND_TIME;
    this.players = new Map();
    this.hostId = null;
    this.mapId = 'classic';
    this.state = 'lobby'; // lobby | cd | play | results
    this.time = 0;
    this.tickN = 0;
    this.timeLeft = 0;
    this.cdLeft = 0;
    this.events = [];
    this.joinCounter = 0;
    this.isPublic = !!cfg.isPublic;
    this.autoLeft = null; // public rooms: seconds until automatic start
    this.autoN = 0;
    this.autoStart = cfg.autoStart || AUTO_START;
    this.botWaitMax = cfg.botWait ?? BOT_WAIT;
    this.botWait = 0;
  }

  humanCount() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }

  get map() { return MAPS[this.mapId]; }

  // ---------- messaging ----------
  sendTo(p, obj) {
    if (p.ws && p.ws.readyState === OPEN) p.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  }
  broadcast(obj) {
    const msg = JSON.stringify(obj);
    for (const p of this.players.values()) this.sendTo(p, msg);
  }
  info() {
    return {
      t: 'room', code: this.code, pub: this.isPublic, auto: this.autoLeft === null ? null : Math.ceil(this.autoLeft), host: this.hostId, map: this.mapId, state: this.state,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, c: p.color, mic: p.mic, host: p.id === this.hostId, bot: p.bot ? 1 : 0,
      })),
    };
  }
  broadcastRoom() { this.broadcast(this.info()); }

  // ---------- membership ----------
  addPlayer(id, ws, name) {
    if (this.players.size >= MAX_PLAYERS && this.state === 'lobby' && !String(id).startsWith('bot_')) this.removeBot(true);
    if (this.players.size >= MAX_PLAYERS) return null;
    const used = new Set([...this.players.values()].map((p) => p.color));
    let color = 0;
    while (used.has(color)) color++;
    const p = {
      id, ws, name, color, order: this.joinCounter++, mic: false,
      score: 0, hits: 0, lastHit: null, st: newPlayerState(), alive: false,
      respawnT: 0, invT: 0, queue: [], ack: 0, recv: 0, idle: 0, dashHit: new Set(),
    };
    this.players.set(id, p);
    if (!this.hostId) this.hostId = id;
    return p;
  }

  addBot() {
    if (this.state !== 'lobby' || this.players.size >= MAX_PLAYERS) return false;
    const names = ['Max', 'Luna', 'Rex', 'Kiki', 'Zed', 'Mimi'];
    const used = new Set([...this.players.values()].map((p) => p.name));
    const nm = 'Bot ' + (names.find((n) => !used.has('Bot ' + n)) || 'X');
    const p = this.addPlayer('bot_' + Math.random().toString(36).slice(2, 7), null, nm);
    if (!p) return false;
    p.bot = { t: 0, target: null, jitter: 0, pushCd: 1, dashCd: 3, jumpCd: 1, stuck: 0, strafe: 0 };
    this.broadcastRoom();
    return true;
  }

  removeBot(silent = false) {
    const bots = [...this.players.values()].filter((p) => p.bot).sort((a, b) => b.order - a.order);
    if (!bots.length || this.state !== 'lobby') return false;
    this.players.delete(bots[0].id);
    if (!silent) this.broadcastRoom();
    return true;
  }

  /** Returns true when the room is now empty. */
  removePlayer(id) {
    if (!this.players.has(id)) return this.players.size === 0;
    this.players.delete(id);
    if (this.humanCount() === 0) { this.players.clear(); return true; }
    if (this.hostId === id) {
      this.hostId = [...this.players.values()].sort((a, b) => a.order - b.order)[0].id;
    }
    if ((this.state === 'cd' || this.state === 'play') && this.players.size < MIN_PLAYERS) {
      this.endMatch('left');
    } else {
      this.broadcastRoom();
    }
    return false;
  }

  setMic(id, on) {
    const p = this.players.get(id);
    if (!p) return;
    p.mic = !!on;
    this.broadcastRoom();
  }

  setMap(id, mapId) {
    if (id !== this.hostId || this.state !== 'lobby' || !MAPS[mapId]) return;
    this.mapId = mapId;
    this.broadcastRoom();
  }

  // ---------- match flow ----------
  canStart() { return this.players.size >= MIN_PLAYERS && this.players.size <= MAX_PLAYERS; }

  beginMatch() {
    if (!this.canStart()) return false;
    this.state = 'cd';
    this.cdLeft = COUNTDOWN_TIME;
    this.timeLeft = this.roundTime;
    this.events = [];
    const spawns = [...this.map.spawns];
    for (let i = spawns.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [spawns[i], spawns[j]] = [spawns[j], spawns[i]];
    }
    let i = 0;
    for (const p of this.players.values()) {
      const s = spawns[i++ % spawns.length];
      p.st = newPlayerState(s.x, s.y, s.z, s.ry); p.st.g = true;
      p.alive = true; p.score = 0; p.hits = 0; p.lastHit = null;
      p.respawnT = 0; p.invT = 0; p.queue.length = 0; p.idle = 0; p.dashHit.clear();
    }
    this.broadcast({ t: 'match', map: this.mapId, rt: this.roundTime });
    this.broadcastRoom();
    this.sendSnapshot();
    return true;
  }

  backToLobby() {
    if (this.state === 'cd' || this.state === 'play') return;
    this.state = 'lobby';
    this.broadcastRoom();
  }

  endMatch(reason = 'time') {
    this.state = 'results';
    const standings = [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, c: p.color, score: p.score }))
      .sort((a, b) => b.score - a.score);
    let winners = [];
    if (reason === 'left' && standings.length === 1) winners = [standings[0].id];
    else if (standings.length && standings[0].score > 0) {
      winners = standings.filter((s) => s.score === standings[0].score).map((s) => s.id);
    }
    this.broadcast({ t: 'end', res: standings, win: winners, why: reason });
    this.broadcastRoom();
  }

  // ---------- inputs ----------
  pushInputs(id, arr) {
    const p = this.players.get(id);
    if (!p || !Array.isArray(arr)) return;
    const n = Math.min(arr.length, 12);
    for (let i = 0; i < n; i++) {
      const a = arr[i];
      if (!Array.isArray(a) || a.length < 4) continue;
      const seq = a[0] | 0;
      if (seq <= p.recv) continue; // stale or duplicate
      p.recv = seq;
      const mx = Number(a[1]), mz = Number(a[2]), f = a[3] | 0;
      if (!Number.isFinite(mx) || !Number.isFinite(mz)) continue;
      p.queue.push({
        seq,
        mx: Math.max(-1, Math.min(1, mx)),
        mz: Math.max(-1, Math.min(1, mz)),
        jump: !!(f & F_JUMP), dash: !!(f & F_DASH), push: !!(f & F_PUSH),
      });
    }
    if (p.queue.length > 60) p.queue.splice(0, p.queue.length - 60);
  }

  // ---------- simulation ----------
  tickLobby(dt) {
    if (!this.isPublic || this.state !== 'lobby') { this.autoLeft = null; return; }
    const humans = this.humanCount();
    if (humans >= 2 && this.players.size > humans) { while (this.removeBot(true)); this.broadcastRoom(); }
    if (humans === 1 && this.players.size === 1) {
      this.botWait += dt;
      if (this.botWait >= this.botWaitMax) {
        this.botWait = 0;
        while (this.players.size < BOT_TOTAL) if (!this.addBot()) break;
        this.autoN = this.players.size; this.autoLeft = 4;
        this.broadcastRoom();
        return;
      }
    } else this.botWait = 0;
    const n = this.players.size;
    if (n < MIN_PLAYERS) {
      if (this.autoLeft !== null) { this.autoLeft = null; this.broadcastRoom(); }
      this.autoN = n;
      return;
    }
    const full = n >= MAX_PLAYERS;
    if (this.autoLeft === null || n !== this.autoN) {
      this.autoN = n;
      this.autoLeft = full ? Math.min(AUTO_START_FULL, this.autoLeft ?? AUTO_START_FULL, this.autoStart) : this.autoStart;
      this.broadcastRoom();
    }
    const before = Math.ceil(this.autoLeft);
    this.autoLeft -= dt;
    if (this.autoLeft <= 0) { this.autoLeft = null; this.beginMatch(); return; }
    if (Math.ceil(this.autoLeft) !== before) this.broadcastRoom();
  }

  tick(dt = DT) {
    if (this.state === 'lobby') { this.tickLobby(dt); return; }
    if (this.state !== 'cd' && this.state !== 'play') return;
    this.time += dt;
    this.tickN++;

    if (this.state === 'cd') {
      for (const p of this.players.values()) { p.queue.length = 0; }
      this.cdLeft -= dt;
      if (this.cdLeft <= 0) { this.cdLeft = 0; this.state = 'play'; }
    } else {
      for (const p of this.players.values()) {
        if (!p.alive) {
          p.respawnT -= dt;
          if (p.respawnT <= 0) this.respawn(p);
          continue;
        }
        if (p.invT > 0) p.invT = Math.max(0, p.invT - dt);
        if (p.bot) this.botStep(p, dt); else this.processInputs(p, dt);
      }
      this.resolvePlayers();
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        const hz = hazardAt(this.map, p.st);
        if (hz) this.kill(p, hz);
      }
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) { this.timeLeft = 0; this.endMatch('time'); return; }
    }

    if (this.tickN % SNAPSHOT_EVERY === 0) this.sendSnapshot();
  }

  // ---------- bots ----------
  botStep(p, dt) {
    const b = p.bot, s = p.st;
    b.t -= dt; b.pushCd -= dt; b.dashCd -= dt; b.jumpCd -= dt; b.strafe -= dt;
    if (b.t <= 0) {
      b.t = 0.15 + Math.random() * 0.25;
      let best = null, bd = 1e9;
      for (const o of this.players.values()) {
        if (o === p || !o.alive) continue;
        const d = Math.hypot(o.st.x - s.x, o.st.z - s.z);
        if (d < bd) { bd = d; best = o; }
      }
      b.target = best ? best.id : null;
      b.jitter = (Math.random() - 0.5) * 0.7;
    }
    const tg = b.target ? this.players.get(b.target) : null;
    let dx = 0, dz = 0, dist = 99;
    if (tg && tg.alive) {
      dx = tg.st.x - s.x; dz = tg.st.z - s.z; dist = Math.hypot(dx, dz) || 1; dx /= dist; dz /= dist;
    }
    const c = Math.cos(b.jitter), sn = Math.sin(b.jitter);
    let mx = dx * c - dz * sn, mz = dx * sn + dz * c;
    const safe = (x, z) => {
      const g = groundTop(this.map, x, z, s.y);
      return g !== -Infinity && g > s.y - 1.2 && !hazardAt(this.map, { x, y: g, z });
    };
    const unsafe = !safe(s.x + mx * 1.4, s.z + mz * 1.4);
    if (unsafe) {
      const cd = Math.hypot(s.x, s.z) || 1;
      mx = -s.x / cd; mz = -s.z / cd;
      if (!safe(s.x + mx * 1.4, s.z + mz * 1.4)) { mx = 0; mz = 0; }
    }
    if (b.strafe > 0) { const t = mx; mx = -mz; mz = t; }
    let jump = false, dash = false, push = false;
    const moving = mx !== 0 || mz !== 0;
    const sp = Math.hypot(s.vx, s.vz);
    if (moving && sp < 1.2 && s.g) {
      b.stuck += dt;
      if (b.stuck > 0.35) { jump = true; b.stuck = 0; if (Math.random() < 0.5) b.strafe = 0.5; }
    } else b.stuck = 0;
    if (!jump && s.g && b.jumpCd <= 0 && Math.random() < 0.01) { jump = true; b.jumpCd = 2 + Math.random() * 3; }
    if (tg && tg.alive && tg.invT <= 0) {
      if (dist < 1.9 && b.pushCd <= 0) { push = true; b.pushCd = 0.9 + Math.random() * 0.9; }
      else if (dist > 3 && dist < 7 && b.dashCd <= 0 && !unsafe && safe(s.x + dx * 4, s.z + dz * 4)) { dash = true; b.dashCd = 2.5 + Math.random() * 3; }
    }
    this.stepOne(p, { seq: 0, mx, mz, jump, dash, push }, false);
  }

  processInputs(p, dt) {
    const q = p.queue;
    let n = q.length > 12 ? 3 : q.length > 5 ? 2 : q.length > 0 ? 1 : 0;
    if (n === 0) {
      p.idle += dt;
      if (p.idle > 0.2) this.stepOne(p, IDLE, false); // lagging client: keep physics running
      return;
    }
    p.idle = 0;
    while (n-- > 0) this.stepOne(p, q.shift(), true);
  }

  stepOne(p, inp, real) {
    const ev = stepPlayer(p.st, inp, this.map);
    if (real) p.ack = inp.seq;
    if (ev & EV_DASH) { p.dashHit.clear(); this.events.push({ k: 'd', id: p.id }); }
    if (ev & EV_JUMP) this.events.push({ k: 'j', id: p.id });
    if (ev & EV_PUSH) this.doPush(p);
  }

  doPush(p) {
    this.events.push({ k: 'p', id: p.id });
    const dirX = Math.sin(p.st.ry), dirZ = Math.cos(p.st.ry);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.invT > 0) continue;
      const dx = q.st.x - p.st.x, dz = q.st.z - p.st.z;
      const d = Math.hypot(dx, dz);
      if (d > PUSH_RANGE || d < 1e-4) continue;
      if (Math.abs(q.st.y - p.st.y) > 1.3) continue;
      if ((dx * dirX + dz * dirZ) / d < PUSH_CONE) continue;
      this.knock(q, p, dx / d, dz / d, PUSH_FORCE);
    }
  }

  knock(victim, attacker, dx, dz, force) {
    const mult = Math.min(2.2, 1 + 0.12 * victim.hits);
    const s = victim.st;
    s.vx = s.vx * 0.25 + dx * force * mult;
    s.vz = s.vz * 0.25 + dz * force * mult;
    s.vy = Math.max(s.vy, KNOCK_UP);
    s.g = false; s.dt = 0; s.cy = 0;
    victim.hits++;
    victim.lastHit = { id: attacker.id, t: this.time };
    this.events.push({ k: 'h', v: victim.id, a: attacker.id, x: r2(s.x), y: r2(s.y + 0.8), z: r2(s.z), f: r2(force * mult) });
  }

  resolvePlayers() {
    const arr = [...this.players.values()].filter((p) => p.alive);
    const minD = R * 2;
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const a = arr[i], b = arr[j];
        const sa = a.st, sb = b.st;
        if (Math.abs(sa.y - sb.y) > 1.4) continue;
        let dx = sb.x - sa.x, dz = sb.z - sa.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
        const nx = dx / d, nz = dz / d;
        const pen = minD - Math.sqrt(d2);
        sa.x -= nx * pen / 2; sa.z -= nz * pen / 2;
        sb.x += nx * pen / 2; sb.z += nz * pen / 2;
        const rv = (sa.vx - sb.vx) * nx + (sa.vz - sb.vz) * nz;
        if (rv > 0) {
          const j2 = rv * 0.55;
          sa.vx -= j2 * nx; sa.vz -= j2 * nz;
          sb.vx += j2 * nx; sb.vz += j2 * nz;
        }
        if (sa.dt > 0 && !a.dashHit.has(b.id) && b.invT <= 0) {
          a.dashHit.add(b.id);
          this.knock(b, a, nx, nz, DASH_FORCE);
          sa.dt = 0; sa.vx *= 0.2; sa.vz *= 0.2;
        }
        if (sb.dt > 0 && !b.dashHit.has(a.id) && a.invT <= 0) {
          b.dashHit.add(a.id);
          this.knock(a, b, -nx, -nz, DASH_FORCE);
          sb.dt = 0; sb.vx *= 0.2; sb.vz *= 0.2;
        }
      }
    }
  }

  kill(p, cause) {
    p.alive = false;
    p.respawnT = RESPAWN_DELAY;
    let attacker = null;
    const lh = p.lastHit;
    if (lh && this.time - lh.t < LAST_HIT_WINDOW) {
      const a = this.players.get(lh.id);
      if (a && a !== p) { a.score++; attacker = a; }
    }
    if (!attacker) p.score = Math.max(0, p.score - 1);
    this.events.push({
      k: 'ko', v: p.id, a: attacker ? attacker.id : '', c: cause,
      x: r2(p.st.x), y: r2(Math.max(p.st.y, -2)), z: r2(p.st.z),
    });
    p.lastHit = null;
    p.queue.length = 0;
    p.dashHit.clear();
  }

  respawn(p) {
    let best = null, bestScore = -1;
    for (const s of this.map.spawns) {
      let md = 1e9;
      for (const o of this.players.values()) {
        if (o === p || !o.alive) continue;
        md = Math.min(md, Math.hypot(o.st.x - s.x, o.st.z - s.z));
      }
      const score = md + Math.random() * 0.5;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    p.st = newPlayerState(best.x, best.y, best.z, best.ry); p.st.g = true;
    p.alive = true; p.invT = INVULN_TIME; p.hits = 0; p.queue.length = 0; p.idle = 0;
    this.events.push({ k: 'r', id: p.id, x: best.x, y: best.y, z: best.z });
  }

  sendSnapshot() {
    const ps = [];
    for (const p of this.players.values()) {
      const s = p.st;
      ps.push({
        i: p.id, x: r3(s.x), y: r3(s.y), z: r3(s.z),
        vx: r3(s.vx), vy: r3(s.vy), vz: r3(s.vz), ry: r3(s.ry),
        g: s.g ? 1 : 0, dt: r3(s.dt), dc: r3(s.dc), pc: r3(s.pc), cy: r3(s.cy),
        al: p.alive ? 1 : 0, iv: r2(p.invT), sc: p.score, q: p.ack, rs: r2(Math.max(0, p.respawnT)),
      });
    }
    const msg = {
      t: 's', n: this.tickN, ph: this.state, tl: r2(this.timeLeft), cd: r2(this.cdLeft), p: ps,
    };
    if (this.events.length) { msg.ev = this.events; this.events = []; }
    this.broadcast(msg);
  }
}
