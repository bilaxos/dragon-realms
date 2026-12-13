import * as THREE from 'three';
import { DragonModel } from '../models/dragon.js';
import { FLIGHT, ENERGY, COMBAT } from '../config.js';
import { clamp, lerp } from '../util/rng.js';
import { ABILITIES } from '../data/catalog.js';

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

/**
 * Player dragon: flight controller ported from DragonFlightController.cs, with
 * quaternion orientation (yaw/pitch with clamped pitch; roll is visual only).
 */
export class Player {
  constructor(rec, quality) {
    this.rec = rec;
    this.model = new DragonModel(rec, { quality });
    this.object = this.model.root;
    this.scale = this.model.scaleFactor;
    this.radius = 2.6 * this.scale;

    this.cruiseSpeed = rec.speed; // catalog speed 18..55 (Unity cruiseSpeed 24 default)
    this.power = Math.max(1, rec.power); // fixes Unity bug: power came from dragon id
    this.maxHp = rec.stamina;
    this.hp = this.maxHp;
    this.energy = ENERGY.max;
    this.energyDelay = 0;
    this.ability = rec.ability;
    this.abilityCooldown = 0;
    this.abilityMax = ABILITIES[rec.ability]?.cooldown ?? 12;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = this.cruiseSpeed;
    this.turnRate = 0;
    this.boosting = false;
    this.boostLock = false;
    this.fireTimer = 0;
    this.breathTimer = 0;
    this.invuln = 0;
    this.flapTimer = 0;
    this.quat = new THREE.Quaternion();
    this.forward = new THREE.Vector3(0, 0, 1);
    this.up = new THREE.Vector3(0, 1, 0);
    // ability states
    this.shield = 0; // seconds remaining (Tidal Veil / Magma Shield)
    this.shieldType = null;
    this.cloak = 0;
    this.dash = 0;
    this.alive = true;
    this.lastHitTime = -10;

    // eye offset (first-person camera) measured once in model space
    this.object.updateMatrixWorld(true);
    const eye = new THREE.Vector3();
    this.model.eyeAnchor.getWorldPosition(eye);
    this.eyeOffset = eye.clone(); // already scaled (root scale applied)
  }

  place(p, yaw = 0) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.pitch = 0;
    this.updateTransform();
  }

  get alive01() { return this.hp / this.maxHp; }

  /**
   * @param {number} dt
   * @param {import('../core/input.js').Input} input
   * @param {object} settings
   * @param {import('../world/world.js').World} world
   * @param {object} events  callbacks: onHurt(amount, reason), onFloor(kind), onFire(), onAbility()
   */
  update(dt, input, settings, world, events) {
    // ---------------------------------------------------------------- input
    const kb = (pos, neg) => (input.down(...pos) ? 1 : 0) - (input.down(...neg) ? 1 : 0);
    let steer = kb(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    let pitchIn = kb(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    let lift = kb(['Space'], ['KeyC']);
    let wantBoost = input.down('ShiftLeft', 'ShiftRight');
    if (input.touch.active || input.touch.boost || input.touch.up || input.touch.down) {
      steer += input.touch.x;
      pitchIn += -input.touch.y;
      lift += (input.touch.up ? 1 : 0) - (input.touch.down ? 1 : 0);
      wantBoost = wantBoost || input.touch.boost;
    }
    steer = clamp(steer, -1, 1);
    pitchIn = clamp(pitchIn, -1, 1);
    const [mdx, mdy] = input.consumeMouse();
    const sens = FLIGHT.mouseSensitivity * (settings.sensitivity ?? 1);
    const inv = settings.invertY ? -1 : 1;

    // ---------------------------------------------------------------- orientation
    const prevYaw = this.yaw;
    this.yaw += -steer * THREE.MathUtils.degToRad(FLIGHT.yawRate) * dt - mdx * sens;
    this.pitch += pitchIn * THREE.MathUtils.degToRad(FLIGHT.pitchRate) * dt - mdy * sens * inv;
    const mouseIdle = performance.now() - input.lastMouseMove > 350;
    if (!pitchIn && mouseIdle) this.pitch *= Math.max(0, 1 - FLIGHT.autoLevel * dt);
    this.pitch = clamp(this.pitch, -FLIGHT.maxPitch, FLIGHT.maxPitch);

    // world bounds: steer back toward the middle
    const R = world.bounds.radius;
    const horiz = Math.hypot(this.pos.x, this.pos.z);
    this.outOfBounds = horiz > R * 0.9;
    if (this.outOfBounds) {
      const toCenter = Math.atan2(-this.pos.x, -this.pos.z);
      let d = toCenter - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const k = clamp((horiz - R * 0.9) / (R * 0.1), 0, 1);
      this.yaw += d * k * 1.8 * dt;
    }
    if (this.pos.y > world.bounds.maxY) this.pitch = Math.min(this.pitch, -0.3);
    if (this.pos.y < world.bounds.minY) this.pitch = Math.max(this.pitch, 0.3);

    const rawTurn = (this.yaw - prevYaw) / Math.max(dt, 1e-4);
    this.turnRate = lerp(this.turnRate, rawTurn, 1 - Math.exp(-8 * dt));
    const targetRoll = clamp(-this.turnRate * 0.55, -1, 1) * THREE.MathUtils.degToRad(FLIGHT.rollAngle);
    this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-4 * dt)); // (Unity) Lerp 4*dt

    // ---------------------------------------------------------------- speed / energy
    if (this.energy <= 1) this.boostLock = true;
    if (this.boostLock && this.energy > 20) this.boostLock = false;
    this.boosting = wantBoost && !this.boostLock;
    if (this.boosting) {
      this.energy -= ENERGY.boostDrain * dt;
      this.energyDelay = ENERGY.regenDelay;
    }
    this.energyDelay -= dt;
    if (this.energyDelay <= 0) this.energy = Math.min(ENERGY.max, this.energy + ENERGY.regen * dt);
    this.energy = Math.max(0, this.energy);

    let target = this.cruiseSpeed * (this.boosting ? FLIGHT.boostMultiplier : 1);
    target += -Math.sin(this.pitch) * FLIGHT.diveSpeedBonus;
    if (this.dash > 0) target = this.cruiseSpeed * 2.6;
    target = Math.max(target, this.cruiseSpeed * FLIGHT.minSpeedFactor);
    const acc = this.dash > 0 ? 120 : FLIGHT.acceleration;
    this.speed += clamp(target - this.speed, -acc * dt, acc * dt);

    this.updateTransform();
    this.vel.copy(this.forward).multiplyScalar(this.speed);
    this.vel.y += lift * FLIGHT.verticalLift * 1.6 + pitchIn * FLIGHT.verticalLift * 0.4; // (Unity) vertical lift
    this.pos.addScaledVector(this.vel, dt);

    // ---------------------------------------------------------------- collisions
    const clearance = 2.2 * this.scale;
    const floor = world.floorAt(this.pos.x, this.pos.z);
    if (this.pos.y < floor.h + clearance) {
      const sink = floor.h + clearance - this.pos.y;
      this.pos.y = floor.h + clearance;
      if (this.pitch < 0) this.pitch *= 0.3;
      events.onFloor?.(floor.kind, sink, dt);
    }
    if (horiz > R) {
      this.pos.x *= R / horiz;
      this.pos.z *= R / horiz;
    }
    const hit = world.collides(this.pos, this.radius);
    if (hit) {
      _v.subVectors(this.pos, hit.pos);
      const d = _v.length() || 1;
      _v.multiplyScalar(1 / d);
      this.pos.copy(hit.pos).addScaledVector(_v, hit.r + this.radius + 0.1);
      const impact = Math.max(0, -this.forward.dot(_v));
      if (impact > 0.35) {
        this.speed *= 0.5;
        // deflect heading along the surface
        _v2.copy(this.forward).addScaledVector(_v, impact * 1.2).normalize();
        this.yaw = Math.atan2(_v2.x, _v2.z);
        this.pitch = clamp(Math.asin(clamp(_v2.y, -1, 1)), -FLIGHT.maxPitch, FLIGHT.maxPitch);
      }
      events.onCollide?.(hit, impact);
    }

    // ---------------------------------------------------------------- timers
    this.invuln = Math.max(0, this.invuln - dt);
    this.fireTimer = Math.max(0, this.fireTimer - dt);
    this.breathTimer = Math.max(0, this.breathTimer - dt);
    this.abilityCooldown = Math.max(0, this.abilityCooldown - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.cloak = Math.max(0, this.cloak - dt);
    this.dash = Math.max(0, this.dash - dt);

    // fire / ability / roar
    const firing = input.mouseDown(0) || input.down('KeyF') || input.touch.fire;
    if (firing && this.fireTimer <= 0 && this.energy >= ENERGY.fireCost) {
      this.fireTimer = COMBAT.fireInterval;
      this.energy -= ENERGY.fireCost;
      this.breathTimer = 0.25;
      events.onFire?.();
    }
    if ((input.mousePressed(2) || input.pressed('KeyQ') || input.touchJust.has('ability')) && this.abilityCooldown <= 0) {
      this.abilityCooldown = this.abilityMax;
      events.onAbility?.(this.ability);
    }
    if (input.pressed('KeyE')) events.onRoar?.();

    // ---------------------------------------------------------------- visuals
    this.updateTransform();
    const flapRate = this.dash > 0 ? 2.4 : this.boosting ? 1.9 : this.pitch > 0.25 ? 1.5 : 1.05;
    const glide = clamp((-this.pitch - 0.15) * 2.5, 0, 1) * (this.boosting ? 0.3 : 1);
    this.model.update(dt, {
      flap: flapRate,
      glide,
      turn: clamp(-this.turnRate * 0.6, -1, 1),
      pitch: this.pitch,
      breath: this.breathTimer > 0 ? 1 : 0,
    });
    // wing flap sound when the wing passes the top
    this.flapTimer += dt * flapRate * (1 - glide * 0.85);
    if (this.flapTimer >= 1) {
      this.flapTimer -= 1;
      events.onFlap?.(this.boosting ? 1.2 : 0.8);
    }
  }

  updateTransform() {
    _e.set(-this.pitch, this.yaw, this.roll, 'YXZ');
    this.quat.setFromEuler(_e);
    this.forward.set(0, 0, 1).applyQuaternion(this.quat);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    this.object.position.copy(this.pos);
    this.object.quaternion.copy(this.quat);
  }

  mouthWorld(out = new THREE.Vector3()) {
    this.object.updateMatrixWorld(true);
    return this.model.mouthAnchor.getWorldPosition(out);
  }

  /** @returns actual damage applied */
  hurt(amount, dot = false) {
    if (!this.alive || this.dash > 0) return 0;
    if (this.invuln > 0 && !dot) return 0;
    if (this.shield > 0) {
      if (this.shieldType === 'Tidal Veil') amount *= 0.1;
      else amount *= 0.3;
    }
    this.hp = Math.max(0, this.hp - amount);
    if (!dot) this.invuln = COMBAT.hitInvuln;
    if (this.hp <= 0) this.alive = false;
    return amount;
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }
}
