import * as THREE from 'three';
import { buildHarpoon, buildBolt } from '../models/hunters.js';
import { softDot } from '../models/textures.js';
import { COMBAT } from '../config.js';

const Z = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();

/** Player fireballs + hunter bolts/harpoons with simple sphere collision. */
export class Projectiles {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.coreGeo = new THREE.IcosahedronGeometry(0.9, 1);
    this.glowTex = softDot();
    this.boltTpl = buildBolt();
    this.harpoonTpl = buildHarpoon();
  }

  fireball(from, dir, speed, damage, color, core = 0xffffff) {
    const g = new THREE.Group();
    const coreMesh = new THREE.Mesh(this.coreGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(core).multiplyScalar(2.5) }));
    g.add(coreMesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(color).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.setScalar(6);
    g.add(glow);
    g.position.copy(from);
    this.game.scene.add(g);
    this.list.push({ kind: 'fireball', obj: g, vel: dir.clone().multiplyScalar(speed), life: COMBAT.fireballLife, damage, color, radius: 1.6, owner: 'player', target: null });
  }

  bolt(from, dir, speed, damage) {
    const m = this.boltTpl.clone();
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(Z, dir);
    this.game.scene.add(m);
    this.list.push({ kind: 'bolt', obj: m, vel: dir.clone().multiplyScalar(speed), life: 2.6, damage, radius: 0.6, owner: 'hunter' });
  }

  harpoon(from, dir, speed, damage) {
    const m = this.harpoonTpl.clone();
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(Z, dir);
    this.game.scene.add(m);
    this.list.push({ kind: 'harpoon', obj: m, vel: dir.clone().multiplyScalar(speed), life: 3.2, damage, radius: 1.0, owner: 'hunter' });
  }

  remove(p) {
    this.game.scene.remove(p.obj);
    p.obj.traverse((o) => {
      if (o.material && p.kind === 'fireball') o.material.dispose();
    });
    p.dead = true;
  }

  update(dt) {
    const g = this.game;
    const hunters = g.director.list;
    for (const p of this.list) {
      if (p.dead) continue;
      p.life -= dt;
      // light homing for fireballs toward the locked target
      if (p.kind === 'fireball' && p.target && p.target.alive) {
        const want = _v.subVectors(p.target.pos, p.obj.position).normalize().multiplyScalar(p.vel.length());
        p.vel.lerp(want, Math.min(1, dt * 2.2));
      }
      if (p.kind === 'harpoon') p.vel.y -= 4 * dt;
      p.obj.position.addScaledVector(p.vel, dt);
      if (p.kind !== 'fireball') p.obj.quaternion.setFromUnitVectors(Z, _v.copy(p.vel).normalize());
      const pos = p.obj.position;

      if (p.kind === 'fireball') {
        g.fx.fireTrail(pos, p.color, 3.2);
        if (Math.random() < 0.5) g.fx.fireTrail(pos.clone().add(g.fx.rand(0.6)), 0xffffff, 1.4);
      } else if (p.kind === 'harpoon') {
        if (Math.random() < 0.6) g.fx.fireTrail(pos, 0xff4030, 1.6);
      }

      // world collision
      const f = g.world.floorAt(pos.x, pos.z);
      if (pos.y < f.h || g.world.collides(pos, p.radius) || p.life <= 0) {
        if (p.kind === 'fireball' && p.life > 0) {
          g.fx.explosion(pos.clone(), 0.35, p.color);
          if (f.kind === 'ocean' && pos.y < f.h + 2) g.splash(pos);
        }
        this.remove(p);
        continue;
      }

      if (p.owner === 'player') {
        for (const h of hunters) {
          if (!h.alive) continue;
          if (h.hitTest(pos, p.radius)) {
            g.fx.explosion(pos.clone(), 0.45, p.color);
            g.audio.explosion(0.35);
            const killed = h.hurt(p.damage);
            if (!killed) h.knock.addScaledVector(p.vel, 0.05);
            g.ui?.hitMarker(killed);
            this.remove(p);
            break;
          }
        }
      } else {
        const pl = g.player;
        if (pl.alive && pos.distanceTo(pl.pos) < pl.radius + p.radius + 0.6) {
          g.hurtPlayer(p.damage, p.kind === 'harpoon' ? 'Zıpkın isabet etti!' : 'Ok isabet etti!', pos);
          g.fx.sparkle(pos, 0xffffff, 12, 14, 1.2, 0.4);
          this.remove(p);
        }
      }
    }
    this.list = this.list.filter((p) => !p.dead);
  }

  clear() {
    for (const p of this.list) this.remove(p);
    this.list = [];
  }
}
