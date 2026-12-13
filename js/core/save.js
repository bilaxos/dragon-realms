// Persistent progress (localStorage). Replaces Unity PlayerPrefs (DR_Coins / DR_Dragon).

const KEY = 'dragonRealms.save.v1';

const DEFAULTS = {
  coins: 0,
  owned: [1],
  selected: 1,
  stats: { food: 0, escapes: 0, caught: 0, kills: 0, runs: 0, bestRun: 0, flightTime: 0 },
  biomeBest: {},
  settings: { sensitivity: 1.0, invertY: false, volume: 0.8, music: 0.5, quality: 'auto', camera: 'fp' },
  tutorialDone: false,
};

export class Save {
  constructor() {
    this.data = structuredClone(DEFAULTS);
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.data = { ...this.data, ...parsed };
        this.data.stats = { ...DEFAULTS.stats, ...(parsed.stats ?? {}) };
        this.data.settings = { ...DEFAULTS.settings, ...(parsed.settings ?? {}) };
      }
    } catch (e) {
      console.warn('Kayıt okunamadı, sıfırdan başlanıyor.', e);
    }
    if (!Array.isArray(this.data.owned) || !this.data.owned.length) this.data.owned = [1];
    if (!this.data.owned.includes(this.data.selected)) this.data.selected = this.data.owned[0];
  }

  get coins() { return this.data.coins; }
  get selected() { return this.data.selected; }
  get settings() { return this.data.settings; }
  get stats() { return this.data.stats; }

  owns(id) { return this.data.owned.includes(id); }

  addCoins(n) {
    this.data.coins = Math.max(0, Math.round(this.data.coins + n));
    this.write();
  }

  /** Buy any dragon you can afford (Unity version only allowed "forward" ids). */
  buy(dragon) {
    if (this.owns(dragon.id)) return { ok: false, reason: 'owned' };
    if (this.data.coins < dragon.price) return { ok: false, reason: 'coins' };
    this.data.coins -= dragon.price;
    this.data.owned.push(dragon.id);
    this.data.selected = dragon.id;
    this.write();
    return { ok: true };
  }

  select(id) {
    if (!this.owns(id)) return false;
    this.data.selected = id;
    this.write();
    return true;
  }

  write() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (e) {
      console.warn('Kayıt yazılamadı', e);
    }
  }

  reset() {
    this.data = structuredClone(DEFAULTS);
    this.write();
  }
}
