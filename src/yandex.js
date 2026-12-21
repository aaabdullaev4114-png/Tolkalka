// Yandex Games SDK wrapper. Every call is safe when the SDK is missing (local dev, other portals).

const SAVE_KEY = 'miniarena:save:v1';
const DEFAULT_SAVE = { name: '', games: 0, wins: 0, best: 0, sound: true };

class YandexWrapper {
  constructor() {
    this.sdk = null;
    this.player = null;
    this.lang = (navigator.language || 'en').slice(0, 2);
    this.save = { ...DEFAULT_SAVE };
    this.onPause = () => {};
    this.onResume = () => {};
    this.gameplayActive = false;
    this.readySent = false;
  }

  get available() { return !!this.sdk; }

  async init() {
    try {
      if (window.YaGames && typeof window.YaGames.init === 'function') {
        this.sdk = await Promise.race([
          window.YaGames.init(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('YaGames.init timeout')), 5000)),
        ]);
      }
    } catch (e) {
      console.warn('[yandex] SDK unavailable:', e.message || e);
      this.sdk = null;
    }

    if (this.sdk) {
      try { this.lang = this.sdk.environment.i18n.lang || this.lang; } catch { /* ignore */ }
      try {
        this.sdk.on('game_api_pause', () => this.onPause());
        this.sdk.on('game_api_resume', () => this.onResume());
      } catch { /* old SDK */ }
      try { this.player = await this.sdk.getPlayer({ scopes: false }); } catch { this.player = null; }
    }
    await this.load();
  }

  // ---------- save / load ----------
  async load() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { /* ignore */ }
    if (this.player) {
      try {
        const cloud = await this.player.getData(['save']);
        if (cloud && cloud.save) data = { ...(data || {}), ...cloud.save };
      } catch { /* not authorised or offline */ }
    }
    this.save = { ...DEFAULT_SAVE, ...(data || {}) };
    if (!this.save.name && this.player) {
      try { this.save.name = this.player.getName() || ''; } catch { /* ignore */ }
    }
  }

  persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* ignore */ }
    if (this.player) {
      this.player.setData({ save: this.save }).catch(() => {});
    }
  }

  recordMatch(score, won) {
    this.save.games++;
    if (won) this.save.wins++;
    if (score > this.save.best) this.save.best = score;
    this.persist();
  }

  // ---------- lifecycle ----------
  loadingReady() {
    if (this.readySent) return;
    this.readySent = true;
    try { this.sdk?.features?.LoadingAPI?.ready(); } catch { /* ignore */ }
  }
  gameplayStart() {
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    try { this.sdk?.features?.GameplayAPI?.start(); } catch { /* ignore */ }
  }
  gameplayStop() {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    try { this.sdk?.features?.GameplayAPI?.stop(); } catch { /* ignore */ }
  }

  // ---------- ads ----------
  showInterstitial(onOpen, onClose) {
    if (!this.sdk?.adv?.showFullscreenAdv) { onClose?.(false); return; }
    let done = false;
    const finish = (shown) => { if (!done) { done = true; onClose?.(shown); } };
    try {
      this.sdk.adv.showFullscreenAdv({
        callbacks: {
          onOpen: () => onOpen?.(),
          onClose: (wasShown) => finish(wasShown),
          onError: () => finish(false),
          onOffline: () => finish(false),
        },
      });
    } catch { finish(false); }
  }

  // ---------- fullscreen ----------
  get isFullscreen() {
    if (this.sdk?.screen?.fullscreen) return this.sdk.screen.fullscreen.status === 'on';
    return !!document.fullscreenElement;
  }
  toggleFullscreen() {
    try {
      const fs = this.sdk?.screen?.fullscreen;
      if (fs) {
        if (fs.status === 'on') fs.exit(); else fs.request();
        return;
      }
    } catch { /* fall through */ }
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

export const ya = new YandexWrapper();
