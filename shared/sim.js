// Deterministic player simulation. Used by the server (authoritative) and by the
// client (prediction + replay), so the same inputs give the same results on both sides.

import {
  DT, R, H, GRAVITY, JUMP_V, MAX_SPEED, AIR_CTRL, COYOTE, STEP_UP, EDGE,
  DASH_TIME, DASH_SPEED, DASH_COOLDOWN, PUSH_COOLDOWN, DEATH_Y,
} from './constants.js';

export const EV_JUMP = 1;
export const EV_DASH = 2;
export const EV_PUSH = 4;
export const EV_LAND = 8;

export function newPlayerState(x = 0, y = 0, z = 0, ry = 0) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, ry, g: false, dt: 0, dc: 0, pc: 0, cy: 0 };
}

const KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'ry', 'g', 'dt', 'dc', 'pc', 'cy'];
export function copyState(dst, src) {
  for (const k of KEYS) dst[k] = src[k];
  dst.g = !!dst.g;
  return dst;
}

const overlap = (b, x, z, e) => x >= b.x0 - e && x <= b.x1 + e && z >= b.z0 - e && z <= b.z1 + e;

/** Height of the highest surface under (x,z) that is reachable from height fromY. */
export function groundTop(map, x, z, fromY) {
  let best = -Infinity;
  for (const b of map.boxes) {
    if (overlap(b, x, z, 0) && b.y1 <= fromY + STEP_UP && b.y1 > best) best = b.y1;
  }
  return best;
}

export function hazardAt(map, s) {
  if (s.y < DEATH_Y) return 'void';
  if (map.lavaY != null && s.y < map.lavaY) return 'lava';
  for (const p of map.pools) {
    if (s.y < p.y + 0.35 && s.x >= p.x0 && s.x <= p.x1 && s.z >= p.z0 && s.z <= p.z1) return 'lava';
  }
  return null;
}

function moveCollide(p, map, dt) {
  const boxes = map.boxes;
  const prevY = p.y;

  // ---- vertical ----
  p.y += p.vy * dt;
  p.g = false;
  if (p.vy <= 0) {
    let best = -Infinity;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!overlap(b, p.x, p.z, EDGE)) continue;
      if (prevY >= b.y1 - STEP_UP && p.y <= b.y1 && b.y1 > best) best = b.y1;
    }
    if (best > -Infinity) { p.y = best; p.vy = 0; p.g = true; }
  } else {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!overlap(b, p.x, p.z, 0)) continue;
      if (prevY + H <= b.y0 + 0.01 && p.y + H > b.y0) { p.y = b.y0 - H; p.vy = 0; }
    }
  }

  // ---- horizontal ----
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const bounce = map.physics.bounce;
  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (p.y >= b.y1 - STEP_UP || p.y + H <= b.y0) continue;
      const cx = p.x < b.x0 ? b.x0 : p.x > b.x1 ? b.x1 : p.x;
      const cz = p.z < b.z0 ? b.z0 : p.z > b.z1 ? b.z1 : p.z;
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= R * R) continue;
      let nx, nz;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nx = dx / d; nz = dz / d;
        const push = R - d;
        p.x += nx * push; p.z += nz * push;
      } else {
        // centre inside the rectangle: push out along the shallowest axis
        const l = p.x - b.x0, r = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z;
        const m = Math.min(l, r, t, bt);
        if (m === l) { nx = -1; nz = 0; p.x = b.x0 - R; }
        else if (m === r) { nx = 1; nz = 0; p.x = b.x1 + R; }
        else if (m === t) { nx = 0; nz = -1; p.z = b.z0 - R; }
        else { nx = 0; nz = 1; p.z = b.z1 + R; }
      }
      const vn = p.vx * nx + p.vz * nz;
      if (vn < 0) {
        p.vx -= (1 + bounce) * vn * nx;
        p.vz -= (1 + bounce) * vn * nz;
      }
    }
  }
}

/**
 * Advance one player by one fixed step.
 * inp: { mx, mz, jump, dash, push }. Returns a bitmask of EV_* events.
 */
export function stepPlayer(p, inp, map, dt = DT) {
  let ev = 0;
  const wasGrounded = p.g;

  if (p.dc > 0) p.dc = Math.max(0, p.dc - dt);
  if (p.pc > 0) p.pc = Math.max(0, p.pc - dt);
  if (p.dt > 0) p.dt = Math.max(0, p.dt - dt);
  p.cy = p.g ? COYOTE : Math.max(0, p.cy - dt);

  let mx = inp.mx, mz = inp.mz;
  let ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; ml = 1; }
  const hasInput = ml > 0.08;
  if (hasInput && p.dt <= 0) p.ry = Math.atan2(mx, mz);

  if (inp.dash && p.dc <= 0 && p.dt <= 0) {
    p.dt = DASH_TIME;
    p.dc = DASH_COOLDOWN;
    ev |= EV_DASH;
  }
  if (inp.jump && (p.g || p.cy > 0)) {
    p.vy = JUMP_V; p.g = false; p.cy = 0;
    ev |= EV_JUMP;
  }
  if (inp.push && p.pc <= 0) {
    p.pc = PUSH_COOLDOWN;
    ev |= EV_PUSH;
  }

  if (p.dt > 0) {
    // dashing: fixed velocity along facing
    p.vx = Math.sin(p.ry) * DASH_SPEED;
    p.vz = Math.cos(p.ry) * DASH_SPEED;
    p.vy += GRAVITY * dt * 0.35;
  } else {
    const ph = map.physics;
    const accel = p.g ? ph.accel : ph.accel * AIR_CTRL;
    const decel = p.g ? ph.decel : ph.decel * 0.25;
    const tx = mx * MAX_SPEED, tz = mz * MAX_SPEED;
    const sp = Math.hypot(p.vx, p.vz);
    let rate = hasInput ? accel : decel;
    if (sp > MAX_SPEED * 1.15) rate = ph.knockDecel;
    const dvx = tx - p.vx, dvz = tz - p.vz;
    const dl = Math.hypot(dvx, dvz);
    const maxd = rate * dt;
    if (dl <= maxd) { p.vx = tx; p.vz = tz; }
    else { p.vx += (dvx / dl) * maxd; p.vz += (dvz / dl) * maxd; }
    p.vy += GRAVITY * dt;
  }
  if (p.vy < -40) p.vy = -40;

  const vyBefore = p.vy;
  moveCollide(p, map, dt);
  if (!wasGrounded && p.g && vyBefore < -4) ev |= EV_LAND;
  return ev;
}
