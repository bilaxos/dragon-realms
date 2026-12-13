// Dragon Realms — browser prototype entry point.
import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { Input } from './core/input.js';
import { AudioEngine } from './core/audio.js';
import { Save } from './core/save.js';
import { loadCatalog, getDragon, BIOME_TR } from './data/catalog.js';
import { UI } from './ui/ui.js';
import { Showcase } from './ui/showcase.js';
import { Game } from './game/game.js';
import { BIOME_DEFS } from './world/biomes.js';

const TIPS = [
  'İpucu: Altın meyveler 5 kat altın verir ve canını daha çok doldurur!',
  'İpucu: Zıpkın zeplini nişan alırken namlusu kırmızı parlar. Hemen yön değiştir!',
  'İpucu: Ejderhanı kendi diyarında uçurursan %25 fazla altın kazanırsın.',
  'İpucu: E ile kükreyerek yakındaki avcıları geri itebilirsin.',
  'İpucu: Shift ile hızlanırken enerji harcanır. Mavi çubuğa dikkat!',
  'İpucu: V tuşu ile ejderhanı dışarıdan görebilirsin.',
  'İpucu: Radarda pembe noktalar meyve, kırmızılar avcı, mavi halka kaçış kapısı.',
  'İpucu: Yakalansan bile çantanın yarısı kasaya girer.',
];

const MENU_SCREENS = ['menu', 'hangar', 'biomes', 'settings', 'help'];

class App {
  constructor() {
    this.params = new URLSearchParams(location.search);
    this.save = new Save();
    this.dev = this.params.has('dev'); // developer helpers: ?dev&coins=5000, ?dev&autostart&biome=Ocean&dragon=12&cam=tp
    if (this.dev && this.params.has('coins')) this.save.data.coins = Number(this.params.get('coins'));
    this.quality = this.resolveQuality();
    this.renderer = new Renderer(document.getElementById('stage'), this.quality);
    this.input = new Input(this.renderer.canvas);
    this.audio = new AudioEngine();
    this.ui = new UI(this);
    this.game = null;
    this.state = 'splash';
    this.lastBiome = 'WinterForest';
    this.frameTimes = [];
    this.applySettings();
  }

  resolveQuality() {
    const q = this.save.settings.quality;
    if (q && q !== 'auto') return q;
    if (this.params.get('quality')) return this.params.get('quality');
    return matchMedia('(pointer: coarse)').matches ? 'low' : 'high';
  }

  async init() {
    await loadCatalog();
    this.showcase = new Showcase(this.renderer.renderer, this.quality);
    this.showcase.setDragon(getDragon(this.save.selected));
    this.ui.bindHangarFilters();
    this.ui.bindSettings();
    this.input.bindTouch(document.getElementById('touch'));
    document.body.classList.toggle('touch', this.input.isTouch);
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'play' && !this.input.isTouch && this.game?.running) this.pause();
    };
    addEventListener('keydown', (e) => {
      if (this.state === 'play' && (e.code === 'KeyP' || e.code === 'Escape')) this.pause();
      else if (this.state === 'paused' && e.code === 'KeyP') this.resume();
      if (this.state === 'splash' && (e.code === 'Enter' || e.code === 'Space')) this.action('enter');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.pause();
    });
    const btn = document.getElementById('enter-btn');
    btn.disabled = false;
    btn.textContent = '▶ Oyuna Gir';
    this.loop();
    window.__app = this; // handy for debugging / automated tests
    window.__ready = true;
    if (this.dev && this.params.has('autostart')) this.autostart();
  }

  // dev / test helper: ?autostart&biome=Ocean&dragon=12&cam=tp
  autostart() {
    this.audio.unlock();
    const id = Number(this.params.get('dragon') ?? 0);
    if (id) { if (!this.save.owns(id)) this.save.data.owned.push(id); this.save.select(id); }
    if (this.params.get('cam')) this.save.settings.camera = this.params.get('cam');
    this.startRun(this.params.get('biome') ?? 'WinterForest', true);
  }

  applySettings() {
    const s = this.save.settings;
    this.audio.setVolume(s.volume);
    this.audio.setMusicVolume(s.music);
    const q = this.resolveQuality();
    if (q !== this.quality) {
      this.quality = q;
      this.renderer.setQuality(q);
    }
  }

  // ---------------------------------------------------------------- actions from UI
  action(act, data = {}) {
    switch (act) {
      case 'enter':
        if (this.state !== 'splash') return;
        this.audio.unlock();
        this.audio.playMusic('menu');
        this.state = 'menu';
        this.ui.show('menu');
        break;
      case 'start':
        this.startRun(data.biome);
        break;
      case 'go':
        this.beginFlight();
        break;
      case 'again':
        this.startRun(this.lastBiome);
        break;
      case 'resume':
        this.resume();
        break;
      case 'pause':
        this.pause();
        break;
      case 'quit':
        this.game?.quit();
        break;
      case 'pause-help':
        this.ui.show('help');
        this.helpReturn = 'pause';
        break;
      case 'help-back':
        this.ui.show(this.helpReturn === 'pause' && this.state === 'paused' ? 'pause' : 'menu');
        this.helpReturn = null;
        break;
      case 'inspect':
        this.ui.inspect(data.id);
        break;
      case 'buy': {
        const d = getDragon(Number(data.id));
        const r = this.save.buy(d);
        if (r.ok) {
          this.audio.escape();
          this.ui.toast(`🎉 ${d.name} artık senin!`, 'good');
          this.showcase.setDragon(d);
          this.audio.roar(1);
        }
        this.ui.renderHangar();
        break;
      }
      case 'select':
        this.save.select(Number(data.id));
        this.audio.roar(1);
        this.ui.renderHangar();
        break;
      case 'reset':
        if (confirm('Tüm altınlar ve ejderhalar silinsin mi? Bu geri alınamaz!')) {
          this.save.reset();
          this.applySettings();
          this.ui.renderSettings();
          this.ui.toast('İlerleme sıfırlandı');
        }
        break;
      case 'back-from-settings':
        this.ui.show(this.state === 'paused' ? 'pause' : 'menu');
        break;
    }
  }

  // ---------------------------------------------------------------- run lifecycle
  startRun(biomeId, auto = false) {
    this.lastBiome = biomeId;
    this.state = 'loading';
    this.ui.show('loading');
    document.getElementById('loading-title').textContent = `${BIOME_TR[biomeId]} hazırlanıyor…`;
    document.getElementById('loading-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    this.audio.stopMusic();
    // let the loading screen paint before the heavy world build
    setTimeout(() => {
      this.disposeGame();
      try {
        this.game = new Game(this, biomeId, getDragon(this.save.selected));
      } catch (e) {
        console.error(e);
        this.ui.toast('Dünya yüklenemedi: ' + e.message, 'bad', 6);
        this.state = 'menu';
        this.ui.show('menu');
        return;
      }
      this.ui.setupHUD(this.game);
      // render one frame so the shaders compile before takeoff
      this.game.updateCamera(0.016);
      this.game.world.update(0.016, this.game.camera, this.game.player.pos);
      this.renderer.render(this.game.scene, this.game.camera);
      if (auto) {
        this.beginFlight();
      } else {
        this.state = 'ready';
        this.ui.show('ready');
        document.getElementById('ready-title').textContent = `${BIOME_DEFS[biomeId].name}: Hazır mısın?`;
      }
    }, 60);
  }

  beginFlight() {
    if (!this.game) return;
    this.audio.unlock();
    this.input.enabled = true;
    this.input.requestLock();
    this.state = 'play';
    this.ui.show('hud');
    this.ui.setHUD(true);
    this.audio.startWind();
    this.audio.playMusic(this.game.world.id);
    this.audio.roar(this.game.player.scale);
    if (!this.save.data.tutorialDone || this.save.stats.runs < 2) this.ui.showControlsHint();
    this.save.data.tutorialDone = true;
    this.ui.toast(`🐉 ${BIOME_DEFS[this.game.world.id].name}: meyveleri topla, avcılardan kaç!`, 'info', 4);
  }

  pause() {
    if (this.state !== 'play') return;
    this.state = 'paused';
    this.input.exitLock();
    this.ui.show('pause');
    this.audio.stopWind();
  }

  resume() {
    if (this.state !== 'paused' && !(this.state === 'menu' && this.game)) return;
    this.state = 'play';
    this.input.requestLock();
    this.ui.show('hud');
    this.audio.startWind();
  }

  onRunFinished(result) {
    this.input.exitLock();
    this.input.enabled = false;
    this.state = 'results';
    this.ui.setHUD(false);
    // keep rendering the world for a moment behind the results panel
    setTimeout(() => {
      this.ui.showResults(result);
      this.audio.playMusic('menu');
    }, result.result === 'escaped' ? 900 : 1300);
  }

  disposeGame() {
    if (!this.game) return;
    this.game.dispose();
    this.game = null;
  }

  // ---------------------------------------------------------------- main loop
  loop() {
    let last = performance.now();
    const frame = () => {
      requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      try {
        this.tick(dt);
      } catch (e) {
        console.error(e);
      }
      this.input.endFrame();
    };
    requestAnimationFrame(frame);
  }

  tick(dt) {
    // leaving the results panel for any menu screen ends the run's world right away
    if (this.game && this.state === 'results' && MENU_SCREENS.includes(this.ui.current)) {
      this.disposeGame();
      this.state = 'menu';
    }
    if (this.game && ['play', 'paused', 'results', 'ready'].includes(this.state)) {
      if (this.state === 'play') {
        this.game.update(dt);
        this.adaptQuality(dt);
      } else if (this.state === 'results' && !this.game.running) {
        // slow-motion fly-by after the run ends
        const g = this.game;
        g.player.model.update(dt, { flap: 0.6, glide: 0.5 });
        g.world.update(dt * 0.4, g.camera, g.player.pos);
        g.fx.update(dt * 0.6, g.camera);
        g.camera.position.lerp(g.player.pos.clone().add(new THREE.Vector3(18, 8, 18).multiplyScalar(g.player.scale)), dt * 0.8);
        g.camera.lookAt(g.player.pos);
        if (g.camMode === 'fp') g.player.model.setFirstPerson(false);
      }
      this.renderer.render(this.game.scene, this.game.camera);
      return;
    }
    // menus: render the showcase
    if (!this.showcase) return;
    const d = this.ui.current === 'hangar' ? 1 : this.ui.current === 'menu' ? 0.9 : 0;
    this.showcase.setLayout(d);
    if (this.ui.current !== 'hangar') {
      const sel = getDragon(this.save.selected);
      if (this.showcase.dragon?.rec.id !== sel.id) this.showcase.setDragon(sel);
    }
    this.showcase.update(dt);
    this.renderer.render(this.showcase.scene, this.showcase.camera);
  }

  /** Lower the resolution if the frame rate stays low. */
  adaptQuality(dt) {
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 120) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const r = this.renderer.renderer;
    const pr = r.getPixelRatio();
    if (avg > 1 / 38 && pr > 0.7) {
      r.setPixelRatio(Math.max(0.65, pr - 0.25));
      this.renderer.resize();
      this.game?.fx.setPixelRatio(r.getPixelRatio());
    }
  }
}

const app = new App();
app.init().catch((e) => {
  console.error(e);
  document.getElementById('enter-btn').textContent = 'Hata: ' + e.message;
});
