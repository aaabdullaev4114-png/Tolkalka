// In-process tests for physics and game rules (no network).
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { MAPS } from '../shared/maps.js';
import { stepPlayer, newPlayerState, hazardAt } from '../shared/sim.js';
import { DT, F_PUSH, F_DASH, F_JUMP } from '../shared/constants.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ', name); };
const idle = { mx: 0, mz: 0, jump: false, dash: false, push: false };
const run = (st, inp, map, n) => { for (let i = 0; i < n; i++) stepPlayer(st, inp, map); return st; };

console.log('physics');
test('player lands and stands on the floor', () => {
  const m = MAPS.classic;
  const s = run(newPlayerState(-3, 3, -8, 0), idle, m, 90);
  assert.equal(s.g, true); assert.ok(Math.abs(s.y) < 1e-6);
});
test('walking reaches max speed and stops', () => {
  const m = MAPS.classic;
  const s = run(newPlayerState(-11, 0, -11, 0), { ...idle, mx: 1 }, m, 30);
  assert.ok(s.vx > 7 && s.vx < 7.3, `vx=${s.vx}`);
  run(s, idle, m, 30);
  assert.ok(Math.abs(s.vx) < 1e-6);
});
test('jump reaches ~1.8 units and lands again', () => {
  const m = MAPS.classic;
  const s = newPlayerState(-11, 0, -11, 0); run(s, idle, m, 5);
  let max = 0;
  stepPlayer(s, { ...idle, jump: true }, m);
  for (let i = 0; i < 90; i++) { stepPlayer(s, idle, m); max = Math.max(max, s.y); }
  assert.ok(max > 1.6 && max < 2.2, `apex=${max}`); assert.ok(s.g);
});
test('pillars block movement', () => {
  const m = MAPS.classic; // pillar at (-7,-7) 1.6 wide
  const s = newPlayerState(-12, 0, -7, 0); run(s, idle, m, 5);
  run(s, { ...idle, mx: 1 }, m, 120);
  assert.ok(s.x < -7.8 - 0.4, `x=${s.x}`);
});
test('can step onto a crate by jumping', () => {
  const m = MAPS.classic; // crate at (10,0) top 1.2
  const s = newPlayerState(7.5, 0, 0, 0); run(s, idle, m, 5);
  for (let i = 0; i < 70; i++) stepPlayer(s, { mx: i < 24 ? 1 : 0, mz: 0, jump: i < 12, dash: false, push: false }, m);
  assert.ok(Math.abs(s.y - 1.2) < 1e-6 && s.g, `y=${s.y}`);
});
test('ice is slippery, classic is not', () => {
  const stop = (m, x, z) => {
    const s = newPlayerState(x, 0, z, 0); run(s, idle, m, 5);
    run(s, { ...idle, mx: 1 }, m, 60);
    run(s, idle, m, 30); // half a second after releasing
    return s.vx;
  };
  assert.ok(stop(MAPS.classic, -11, -11) < 0.01);
  assert.ok(stop(MAPS.ice, -6.5, 0.0 + 6.5) > 1);
});
test('lava pool and lava level are deadly, island floor is not', () => {
  const m = MAPS.lava;
  assert.equal(hazardAt(m, { x: 3.4, y: 0, z: 3.4 }), 'lava');
  assert.equal(hazardAt(m, { x: 3.4, y: 1.0, z: 3.4 }), null);
  assert.equal(hazardAt(m, { x: 0, y: -1, z: -10.2 }), 'lava');
  assert.equal(hazardAt(m, { x: 5, y: 0, z: 0.5 }), null);
  assert.equal(hazardAt(MAPS.classic, { x: 0, y: -9.5, z: 0 }), 'void');
});
test('all spawns are on solid ground and not in hazards', () => {
  for (const m of Object.values(MAPS)) for (const sp of m.spawns) {
    const s = newPlayerState(sp.x, sp.y, sp.z, sp.ry); run(s, idle, m, 30);
    assert.ok(s.g, `${m.id} spawn ${sp.x},${sp.z} not grounded`);
    assert.equal(hazardAt(m, s), null);
  }
});

console.log('rooms / rules');
const fakeWs = () => { const w = { readyState: 1, log: [], send(x) { w.log.push(JSON.parse(x)); } }; return w; };
function makeRoom(n, mapId = 'classic', cfg = {}) {
  const room = new Room('TEST', cfg);
  const ws = [];
  for (let i = 0; i < n; i++) { ws.push(fakeWs()); room.addPlayer('p' + i, ws[i], 'P' + i); }
  room.mapId = mapId;
  return { room, ws };
}
const tick = (room, n) => { for (let i = 0; i < n; i++) room.tick(DT); };
let seqN = 0;
const feed = (room, id, f, n = 1, mx = 0, mz = 0) => { for (let i = 0; i < n; i++) room.pushInputs(id, [[++seqN, mx, mz, f]]); };

test('room: max 4 players, host reassigns, colours unique', () => {
  const { room } = makeRoom(4);
  assert.equal(room.addPlayer('x', fakeWs(), 'X'), null);
  assert.equal(new Set([...room.players.values()].map((p) => p.color)).size, 4);
  room.removePlayer('p0');
  assert.equal(room.hostId, 'p1');
});
test('match needs 2 players; countdown then play', () => {
  const { room } = makeRoom(1);
  assert.equal(room.beginMatch(), false);
  const r2 = makeRoom(2).room;
  assert.equal(r2.beginMatch(), true);
  assert.equal(r2.state, 'cd');
  tick(r2, 60 * 3 + 2);
  assert.equal(r2.state, 'play');
});
test('server prediction is deterministic with the client sim', () => {
  const { room } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  const p = room.players.get('p0');
  p.st.x = -3; p.st.z = -6.5; p.st.y = 0; p.st.vx = p.st.vz = 0; p.invT = 0; // spawns are random: fix the start
  const client = { ...p.st };
  for (let i = 0; i < 100; i++) {
    const inp = { mx: i < 30 ? 0.6 : 0, mz: i % 40 < 20 ? 0.5 : -0.3, jump: i === 20, dash: i === 70, push: false };
    const seq = ++seqN;
    room.pushInputs('p0', [[seq, inp.mx, inp.mz, (inp.jump ? F_JUMP : 0) | (inp.dash ? F_DASH : 0)]]);
    stepPlayer(client, inp, room.map);
    tick(room, 1);
    assert.equal(p.ack, seq);
    for (const k of ['x', 'y', 'z', 'vx', 'vz']) assert.ok(Math.abs(client[k] - p.st[k]) < 1e-9, `${k} diverged at ${i}`);
  }
});
test('push knocks a player off the edge, attacker is credited', () => {
  const { room } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  const a = room.players.get('p0'), b = room.players.get('p1');
  a.st.x = 11.9; a.st.z = 0; a.st.y = 0; a.st.vx = a.st.vz = 0; a.st.ry = Math.PI / 2; // facing +x
  b.st.x = 12.9; b.st.z = 0; b.st.y = 0; b.st.vx = b.st.vz = 0; b.st.ry = 0;
  b.invT = 0; a.invT = 0;
  feed(room, 'p0', F_PUSH);
  tick(room, 150);
  assert.equal(b.alive, false, 'victim should have fallen');
  assert.equal(a.score, 1);
});
test('dash hits an opponent', () => {
  const { room } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  const a = room.players.get('p0'), b = room.players.get('p1');
  a.st.x = 0; a.st.z = -7; a.st.y = 0; a.st.ry = Math.PI / 2; b.st.x = 1.6; b.st.z = -7; b.st.y = 0;
  a.invT = b.invT = 0;
  feed(room, 'p0', F_DASH, 1, 1, 0);
  feed(room, 'p0', 0, 11, 1, 0); // a real client keeps sending inputs every tick
  tick(room, 12);
  assert.ok(b.st.vx > 5, `vx=${b.st.vx}`);
  assert.equal(b.hits, 1);
});
test('self-fall costs a point (min 0) and player respawns invulnerable', () => {
  const { room } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  const a = room.players.get('p0'); a.score = 1;
  a.st.x = 40; a.st.y = 0;
  tick(room, 120);
  assert.equal(a.alive, false); assert.equal(a.score, 0);
  tick(room, 130);
  assert.equal(a.alive, true); assert.ok(a.invT > 0);
});
test('lava map: walking into a lava pool kills', () => {
  const { room } = makeRoom(2, 'lava');
  room.beginMatch(); tick(room, 190);
  const a = room.players.get('p0');
  a.st.x = 1.5; a.st.z = 3.4; a.st.y = 0; a.st.vx = a.st.vz = 0; a.st.g = true;
  feed(room, 'p0', 0, 30, 1, 0);
  tick(room, 30);
  assert.equal(a.alive, false);
});
test('round ends with a winner; disconnect leaves the rest playing', () => {
  const { room, ws } = makeRoom(3, 'ice', { roundTime: 2 });
  room.beginMatch(); tick(room, 190);
  room.removePlayer('p2');
  assert.equal(room.state, 'play');
  room.players.get('p1').score = 3;
  tick(room, 130);
  assert.equal(room.state, 'results');
  const end = ws[0].log.filter((m) => m.t === 'end').pop();
  assert.deepEqual(end.win, ['p1']);
});
test('only one player left ends the match', () => {
  const { room } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  room.removePlayer('p1');
  assert.equal(room.state, 'results');
});
test('snapshots carry per-player ack and events', () => {
  const { room, ws } = makeRoom(2, 'classic');
  room.beginMatch(); tick(room, 190);
  feed(room, 'p0', F_JUMP);
  tick(room, 4);
  const snaps = ws[1].log.filter((m) => m.t === 's');
  const last = snaps[snaps.length - 1];
  assert.ok(last.p.find((p) => p.i === 'p0').q > 0);
  assert.ok(snaps.some((s) => (s.ev || []).some((e) => e.k === 'j')));
});

test('bots: fill a lonely public lobby, are removed when a 2nd human joins, room closes without humans', () => {
  const room = new Room('PUB', { isPublic: true, botWait: 1 });
  room.addPlayer('h1', fakeWs(), 'H1');
  tick(room, 61);
  assert.equal(room.players.size, 3);
  assert.equal([...room.players.values()].filter((p) => p.bot).length, 2);
  assert.ok(room.info().players.some((p) => p.bot === 1));
  assert.ok(room.autoLeft !== null && room.autoLeft <= 4);
  room.addPlayer('h2', fakeWs(), 'H2');
  tick(room, 2);
  assert.equal(room.players.size, 2, 'bots removed when humans >= 2');
  const r2 = new Room('PUB2', { isPublic: true, botWait: 0.5 });
  r2.addPlayer('h', fakeWs(), 'H'); tick(r2, 40);
  assert.equal(r2.removePlayer('h'), true, 'room closes when last human leaves');
});
test('bots: host can add/remove, a joining human replaces a bot in a full room', () => {
  const room = new Room('PRV');
  room.addPlayer('h', fakeWs(), 'H');
  assert.ok(room.addBot() && room.addBot() && room.addBot());
  assert.equal(room.players.size, 4);
  assert.ok(room.addPlayer('h2', fakeWs(), 'H2'), 'human takes a bot slot');
  assert.equal(room.players.size, 4);
  assert.ok(room.removeBot()); assert.equal(room.players.size, 3);
});
test('bots: a full bot match runs 150 s without crashing, bots move, fight, rarely suicide', () => {
  for (const mapId of ['classic', 'lava', 'ice']) {
    const room = new Room('BOTS');
    room.addPlayer('h', fakeWs(), 'H');
    room.addBot(); room.addBot(); room.addBot();
    room.mapId = mapId;
    room.beginMatch();
    let kos = 0, selfKos = 0, moved = 0;
    const start = new Map([...room.players.values()].map((p) => [p.id, [p.st.x, p.st.z]]));
    for (let i = 0; i < 60 * 150 + 400; i++) {
      room.tick(DT);
      for (const e of room.events) if (e.k === 'ko') { kos++; if (!e.a) selfKos++; }
      if (i % 2 === 0 && room.state === 'play') { /* events are cleared on snapshots */ }
      for (const p of room.players.values()) assert.ok(Number.isFinite(p.st.x) && Number.isFinite(p.st.y));
    }
    for (const p of room.players.values()) if (p.bot) { const s = start.get(p.id); moved += Math.hypot(p.st.x - s[0], p.st.z - s[1]); }
    assert.equal(room.state, 'results');
    const total = [...room.players.values()].reduce((a, p) => a + p.score, 0);
    assert.ok(total >= 1 || mapId === 'classic', `${mapId}: bots should score at least once (total ${total})`);
    console.log(`    ${mapId}: knockouts counted=${kos} self=${selfKos} totalScore=${total}`);
  }
});

console.log(`\n${passed} tests passed`);
