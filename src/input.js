// Keyboard + virtual joystick + touch buttons. sample() is called once per fixed simulation tick.

const q2 = (v) => Math.round(v * 100) / 100; // quantise exactly like the network format

export class Input {
  constructor() {
    this.keys = new Set();
    this.enabled = false;
    this.joy = { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.btnJump = false;
    this.latchDash = false;
    this.latchPush = false;
    this.isTouch = false;

    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    window.addEventListener('mousedown', (e) => {
      if (this.enabled && e.button === 0 && e.target.id === 'gl') this.latchPush = true;
    });
    this.bindTouch();
  }

  reset() {
    this.keys.clear();
    this.btnJump = false;
    this.joy.active = false; this.joy.x = this.joy.y = 0;
    this.latchDash = this.latchPush = false;
    this.updateJoyVisual();
  }

  onKey(e, down) {
    if (!this.enabled) { this.keys.delete(e.code); return; }
    const c = e.code;
    const game = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF', 'KeyJ'];
    if (game.includes(c)) e.preventDefault();
    if (down) {
      if (e.repeat) return;
      this.keys.add(c);
      if (c === 'ShiftLeft' || c === 'ShiftRight') this.latchDash = true;
      if (c === 'KeyE' || c === 'KeyF' || c === 'KeyJ') this.latchPush = true;
    } else {
      this.keys.delete(c);
    }
  }

  bindTouch() {
    const zone = document.getElementById('joy-zone');
    const knob = document.getElementById('joy-knob');
    const base = document.getElementById('joy-base');
    this.knob = knob; this.base = base;
    if (!zone) return;
    const RADIUS = 56;
    zone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.joy.active) return;
      this.isTouch = true;
      zone.setPointerCapture(e.pointerId);
      this.joy.active = true; this.joy.id = e.pointerId;
      this.joy.ox = e.clientX; this.joy.oy = e.clientY;
      this.joy.x = this.joy.y = 0;
      base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px';
      this.updateJoyVisual();
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (!this.joy.active || e.pointerId !== this.joy.id) return;
      let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy;
      const l = Math.hypot(dx, dy);
      if (l > RADIUS) { dx = dx / l * RADIUS; dy = dy / l * RADIUS; }
      this.joy.x = dx / RADIUS; this.joy.y = dy / RADIUS;
      this.updateJoyVisual();
    });
    const end = (e) => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.active = false; this.joy.x = this.joy.y = 0;
      this.updateJoyVisual();
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    const hold = (id, down, up) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => { this.isTouch = true; down(); el.classList.add('down'); e.preventDefault(); });
      const release = () => { up?.(); el.classList.remove('down'); };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    };
    hold('tb-jump', () => { this.btnJump = true; }, () => { this.btnJump = false; });
    hold('tb-dash', () => { this.latchDash = true; });
    hold('tb-push', () => { this.latchPush = true; });
  }

  updateJoyVisual() {
    if (!this.base) return;
    this.base.style.display = this.joy.active ? 'block' : 'none';
    this.knob.style.transform = `translate(${this.joy.x * 56}px, ${this.joy.y * 56}px)`;
  }

  /** One fixed-step input sample. World axes: +x right, -z "up" on screen. */
  sample() {
    let mx = 0, mz = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) mz -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) mz += 1;
    if (this.joy.active) {
      const l = Math.hypot(this.joy.x, this.joy.y);
      if (l > 0.18) {
        const s = Math.min(1, (l - 0.18) / 0.65) / l;
        mx = this.joy.x * s; mz = this.joy.y * s;
      }
    }
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    const out = {
      mx: q2(mx), mz: q2(mz),
      jump: k.has('Space') || this.btnJump,
      dash: this.latchDash,
      push: this.latchPush,
    };
    this.latchDash = this.latchPush = false;
    return out;
  }
}
