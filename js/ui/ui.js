import * as THREE from 'three';
import {
  allDragons, getDragon, displayName, COLOR_HEX, COLOR_TR, WING_TR, HORN_TR, BIOME_TR, ABILITIES, RARITY, ELEMENT,
} from '../data/catalog.js';
import { BIOME_DEFS, BIOME_ORDER } from '../world/biomes.js';
import { ECONOMY } from '../config.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const fmt = (n) => Math.round(n).toLocaleString('tr-TR');
const hex = (c) => '#' + (COLOR_HEX[c] ?? 0x888888).toString(16).padStart(6, '0');

const STAT_MAX = { speed: 55.2, power: 205, stamina: 142.2 };

export class UI {
  constructor(app) {
    this.app = app;
    this.root = $('#ui');
    this.screens = {};
    for (const el of this.root.querySelectorAll('.screen')) this.screens[el.id] = el;
    this.hud = $('#hud');
    this.toasts = $('#toasts');
    this.popups = $('#popups');
    this.radar = $('#radar');
    this.radarCtx = this.radar.getContext('2d');
    this.hangarFilter = { owned: 'all', biome: 'all', rarity: 'all', sort: 'id', q: '' };
    this.hangarSel = null;
    this.bindStatic();
  }

  // ---------------------------------------------------------------- navigation
  show(id) {
    for (const [k, el] of Object.entries(this.screens)) el.classList.toggle('visible', k === id);
    this.current = id;
    document.body.dataset.screen = id;
    if (id === 'menu') this.renderMenu();
    if (id === 'hangar') this.renderHangar();
    if (id === 'biomes') this.renderBiomes();
    if (id === 'settings') this.renderSettings();
  }

  setHUD(on) {
    this.hud.classList.toggle('visible', on);
    $('#touch').classList.toggle('visible', on && this.app.input.isTouch);
  }

  bindStatic() {
    const app = this.app;
    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-go],[data-act]');
      if (!b) return;
      app.audio.unlock();
      app.audio.click();
      if (b.dataset.go) this.show(b.dataset.go);
      if (b.dataset.act) app.action(b.dataset.act, b.dataset);
    });
    this.root.addEventListener('mouseover', (e) => {
      if (e.target.closest('button, .card')) app.audio.hover();
    });
  }

  // ---------------------------------------------------------------- main menu
  dragonBlock(d, { big = false } = {}) {
    const n = displayName(d);
    const ab = ABILITIES[d.ability];
    const r = RARITY[d.rarity];
    const bar = (label, v, max, cls) => `
      <div class="stat"><span>${label}</span><div class="bar ${cls}"><i style="width:${Math.max(4, (v / max) * 100)}%"></i></div><b>${Math.round(v)}</b></div>`;
    return `
      <div class="dragon-block ${big ? 'big' : ''}">
        <div class="dname"><span class="swatch" style="--a:${hex(d.primaryColor)};--b:${hex(d.secondaryColor)}"></span>
          <div><h3>${n.title} <small>${n.num}</small></h3>
          <span class="rarity" style="--rc:${r.color}">${'★'.repeat(d.rarity)} ${r.tr}</span>
          <span class="tag">${BIOME_TR[d.biome]}</span></div></div>
        ${bar('Hız', d.speed, STAT_MAX.speed, 'spd')}
        ${bar('Güç', d.power, STAT_MAX.power, 'pow')}
        ${bar('Dayanıklılık', d.stamina, STAT_MAX.stamina, 'sta')}
        <div class="traits">
          <span>🪽 ${WING_TR[d.wingType]}</span><span>🦌 ${HORN_TR[d.hornType]}</span>
          <span>🎨 ${COLOR_TR[d.primaryColor]} / ${COLOR_TR[d.secondaryColor]}</span>
        </div>
        <div class="ability"><span class="aicon">${ab.icon}</span><div><b>${ab.tr}</b><small>${ab.desc}</small></div></div>
      </div>`;
  }

  renderMenu() {
    const save = this.app.save;
    const d = getDragon(save.selected);
    $('#menu-dragon').innerHTML = this.dragonBlock(d, { big: true });
    this.updateCoins();
    const st = save.stats;
    $('#menu-stats').innerHTML = `
      <span>🛫 ${st.runs} uçuş</span><span>🌀 ${st.escapes} kaçış</span><span>🏹 ${st.kills} avcı</span>
      <span>🍉 ${st.food} meyve</span><span>🐉 ${save.data.owned.length}/486 ejderha</span>`;
    // nudge if something new is affordable
    const next = allDragons().filter((x) => !save.owns(x.id) && x.price <= save.coins);
    $('#menu-hint').textContent = next.length ? `✨ ${next.length} yeni ejderha alabilirsin! Hangara göz at.` : '';
  }

  updateCoins() {
    for (const el of document.querySelectorAll('.coins-total')) el.textContent = fmt(this.app.save.coins);
  }

  // ---------------------------------------------------------------- biome select
  renderBiomes() {
    const d = getDragon(this.app.save.selected);
    const wrap = $('#biome-cards');
    wrap.innerHTML = '';
    for (const id of BIOME_ORDER) {
      const b = BIOME_DEFS[id];
      const home = d.biome === id;
      const sky = b.sky;
      const c = (x) => '#' + x.toString(16).padStart(6, '0');
      const card = h(`
        <button class="card biome-card" data-act="start" data-biome="${id}" style="--top:${c(sky.top)};--hor:${c(sky.horizon)};--bot:${c(b.fog.color)}">
          <div class="biome-art biome-${id}"></div>
          <h3>${b.name}</h3>
          <p>${b.desc}</p>
          <div class="biome-meta">
            <span title="Zorluk">${'🔥'.repeat(b.stars)}${'·'.repeat(5 - b.stars)}</span>
            <span class="mul">💰 ×${(b.rewardMul * (home ? ECONOMY.homeBiomeBonus : 1)).toFixed(2)}</span>
          </div>
          ${home ? '<div class="home">🏠 Ejderhanın evi: +%25 altın</div>' : ''}
        </button>`);
      wrap.appendChild(card);
    }
  }

  // ---------------------------------------------------------------- hangar / shop
  renderHangar() {
    const save = this.app.save;
    const f = this.hangarFilter;
    const list = allDragons().filter((d) => {
      if (f.owned === 'owned' && !save.owns(d.id)) return false;
      if (f.owned === 'buyable' && (save.owns(d.id) || d.price > save.coins)) return false;
      if (f.biome !== 'all' && d.biome !== f.biome) return false;
      if (f.rarity !== 'all' && d.rarity !== Number(f.rarity)) return false;
      if (f.q && !d.name.toLowerCase().includes(f.q.toLowerCase()) && String(d.id) !== f.q) return false;
      return true;
    });
    if (f.sort === 'price') list.sort((a, b) => a.price - b.price);
    if (f.sort === 'power') list.sort((a, b) => b.power - a.power);
    if (f.sort === 'speed') list.sort((a, b) => b.speed - a.speed);
    const grid = $('#hangar-grid');
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const d of list) {
      const owned = save.owns(d.id);
      const sel = save.selected === d.id;
      const can = !owned && d.price <= save.coins;
      const n = displayName(d);
      const el = h(`
        <button class="card dcard ${owned ? 'owned' : ''} ${sel ? 'selected' : ''} ${can ? 'buyable' : ''} ${this.hangarSel === d.id ? 'focus' : ''}"
          data-act="inspect" data-id="${d.id}" style="--rc:${RARITY[d.rarity].color}">
          <span class="swatch" style="--a:${hex(d.primaryColor)};--b:${hex(d.secondaryColor)}"></span>
          <span class="dn">${n.title}</span><small>${n.num}</small>
          <span class="price">${sel ? '✅ Seçili' : owned ? '✔ Senin' : (d.price === 0 ? 'Bedava' : '🪙 ' + fmt(d.price))}</span>
        </button>`);
      frag.appendChild(el);
    }
    grid.appendChild(frag);
    $('#hangar-count').textContent = `${list.length} ejderha`;
    this.updateCoins();
    this.inspect(this.hangarSel ?? save.selected, false);
  }

  inspect(id, scroll = true) {
    const save = this.app.save;
    const d = getDragon(Number(id));
    if (!d) return;
    this.hangarSel = d.id;
    for (const el of document.querySelectorAll('.dcard.focus')) el.classList.remove('focus');
    const card = document.querySelector(`.dcard[data-id="${d.id}"]`);
    card?.classList.add('focus');
    if (scroll) card?.scrollIntoView({ block: 'nearest' });
    const owned = save.owns(d.id);
    const sel = save.selected === d.id;
    let btn;
    if (sel) btn = '<button class="btn" disabled>✅ Şu an bu ejderhayla uçuyorsun</button>';
    else if (owned) btn = `<button class="btn primary" data-act="select" data-id="${d.id}">Bu Ejderhayı Seç</button>`;
    else if (d.price <= save.coins) btn = `<button class="btn gold" data-act="buy" data-id="${d.id}">🪙 ${fmt(d.price)} — Satın Al</button>`;
    else btn = `<button class="btn" disabled>🪙 ${fmt(d.price)} — ${fmt(d.price - save.coins)} altın eksik</button>`;
    $('#hangar-detail').innerHTML = this.dragonBlock(d) + `<div class="detail-actions">${btn}</div>`;
    this.app.showcase.setDragon(d);
  }

  bindHangarFilters() {
    const f = this.hangarFilter;
    for (const sel of document.querySelectorAll('#hangar-filters select')) {
      sel.addEventListener('change', () => {
        f[sel.name] = sel.value;
        this.renderHangar();
      });
    }
    $('#hangar-search').addEventListener('input', (e) => {
      f.q = e.target.value.trim();
      this.renderHangar();
    });
  }

  // ---------------------------------------------------------------- settings
  renderSettings() {
    const s = this.app.save.settings;
    const set = (name, v) => {
      const el = document.querySelector(`#settings [name="${name}"]`);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v;
    };
    set('sensitivity', s.sensitivity);
    set('invertY', s.invertY);
    set('volume', s.volume);
    set('music', s.music);
    set('quality', s.quality);
    set('camera', s.camera);
  }

  bindSettings() {
    for (const el of document.querySelectorAll('#settings [name]')) {
      el.addEventListener('input', () => {
        const s = this.app.save.settings;
        const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
        s[el.name] = v;
        this.app.save.write();
        this.app.applySettings();
      });
    }
  }

  // ---------------------------------------------------------------- results
  showResults(r) {
    const titles = {
      escaped: ['KAÇTIN! 🎉', 'Kaçış kapısından geçtin, tüm altınlar kasada!'],
      caught: ['YAKALANDIN! 🕸️', `${r.reason ? r.reason + ' ' : ''}Çantandaki altının yarısını kurtardın.`],
      quit: ['UÇUŞ BİTTİ', 'Erken döndün, çantanın yarısı kasaya girdi.'],
    };
    const [t, sub] = titles[r.result];
    const m = Math.floor(r.time / 60), s = Math.floor(r.time % 60);
    const save = this.app.save;
    const affordable = allDragons().filter((x) => !save.owns(x.id) && x.price <= save.coins).length;
    $('#results-body').innerHTML = `
      <h1 class="${r.result}">${t}</h1>
      <p class="sub">${sub}</p>
      <div class="result-grid">
        <div><span>🍉 Meyve</span><b>${r.food}${r.golden ? ` <small>(${r.golden} altın)</small>` : ''}</b></div>
        <div><span>🏹 Düşürülen avcı</span><b>${r.kills}</b></div>
        <div><span>⏱️ Süre</span><b>${m}:${String(s).padStart(2, '0')}</b></div>
        <div><span>🎒 Çanta</span><b>${fmt(r.bag)}</b></div>
        ${r.bonus ? `<div><span>🌀 Kaçış bonusu</span><b>+${fmt(r.bonus)}</b></div>` : ''}
        <div class="total"><span>💰 Kasaya eklendi</span><b>+${fmt(r.banked)}</b></div>
      </div>
      <p class="coins-line">Toplam altın: <b class="coins-total">${fmt(save.coins)}</b>
        ${affordable ? `<br><span class="hint">✨ ${affordable} yeni ejderha alabilirsin!</span>` : ''}</p>`;
    this.show('results');
  }

  // ---------------------------------------------------------------- HUD
  toast(text, kind = 'info', dur = 2.6) {
    const el = h(`<div class="toast ${kind}">${text}</div>`);
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => el.classList.add('out'), dur * 1000);
    setTimeout(() => el.remove(), dur * 1000 + 500);
  }

  flashWarning(text) {
    const el = $('#warn-banner');
    el.textContent = '⚠️ ' + text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }

  popup(text, kind) {
    const el = h(`<div class="popup ${kind}">${text}</div>`);
    el.style.left = 50 + (Math.random() - 0.5) * 8 + '%';
    this.popups.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  hitMarker(killed) {
    const el = $('#hitmarker');
    el.className = killed ? 'kill' : 'hit';
    void el.offsetWidth;
    el.classList.add('on');
  }

  damage(frac, angle) {
    const v = $('#vignette');
    v.style.setProperty('--dmg', Math.min(1, 0.35 + frac * 4).toFixed(2));
    v.classList.remove('hit');
    void v.offsetWidth;
    v.classList.add('hit');
    if (angle !== null && angle !== undefined) {
      const arc = $('#dmg-dir');
      arc.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`;
      arc.classList.remove('on');
      void arc.offsetWidth;
      arc.classList.add('on');
    }
  }

  flash(color, dur) {
    const el = $('#flash');
    el.style.background = color;
    el.style.transition = 'none';
    el.style.opacity = 1;
    requestAnimationFrame(() => {
      el.style.transition = `opacity ${dur}s ease-out`;
      el.style.opacity = 0;
    });
  }

  showControlsHint() {
    const el = $('#controls-hint');
    el.classList.add('on');
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => el.classList.remove('on'), 11000);
  }

  setupHUD(game) {
    const p = game.player;
    const d = p.rec;
    const ab = ABILITIES[d.ability];
    $('#hud-name').textContent = displayName(d).title;
    $('#hud-ability .aicon').textContent = ab.icon;
    $('#hud-ability .aname').textContent = ab.tr;
    $('#hud-biome').textContent = BIOME_DEFS[game.world.id].name;
    this.radarScale = game.world.id === 'Space' ? 0.6 : 0.55;
  }

  updateHUD(game) {
    const p = game.player;
    const hpF = p.hp / p.maxHp;
    $('#hp-bar i').style.width = (hpF * 100).toFixed(1) + '%';
    $('#hp-txt').textContent = `${Math.ceil(p.hp)} / ${Math.ceil(p.maxHp)}`;
    $('#en-bar i').style.width = p.energy.toFixed(1) + '%';
    $('#en-bar').classList.toggle('locked', p.boostLock);
    document.body.classList.toggle('low-hp', hpF < 0.3);
    $('#bag').textContent = fmt(game.bag);
    const m = Math.floor(game.time / 60), s = Math.floor(game.time % 60);
    $('#timer').textContent = `${m}:${String(s).padStart(2, '0')}`;
    const alive = game.director.list.filter((x) => x.alive).length;
    $('#hunters-count').textContent = alive;
    // gate status
    const gs = $('#gate-status');
    if (game.gate) {
      const dist = game.gate.pos.distanceTo(p.pos);
      gs.innerHTML = `🌀 Kaçış kapısı: <b>${Math.round(dist)} m</b>`;
      gs.classList.add('open');
    } else {
      const left = Math.max(0, ECONOMY.gateAfterFood - game.run.food);
      const tLeft = Math.max(0, ECONOMY.gateAfterSeconds - game.time);
      gs.innerHTML = `🌀 Kapı için <b>${left}</b> meyve daha (ya da ${Math.ceil(tLeft)} sn)`;
      gs.classList.remove('open');
    }
    // ability cooldown ring
    const cd = p.abilityCooldown / p.abilityMax;
    const ab = $('#hud-ability');
    ab.style.setProperty('--cd', (cd * 100).toFixed(1));
    ab.classList.toggle('ready', cd <= 0);
    this._touchAbility ??= document.querySelector('.tb.ability');
    this._touchAbility.classList.toggle('cooling', cd > 0);
    ab.querySelector('.cdnum').textContent = cd > 0 ? Math.ceil(p.abilityCooldown) : '';
    // status effects
    const fx = [];
    if (p.shield > 0) fx.push(`🛡️ ${Math.ceil(p.shield)}`);
    if (p.cloak > 0) fx.push(`👻 ${Math.ceil(p.cloak)}`);
    if (p.dash > 0) fx.push('💨');
    if (p.boosting) fx.push('⚡ Hız');
    $('#status-fx').textContent = fx.join('  ');
    // crosshair lock
    $('#crosshair').classList.toggle('lock', this.isAimOnHunter(game));
    this.drawRadar(game);
    this.updateGateArrow(game);
  }

  isAimOnHunter(game) {
    const cam = game.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    for (const hu of game.director.list) {
      if (!hu.alive) continue;
      const to = hu.pos.clone().sub(cam.position);
      const d = to.length();
      if (d > 260) continue;
      if (to.normalize().angleTo(fwd) < 0.12 + Math.atan2(hu.radius, d)) return true;
    }
    return false;
  }

  updateGateArrow(game) {
    const el = $('#gate-arrow');
    if (!game.gate) { el.style.display = 'none'; return; }
    const cam = game.camera;
    const p = game.gate.pos.clone().project(cam);
    const behind = p.z > 1;
    const onScreen = !behind && Math.abs(p.x) < 0.92 && Math.abs(p.y) < 0.88;
    el.style.display = 'block';
    if (onScreen) {
      el.classList.add('onscreen');
      el.style.left = ((p.x + 1) / 2) * innerWidth + 'px';
      el.style.top = ((1 - p.y) / 2) * innerHeight + 'px';
      el.style.transform = 'translate(-50%, -50%)';
    } else {
      el.classList.remove('onscreen');
      let x = p.x, y = p.y;
      if (behind) { x = -x; y = -y; }
      const a = Math.atan2(y, x);
      const r = 0.86;
      const k = Math.min(r / Math.abs(Math.cos(a)), r / Math.abs(Math.sin(a)));
      x = Math.cos(a) * k; y = Math.sin(a) * k;
      el.style.left = ((x + 1) / 2) * innerWidth + 'px';
      el.style.top = ((1 - y) / 2) * innerHeight + 'px';
      el.style.transform = `translate(-50%, -50%) rotate(${-a + Math.PI / 2}rad)`;
    }
  }

  drawRadar(game) {
    const ctx = this.radarCtx;
    const W = this.radar.width, H = this.radar.height;
    const R = W / 2;
    const p = game.player;
    const range = 420;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(R, R);
    // background
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, 'rgba(20,40,60,0.75)');
    g.addColorStop(1, 'rgba(10,20,35,0.85)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R - 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(160,220,255,0.25)';
    ctx.lineWidth = 1;
    for (const k of [0.33, 0.66]) { ctx.beginPath(); ctx.arc(0, 0, R * k, 0, Math.PI * 2); ctx.stroke(); }
    // sweep
    const sw = (game.time * 2) % (Math.PI * 2);
    ctx.fillStyle = 'rgba(120,220,255,0.12)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R - 2, sw - 0.5, sw); ctx.closePath(); ctx.fill();
    // project world → radar (heading up)
    const cos = Math.cos(p.yaw), sin = Math.sin(p.yaw);
    const toR = (x, z) => {
      const dx = x - p.pos.x, dz = z - p.pos.z;
      // rotate so that player forward (+Z rotated by yaw) is up
      const fx = dx * cos - dz * sin; // right-left (positive = left side → screen left)
      const fz = dx * sin + dz * cos; // forward
      let rx = -fx / range * R, ry = -fz / range * R;
      const l = Math.hypot(rx, ry);
      const clamped = l > R - 8;
      if (clamped) { rx *= (R - 8) / l; ry *= (R - 8) / l; }
      return [rx, ry, clamped];
    };
    // food
    ctx.fillStyle = 'rgba(255,90,170,0.9)';
    for (const it of game.pickups.items) {
      const [x, y, c] = toR(it.pos.x, it.pos.z);
      if (c) continue;
      ctx.fillStyle = it.golden ? '#ffd34a' : 'rgba(255,90,170,0.9)';
      ctx.beginPath(); ctx.arc(x, y, it.golden ? 3 : 2, 0, Math.PI * 2); ctx.fill();
    }
    // gate
    if (game.gate) {
      const [x, y] = toR(game.gate.pos.x, game.gate.pos.z);
      ctx.strokeStyle = '#5af0ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, 6 + Math.sin(game.time * 5) * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
    // hunters
    for (const hu of game.director.list) {
      if (!hu.alive) continue;
      const [x, y, c] = toR(hu.pos.x, hu.pos.z);
      ctx.fillStyle = hu.type === 'airship' ? '#ff8a3a' : '#ff3a3a';
      if (c) {
        ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      } else {
        const s = hu.type === 'airship' ? 6 : 4;
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
    }
    // player arrow
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
    // altitude
    const f = game.world.floorAt(p.pos.x, p.pos.z).h;
    $('#altitude').textContent = `↕ ${Math.round(p.pos.y - (isFinite(f) ? f : 0))} m  ·  ${Math.round(p.speed * 3.6)} km/sa`;
  }
}
