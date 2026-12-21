// Three.js world: arenas, characters, effects, camera.

import * as THREE from 'three';
import { MAPS } from '../shared/maps.js';
import { COLORS, H } from '../shared/constants.js';
import { groundTop } from '../shared/sim.js';

const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 1000);

// ---------- procedural textures ----------
const tileCache = new Map();
function tileTexture(c1, c2) {
  const key = c1 + c2;
  if (tileCache.has(key)) return tileCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = c1; g.fillRect(0, 0, 128, 128);
  g.fillStyle = c2; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
  g.strokeStyle = 'rgba(0,0,0,0.10)'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tileCache.set(key, tex);
  return tex;
}

function lavaTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#e8420f'; g.fillRect(0, 0, S, S);
  const rnd = mulberry(7);
  const blob = (x, y, r, col) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  };
  for (let i = 0; i < 26; i++) blob(rnd() * S, rnd() * S, 20 + rnd() * 34, 'rgba(255,190,50,0.85)');
  for (let i = 0; i < 18; i++) blob(rnd() * S, rnd() * S, 18 + rnd() * 30, 'rgba(150,15,20,0.75)');
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function nameSprite(name, css) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  g.font = 'bold 30px system-ui, sans-serif';
  const w = Math.min(244, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(15,20,40,0.72)';
  g.beginPath(); g.roundRect(128 - w / 2, 8, w, 48, 24); g.fill();
  g.fillStyle = css; g.beginPath(); g.arc(128 - w / 2 + 18, 32, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 128 + 8, 33, w - 40);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(2.6, 0.65, 1);
  sp.renderOrder = 10;
  return sp;
}

// ---------- map construction ----------
function buildMapGroup(map) {
  const th = map.theme;
  const group = new THREE.Group();
  const updaters = [];

  const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 });
  for (const b of map.boxes) {
    const st = th.styles[b.k];
    const h = b.y1 - b.y0;
    const geo = new THREE.BoxGeometry(b.w, h, b.d);
    const side = new THREE.MeshLambertMaterial({ color: st.side });
    const tex = tileTexture(st.top[0], st.top[1]).clone();
    tex.needsUpdate = true;
    tex.repeat.set(Math.max(1, b.w / 2), Math.max(1, b.d / 2));
    const top = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(geo, [side, side, top, side, side, side]);
    mesh.position.set(b.x, (b.y0 + b.y1) / 2, b.z);
    group.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
    edges.position.copy(mesh.position);
    group.add(edges);
  }

  // lava
  if (map.lavaY != null || map.pools.length) {
    const lt = lavaTexture();
    if (map.lavaY != null) {
      const t = lt.clone(); t.needsUpdate = true; t.repeat.set(14, 14);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshBasicMaterial({ map: t }));
      m.rotation.x = -Math.PI / 2; m.position.y = map.lavaY;
      group.add(m);
      updaters.push((dt, time) => { t.offset.set(time * 0.02, time * 0.012); });
    }
    for (const p of map.pools) {
      const t = lt.clone(); t.needsUpdate = true; t.repeat.set(p.w / 4, p.d / 4);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), new THREE.MeshBasicMaterial({ map: t }));
      m.rotation.x = -Math.PI / 2; m.position.set(p.x, p.y + 0.03, p.z);
      group.add(m);
      updaters.push((dt, time) => { t.offset.set(time * 0.03, -time * 0.02); });
    }
    // volcanoes
    const vm = new THREE.MeshLambertMaterial({ color: 0x3b2a30, flatShading: true });
    for (const [x, z, s] of [[-55, -50, 1.2], [60, -45, 1.5], [-62, 40, 1], [50, 58, 1.3]]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(16 * s, 26 * s, 7), vm);
      c.position.set(x, 8 * s - 2, z); group.add(c);
      const glow = new THREE.Mesh(new THREE.ConeGeometry(4.5 * s, 4 * s, 7), new THREE.MeshBasicMaterial({ color: 0xff7a1a }));
      glow.position.set(x, 21 * s - 2, z); group.add(glow);
    }
  }

  // ambient decoration
  const rnd = mulberry(map.id.length * 101);
  if (th.deco === 'clouds') {
    const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const clouds = [];
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Group();
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(1.6 + rnd() * 1.6, 7, 5), cm);
        s.position.set(k * 2.1 - n, rnd() * 0.8, rnd() * 1.6);
        c.add(s);
      }
      const ang = rnd() * Math.PI * 2, rad = 28 + rnd() * 30;
      c.position.set(Math.cos(ang) * rad, -9 + rnd() * 6 + (i % 4 === 0 ? 14 : 0), Math.sin(ang) * rad);
      c.userData.sp = 0.3 + rnd() * 0.5;
      clouds.push(c); group.add(c);
    }
    updaters.push((dt) => { for (const c of clouds) { c.position.x += c.userData.sp * dt; if (c.position.x > 70) c.position.x = -70; } });
  } else if (th.deco === 'embers' || th.deco === 'snow') {
    const N = isMobile ? 90 : 180;
    const pos = new Float32Array(N * 3);
    const spd = new Float32Array(N);
    const snow = th.deco === 'snow';
    const top = snow ? 18 : 14, bottom = snow ? -4 : map.lavaY;
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 60; pos[i * 3 + 1] = bottom + rnd() * (top - bottom); pos[i * 3 + 2] = (rnd() - 0.5) * 60;
      spd[i] = snow ? -(1.2 + rnd() * 1.4) : (1.5 + rnd() * 2.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: snow ? 0xffffff : 0xffa94d, size: snow ? 0.28 : 0.22, transparent: true, opacity: 0.9, depthWrite: false,
    }));
    pts.frustumCulled = false;
    group.add(pts);
    updaters.push((dt, time) => {
      for (let i = 0; i < N; i++) {
        pos[i * 3 + 1] += spd[i] * dt;
        pos[i * 3] += Math.sin(time + i) * dt * (snow ? 0.6 : 0.4);
        if (spd[i] > 0 && pos[i * 3 + 1] > top) pos[i * 3 + 1] = bottom;
        if (spd[i] < 0 && pos[i * 3 + 1] < bottom) pos[i * 3 + 1] = top;
      }
      geo.attributes.position.needsUpdate = true;
    });
    if (snow) { // distant mountains
      const mm = new THREE.MeshLambertMaterial({ color: 0xf4fbff, flatShading: true });
      for (const [x, z, s] of [[-60, -55, 1.3], [55, -60, 1.6], [-65, 45, 1.1], [62, 52, 1.4], [0, -80, 2]]) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(15 * s, 24 * s, 6), mm);
        c.position.set(x, 8 * s - 6, z); group.add(c);
      }
    }
  }

  return { group, update(dt, time) { for (const u of updaters) u(dt, time); } };
}

// ---------- characters ----------
function buildCharacter(colorHex, name, cssColor, isLocal) {
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);
  const bodyMat = new THREE.MeshLambertMaterial({ color: colorHex });
  const dark = new THREE.MeshLambertMaterial({ color: new THREE.Color(colorHex).multiplyScalar(0.62) });
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const black = new THREE.MeshBasicMaterial({ color: 0x151826 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.55, 4, 12), bodyMat);
  body.position.y = 0.9;
  pivot.add(body);

  // face
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), white);
    eye.position.set(sx * 0.16, 1.08, 0.33); eye.scale.z = 0.7;
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), black);
    pupil.position.set(sx * 0.16, 1.08, 0.42);
    pivot.add(eye, pupil);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 12, Math.PI), black);
  mouth.position.set(0, 0.9, 0.385); mouth.rotation.z = Math.PI; mouth.rotation.x = -0.15;
  pivot.add(mouth);

  // little tuft on the head
  const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.3, 6), white);
  tuft.position.set(0, 1.68, 0); tuft.rotation.z = 0.25;
  pivot.add(tuft);

  // arms and legs
  const armL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), dark);
  const armR = armL.clone();
  armL.position.set(-0.46, 0.85, 0); armR.position.set(0.46, 0.85, 0);
  pivot.add(armL, armR);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.34), dark);
  const legR = legL.clone();
  legL.position.set(-0.19, 0.12, 0); legR.position.set(0.19, 0.12, 0);
  pivot.add(legL, legR);

  const label = nameSprite(name, cssColor);
  label.position.y = 2.4;
  root.add(label);

  let marker = null;
  if (isLocal) {
    marker = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.38, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    marker.rotation.x = Math.PI; marker.position.y = 3.0;
    root.add(marker);
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;

  return {
    root, pivot, body, armL, armR, legL, legR, marker, shadow, label,
    yaw: 0, phase: 0, squash: 0, pushT: 9, dashT: 9, jumpT: 9, lastSpeed: 0, hitT: 9,
  };
}

// ---------- the world ----------
export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.5, 400);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.6);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.position.set(12, 28, 14);
    this.scene.add(this.hemi, this.sun);

    this.maps = {};
    this.activeMapId = null;
    this.chars = new Map();
    this.focus = new THREE.Vector3();
    this.dist = 30;
    this.shakeMag = 0;
    this.particles = [];
    this.rings = [];
    this.time = 0;

    const pm = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pg = new THREE.SphereGeometry(0.11, 6, 5);
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(pg, pm.clone());
      m.visible = false;
      this.scene.add(m);
      this.particles.push({ m, life: 0, max: 1, vx: 0, vy: 0, vz: 0, g: 0 });
    }
    const rg = new THREE.RingGeometry(0.5, 0.62, 24);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false;
      this.scene.add(m);
      this.rings.push({ m, life: 0, max: 0.4 });
    }

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Build (once) and show a map. */
  prebuild(id) {
    if (!this.maps[id]) this.maps[id] = buildMapGroup(MAPS[id]);
    return this.maps[id];
  }

  showMap(id) {
    if (this.activeMapId === id) return;
    if (this.activeMapId) this.scene.remove(this.maps[this.activeMapId].group);
    const m = this.prebuild(id);
    this.scene.add(m.group);
    this.activeMapId = id;
    const th = MAPS[id].theme;
    this.scene.background = new THREE.Color(th.sky);
    this.scene.fog = new THREE.Fog(th.sky, th.fogNear, th.fogFar);
    this.hemi.color.set(th.hemi[0]); this.hemi.groundColor.set(th.hemi[1]); this.hemi.intensity = th.hemi[2];
    this.sun.color.set(th.sun[0]); this.sun.intensity = th.sun[1];
    this.dist = MAPS[id].camDist;
    this.focus.set(0, 0, 0);
  }

  // ----- characters -----
  addPlayer(id, colorIdx, name, isLocal) {
    this.removePlayer(id);
    const c = COLORS[colorIdx % COLORS.length];
    const ch = buildCharacter(c.hex, name, c.css, isLocal);
    ch.colorHex = c.hex;
    this.scene.add(ch.root, ch.shadow);
    this.chars.set(id, ch);
    return ch;
  }
  removePlayer(id) {
    const ch = this.chars.get(id);
    if (!ch) return;
    this.scene.remove(ch.root, ch.shadow);
    this.chars.delete(id);
  }
  clearPlayers() { for (const id of [...this.chars.keys()]) this.removePlayer(id); }

  trigger(id, what) {
    const ch = this.chars.get(id);
    if (!ch) return;
    if (what === 'push') ch.pushT = 0;
    else if (what === 'dash') ch.dashT = 0;
    else if (what === 'jump') { ch.jumpT = 0; ch.squash = -0.25; }
    else if (what === 'land') ch.squash = 0.35;
    else if (what === 'hit') { ch.hitT = 0; ch.squash = 0.3; }
  }

  /** s: { x,y,z,ry,vx,vy,vz,g,alive,inv } */
  pose(id, s, dt, time, map) {
    const ch = this.chars.get(id);
    if (!ch) return;
    if (!s.alive) { ch.root.visible = false; ch.shadow.visible = false; return; }
    ch.root.visible = s.inv > 0 ? Math.floor(time * 14) % 2 === 0 : true;
    ch.shadow.visible = true;
    ch.root.position.set(s.x, s.y, s.z);

    // facing (shortest-angle smoothing)
    let d = s.ry - ch.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    ch.yaw += d * Math.min(1, dt * 16);
    ch.root.rotation.y = ch.yaw;

    const speed = Math.hypot(s.vx, s.vz);
    ch.pushT += dt; ch.dashT += dt; ch.jumpT += dt; ch.hitT += dt;
    ch.squash += (0 - ch.squash) * Math.min(1, dt * 9);

    // legs & bob
    const run = s.g ? Math.min(1, speed / 6) : 0;
    ch.phase += dt * (6 + speed * 1.4);
    const sw = Math.sin(ch.phase) * 0.28 * run;
    ch.legL.position.z = sw; ch.legR.position.z = -sw;
    ch.legL.position.y = 0.12 + Math.max(0, Math.cos(ch.phase)) * 0.08 * run + (s.g ? 0 : 0.12);
    ch.legR.position.y = 0.12 + Math.max(0, -Math.cos(ch.phase)) * 0.08 * run + (s.g ? 0 : 0.12);
    const bob = Math.abs(Math.sin(ch.phase)) * 0.06 * run;
    ch.body.position.y = 0.9 + bob;

    // arms: swing, thrust forward when pushing, raise in the air
    let armZ = -sw * 0.8, armY = 0.85;
    if (!s.g) armY = 1.1;
    let thrust = 0;
    if (ch.pushT < 0.28) thrust = Math.sin((ch.pushT / 0.28) * Math.PI);
    ch.armL.position.set(-0.46 + thrust * 0.25, armY, armZ + thrust * 0.6);
    ch.armR.position.set(0.46 - thrust * 0.25, armY, -armZ + thrust * 0.6);

    // squash & stretch + lean
    let sy = 1 - ch.squash * 0.35;
    let sxz = 1 + ch.squash * 0.22;
    if (!s.g) sy += Math.max(-0.1, Math.min(0.18, s.vy * 0.012));
    let lean = Math.min(0.35, speed * 0.035) * (s.g ? 1 : 0.5);
    if (ch.dashT < 0.25) { lean = 0.75; sy *= 0.85; sxz *= 1.1; }
    if (ch.pushT < 0.28) lean += 0.25 * thrust;
    if (ch.hitT < 0.3) lean = -0.5 * (1 - ch.hitT / 0.3);
    ch.pivot.rotation.x += (lean - ch.pivot.rotation.x) * Math.min(1, dt * 18);
    ch.pivot.scale.set(sxz, sy, sxz);
    if (ch.dashT < 0.2 && Math.random() < 0.7) this.burst(s.x, s.y + 0.3, s.z, ch.colorHex, 1, 1.2, 0.35);

    if (ch.marker) { ch.marker.position.y = 3.0 + Math.sin(time * 5) * 0.12; ch.marker.rotation.y = time * 2; }

    // blob shadow on whatever is beneath
    let gy = groundTop(map, s.x, s.z, s.y + 0.4);
    if (gy === -Infinity) gy = -50;
    const h = Math.max(0, s.y - gy);
    ch.shadow.position.set(s.x, gy + 0.03, s.z);
    const k = Math.max(0.35, 1 - h * 0.12);
    ch.shadow.scale.set(k, k, k);
    ch.shadow.visible = gy > -40;
  }

  // ----- effects -----
  burst(x, y, z, color, n = 12, speed = 4, life = 0.6) {
    for (const p of this.particles) {
      if (n <= 0) break;
      if (p.life > 0) continue;
      n--;
      p.life = p.max = life * (0.6 + Math.random() * 0.6);
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.1;
      const sp = speed * (0.4 + Math.random() * 0.8);
      p.vx = Math.cos(a) * Math.cos(e) * sp; p.vy = Math.sin(e) * sp + speed * 0.3; p.vz = Math.sin(a) * Math.cos(e) * sp;
      p.g = 9;
      p.m.material.color.setHex(color);
      p.m.position.set(x, y, z); p.m.scale.setScalar(0.7 + Math.random() * 0.8); p.m.visible = true;
    }
  }
  ring(x, y, z, color) {
    const r = this.rings.find((q) => q.life <= 0);
    if (!r) return;
    r.life = r.max = 0.4;
    r.m.material.color.setHex(color); r.m.position.set(x, y, z); r.m.scale.setScalar(0.4); r.m.visible = true;
  }
  shake(m) { this.shakeMag = Math.max(this.shakeMag, m); }

  update(dt, time) {
    this.time = time;
    const m = this.activeMapId && this.maps[this.activeMapId];
    if (m) m.update(dt, time);
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.m.visible = false; continue; }
      p.vy -= p.g * dt;
      p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
      p.m.scale.multiplyScalar(1 - dt * 1.5);
    }
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) { r.m.visible = false; continue; }
      const k = 1 - r.life / r.max;
      r.m.scale.setScalar(0.4 + k * 3.2); r.m.material.opacity = 1 - k;
    }
  }

  // ----- camera -----
  /** fx,fz: focus point; spreadX/Z: how far apart the players are. */
  setCamera(fx, fz, spreadX, spreadZ, dt, snap) {
    const map = MAPS[this.activeMapId];
    const pitch = 0.98;
    const tv = Math.tan((this.camera.fov * Math.PI / 180) / 2);
    const W = Math.max(20, spreadX * 1.25 + 14);
    const Hh = Math.max(16, spreadZ * 1.25 + 12);
    let want = Math.max(W / (2 * tv * this.camera.aspect), (Hh / Math.sin(pitch)) / (2 * tv) * 0.9);
    want = Math.max(16, Math.min(map.camDist * 1.25, want));
    const k = snap ? 1 : 1 - Math.exp(-3.5 * dt);
    const bx = map.bounds.x * 0.7, bz = map.bounds.z * 0.7;
    this.focus.x += (Math.max(-bx, Math.min(bx, fx)) - this.focus.x) * k;
    this.focus.z += (Math.max(-bz, Math.min(bz, fz)) - this.focus.z) * k;
    this.dist += (want - this.dist) * k;
    let ox = 0, oy = 0;
    if (this.shakeMag > 0.001) {
      ox = (Math.random() - 0.5) * this.shakeMag; oy = (Math.random() - 0.5) * this.shakeMag;
      this.shakeMag *= Math.exp(-9 * dt);
    }
    this.camera.position.set(this.focus.x + ox, Math.sin(pitch) * this.dist + oy, this.focus.z + Math.cos(pitch) * this.dist);
    this.camera.lookAt(this.focus.x, 0.3, this.focus.z);
  }

  /** Slow orbit used behind the menu. */
  menuCamera(time) {
    const map = MAPS[this.activeMapId || 'classic'];
    const a = time * 0.12;
    const r = map.camDist * 0.95, y = map.camDist * 0.55;
    this.camera.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
    this.camera.lookAt(0, 0, 0);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}

export { H };
