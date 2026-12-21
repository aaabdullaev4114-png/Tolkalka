// Procedural sound effects (WebAudio, no asset files). Respects autoplay rules and pause/mute.

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;   // user setting
    this.paused = false;   // tab hidden / ad / SDK pause
  }

  /** Must be called from a user gesture (click/touch/key). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.makeNoise();
    }
    this.apply();
  }

  makeNoise() {
    const len = this.ctx.sampleRate * 0.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  apply() {
    if (!this.ctx) return;
    this.master.gain.value = this.enabled ? 0.55 : 0;
    if (this.paused || !this.enabled) this.ctx.suspend?.().catch(() => {});
    else this.ctx.resume?.().catch(() => {});
  }

  setEnabled(on) { this.enabled = !!on; this.apply(); }
  setPaused(p) { this.paused = !!p; this.apply(); }

  tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || !this.enabled || this.paused) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  noise(dur, { vol = 0.3, freq = 1200, q = 1, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || !this.enabled || this.paused) return;
    const t0 = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t0);
    if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(60, freq + slide), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  }

  play(name) {
    switch (name) {
      case 'click': this.tone(660, 0.07, { type: 'triangle', vol: 0.2 }); break;
      case 'jump': this.tone(300, 0.16, { type: 'square', vol: 0.12, slide: 420 }); break;
      case 'land': this.noise(0.08, { vol: 0.18, freq: 300, q: 0.7 }); break;
      case 'dash': this.noise(0.22, { vol: 0.3, freq: 700, q: 0.8, slide: 2800 }); break;
      case 'push': this.noise(0.1, { vol: 0.35, freq: 220, q: 0.8 }); this.tone(140, 0.1, { type: 'sine', vol: 0.3, slide: -60 }); break;
      case 'hit': this.tone(120, 0.18, { type: 'sawtooth', vol: 0.3, slide: -70 }); this.noise(0.12, { vol: 0.3, freq: 900, q: 0.6 }); break;
      case 'fall': this.tone(520, 0.6, { type: 'triangle', vol: 0.22, slide: -440 }); break;
      case 'lava': this.noise(0.6, { vol: 0.35, freq: 3000, q: 0.5, slide: -2000 }); this.tone(90, 0.4, { type: 'sawtooth', vol: 0.2, slide: -40 }); break;
      case 'ko': this.tone(220, 0.1, { type: 'square', vol: 0.15 }); this.tone(330, 0.12, { type: 'square', vol: 0.15, delay: 0.1 }); break;
      case 'respawn': this.tone(400, 0.25, { type: 'sine', vol: 0.2, slide: 500 }); break;
      case 'beep': this.tone(520, 0.18, { type: 'square', vol: 0.18 }); break;
      case 'go': this.tone(780, 0.4, { type: 'square', vol: 0.22 }); break;
      case 'tick': this.tone(900, 0.05, { type: 'square', vol: 0.1 }); break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, { type: 'triangle', vol: 0.25, delay: i * 0.13 }));
        break;
      case 'lose': this.tone(300, 0.5, { type: 'triangle', vol: 0.22, slide: -150 }); break;
      case 'join': this.tone(600, 0.1, { type: 'sine', vol: 0.2 }); this.tone(900, 0.12, { type: 'sine', vol: 0.2, delay: 0.09 }); break;
      default:
    }
  }
}
