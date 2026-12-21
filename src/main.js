import './style.css';
import { ya } from './yandex.js';
import { setLang, applyI18n, t } from './i18n.js';
import { World } from './scene.js';
import { Net } from './net.js';
import { UI } from './ui.js';
import { AudioManager } from './audio.js';
import { VoiceChat } from './voice.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { MAP_IDS } from '../shared/maps.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function boot() {
  const urlLang = new URLSearchParams(location.search).get('lang');
  setLang(urlLang || 'en');
  applyI18n();
  const ui = new UI();
  ui.setProgress(0.05, t('loading'));

  // 1. Yandex SDK + saved progress
  await ya.init();
  if (urlLang) setLang(urlLang);
  else if (ya.sdk) setLang(ya.lang); // Yandex Games: localise by the player's platform language
  else setLang('en');
  applyI18n();
  ui.setProgress(0.25, t('loading'));
  await nextFrame();

  // 2. renderer and scenes
  const world = new World(document.getElementById('gl'));
  ui.setProgress(0.4);
  await nextFrame();
  let i = 0;
  for (const id of MAP_IDS) {            // build all arenas up-front so switching maps is instant
    world.prebuild(id);
    i++;
    ui.setProgress(0.4 + (i / MAP_IDS.length) * 0.35);
    await nextFrame();
  }
  world.showMap('classic');

  // 3. systems
  const net = new Net();
  const audio = new AudioManager();
  const voice = new VoiceChat(net);
  const input = new Input();
  audio.enabled = ya.save.sound !== false;
  ui.setSoundIcons(audio.enabled);
  const touch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  ui.setTouch(touch);
  ui.setControlsHint(touch);
  ui.setMic(false);
  ui.nick = ya.save.name || '';
  ui.setStats(ya.save);
  ui.setProgress(0.9);
  await nextFrame();

  const game = new Game({ world, net, ui, audio, voice, ya, input });
  game.start();
  if (new URLSearchParams(location.search).has('debug')) window.__game = game;

  // optional invite link: ?room=ABCD
  const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (room) ui.code = room;

  ui.setProgress(1);
  await new Promise((r) => setTimeout(r, 150));
  ui.show('menu');
  ya.loadingReady(); // tell Yandex Games the game is fully loaded and ready to play
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('loadtext');
  if (el) el.textContent = 'Error: ' + (e && e.message ? e.message : e);
});
