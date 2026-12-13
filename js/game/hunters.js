import * as THREE from 'three';
import { buildGyroHunter, buildAirshipHunter, disposeCraft } from '../models/hunters.js';
import { HUNTERS } from '../config.js';
import { clamp, lerp } from '../util/rng.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

function healthBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.14), new THREE.MeshBasicMaterial({ color: 0x220000, transparent: true, opacity: 0.7, depthTest: false }));
  const fg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.1), new THREE.MeshBasicMaterial({ color: 0xff4a3a, depthTest: false }));
  bg.material.userData.own = fg.material.userData.own = true;
  fg.position.z = 0.001;
  bg.renderOrder = 20;
  fg.renderOrder = 21;
  g.add(bg, fg);
  g.userData.fg = fg;
  g.visible = false;
  return g;
}

export class Hunter {
  constructor(type, game, at) {
    this.type = type;
    this.game = game;
    const cfg = HUNTERS[type];
    this.cfg = cfg;
    const power = game.player.power;
    const diff = game.world.def.difficulty;
    this.model = type === 'airship' ? buildAirshipHunter() : buildGyroHunter();
    this.object = this.model.root;
    this.object.position.copy(at);
    this.pos = this.object.position;
    // (Unity) HunterChaser.Configure: speed = baseSpeed + sqrt(power) * 1.8
    const unitySpeed = HUNTERS.baseSpeed + Math.sqrt(Math.max(1, power)) * 1.8;
    this.speed = unitySpeed * (cfg.speedMul ?? 1) * (0.9 + diff * 0.1) * (0.92 + Math.random() * 0.16);
    this.turnRate = type === 'airship' ? 0.55 : HUNTERS.turnSpeed * 0.9 + diff * 0.15;
    const hpScale = 1 + (power - 1) / 40;
    this.maxHp = cfg.hp * hpScale * (0.85 + diff * 0.15);
    this.hp = this.maxHp;
    this.damage = (cfg.damage + Math.sqrt(power) * 1.2) * (0.85 + diff * 0.15);
    this.fireCd = cfg.fireInterval * (0.6 + Math.random() * 0.8);
    this.charge = 0;
    this.stun = 0;
    this.frozen = 0;
    this.burn = 0;
    this.knock = new THREE.Vector3();
    this.alive = true;
    this.warned = false;
    this.t = Math.random() * 10;
    this.side = Math.random() > 0.5 ? 1 : -1;
    this.dir = new THREE.Vector3().subVectors(game.player.pos, at).normalize();
    this.object.quaternion.setFromUnitVectors(Z, this.dir);
    this.bank = 0;
    this.bar = healthBar();
    this.bar.scale.setScalar(type === 'airship' ? 9 : 4);
    this.bar.position.y = type === 'airship' ? 12 : 4;
    this.object.add(this.bar);
    // frozen shell
    const iceGeo = new THREE.IcosahedronGeometry(this.model.size * 0.45, 1);
    this.ice = new THREE.Mesh(iceGeo, new THREE.MeshPhysicalMaterial({ color: 0xbff0ff, emissive: 0x4ac8ff, emissiveIntensity: 0.5, transparent: true, opacity: 0.45, roughness: 0.05, flatShading: true }));
    this.ice.material.userData.own = true;
    this.ice.visible = false;
    if (type === 'airship') this.ice.position.y = 2;
    this.object.add(this.ice);
    game.scene.add(this.object);
  }

  get radius() {
    return this.type === 'airship' ? 9 : 3.2;
  }

  /** Sphere hit test in world space. */
  hitTest(p, r) {
    for (const s of this.model.hitSpheres) {
      _v.copy(s.offset).applyQuaternion(this.object.quaternion).add(this.pos);
      if (_v.distanceToSquared(p) < (s.r + r) * (s.r + r)) return true;
    }
    return false;
  }

  hurt(amount, source = 'fire') {
    if (!this.alive) return false;
    this.hp -= amount;
    this.game.fx.sparkle(this.pos.clone().add(new THREE.Vector3(0, this.type === 'airship' ? 2 : 0.5, 0)), 0xffc060, 10, 10, 1.4, 0.5);
    this.game.audio.woodHit();
    if (this.hp <= 0) {
      this.die();
      return true;
    }
    return false;
  }

  die() {
    this.alive = false;
    const g = this.game;
    const big = this.type === 'airship' ? 2.2 : 1;
    g.fx.explosion(this.pos.clone(), big);
    g.fx.debris(this.pos.clone(), 0x7a4a2a, this.type === 'airship' ? 16 : 8, big * 0.8);
    if (this.type === 'airship') g.fx.debris(this.pos.clone().add(new THREE.Vector3(0, 5, 0)), 0xc8402a, 10, 1.6);
    g.fx.coinBurst(this.pos.clone(), 16 * big);
    g.audio.explosion(big);
    g.shake(this.pos.distanceTo(g.player.pos) < 80 ? 0.6 * big : 0.2);
    g.scene.remove(this.object);
    disposeCraft(this.object);
    g.onHunterKilled(this);
  }

  dispose() {
    this.game.scene.remove(this.object);
    disposeCraft(this.object);
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    this.t += dt;
    this.model.animate(dt * (this.frozen > 0 ? 0.05 : 1), this.t);
    this.stun = Math.max(0, this.stun - dt);
    this.frozen = Math.max(0, this.frozen - dt);
    this.ice.visible = this.frozen > 0;
    if (this.burn > 0) {
      this.burn -= dt;
      if (Math.random() < 0.5) g.fx.fireTrail(this.pos.clone().add(g.fx.rand(2)), 0xff6a10, 2.2);
      this.hp -= dt * this.maxHp * 0.12;
      if (this.hp <= 0) { this.die(); return; }
    }

    const toPlayer = _v.subVectors(p.pos, this.pos);
    const dist = toPlayer.length();
    const canSee = p.cloak <= 0 && p.alive;

    // ---- choose a destination
    let desired;
    if (!canSee) {
      // lost the target: circle around lazily
      desired = _v2.set(Math.sin(this.t * 0.3) * 50, 0, Math.cos(this.t * 0.3) * 50).add(this.lastSeen ?? this.pos).sub(this.pos);
    } else {
      this.lastSeen = (this.lastSeen ?? new THREE.Vector3()).copy(p.pos);
      const lead = clamp(dist / Math.max(1, this.speed + 40), 0, 1.6);
      const predicted = _v2.copy(p.pos).addScaledVector(p.vel, lead);
      if (dist > this.cfg.keepDist) {
        desired = predicted.sub(this.pos);
      } else {
        // orbit/strafe near keepDist, staying a bit above the player
        const side = new THREE.Vector3().crossVectors(p.forward, UP).normalize().multiplyScalar(this.side * this.cfg.keepDist * 0.6);
        const hover = this.type === 'airship' ? 22 : 6;
        desired = predicted.addScaledVector(p.forward, -this.cfg.keepDist * 0.6).add(side).add(new THREE.Vector3(0, hover, 0)).sub(this.pos);
      }
    }
    // floor + obstacle avoidance
    const floor = g.world.floorAt(this.pos.x, this.pos.z).h;
    const minAlt = this.type === 'airship' ? 30 : 10;
    if (this.pos.y < floor + minAlt) desired.y += (floor + minAlt - this.pos.y) * 4 + 20;
    const ahead = this.pos.clone().addScaledVector(this.dir, this.type === 'airship' ? 30 : 14);
    const block = g.world.collides(ahead, this.type === 'airship' ? 10 : 4);
    if (block) desired.add(ahead.sub(block.pos).normalize().multiplyScalar(80));
    if (Math.hypot(this.pos.x, this.pos.z) > g.world.bounds.radius) desired.add(new THREE.Vector3(-this.pos.x, 0, -this.pos.z).normalize().multiplyScalar(60));
    desired.normalize();

    // ---- turn + move (Unity: Slerp toward look rotation with turnSpeed)
    const slow = this.frozen > 0 ? 0.15 : this.stun > 0 ? 0.3 : 1;
    if (this.stun <= 0 && this.frozen <= 0) {
      const ang = this.dir.angleTo(desired);
      const maxA = this.turnRate * dt;
      if (ang > 1e-4) {
        const axis = new THREE.Vector3().crossVectors(this.dir, desired);
        if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0);
        axis.normalize();
        this.dir.applyAxisAngle(axis, Math.min(ang, maxA)).normalize();
        // banking from yaw change
        const yawSign = Math.sign(axis.y);
        this.bank = lerp(this.bank, -yawSign * Math.min(1, ang) * (this.type === 'airship' ? 0.15 : 0.7), 1 - Math.exp(-4 * dt));
      }
    } else {
      this.bank = Math.sin(this.t * 6) * 0.4;
    }
    this.pos.addScaledVector(this.dir, this.speed * slow * dt);
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.max(0, 1 - 2.5 * dt));
    if (this.pos.y < floor + 4) this.pos.y = floor + 4;
    // separation from world obstacles
    const hit = g.world.collides(this.pos, this.type === 'airship' ? 8 : 3);
    if (hit) {
      const n = this.pos.clone().sub(hit.pos).normalize();
      this.pos.copy(hit.pos).addScaledVector(n, hit.r + (this.type === 'airship' ? 8 : 3));
    }

    // orientation: face dir, keep up-ish, plus bank + bob
    const flatDir = this.dir.clone();
    if (this.type === 'airship') flatDir.y *= 0.2;
    _m.lookAt(new THREE.Vector3(), flatDir.normalize().negate(), UP);
    this.object.quaternion.setFromRotationMatrix(_m);
    this.object.rotateZ(this.bank);
    this.model.body.position.y = Math.sin(this.t * 2) * (this.type === 'airship' ? 0.6 : 0.25);

    // ---- warnings + attacks
    if (canSee && dist < 70 && !this.warned) {
      this.warned = true;
      g.audio.hunterWarning();
    }
    if (dist > 140) this.warned = false;

    // contact damage (Unity: damageDistance)
    const contact = HUNTERS.damageDistance * (this.type === 'airship' ? 1.6 : 0.8) + p.radius;
    if (dist < contact && p.alive) {
      if (p.shield > 0 && p.shieldType === 'Magma Shield') {
        this.burn = 3;
        this.hurt(this.maxHp * 0.35, 'magma');
      }
      const dealt = g.hurtPlayer(this.damage * 1.2, this.type === 'airship' ? 'Zeplin çarptı!' : 'Avcı çarptı!', this.pos);
      if (dealt > 0 || p.invuln > 0) {
        this.knock.copy(toPlayer).normalize().multiplyScalar(-35);
        this.stun = Math.max(this.stun, 0.6);
      }
    }

    if (!canSee || this.stun > 0 || this.frozen > 0) {
      this.charge = 0;
      if (this.model.muzzleGlow) this.model.muzzleGlow.material.opacity = 0;
      return;
    }

    if (this.type === 'airship') {
      this.model.barrelPivot.lookAt(p.pos);
      this.model.lightPivot.lookAt(p.pos);
      this.model.cone.material.opacity = dist < this.cfg.range ? 0.07 : 0.03;
    }
    this.fireCd -= dt;
    const inRange = dist < this.cfg.range;
    const facing = this.dir.dot(toPlayer.clone().normalize());
    const ready = this.type === 'airship' ? inRange : inRange && facing > 0.82;
    if (this.fireCd <= 0 && ready) {
      if (this.type === 'airship') {
        if (this.charge === 0) {
          g.audio.harpoonCharge();
          g.ui?.flashWarning('Zıpkın nişan alıyor!');
        }
        this.charge += dt;
        this.model.muzzleGlow.material.opacity = Math.min(1, this.charge / 1.1);
        if (this.charge >= 1.1) {
          this.fire();
          this.charge = 0;
          this.model.muzzleGlow.material.opacity = 0;
          this.fireCd = this.cfg.fireInterval / Math.sqrt(g.world.def.difficulty);
        }
      } else {
        this.fire();
        this.fireCd = this.cfg.fireInterval * (0.75 + Math.random() * 0.5) / Math.sqrt(g.world.def.difficulty);
      }
    }
  }

  fire() {
    const g = this.game;
    const p = g.player;
    const from = new THREE.Vector3();
    this.model.muzzle.getWorldPosition(from);
    const speed = this.type === 'airship' ? 115 : 95;
    const t = from.distanceTo(p.pos) / speed;
    const aim = p.pos.clone().addScaledVector(p.vel, t * (0.35 + Math.random() * 0.5));
    const rookie = Math.max(0, 1 - g.player.power / 30); // early dragons get a gentler start
    const spread = (this.type === 'airship' ? 2 : 4) + rookie * 4;
    aim.add(g.fx.rand(spread).clone());
    const dir = aim.sub(from).normalize();
    if (this.type === 'airship') {
      g.projectiles.harpoon(from, dir, speed, this.damage);
      g.audio.harpoonShot();
      g.fx.smokePuff(from, 0x777777, 5, 1);
    } else {
      g.projectiles.bolt(from, dir, speed, this.damage);
      g.audio.boltShot();
    }
  }

  updateBar(camera) {
    const show = this.hp < this.maxHp && this.alive;
    this.bar.visible = show;
    if (!show) return;
    this.bar.userData.fg.scale.x = Math.max(0.001, this.hp / this.maxHp);
    this.bar.userData.fg.position.x = -(1 - this.hp / this.maxHp) / 2;
    // billboard: cancel parent rotation
    this.object.getWorldQuaternion(_q).invert();
    this.bar.quaternion.copy(_q).multiply(camera.quaternion);
  }
}

/** Port of Unity HunterDirector: spawns hunters around the player, scaling with dragon power. */
export class HunterDirector {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.timer = 0;
    this.nextSpawn = HUNTERS.firstSpawn;
    this.elapsed = 0;
  }

  get playerPower() {
    return this.game.player.power;
  }

  maxHunters() {
    const diff = this.game.world.def.difficulty;
    const ramp = Math.floor(this.elapsed / 70);
    // (Unity) maxHunters + floor(playerPower / 30)
    return Math.min(12, Math.round((HUNTERS.maxHunters + Math.floor(this.playerPower / 30)) * (0.75 + diff * 0.25)) + ramp);
  }

  interval() {
    // (Unity) clamp(baseSpawnInterval / sqrt(max(1, playerPower)), 5, baseSpawnInterval)
    const base = HUNTERS.baseSpawnInterval / this.game.world.def.difficulty;
    const unity = clamp(base / Math.sqrt(Math.max(1, this.playerPower)), HUNTERS.minSpawnInterval, base);
    const ramp = Math.max(0.55, 1 - this.elapsed / 400);
    return Math.max(4, unity * ramp * (this.playerPower < 10 ? 0.75 : 1));
  }

  update(dt) {
    const g = this.game;
    this.elapsed += dt;
    this.timer += dt;
    this.list = this.list.filter((h) => h.alive);
    if (this.timer >= this.nextSpawn && this.list.length < this.maxHunters() && g.player.alive) {
      this.timer = 0;
      this.nextSpawn = this.interval();
      const airships = this.list.filter((h) => h.type === 'airship').length;
      const airChance = Math.min(0.45, 0.12 + this.elapsed / 600 + this.playerPower / 800);
      const type = this.elapsed > 35 && airships < 2 && Math.random() < airChance ? 'airship' : 'gyro';
      this.spawn(type);
    }
    for (const h of this.list) h.update(dt);
  }

  spawn(type) {
    const g = this.game;
    const p = g.player;
    // spawn behind / to the side of the player, out of view (Unity: Random.onUnitSphere * spawnRadius)
    const R = HUNTERS.spawnRadius * 1.6 + (type === 'airship' ? 60 : 0);
    let at = null;
    for (let i = 0; i < 12; i++) {
      const a = Math.atan2(p.forward.x, p.forward.z) + Math.PI + (Math.random() - 0.5) * Math.PI * 1.2;
      const c = new THREE.Vector3(Math.sin(a) * R, (Math.random() - 0.3) * 50, Math.cos(a) * R).add(p.pos);
      const f = g.world.floorAt(c.x, c.z).h;
      c.y = Math.max(c.y, f + 25);
      if (!g.world.collides(c, 12)) { at = c; break; }
    }
    if (!at) return;
    const h = new Hunter(type, g, at);
    this.list.push(h);
    g.ui?.toast(type === 'airship' ? '⚠️ Zıpkın Zeplini yaklaşıyor!' : '⚠️ Avcı geliyor!', 'warn');
    return h;
  }

  clear() {
    for (const h of this.list) h.dispose();
    this.list = [];
  }
}
