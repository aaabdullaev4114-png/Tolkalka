// Integration test: real WebSocket clients against the real server.
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { stepPlayer, newPlayerState } from '../shared/sim.js';
import { MAPS } from '../shared/maps.js';

const srv = startServer({ port: 0, quiet: true, cfg: { roundTime: 4, autoStart: 1, botWait: 0.5 } });
await new Promise((r) => srv.server.once('listening', r));
const port = srv.server.address().port;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (n) => { passed++; console.log('  ok  ', n); };

class Bot {
  constructor(name) { this.name = name; this.msgs = []; this.waiters = []; }
  async connect() {
    this.ws = new WebSocket(`ws://localhost:${port}/ws`);
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      this.msgs.push(m);
      this.waiters = this.waiters.filter((w) => !(w.f(m) && (w.r(m), true)));
    });
    this.ws.on('close', () => { this.closed = true; });
    await this.wait((m) => m.t === 'welcome').then((m) => { this.id = m.id; this.ice = m.ice; });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  wait(f, ms = 5000) {
    const found = this.msgs.find(f);
    if (found) return Promise.resolve(found);
    return new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('timeout waiting for message')), ms);
      this.waiters.push({ f, r: (m) => { clearTimeout(to); res(m); } });
    });
  }
  last(t) { return [...this.msgs].reverse().find((m) => m.t === t); }
  clear() { this.msgs = []; }
}

try {
  console.log('network');
  const bots = [new Bot('A'), new Bot('B'), new Bot('C'), new Bot('D'), new Bot('E')];
  for (const b of bots) await b.connect();
  assert.ok(bots[0].ice.length > 0); ok('welcome with ICE servers');

  bots[0].send({ t: 'create', name: 'Alice' });
  const joined = await bots[0].wait((m) => m.t === 'joined');
  assert.equal(joined.code.length, 4); ok('room created, code ' + joined.code);

  bots[1].send({ t: 'join', code: 'ZZZZ', name: 'x' });
  assert.equal((await bots[1].wait((m) => m.t === 'err')).c, 'no_room'); bots[1].clear(); ok('unknown code rejected');

  for (const b of [bots[1], bots[2], bots[3]]) b.send({ t: 'join', code: joined.code.toLowerCase(), name: b.name });
  await sleep(150);
  bots[4].send({ t: 'join', code: joined.code, name: 'E' });
  assert.equal((await bots[4].wait((m) => m.t === 'err')).c, 'full'); ok('5th player rejected (room full)');

  const room = bots[3].last('room');
  assert.equal(room.players.length, 4);
  assert.equal(new Set(room.players.map((p) => p.c)).size, 4);
  assert.equal(room.host, bots[0].id); ok('lobby: 4 players, unique colours, host = creator');

  bots[1].send({ t: 'map', map: 'ice' }); await sleep(100);
  assert.equal(bots[2].last('room').map, 'classic'); ok('non-host cannot change map');
  bots[0].send({ t: 'map', map: 'ice' }); await sleep(100);
  assert.equal(bots[2].last('room').map, 'ice'); ok('host changes map');

  bots[1].send({ t: 'start' }); await sleep(100);
  assert.equal(bots[0].last('room').state, 'lobby'); ok('non-host cannot start');

  // voice signalling relay stays inside the room
  bots[1].send({ t: 'rtc', to: bots[2].id, d: { type: 'offer', sdp: 'x' } });
  const rtc = await bots[2].wait((m) => m.t === 'rtc');
  assert.equal(rtc.from, bots[1].id);
  bots[1].send({ t: 'rtc', to: bots[4].id, d: { type: 'offer', sdp: 'x' } });
  await sleep(150);
  assert.equal(bots[4].last('rtc'), undefined); ok('WebRTC signalling relayed only within the room');

  bots[1].send({ t: 'mic', on: true }); await sleep(100);
  assert.equal(bots[0].last('room').players.find((p) => p.id === bots[1].id).mic, true); ok('mic state broadcast');

  for (const b of bots) b.clear();
  bots[0].send({ t: 'start' });
  const match = await bots[3].wait((m) => m.t === 'match');
  assert.equal(match.map, 'ice'); ok('match started on selected map');

  // bot A plays: predicted locally with the shared sim and compared to server acks
  const map = MAPS.ice;
  const A = bots[0];
  await A.wait((m) => m.t === 's');
  const snap0 = A.last('s').p.find((p) => p.i === A.id);
  const pred = newPlayerState(snap0.x, snap0.y, snap0.z, snap0.ry); pred.g = true;
  const hist = new Map();
  await sleep(3200); // countdown
  assert.equal(A.last('s').ph, 'play'); ok('countdown finished, phase = play');
  let seq = 0, maxDiff = 0, checked = 0;
  for (let k = 0; k < 40; k++) {
    const batch = [];
    for (let j = 0; j < 2; j++) {
      seq++;
      const mx = k < 20 ? 0.5 : 0, mz = 0.3;
      stepPlayer(pred, { mx, mz, jump: seq === 30, dash: false, push: false }, map);
      hist.set(seq, { ...pred });
      batch.push([seq, mx, mz, seq === 30 ? 1 : 0]);
    }
    A.send({ t: 'in', i: batch });
    await sleep(33);
  }
  await sleep(200);
  const snaps = A.msgs.filter((m) => m.t === 's' && m.ph === 'play');
  for (const s of snaps) {
    const me = s.p.find((p) => p.i === A.id);
    const h = hist.get(me.q);
    if (!h || me.q < 3) continue;
    for (const k of ['x', 'y', 'z', 'vx', 'vz']) maxDiff = Math.max(maxDiff, Math.abs(h[k] - me[k]));
    checked++;
  }
  assert.ok(checked > 5, 'checked ' + checked);
  assert.ok(maxDiff < 0.01, 'prediction mismatch ' + maxDiff);
  ok(`client prediction matches server (${checked} snapshots, max diff ${maxDiff.toFixed(4)})`);

  // a player disconnects mid-match; the rest continue
  bots[3].ws.close(); await sleep(250);
  const r2 = bots[0].last('room');
  assert.equal(r2.players.length, 3); assert.equal(r2.state, 'play'); ok('disconnect mid-match: remaining players continue');

  const end = await bots[0].wait((m) => m.t === 'end', 6000);
  assert.ok(end.res.length === 3); ok('round ended, results delivered: ' + JSON.stringify(end.win));

  bots[1].send({ t: 'lobby' }); await sleep(100);
  assert.equal(bots[0].last('room').state, 'results'); ok('non-host cannot return to lobby');
  bots[0].send({ t: 'lobby' }); await sleep(100);
  assert.equal(bots[0].last('room').state, 'lobby'); ok('host returns everyone to lobby');

  bots[0].send({ t: 'again' }); await sleep(100);
  assert.equal(bots[0].last('room').state, 'cd'); ok('host restarts match (rematch)');

  // late join during a match is refused
  bots[4].clear();
  bots[4].send({ t: 'join', code: joined.code, name: 'late' });
  assert.equal((await bots[4].wait((m) => m.t === 'err')).c, 'started'); ok('joining a running match is refused');

  // host leaves -> new host
  bots[0].ws.close(); await sleep(250);
  const r3 = bots[1].last('room');
  assert.ok([bots[1].id, bots[2].id].includes(r3.host)); ok('host leaves: a new host is assigned');

  // garbage does not crash the server
  const evil = new Bot('evil'); await evil.connect();
  evil.ws.send('not json'); evil.ws.send(JSON.stringify({ t: 'in', i: 'zzz' })); evil.ws.send(JSON.stringify({ t: 5 }));
  evil.send({ t: 'create', name: '<script>alert(1)</script>'.repeat(5) });
  const j = await evil.wait((m) => m.t === 'joined'); assert.ok(j.code);
  const nm = evil.last('room').players[0].name;
  assert.ok(nm.length <= 14 && !nm.includes('<')); ok('malformed messages ignored, names sanitised');

  // quick play: public room, joined by the next player, auto-starts with 2+ players
  const q1 = new Bot('Q1'), q2 = new Bot('Q2'), q3 = new Bot('Q3');
  for (const b of [q1, q2, q3]) await b.connect();
  q1.send({ t: 'quick', name: 'Q1' });
  const qj1 = await q1.wait((m) => m.t === 'joined');
  assert.equal(q1.last('room').pub, true);
  await sleep(200); assert.equal(q1.last('room').state, 'lobby'); ok('quick play: alone, waits in a public room');
  q2.send({ t: 'quick', name: 'Q2' });
  const qj2 = await q2.wait((m) => m.t === 'joined');
  assert.equal(qj2.code, qj1.code); ok('quick play: second player lands in the same room');
  await q1.wait((m) => m.t === 'match', 4000);
  assert.equal(q1.last('room').auto === null || q1.last('room').auto >= 0, true);
  ok('quick play: match auto-starts with 2 players');
  q3.send({ t: 'quick', name: 'Q3' });
  const qj3 = await q3.wait((m) => m.t === 'joined');
  assert.notEqual(qj3.code, qj1.code); ok('quick play: running match is not joined, new public room opened');
  for (const b of [q1, q2, q3]) b.ws.terminate();

  // bots: a lonely quick-play player gets bot opponents and a match starts by itself
  const lone = new Bot('Lone'); await lone.connect();
  lone.send({ t: 'quick', name: 'Lone' });
  await lone.wait((m) => m.t === 'joined');
  await lone.wait((m) => m.t === 'match', 6000);
  const rm = lone.last('room');
  assert.ok(rm.players.filter((p) => p.bot).length === 2); ok('quick play alone: 2 bots join and the match auto-starts');
  await sleep(1500);
  const snap = lone.last('s');
  const botIds = rm.players.filter((p) => p.bot).map((p) => p.id);
  assert.ok(snap.p.filter((p) => botIds.includes(p.i)).every((p) => Number.isFinite(p.x)));
  ok('bots appear in snapshots');
  lone.send({ t: 'rtc', to: botIds[0], d: { x: 1 } });
  lone.ws.terminate();
  // host adds a bot in a private room
  const ph = new Bot('PH'); await ph.connect();
  ph.send({ t: 'create', name: 'PH' }); await ph.wait((m) => m.t === 'joined');
  ph.send({ t: 'bot', on: true }); await sleep(200);
  assert.equal(ph.last('room').players.filter((p) => p.bot).length, 1); ok('host can add a bot in a private room');
  ph.send({ t: 'bot', on: false }); await sleep(200);
  assert.equal(ph.last('room').players.filter((p) => p.bot).length, 0); ok('host can remove the bot');
  ph.ws.terminate();

  const health = await fetch(`http://localhost:${port}/health`).then((r) => r.json());
  assert.equal(health.ok, true); ok('/health endpoint');

  for (const b of [...bots, evil]) b.ws.terminate();
  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error('\nFAILED:', e);
  process.exitCode = 1;
} finally {
  await srv.close();
}
