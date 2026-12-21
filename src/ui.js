// DOM user interface: screens, lobby, HUD, results, modal. Pure view code; game.js wires the handlers.

import { COLORS, MAX_PLAYERS } from '../shared/constants.js';
import { MAP_IDS } from '../shared/maps.js';
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor() {
    this.h = {}; // handlers, assigned by game.js
    this.screens = ['loading', 'menu', 'lobby', 'hud', 'results'];
    this.boardKey = '';
    this.feed = [];
    this.bind();
  }

  bind() {
    const click = (id, name) => $(id).addEventListener('click', () => this.h[name]?.());
    click('btn-create', 'create');
    click('btn-quick', 'quick');
    click('btn-bot-add', 'botAdd');
    click('btn-bot-del', 'botDel');
    for (const id of ['btn-help', 'btn-lobby-help', 'btn-pause-help']) $(id).addEventListener('click', () => this.showHelp(true));
    $('help-close').addEventListener('click', () => this.showHelp(false));
    $('help').addEventListener('click', (e) => { if (e.target === $('help')) this.showHelp(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F1' || (e.key === 'h' && document.activeElement?.tagName !== 'INPUT' && this.screenName !== 'hud')) { e.preventDefault(); this.showHelp($('help').classList.contains('hidden')); }
      else if (e.key === 'Escape' && !$('help').classList.contains('hidden')) this.showHelp(false);
    });
    click('btn-join', 'join');
    click('btn-copy', 'copy');
    click('btn-leave', 'leave');
    click('btn-start', 'start');
    click('btn-lobby-mic', 'mic');
    click('btn-hud-mic', 'mic');
    click('btn-snd', 'sound'); click('btn-lobby-snd', 'sound'); click('btn-pause-snd', 'sound');
    click('btn-fs', 'fullscreen'); click('btn-lobby-fs', 'fullscreen'); click('btn-pause-fs', 'fullscreen');
    click('btn-menu', 'openPause');
    click('btn-resume', 'closePause');
    click('btn-pause-leave', 'leave');
    click('btn-again', 'again');
    click('btn-tolobby', 'toLobby');
    click('btn-res-leave', 'leave');

    $('code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.h.join?.(); });
    $('nick').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-create').click(); });
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    // delegated clicks inside dynamic lists
    $('lobby-players').addEventListener('click', (e) => this.onPlayerClick(e));
    $('hud-board').addEventListener('click', (e) => this.onPlayerClick(e));
    $('map-cards').addEventListener('click', (e) => {
      const b = e.target.closest('.map-card');
      if (b && !b.disabled) this.h.map?.(b.dataset.map);
    });
  }

  onPlayerClick(e) {
    const m = e.target.closest('.mute');
    if (m) this.h.mutePlayer?.(m.dataset.pid);
  }

  // ---------- generic ----------
  show(name) {
    this.screenName = name;
    for (const s of this.screens) $(s).classList.toggle('active', s === name);
  }
  setProgress(p, text) {
    $('loadbar').style.width = Math.round(p * 100) + '%';
    if (text) $('loadtext').textContent = text;
  }
  get nick() { return $('nick').value.trim(); }
  set nick(v) { $('nick').value = v; }
  get code() { return $('code').value.trim().toUpperCase(); }
  set code(v) { $('code').value = v; }
  menuError(msg) { $('menu-error').textContent = msg || ''; }
  setBusy(b) { $('btn-create').disabled = b; $('btn-join').disabled = b; $('btn-quick').disabled = b; }
  showHelp(on) {
    if (on) {
      $('help-body').innerHTML = t('helpHtml');
      this.h.helpOpen?.();
    } else if (!$('help').classList.contains('hidden')) this.h.helpClose?.();
    $('help').classList.toggle('hidden', !on);
  }
  setStats(s) { $('stats').textContent = s.games ? t('stats', s) : ''; }
  setControlsHint(touch) { $('controls-hint').textContent = touch ? t('controlsTouch') : t('controls'); }
  setSoundIcons(on) {
    for (const id of ['btn-snd', 'btn-lobby-snd']) $(id).textContent = on ? '🔊' : '🔇';
  }
  setFullscreenIcons() { /* icon is static; kept for symmetry */ }

  /** Promise<boolean> */
  confirm(title, text, okText, cancelText) {
    $('modal-title').textContent = title;
    $('modal-text').textContent = text;
    $('modal-ok').textContent = okText || t('allow');
    $('modal-cancel').textContent = cancelText || t('cancel');
    $('modal').classList.remove('hidden');
    return new Promise((res) => {
      const done = (v) => {
        $('modal').classList.add('hidden');
        $('modal-ok').onclick = $('modal-cancel').onclick = null;
        res(v);
      };
      $('modal-ok').onclick = () => done(true);
      $('modal-cancel').onclick = () => done(false);
    });
  }

  // ---------- microphone buttons ----------
  setMic(on) {
    for (const id of ['btn-lobby-mic', 'btn-hud-mic']) {
      const b = $(id);
      b.classList.toggle('on', on); b.classList.toggle('off', !on);
      b.textContent = on ? '🎤' : '🎤';
      b.title = on ? t('micOn') : t('micOff');
      b.style.textDecoration = on ? 'none' : 'line-through';
    }
  }

  // ---------- lobby ----------
  renderLobby(room, selfId, voice) {
    $('room-code').textContent = room.code;
    const isHost = room.host === selfId;

    const rows = room.players.map((p) => this.playerRow(p, selfId, voice, true));
    for (let i = room.players.length; i < MAX_PLAYERS; i++) rows.push(`<li class="empty"><span class="dot" style="background:#555"></span><span class="pname">${esc(t('waiting'))}</span></li>`);
    $('lobby-players').innerHTML = rows.join('');

    $('map-cards').innerHTML = MAP_IDS.map((id) => `
      <button class="map-card ${room.map === id ? 'sel' : ''}" data-map="${id}" ${isHost ? '' : 'disabled'}>
        <span class="map-thumb ${id}"></span>
        <span><div class="map-name">${esc(t('map_' + id))}</div><div class="map-desc">${esc(t('mapd_' + id))}</div></span>
      </button>`).join('');

    const start = $('btn-start');
    start.style.display = isHost ? '' : 'none';
    $('bot-row').style.display = isHost ? '' : 'none';
    $('btn-bot-add').disabled = room.players.length >= MAX_PLAYERS;
    $('btn-bot-del').disabled = !room.players.some((p) => p.bot);
    start.disabled = room.players.length < 2;
    $('lobby-hint').textContent = room.auto != null
      ? t('autoStart', { n: room.auto })
      : room.pub && room.players.length < 2 ? t('waitQuick')
      : isHost
        ? (room.players.length < 2 ? t('needPlayers') : t('roundInfo'))
        : t('startWait');
  }

  playerRow(p, selfId, voice, lobby) {
    const me = p.id === selfId;
    const col = COLORS[p.c % COLORS.length].css;
    const speaking = voice?.speaking.has(p.id);
    const muted = voice?.isMuted(p.id);
    return `<li class="${me ? 'me' : ''} ${speaking ? 'speaking' : ''}" data-pid="${p.id}">
      <span class="dot" style="background:${col}"></span>
      <span class="pname">${esc(p.name)}${me ? ` <small class="muted">(${esc(t('you'))})</small>` : ''}</span>
      ${p.host ? '<span class="crown" title="' + esc(t('host')) + '">👑</span>' : ''}
      ${p.bot ? '<span class="pmic" title="bot">🤖</span>' : `<span class="pmic ${p.mic ? 'on' : ''}" title="${esc(p.mic ? t('micOn') : t('micOff'))}">🎤</span>`}
      ${me || !lobby || p.bot ? '' : `<button class="mute ${muted ? 'is-muted' : ''}" data-pid="${p.id}" title="${esc(t('muteTip'))}">${muted ? '🔇' : '🔊'}</button>`}
    </li>`;
  }

  setLobbyHint(text) { $('lobby-hint').textContent = text; }

  setCopied() {
    const b = $('btn-copy');
    b.textContent = t('copied');
    setTimeout(() => { b.textContent = t('copy'); }, 1200);
  }

  // ---------- HUD ----------
  setTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const el = $('hud-time');
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    el.classList.toggle('low', s <= 10 && s > 0);
  }

  renderBoard(list, selfId, voice) {
    const key = list.map((p) => `${p.id}|${p.name}|${p.score}|${p.alive}|${p.mic}|${voice?.speaking.has(p.id) ? 1 : 0}|${voice?.isMuted(p.id) ? 1 : 0}`).join(';');
    if (key === this.boardKey) return;
    this.boardKey = key;
    const sorted = [...list].sort((a, b) => b.score - a.score);
    $('hud-board').innerHTML = sorted.map((p) => {
      const col = COLORS[p.c % COLORS.length].css;
      const me = p.id === selfId;
      const muted = voice?.isMuted(p.id);
      return `<div class="row ${me ? 'me' : ''} ${p.alive ? '' : 'dead'} ${voice?.speaking.has(p.id) ? 'speaking' : ''}">
        <span class="dot" style="background:${col}"></span>
        <span class="pname">${esc(p.name)}</span>
        ${p.bot ? '<span class="pmic">🤖</span>' : `<span class="pmic ${p.mic ? 'on' : ''}">🎤</span>`}
        ${me || p.bot ? '' : `<button class="mute ${muted ? 'is-muted' : ''}" data-pid="${p.id}" title="${esc(t('muteTip'))}">${muted ? '🔇' : '🔊'}</button>`}
        <span class="score">${p.score}</span>
      </div>`;
    }).join('');
  }

  center(text, pop = true) {
    const el = $('hud-center');
    el.classList.remove('pop');
    el.textContent = text || '';
    if (text && pop) { void el.offsetWidth; el.classList.add('pop'); }
  }

  info(text, keepMs = 6000) {
    const el = $('hud-info');
    el.textContent = text; el.style.opacity = 1;
    clearTimeout(this.infoTimer);
    this.infoTimer = setTimeout(() => { el.style.opacity = 0; }, keepMs);
  }

  addFeed(text) {
    const box = $('hud-feed');
    const d = document.createElement('div');
    d.className = 'item'; d.textContent = text;
    box.appendChild(d);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => d.remove(), 5000);
  }
  clearFeed() { $('hud-feed').innerHTML = ''; this.boardKey = ''; }

  setPing(ms, fps) { $('hud-ping').textContent = `${t('ping')} ${ms} ms · ${fps} fps`; }
  setPause(open) { $('pause').classList.toggle('hidden', !open); }
  setTouch(on) { document.body.classList.toggle('touch', on); }

  // ---------- results ----------
  renderResults(msg, selfId, isHost) {
    const names = msg.win.map((id) => msg.res.find((r) => r.id === id)?.name).filter(Boolean);
    let title;
    if (!names.length) title = t('draw');
    else if (msg.win.includes(selfId) && names.length === 1) title = t('youWin');
    else title = t(names.length > 1 ? 'winners' : 'winner', { name: names.join(', ') });
    $('res-title').textContent = title;
    $('res-list').innerHTML = msg.res.map((r, i) => `
      <li class="${r.id === selfId ? 'me' : ''}">
        <span class="muted">${i + 1}.</span>
        <span class="dot" style="background:${COLORS[r.c % COLORS.length].css}"></span>
        <span class="pname">${esc(r.name)} ${msg.win.includes(r.id) ? '🏆' : ''}</span>
        <span class="score">${r.score}</span>
      </li>`).join('');
    $('btn-again').style.display = isHost ? '' : 'none';
    $('btn-tolobby').style.display = isHost ? '' : 'none';
    $('res-wait').textContent = isHost ? (msg.why === 'left' ? t('wonByLeave') : '') : t('waitHost');
    $('res-wait').style.display = $('res-wait').textContent ? '' : 'none';
  }
}
