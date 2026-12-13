import * as THREE from 'three';
import { World } from '../world/world.js';
import { Player } from './player.js';
import { FX } from './fx.js';
import { HunterDirector } from './hunters.js';
import { Projectiles } from './combat.js';
import { Pickups, EscapeGate } from './pickups.js';
import { useAbility } from './abilities.js';
import { COMBAT, ECONOMY, HUNTERS, rewardScale } from '../config.js';
import { ELEMENT } from '../data/catalog.js';
import { clamp, lerp } from '../util/rng.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** One flight ("run") in a biome. */
export class Game {
  constructor(app, biomeId, dragonRec) {
    this.app = app;
    this.audio = app.audio;
    this.input = app.input;
    this.ui = app.ui;
    this.settings = app.save.settings;
    const quality = app.quality;
    this.world = new World(biomeId, app.renderer.renderer, quality);
    this.scene = this.world.scene;
    this.fx = new FX(this.scene);
    this.fx.setPixelRatio(app.renderer.renderer.getPixelRatio());
    this.player = new Player(dragonRec, quality);
    this.scene.add(this.player.object);
    const sp = this.world.spawnPoint();
    this.player.place(sp, Math.atan2(-sp.x, -sp.z));
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.15, 12000);
    this.camMode = this.settings.camera === 'tp' ? 'tp' : 'fp';
    this.player.model.setFirstPerson(this.camMode === 'fp');
    this.camPos = new THREE.Vector3().copy(sp).add(new THREE.Vector3(0, 6, -20));
    this.shakeAmt = 0;
    this.director = new HunterDirector(this);
    this.projectiles = new Projectiles(this);
    this.pickups = new Pickups(this);
    this.gate = null;
    this.bag = 0;
    this.time = 0;
    this.run = { food: 0, golden: 0, kills: 0, airships: 0, biome: biomeId, dragon: dragonRec.id };
    this.running = true;
    this.ended = false;
    this.roarCd = 0;
    this.lastHurt = -10;
    this.msgCd = {};
    this.biomeMul = this.world.def.rewardMul * (dragonRec.biome === biomeId ? ECONOMY.homeBiomeBonus : 1);
    this.rewardK = rewardScale(this.player.power) * this.biomeMul;
    this.element = ELEMENT[dragonRec.biome];
    this.renderer = app.renderer;
    this.renderer.renderer.toneMappingExposure = this.world.def.exposure;
    this.makeShield();
    this.world.onEruption = (at) => {
      if (at.distanceTo(this.player.pos) < 600) {
        this.shake(0.35);
        this.audio.explosion(0.8);
        this.ui.toast('🌋 Volkan patlıyor! Lav toplarından kaç!', 'warn');
      }
    };
  }

  makeShield() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(0x40c8ff) }, time: { value: 0 }, alpha: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }',
      fragmentShader: `uniform vec3 color; uniform float time; uniform float alpha; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5); float hex = 0.5 + 0.5*sin(vP.x*3.0+time*2.0)*sin(vP.y*3.0-time)*sin(vP.z*3.0);
        gl_FragColor = vec4(color * (f * 1.6 + hex * 0.15), (f + 0.08) * alpha); }`,
    });
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
    this.shieldMesh.scale.set(7, 5, 9).multiplyScalar(this.player.scale);
    this.shieldMesh.visible = false;
    this.scene.add(this.shieldMesh);
  }

  // ---------------------------------------------------------------- events
  shake(a) {
    this.shakeAmt = Math.min(1.5, this.shakeAmt + a);
  }

  message(key, text, cd = 2.5, kind = 'warn') {
    if ((this.msgCd[key] ?? 0) > this.time) return;
    this.msgCd[key] = this.time + cd;
    this.ui.toast(text, kind);
  }

  hurtPlayer(amount, reason, fromPos = null, dot = false) {
    const p = this.player;
    const dealt = p.hurt(amount, dot);
    if (dealt <= 0) return 0;
    this.lastHurt = this.time;
    if (!dot || (this.msgCd.dotSound ?? 0) < this.time) {
      this.audio.hurt();
      this.shake(dot ? 0.15 : 0.5);
      if (dot) this.msgCd.dotSound = this.time + 0.6;
    }
    let dirAngle = null;
    if (fromPos) {
      // angle of the hit relative to the view, for the damage indicator
      _v.subVectors(fromPos, this.camera.position);
      _v.applyQuaternion(this.camera.quaternion.clone().invert());
      dirAngle = Math.atan2(_v.x, -_v.z);
    }
    this.ui.damage(dealt / p.maxHp, dirAngle);
    if (reason) this.message('hurt:' + reason, reason, 1.8, 'bad');
    if (!p.alive) this.caught(reason);
    return dealt;
  }

  onFoodCollected(it) {
    const value = Math.round(ECONOMY.foodReward * this.rewardK * (it.golden ? ECONOMY.goldenMultiplier : 1));
    this.bag += value;
    this.run.food++;
    if (it.golden) this.run.golden++;
    this.player.heal(this.player.maxHp * ECONOMY.healPerFood * (it.golden ? 3 : 1));
    this.player.energy = Math.min(100, this.player.energy + 12);
    this.audio.pickup(it.golden);
    this.fx.sparkle(it.pos, it.golden ? 0xffd34a : 0xff5aa8, 24, 14, 2, 0.7);
    this.fx.coinBurst(it.pos, it.golden ? 18 : 6);
    this.ui.popup(`+${value}`, it.golden ? 'gold' : 'food');
    if (!this.gate && this.run.food >= ECONOMY.gateAfterFood) this.openGate();
  }

  onHunterKilled(h) {
    const value = Math.round(HUNTERS[h.type].reward * this.rewardK);
    this.bag += value;
    this.run.kills++;
    if (h.type === 'airship') this.run.airships++;
    this.ui.popup(`+${value} 🏹`, 'kill');
    this.ui.toast(h.type === 'airship' ? '💥 Zeplin düştü!' : '💥 Avcı düşürüldü!', 'good');
  }

  openGate() {
    const p = this.player;
    let pos = null;
    // distance scales with the dragon's speed: ~12–20 s of flying
    const near = Math.min(450, Math.max(200, p.cruiseSpeed * 12));
    const far = Math.min(750, Math.max(330, p.cruiseSpeed * 20));
    for (let i = 0; i < 40 && !pos; i++) {
      const c = this.world.randomAirPoint(Math.random, 40, 90, null, p.pos, far);
      const d = c.distanceTo(p.pos);
      if (d > near && d < far) pos = c;
    }
    pos ??= this.world.randomAirPoint(Math.random, 40, 90);
    this.gate = new EscapeGate(this, pos);
    this.audio.gateOpen();
    this.ui.toast('🌀 Kaçış Kapısı açıldı! Işık sütununu takip et.', 'good', 4);
  }

  // ---------------------------------------------------------------- end states
  escaped() {
    if (this.ended) return;
    const bonus = Math.round(ECONOMY.escapeReward * this.rewardK);
    this.finish('escaped', this.bag + bonus, bonus);
    this.audio.escape();
  }

  caught(reason) {
    if (this.ended) return;
    this.fx.explosion(this.player.pos.clone(), 0.8, 0xffffff);
    this.finish('caught', Math.floor(this.bag * ECONOMY.caughtKeep), 0, reason);
    this.audio.caught();
  }

  quit() {
    if (this.ended) return;
    this.finish('quit', Math.floor(this.bag * ECONOMY.caughtKeep), 0);
  }

  finish(result, banked, bonus, reason = '') {
    this.ended = true;
    this.running = false;
    const save = this.app.save;
    save.addCoins(banked);
    const st = save.stats;
    st.runs++;
    st.food += this.run.food;
    st.kills += this.run.kills;
    st.flightTime += Math.round(this.time);
    if (result === 'escaped') st.escapes++;
    if (result === 'caught') st.caught++;
    st.bestRun = Math.max(st.bestRun, banked);
    save.write();
    this.audio.stopWind();
    this.app.onRunFinished({ result, banked, bonus, bag: this.bag, reason, time: this.time, ...this.run });
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    if (!this.running) return;
    this.time += dt;
    const p = this.player;
    const input = this.input;

    if (input.pressed('KeyV')) this.toggleCamera();

    p.update(dt, input, this.settings, this.world, {
      onFire: () => this.fire(),
      onAbility: (name) => useAbility(name, this),
      onRoar: () => this.roar(),
      onFlap: (s) => this.audio.flap(s),
      onFloor: (kind, sink, dt2) => this.floorContact(kind, sink, dt2),
      onCollide: (hit, impact) => {
        if (impact > 0.35) {
          this.hurtPlayer(p.maxHp * 0.08 * impact, hit.kind === 'asteroid' ? 'Asteroide çarptın!' : hit.kind === 'island' ? 'Adaya çarptın!' : 'Kayaya çarptın!');
          this.fx.sparkle(p.pos.clone(), 0xffe0b0, 16, 12);
          this.shake(0.6 * impact);
        }
        if (hit.hot) {
          this.hurtPlayer(p.maxHp * 0.25 * dt, 'Krater çok sıcak!', null, true);
        }
      },
    });
    if (!this.running) return;

    // lava bombs
    if (this.world.lavaBombs) {
      for (const b of this.world.lavaBombs) {
        if (!b.alive) continue;
        if (Math.random() < 0.6) this.fx.fireTrail(b.mesh.position, 0xff6a10, 4);
        if (b.mesh.position.distanceTo(p.pos) < 3 + p.radius) {
          this.hurtPlayer(p.maxHp * 0.2, 'Lav topu çarptı!', b.mesh.position);
          b.alive = false;
          b.mesh.visible = false;
          this.fx.explosion(b.mesh.position.clone(), 0.7);
        }
      }
    }

    this.roarCd = Math.max(0, this.roarCd - dt);
    // slow natural healing after a few calm seconds
    if (p.alive && p.hp < p.maxHp && this.time - this.lastHurt > ECONOMY.regenDelay) p.heal(p.maxHp * ECONOMY.regenRate * dt);
    this.director.update(dt);
    this.projectiles.update(dt);
    this.pickups.update(dt);
    if (!this.gate && this.time > ECONOMY.gateAfterSeconds) this.openGate();
    if (this.gate && this.gate.update(dt)) {
      this.escaped();
      return;
    }

    // shield / cloak visuals
    this.shieldMesh.visible = p.shield > 0;
    if (p.shield > 0) {
      this.shieldMesh.position.copy(p.pos);
      this.shieldMesh.quaternion.copy(p.quat);
      const u = this.shieldMesh.material.uniforms;
      u.time.value = this.time;
      u.alpha.value = Math.min(1, p.shield * 2);
      u.color.value.set(p.shieldType === 'Magma Shield' ? 0xff6a20 : 0x40c8ff);
      if (p.shieldType === 'Magma Shield' && Math.random() < 0.5) this.fx.fireTrail(p.pos.clone().add(this.fx.rand(4 * p.scale)), 0xff6a10, 2.5);
    }
    p.model.root.visible = true;
    this.setCloak(p.cloak > 0);
    if (p.dash > 0) {
      for (let i = 0; i < 3; i++) this.fx.glow.emit(p.pos.clone().add(this.fx.rand(3)), p.vel.clone().multiplyScalar(-0.2), new THREE.Color(this.element.glow), 2.5, 0, 0.4, 0, 1);
    }

    this.updateCamera(dt);
    this.world.update(dt, this.camera, p.pos);
    this.fx.update(dt, this.camera);
    for (const h of this.director.list) h.updateBar(this.camera);

    // audio + hud
    this.audio.setWind(clamp((p.speed - 10) / 60, 0, 1));
    if (p.outOfBounds) this.message('bounds', '🧭 Haritanın sınırındasın, geri dönüyorsun!', 4);
    this.ui.updateHUD(this);
  }

  fire() {
    const p = this.player;
    const cam = this.camera;
    const camFwd = _v.set(0, 0, -1).applyQuaternion(cam.quaternion);
    // aim assist: pick the hunter closest to the crosshair
    let target = null, best = THREE.MathUtils.degToRad(COMBAT.aimAssistDeg);
    for (const h of this.director.list) {
      if (!h.alive) continue;
      const to = _v2.subVectors(h.pos, cam.position);
      const d = to.length();
      if (d > 260) continue;
      const ang = to.normalize().angleTo(camFwd);
      const allowed = best + Math.atan2(h.radius, d);
      if (ang < allowed) { best = ang; target = h; }
    }
    const from = p.mouthWorld();
    let aimPoint;
    if (target) {
      const t = from.distanceTo(target.pos) / (COMBAT.fireballSpeed + p.speed);
      aimPoint = target.pos.clone().addScaledVector(target.dir, target.speed * t);
    } else {
      aimPoint = cam.position.clone().addScaledVector(camFwd, 260);
    }
    const dir = aimPoint.sub(from).normalize();
    const dmg = COMBAT.fireballBaseDamage * (1 + (p.power - 1) / 40);
    this.projectiles.fireball(from, dir, COMBAT.fireballSpeed + p.speed, dmg, this.element.breath, this.element.core);
    if (target) this.projectiles.list[this.projectiles.list.length - 1].target = target;
    this.audio.fireball(p.rec.biome === 'WinterForest' ? 'ice' : 'fire');
    for (let i = 0; i < 6; i++) this.fx.fireTrail(from.clone().add(this.fx.rand(0.6)), this.element.breath, 2.5);
  }

  roar() {
    if (this.roarCd > 0) return;
    this.roarCd = 3;
    const p = this.player;
    this.audio.roar(p.scale);
    this.fx.shockRing(p.mouthWorld(), this.element.glow, 25, 0.5);
    this.shake(0.3);
    p.breathTimer = 0.8;
    for (const h of this.director.list) {
      const d = h.pos.distanceTo(p.pos);
      if (d < 45) {
        h.knock.add(h.pos.clone().sub(p.pos).normalize().multiplyScalar(50));
        h.stun = Math.max(h.stun, 0.8);
      }
    }
  }

  floorContact(kind, sink, dt) {
    const p = this.player;
    if (kind === 'lava') {
      this.hurtPlayer(p.maxHp * 0.3 * dt, null, null, true);
      this.message('lava', '🔥 Lav! Hemen yüksel (Space)!', 2, 'bad');
      for (let i = 0; i < 3; i++) this.fx.fireTrail(p.pos.clone().add(this.fx.rand(3)), 0xff6a10, 3);
      p.pitch = Math.max(p.pitch, 0.35);
    } else if (kind === 'clouds') {
      this.hurtPlayer(p.maxHp * 0.15 * dt, null, null, true);
      this.message('clouds', '☁️ Bulut denizi çok soğuk! Yüksel!', 2.5, 'bad');
      p.pitch = Math.max(p.pitch, 0.3);
    } else if (kind === 'ocean') {
      if (Math.random() < 0.6) this.splash(p.pos);
      p.speed *= 1 - 0.8 * dt;
      this.message('ocean', '🌊 Suya değiyorsun, yavaşladın!', 4, 'info');
    } else if (kind === 'ice') {
      if (Math.random() < 0.3) this.fx.sparkle(p.pos.clone().add(new THREE.Vector3(0, -2, 0)), 0xdff6ff, 3, 6, 1, 0.5);
    } else {
      // ground
      if (Math.random() < 0.4) this.fx.smokePuff(p.pos.clone().add(new THREE.Vector3(0, -2, 0)), 0xbbb0a0, 3, 0.8);
      if (sink > 0.8 && p.speed > 20) {
        this.hurtPlayer(p.maxHp * 0.06, 'Yere sürtündün!');
        this.shake(0.4);
      }
    }
  }

  splash(at) {
    for (let i = 0; i < 6; i++) {
      const v = this.fx.rand(5);
      v.y = Math.abs(v.y) * 2 + 6;
      this.fx.smoke.emit(at.clone().setY(this.world.def.water?.level ?? at.y), v, new THREE.Color(0xe8f8ff), 1.5, 5, 0.9, 18, 0.5);
    }
  }

  setCloak(on) {
    if (this._cloak === on) return;
    this._cloak = on;
    this.player.object.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.userData.baseOpacity === undefined) {
          m.userData.baseOpacity = m.opacity;
          m.userData.baseTransparent = m.transparent;
        }
        m.transparent = on ? true : m.userData.baseTransparent;
        m.opacity = on ? 0.22 : m.userData.baseOpacity;
        m.needsUpdate = true;
      }
    });
  }

  toggleCamera() {
    this.camMode = this.camMode === 'fp' ? 'tp' : 'fp';
    this.player.model.setFirstPerson(this.camMode === 'fp');
    this.settings.camera = this.camMode;
    this.app.save.write();
    this.ui.toast(this.camMode === 'fp' ? '👁️ Ejderha gözü kamerası' : '🎥 Takip kamerası');
  }

  updateCamera(dt) {
    const p = this.player;
    const cam = this.camera;
    const s = p.scale;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    const sh = this.shakeAmt * this.shakeAmt;
    const shake = _v2.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    if (this.camMode === 'fp') {
      // camera sits at the dragon's eye (README: "kamera ejderhanın gözündedir")
      const eye = _v.copy(p.eyeOffset).applyQuaternion(p.quat).add(p.pos);
      const bob = Math.sin(this.time * (p.boosting ? 13 : 8)) * (p.boosting ? 0.06 : 0.03) * s; // (Unity) eye bob
      cam.position.copy(eye).addScaledVector(p.up, bob).add(shake);
      _e.set(p.pitch - 0.25, p.yaw + Math.PI, -p.roll * 0.75, 'YXZ');
      cam.quaternion.setFromEuler(_e);
    } else {
      _e.set(-p.pitch * 0.6, p.yaw, 0, 'YXZ');
      const back = _v.set(0, 6.5 * s, -17 * s).applyEuler(_e);
      const desired = back.add(p.pos);
      this.camPos.lerp(desired, 1 - Math.exp(-7 * dt));
      // keep the camera above the floor
      const f = this.world.floorAt(this.camPos.x, this.camPos.z).h;
      if (this.camPos.y < f + 2) this.camPos.y = f + 2;
      cam.position.copy(this.camPos).add(shake);
      const look = p.pos.clone().addScaledVector(p.forward, 40 * s).addScaledVector(p.up, 5 * s);
      cam.up.set(0, 1, 0).lerp(p.up, 0.25).normalize();
      cam.lookAt(look);
    }
    const fovTarget = 72 + clamp((p.speed - p.cruiseSpeed) / p.cruiseSpeed, 0, 1.2) * 14;
    cam.fov = lerp(cam.fov, fovTarget, 1 - Math.exp(-4 * dt));
    cam.updateProjectionMatrix();
  }

  dispose() {
    this.running = false;
    this.director.clear();
    this.projectiles.clear();
    this.pickups.dispose();
    this.gate?.dispose();
    this.fx.dispose();
    this.player.model.dispose();
    this.world.dispose();
  }
}
