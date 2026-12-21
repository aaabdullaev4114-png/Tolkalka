// WebSocket client with tiny event emitter and ping measurement.

export function serverUrl() {
  const env = import.meta.env.VITE_SERVER_URL;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.id = null;
    this.ice = [];
    this.ping = 0;
    this.pingTimer = null;
    this.connected = false;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
    return this;
  }
  emit(type, data) {
    const list = this.handlers.get(type);
    if (list) for (const fn of list) fn(data);
  }

  connect(url = serverUrl()) {
    if (this.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
      this.ws = ws;
      const to = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        reject(new Error('timeout'));
      }, 8000);

      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') {
          this.id = m.id;
          this.ice = m.ice || [];
          this.connected = true;
          this.startPing();
          if (!settled) { settled = true; clearTimeout(to); resolve(m); }
        } else if (m.t === 'pong') {
          this.ping = Math.round(performance.now() - m.c);
        }
        this.emit(m.t, m);
      };
      ws.onclose = () => {
        const was = this.connected;
        this.connected = false;
        this.stopPing();
        if (!settled) { settled = true; clearTimeout(to); reject(new Error('closed')); }
        if (was) this.emit('close', {});
      };
      ws.onerror = () => { /* onclose follows */ };
    });
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
  }
  stopPing() { if (this.pingTimer) clearInterval(this.pingTimer); this.pingTimer = null; }

  close() {
    this.stopPing();
    try { this.ws?.close(); } catch { /* ignore */ }
    this.connected = false;
  }
}
