// Client game logic: menu/lobby flow, networking, client-side prediction with server reconciliation,
// interpolation of remote players, HUD and effects.

import { MAPS } from '../shared/maps.js';
import { DT, COLORS, F_JUMP, F_DASH, F_PUSH } from '../shared/constants.js';
import { stepPlayer, newPlayerState, copyState, EV_JUMP, EV_DASH, EV_PUSH, EV_LAND } from '../shared/sim.js';
import { t } from './i18n.js';

const INTERP_MS = 100;
const SEND_EVERY_MS = 30;

export class Game {
  constructor({ world, net, ui, audio, voice, ya, input }) {
    Object.assign(this, { world, net, ui, audio, voice, ya, input });
    this.phase = 'menu';        // menu | lobby | match | results
    this.room = null;
    this.match = null;
    this.selfId = null;
    this.seq = 0;
    this.time = 0;
    this.last = performance.now();
    this.fps = 0; this.frames = 0; this.fpsT = 0;
    this.pingT = 0;
    this.paused = false;
    this.micAsked = false;
    this.lastCount = -1;

    this.wireUI();
    this.wireNet();
    this.wireSystem();
    voice.onChange = () => this.refreshVoiceUI();
  }

  // ====================================================================== wiring
  wireUI() {
    const ui = this.ui;
    ui.h.quick = () => this.connectAnd((name) => this.net.send({ t: 'quick', name }));
    ui.h.botAdd = () => this.net.send({ t: 'bot', on: true });
    ui.h.botDel = () => this.net.send({ t: 'bot', on: false });
    ui.h.helpOpen = () => { this.input.reset(); this.helpOpen = true; };
    ui.h.helpClose = () => { this.helpOpen = false; };
    ui.h.create = () => this.connectAnd((name) => this.net.send({ t: 'create', name }));
    ui.h.join = () => {
      const code = ui.code;
      if (code.length !== 4) { ui.menuError(t('enterCode')); return; }
      this.connectAnd((name) => this.net.send({ t: 'join', code, name }));
    };
    ui.h.copy = () => {
      const code = this.room?.code || '';
      const done = () => ui.setCopied();
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(done, done); else done();
    };
    ui.h.leave = () => this.leave();
    ui.h.start = () => { this.audio.play('click'); this.net.send({ t: 'start' }); };
    ui.h.again = () => { this.audio.play('click'); this.net.send({ t: 'again' }); };
    ui.h.toLobby = () => { this.audio.play('click'); this.net.send({ t: 'lobby' }); };
    ui.h.map = (id) => { this.audio.play('click'); this.net.send({ t: 'map', map: id }); };
    ui.h.mic = () => this.onMic();
    ui.h.mutePlayer = (id) => { this.voice.setMuted(id, !this.voice.isMuted(id)); this.audio.play('click'); };
    ui.h.sound = () => this.toggleSound();
    ui.h.fullscreen = () => this.ya.toggleFullscreen();
    ui.h.openPause = () => { this.paused = true; ui.setPause(true); this.input.reset(); };
    ui.h.closePause = () => { this.paused = false; ui.setPause(false); };
  }

  wireNet() {
    const net = this.net;
    net.on('joined', (m) => { this.selfId = m.you; });
    net.on('room', (m) => this.onRoom(m));
    net.on('match', (m) => this.startMatch(m));
    net.on('s', (m) => this.onSnapshot(m));
    net.on('end', (m) => this.onEnd(m));
    net.on('err', (m) => this.onError(m.c));
    net.on('close', () => {
      if (this.phase === 'menu') return;
      this.resetToMenu();
      this.ui.menuError(t('errLost'));
    });
  }

  wireSystem() {
    const pauseAudio = (p) => this.audio.setPaused(p);
    document.addEventListener('visibilitychange', () => pauseAudio(document.hidden));
    this.ya.onPause = () => pauseAudio(true);
    this.ya.onResume = () => pauseAudio(document.hidden);
    // browsers need a user gesture before audio can start
    const unlock = () => this.audio.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { passive: true });
  }

  // ====================================================================== menu actions
  async connectAnd(action) {
    const ui = this.ui;
    ui.menuError('');
    this.audio.unlock(); this.audio.play('click');
    const name = ui.nick || this.ya.save.name || 'Player' + Math.floor(100 + Math.random() * 900);
    ui.nick = name;
    this.ya.save.name = name; this.ya.persist();
    if (this.ya.available && !import.meta.env.VITE_SERVER_URL) { ui.menuError(t('errNoServer')); return; }
    ui.setBusy(true);
    try {
      await this.net.connect();
      this.selfId = this.net.id;
      this.voice.setup(this.net.id, this.net.ice);
      action(name);
    } catch (e) {
      console.warn('connect failed', e);
      ui.menuError(t('errConn'));
    } finally {
      ui.setBusy(false);
    }
  }

  onError(code) {
    const map = { no_room: 'errRoom', full: 'errFull', started: 'errStarted', busy: 'errBusy', need_players: 'needPlayers' };
    const msg = t(map[code] || 'errConn');
    if (this.phase === 'menu') this.ui.menuError(msg); else this.notify(msg);
  }

  notify(text) {
    if (this.phase === 'lobby') this.ui.setLobbyHint(text);
    else this.ui.info(text, 4000);
  }

  toggleSound() {
    this.audio.unlock();
    this.audio.setEnabled(!this.audio.enabled);
    this.ya.save.sound = this.audio.enabled; this.ya.persist();
    this.ui.setSoundIcons(this.audio.enabled);
    this.audio.play('click');
  }

  async onMic() {
    const { voice, ui } = this;
    this.audio.unlock();
    if (!voice.supported) { this.notify(t('micUnsupported')); return; }
    if (voice.micOn) { voice.stopMic(true); ui.setMic(false); return; }
    if (!this.micAsked) {
      const ok = await ui.confirm(t('micAskTitle'), t('micAskText'), t('allow'), t('cancel'));
      if (!ok) return;
      this.micAsked = true;
    }
    const r = await voice.toggleMic();
    if (r === 'denied') this.notify(t('micDenied'));
    else if (r === 'unsupported') this.notify(t('micUnsupported'));
    ui.setMic(voice.micOn);
  }

  leave() {
    const go = () => {
      this.net.send({ t: 'leave' });
      this.resetToMenu();
    };
    if (this.phase === 'results') {
      this.ya.showInterstitial(() => this.audio.setPaused(true), () => { this.audio.setPaused(document.hidden); go(); });
    } else go();
  }

  resetToMenu() {
    this.voice.closeAll();
    this.ui.setMic(false);
    this.world.clearPlayers();
    this.input.enabled = false; this.input.reset();
    this.match = null; this.room = null; this.phase = 'menu'; this.paused = false;
    this.ui.setPause(false);
    this.ya.gameplayStop();
    this.ui.setStats(this.ya.save);
    this.ui.show('menu');
    this.world.showMap('classic');
  }

  // ====================================================================== room / lobby
  onRoom(m) {
    this.room = m;
    this.voice.sync(m.players);
    if (m.state === 'lobby') {
      if (this.phase !== 'lobby') this.enterLobby();
      this.world.showMap(m.map);
      this.ui.renderLobby(m, this.selfId, this.voice);
    } else if (this.phase === 'match') {
      for (const id of [...this.world.chars.keys()]) {
        if (!m.players.find((p) => p.id === id)) this.world.removePlayer(id);
      }
    }
    if (this.phase === 'lobby') this.audio.play('join');
  }

  enterLobby() {
    this.phase = 'lobby';
    this.match = null;
    this.world.clearPlayers();
    this.input.enabled = false; this.input.reset();
    this.paused = false; this.ui.setPause(false);
    this.ya.gameplayStop();
    this.ui.setMic(this.voice.micOn);
    this.ui.show('lobby');
  }

  refreshVoiceUI() {
    if (!this.room) return;
    if (this.phase === 'lobby') this.ui.renderLobby(this.room, this.selfId, this.voice);
    this.ui.setMic(this.voice.micOn);
  }

  // ====================================================================== match
  startMatch(m) {
    const room = this.room;
    if (!room) return;
    this.phase = 'match';
    const map = MAPS[m.map];
    this.world.showMap(m.map);
    this.world.clearPlayers();
    const meta = new Map();
    for (const p of room.players) {
      meta.set(p.id, p);
      this.world.addPlayer(p.id, p.c, p.name, p.id === this.selfId);
    }
    this.match = {
      mapId: m.map, map, roundTime: m.rt, meta,
      pred: newPlayerState(), havePred: false, pending: [], outbox: [], lastSend: 0, acc: 0,
      visOff: { x: 0, y: 0, z: 0 }, myAlive: false,
      buf: new Map(), latest: new Map(), ph: 'cd', tl: m.rt, cd: 3, wasPlay: false, camSnap: true, goUntil: 0,
    };
    this.lastCount = -1;
    this.input.enabled = true;
    this.input.reset();
    this.paused = false;
    this.ui.setPause(false);
    this.ui.clearFeed();
    this.ui.center('');
    this.ui.setTime(m.rt);
    this.ui.setMic(this.voice.micOn);
    this.ui.setControlsHint(this.input.isTouch || document.body.classList.contains('touch'));
    this.ui.info(document.body.classList.contains('touch') ? t('controlsTouch') : t('controls'), 8000);
    this.ui.show('hud');
  }

  onSnapshot(m) {
    const mt = this.match;
    if (!mt || this.phase !== 'match') return;
    const now = performance.now();
    mt.ph = m.ph; mt.tl = m.tl; mt.cd = m.cd;
    for (const e of m.p) {
      let b = mt.buf.get(e.i);
      if (!b) { b = []; mt.buf.set(e.i, b); }
      b.push({ t: now, e });
      if (b.length > 40) b.shift();
      mt.latest.set(e.i, e);
    }
    const me = mt.latest.get(this.selfId);
    if (me) this.reconcile(me, m.ph);
    if (m.ev) for (const ev of m.ev) this.onEvent(ev);
  }

  reconcile(e, ph) {
    const mt = this.match;
    const wasAlive = mt.myAlive;
    mt.myAlive = !!e.al;
    const controllable = ph === 'play' && e.al;
    const tmp = copyState({}, e);
    if (!mt.havePred || !controllable || !wasAlive) {
      copyState(mt.pred, tmp);
      mt.havePred = true;
      mt.pending.length = 0;
      mt.visOff.x = mt.visOff.y = mt.visOff.z = 0;
      return;
    }
    const pend = mt.pending;
    while (pend.length && pend[0].seq <= e.q) pend.shift();
    for (let i = 0; i < pend.length; i++) stepPlayer(tmp, pend[i], mt.map);
    const p = mt.pred;
    const ex = p.x - tmp.x, ey = p.y - tmp.y, ez = p.z - tmp.z;
    if (Math.hypot(ex, ey, ez) > 3) { mt.visOff.x = mt.visOff.y = mt.visOff.z = 0; }
    else { mt.visOff.x += ex; mt.visOff.y += ey; mt.visOff.z += ez; }
    copyState(p, tmp);
  }

  /** One fixed 60 Hz client tick: sample input, predict, queue for sending. */
  tick() {
    const mt = this.match;
    if (!mt || mt.ph !== 'play' || !mt.myAlive || !mt.havePred || this.paused || this.helpOpen) return;
    const s = this.input.sample();
    const seq = ++this.seq;
    const inp = { seq, mx: s.mx, mz: s.mz, jump: s.jump, dash: s.dash, push: s.push };
    mt.pending.push(inp);
    if (mt.pending.length > 300) mt.pending.shift();
    const ev = stepPlayer(mt.pred, inp, mt.map);
    mt.outbox.push([seq, s.mx, s.mz, (s.jump ? F_JUMP : 0) | (s.dash ? F_DASH : 0) | (s.push ? F_PUSH : 0)]);
    const id = this.selfId;
    if (ev & EV_JUMP) { this.audio.play('jump'); this.world.trigger(id, 'jump'); }
    if (ev & EV_DASH) { this.audio.play('dash'); this.world.trigger(id, 'dash'); }
    if (ev & EV_PUSH) { this.audio.play('push'); this.world.trigger(id, 'push'); }
    if (ev & EV_LAND) { this.audio.play('land'); this.world.trigger(id, 'land'); }
  }

  flushInputs(now) {
    const mt = this.match;
    if (mt.outbox.length && now - mt.lastSend >= SEND_EVERY_MS) {
      this.net.send({ t: 'in', i: mt.outbox });
      mt.outbox = [];
      mt.lastSend = now;
    }
  }

  // ====================================================================== events / effects
  colorOf(id) {
    const p = this.match?.meta.get(id) || this.room?.players.find((q) => q.id === id);
    return COLORS[(p ? p.c : 0) % COLORS.length].hex;
  }
  nameOf(id) {
    const p = this.match?.meta.get(id) || this.room?.players.find((q) => q.id === id);
    return p ? p.name : '?';
  }

  onEvent(ev) {
    const w = this.world, a = this.audio, me = this.selfId;
    switch (ev.k) {
      case 'j': if (ev.id !== me) { w.trigger(ev.id, 'jump'); a.play('jump'); } break;
      case 'd': if (ev.id !== me) { w.trigger(ev.id, 'dash'); a.play('dash'); } break;
      case 'p': if (ev.id !== me) { w.trigger(ev.id, 'push'); a.play('push'); } break;
      case 'h':
        w.trigger(ev.v, 'hit');
        w.burst(ev.x, ev.y, ev.z, this.colorOf(ev.v), 10, 5, 0.5);
        w.ring(ev.x, ev.y - 0.7, ev.z, 0xffffff);
        a.play('hit');
        if (ev.v === me) { w.shake(0.6); navigator.vibrate?.(35); }
        break;
      case 'ko': {
        const lava = ev.c === 'lava';
        w.burst(ev.x, ev.y + 0.5, ev.z, lava ? 0xff7a1a : this.colorOf(ev.v), lava ? 24 : 14, lava ? 6 : 4, 0.9);
        a.play(lava ? 'lava' : 'fall');
        if (ev.a === me) a.play('ko');
        if (ev.v === me) w.shake(0.5);
        const txt = ev.a
          ? t('knocked', { a: this.nameOf(ev.a), v: this.nameOf(ev.v) })
          : t(lava ? 'fellLava' : 'fellVoid', { v: this.nameOf(ev.v) });
        this.ui.addFeed(txt);
        break;
      }
      case 'r':
        w.burst(ev.x, ev.y + 0.8, ev.z, this.colorOf(ev.id), 16, 4, 0.7);
        w.ring(ev.x, ev.y + 0.05, ev.z, this.colorOf(ev.id));
        if (ev.id === me) a.play('respawn');
        break;
      default:
    }
  }

  onEnd(m) {
    if (this.phase !== 'match' && this.phase !== 'lobby') return;
    this.phase = 'results';
    this.input.enabled = false; this.input.reset();
    this.paused = false; this.ui.setPause(false);
    this.ya.gameplayStop();
    const me = m.res.find((r) => r.id === this.selfId);
    const won = m.win.includes(this.selfId);
    if (me) { this.ya.recordMatch(me.score, won); this.ui.setStats(this.ya.save); }
    this.audio.play(won ? 'win' : 'lose');
    this.ui.center('');
    this.ui.renderResults(m, this.selfId, this.room?.host === this.selfId);
    this.ui.show('results');
  }

  // ====================================================================== frame loop
  start() {
    const loop = (now) => {
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  frame(nowMs) {
    const dt = Math.min(0.1, Math.max(0.0001, (nowMs - this.last) / 1000));
    this.last = nowMs;
    this.time += dt;
    this.frames++; this.fpsT += dt;
    if (this.fpsT >= 1) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }

    if (this.phase === 'match' && this.match) this.updateMatch(dt, nowMs);
    else this.world.menuCamera(this.time);

    // Yandex gameplay start/stop notifications
    const playing = this.phase === 'match' && this.match?.ph === 'play' && !this.paused && !this.helpOpen && !document.hidden;
    if (playing) this.ya.gameplayStart(); else this.ya.gameplayStop();

    this.world.update(dt, this.time);
    this.world.render();
  }

  updateMatch(dt, nowMs) {
    const mt = this.match;
    const w = this.world;

    mt.acc += dt;
    let n = 0;
    while (mt.acc >= DT && n < 6) { mt.acc -= DT; n++; this.tick(); }
    if (n >= 6) mt.acc = 0;
    this.flushInputs(nowMs);

    // decay visual error offset
    const k = Math.exp(-12 * dt);
    mt.visOff.x *= k; mt.visOff.y *= k; mt.visOff.z *= k;

    const renderT = nowMs - INTERP_MS;
    const positions = [];
    let mine = null;
    for (const [id] of w.chars) {
      const latest = mt.latest.get(id);
      if (!latest) continue;
      let s;
      if (id === this.selfId && mt.havePred) {
        const p = mt.pred;
        s = {
          x: p.x + mt.visOff.x, y: p.y + mt.visOff.y, z: p.z + mt.visOff.z, ry: p.ry,
          vx: p.vx, vy: p.vy, vz: p.vz, g: p.g, alive: !!latest.al, inv: latest.iv,
        };
        mine = s;
      } else {
        s = this.sampleRemote(id, renderT);
        if (!s) continue;
      }
      w.pose(id, s, dt, this.time, mt.map);
      if (s.alive) positions.push(s);
    }

    // camera: blend of my position and the centroid of everyone
    if (positions.length) {
      let cx = 0, cz = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const p of positions) {
        cx += p.x; cz += p.z;
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
      cx /= positions.length; cz /= positions.length;
      let fx = cx, fz = cz;
      if (mine && mine.alive) { fx = mine.x * 0.5 + cx * 0.5; fz = mine.z * 0.5 + cz * 0.5; }
      w.setCamera(fx, fz, maxX - minX, maxZ - minZ, dt, mt.camSnap);
      mt.camSnap = false;
    }

    this.updateHud(nowMs);
  }

  sampleRemote(id, renderT) {
    const mt = this.match;
    const b = mt.buf.get(id);
    if (!b || !b.length) return null;
    const latest = mt.latest.get(id);
    let k = -1;
    for (let i = 0; i < b.length; i++) { if (b[i].t <= renderT) k = i; else break; }
    let e0, e1, f = 0;
    if (k < 0) { e0 = e1 = b[0].e; }
    else if (k >= b.length - 1) { e0 = e1 = b[b.length - 1].e; }
    else {
      e0 = b[k].e; e1 = b[k + 1].e;
      f = (renderT - b[k].t) / Math.max(1, b[k + 1].t - b[k].t);
      if (Math.hypot(e1.x - e0.x, e1.z - e0.z) > 4 || Math.abs(e1.y - e0.y) > 4) { e0 = e1; f = 0; } // teleport (respawn)
    }
    const l = (a, c) => a + (c - a) * f;
    let dry = e1.ry - e0.ry; dry = Math.atan2(Math.sin(dry), Math.cos(dry));
    return {
      x: l(e0.x, e1.x), y: l(e0.y, e1.y), z: l(e0.z, e1.z), ry: e0.ry + dry * f,
      vx: l(e0.vx, e1.vx), vy: l(e0.vy, e1.vy), vz: l(e0.vz, e1.vz), g: !!e1.g,
      alive: !!latest.al, inv: latest.iv,
    };
  }

  updateHud(nowMs) {
    const mt = this.match, ui = this.ui;
    // timer and countdown
    if (mt.ph === 'cd') {
      ui.setTime(mt.roundTime);
      const c = Math.max(1, Math.ceil(mt.cd));
      if (c !== this.lastCount) { this.lastCount = c; ui.center(String(c)); this.audio.play('beep'); }
    } else {
      ui.setTime(mt.tl);
      if (!mt.wasPlay) {
        mt.wasPlay = true; mt.goUntil = nowMs + 900;
        ui.center(t('go')); this.audio.play('go');
      } else if (mt.goUntil && nowMs > mt.goUntil) { mt.goUntil = 0; ui.center(''); }
      if (mt.tl <= 10 && mt.tl > 0 && Math.ceil(mt.tl) !== this.lastTickSec) { this.lastTickSec = Math.ceil(mt.tl); this.audio.play('tick'); }
    }

    // respawn hint
    const me = mt.latest.get(this.selfId);
    if (me && !me.al && mt.ph === 'play' && me.rs > 0) ui.info(t('respawn', { n: Math.ceil(me.rs) }), 1200);

    // scoreboard
    const list = this.room ? this.room.players.map((p) => {
      const e = mt.latest.get(p.id);
      return { id: p.id, name: p.name, c: p.c, bot: p.bot, mic: p.mic, score: e ? e.sc : 0, alive: e ? !!e.al : true };
    }) : [];
    ui.renderBoard(list, this.selfId, this.voice);

    if (nowMs - this.pingT > 500) { this.pingT = nowMs; ui.setPing(this.net.ping, this.fps); }
  }
}
