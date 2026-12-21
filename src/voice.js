// Peer-to-peer voice chat (WebRTC mesh, up to 3 peers per player).
// Signalling goes through the game server ({t:'rtc'} messages), limited to players of the same room.
//
// Design: for every pair, the player with the smaller id is the "initiator". The audio transceiver is
// negotiated once (sendrecv); turning the microphone on/off only swaps the sender track (no renegotiation).

export class VoiceChat {
  constructor(net) {
    this.net = net;
    this.selfId = null;
    this.iceServers = [];
    this.peers = new Map();       // id -> { pc, audio, stream, pendingIce:[], muted, analyser }
    this.micOn = false;
    this.micStream = null;
    this.micTrack = null;
    this.muted = new Set();
    this.speaking = new Set();
    this.onChange = () => {};     // called when mic/speaking/mute state changes
    this.supported = !!(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia);
    this.actx = null;
    this.localAnalyser = null;
    this.timer = null;

    net.on('rtc', (m) => this.onSignal(m.from, m.d));
  }

  setup(selfId, iceServers) {
    this.selfId = selfId;
    this.iceServers = iceServers && iceServers.length ? iceServers : [{ urls: 'stun:stun.l.google.com:19302' }];
  }

  /** Called on every room update with the list of players in the room. */
  sync(players) {
    if (!this.supported || !this.selfId) return;
    const ids = new Set(players.filter((p) => !p.bot).map((p) => p.id).filter((id) => id !== this.selfId));
    for (const id of [...this.peers.keys()]) if (!ids.has(id)) this.closePeer(id);
    for (const id of ids) {
      if (!this.peers.has(id)) this.createPeer(id, this.selfId < id);
    }
    if (this.peers.size && !this.timer) this.timer = setInterval(() => this.pollSpeaking(), 120);
    if (!this.peers.size && !this.micOn && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  createPeer(id, initiator) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = document.createElement('audio');
    audio.autoplay = true; audio.playsInline = true; audio.style.display = 'none';
    document.body.appendChild(audio);
    const peer = { pc, audio, stream: null, pendingIce: [], analyser: null, remoteSet: false };
    this.peers.set(id, peer);
    audio.muted = this.muted.has(id);

    pc.onicecandidate = (e) => {
      if (e.candidate) this.net.send({ t: 'rtc', to: id, d: { type: 'ice', c: e.candidate.toJSON() } });
    };
    pc.ontrack = (e) => {
      peer.stream = e.streams[0] || new MediaStream([e.track]);
      audio.srcObject = peer.stream;
      audio.play?.().catch(() => {});
      this.attachAnalyser(peer);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') { try { pc.restartIce(); } catch { /* ignore */ } }
    };

    if (initiator) {
      const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
      peer.sender = tr.sender;
      if (this.micTrack) tr.sender.replaceTrack(this.micTrack).catch(() => {});
      pc.createOffer()
        .then((o) => pc.setLocalDescription(o))
        .then(() => this.net.send({ t: 'rtc', to: id, d: { type: 'offer', sdp: pc.localDescription.sdp } }))
        .catch((e) => console.warn('[voice] offer failed', e));
    }
    return peer;
  }

  async onSignal(from, d) {
    if (!this.supported || !d) return;
    let peer = this.peers.get(from);
    if (!peer) peer = this.createPeer(from, false);
    const pc = peer.pc;
    try {
      if (d.type === 'offer') {
        await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        peer.remoteSet = true;
        const tr = pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === 'audio');
        if (tr) {
          tr.direction = 'sendrecv';
          peer.sender = tr.sender;
          if (this.micTrack) tr.sender.replaceTrack(this.micTrack).catch(() => {});
        }
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        this.net.send({ t: 'rtc', to: from, d: { type: 'answer', sdp: pc.localDescription.sdp } });
        await this.flushIce(peer);
      } else if (d.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
        peer.remoteSet = true;
        await this.flushIce(peer);
      } else if (d.type === 'ice' && d.c) {
        if (peer.remoteSet) await pc.addIceCandidate(d.c).catch(() => {});
        else peer.pendingIce.push(d.c);
      }
    } catch (e) {
      console.warn('[voice] signal error', e);
    }
  }

  async flushIce(peer) {
    const list = peer.pendingIce.splice(0);
    for (const c of list) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  closePeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch { /* ignore */ }
    p.audio.srcObject = null;
    p.audio.remove();
    this.peers.delete(id);
    this.speaking.delete(id);
    this.onChange();
  }

  closeAll() {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.stopMic(false);
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  // ---------- microphone ----------
  /** Resolves to 'on' | 'off' | 'denied' | 'unsupported'. Call only after the player agreed in our own dialog. */
  async toggleMic() {
    if (!this.supported) return 'unsupported';
    if (this.micOn) { this.stopMic(true); return 'off'; }
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (e) {
      console.warn('[voice] microphone denied', e);
      return 'denied';
    }
    this.micTrack = this.micStream.getAudioTracks()[0];
    this.micOn = true;
    for (const p of this.peers.values()) p.sender?.replaceTrack(this.micTrack).catch(() => {});
    this.ensureCtx();
    try {
      const src = this.actx.createMediaStreamSource(this.micStream);
      this.localAnalyser = this.actx.createAnalyser();
      this.localAnalyser.fftSize = 512;
      src.connect(this.localAnalyser);
    } catch { /* ignore */ }
    if (!this.timer) this.timer = setInterval(() => this.pollSpeaking(), 120);
    this.net.send({ t: 'mic', on: true });
    this.onChange();
    return 'on';
  }

  stopMic(notify) {
    if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop());
    this.micStream = null; this.micTrack = null; this.localAnalyser = null;
    for (const p of this.peers.values()) p.sender?.replaceTrack(null).catch(() => {});
    const was = this.micOn;
    this.micOn = false;
    this.speaking.delete(this.selfId);
    if (notify && was) this.net.send({ t: 'mic', on: false });
    this.onChange();
  }

  // ---------- per-player mute ----------
  setMuted(id, muted) {
    if (muted) this.muted.add(id); else this.muted.delete(id);
    const p = this.peers.get(id);
    if (p) p.audio.muted = muted;
    this.onChange();
  }
  isMuted(id) { return this.muted.has(id); }

  // ---------- "who is talking" ----------
  ensureCtx() {
    if (!this.actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.actx = new AC();
    }
    this.actx?.resume?.().catch(() => {});
  }

  attachAnalyser(peer) {
    try {
      this.ensureCtx();
      if (!this.actx || !peer.stream) return;
      const src = this.actx.createMediaStreamSource(peer.stream);
      peer.analyser = this.actx.createAnalyser();
      peer.analyser.fftSize = 512;
      src.connect(peer.analyser); // not connected to destination: playback goes through <audio>
    } catch { /* ignore */ }
  }

  level(an) {
    if (!an) return 0;
    const buf = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(buf);
    let max = 0;
    for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i] - 128));
    return max / 128;
  }

  pollSpeaking() {
    const next = new Set();
    if (this.micOn && this.level(this.localAnalyser) > 0.06) next.add(this.selfId);
    for (const [id, p] of this.peers) {
      if (!this.muted.has(id) && this.level(p.analyser) > 0.05) next.add(id);
    }
    let changed = next.size !== this.speaking.size;
    if (!changed) for (const id of next) if (!this.speaking.has(id)) { changed = true; break; }
    if (changed) { this.speaking = next; this.onChange(); }
  }
}
