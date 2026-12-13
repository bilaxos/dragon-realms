import * as THREE from 'three';
import { mergeAll, paint, v3 } from '../util/geom.js';
import { softDot } from '../models/textures.js';
import { ECONOMY } from '../config.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

/** Dragon fruit: pink scaly fruit with green leaf tips + glowing core. */
function fruitGeometry(golden) {
  const parts = [];
  const body = new THREE.SphereGeometry(1, 16, 12);
  body.scale(1, 1.25, 1);
  paint(body, golden ? 0xffc93a : 0xff3f8e);
  parts.push(body);
  const leafCol = golden ? 0xfff2a0 : 0x5fd35a;
  const rings = [[-0.55, 5], [-0.1, 6], [0.4, 6], [0.85, 5]];
  rings.forEach(([y, n], ri) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ri * 0.5;
      const r = Math.sqrt(Math.max(0, 1 - (y / 1.25) ** 2));
      const leaf = new THREE.ConeGeometry(0.22, 0.75, 4);
      leaf.translate(0, 0.37, 0);
      const dir = v3(Math.cos(a) * 0.8, 0.9, Math.sin(a) * 0.8).normalize();
      leaf.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), dir));
      leaf.translate(Math.cos(a) * r * 0.95, y, Math.sin(a) * r * 0.95);
      paint(leaf, leafCol);
      parts.push(leaf);
    }
  });
  const crown = new THREE.ConeGeometry(0.35, 0.7, 5);
  crown.translate(0, 1.5, 0);
  paint(crown, leafCol);
  parts.push(crown);
  return mergeAll(parts, ['position', 'normal', 'color']);
}

export class Pickups {
  constructor(game) {
    this.game = game;
    this.items = [];
    const mk = (golden) => {
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.35, metalness: golden ? 0.6 : 0.05,
        emissive: golden ? 0xffaa20 : 0xff2a7a, emissiveIntensity: golden ? 0.55 : 0.35,
      });
      const mesh = new THREE.InstancedMesh(fruitGeometry(golden), mat, ECONOMY.foodCount);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      game.scene.add(mesh);
      return mesh;
    };
    this.normalMesh = mk(false);
    this.goldMesh = mk(true);
    // glow halos (one Points draw)
    const n = ECONOMY.foodCount;
    this.glowPos = new Float32Array(n * 3);
    this.glowCol = new Float32Array(n * 3);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3));
    gg.setAttribute('color', new THREE.BufferAttribute(this.glowCol, 3));
    this.glow = new THREE.Points(gg, new THREE.PointsMaterial({
      size: 16, map: softDot(), vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    this.glow.frustumCulled = false;
    game.scene.add(this.glow);
    this.t = 0;
    // most fruit starts around the player so the first seconds are fun; the rest is spread over the map
    for (let i = 0; i < n; i++) this.spawn(i < n * 0.6 ? game.player.pos : null, i < n * 0.6 ? 650 : 0);
  }

  spawn(near = null, radius = 450) {
    const g = this.game;
    const golden = Math.random() < 0.09;
    const pos = near
      ? g.world.randomAirPoint(Math.random, 15, 90, null, near, radius)
      : g.world.randomAirPoint(Math.random, 15, 100);
    this.items.push({ pos, golden, phase: Math.random() * 6.28, collected: false, magnet: false });
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    this.t += dt;
    let ni = 0, gi = 0, k = 0;
    const reach = 7 + p.radius;
    for (const it of this.items) {
      if (it.collected) continue;
      const d = it.pos.distanceTo(p.pos);
      // magnet pull when close
      if (d < reach * 2.4 && p.alive) {
        it.pos.lerp(p.pos, Math.min(1, dt * (5 - d / reach)));
      }
      if (d < reach && p.alive) {
        it.collected = true;
        g.onFoodCollected(it);
        continue;
      }
      const bob = Math.sin(this.t * 2 + it.phase) * 0.6;
      _q.setFromEuler(_e.set(0, this.t * 1.4 + it.phase, Math.sin(this.t + it.phase) * 0.2));
      _s.setScalar(it.golden ? 2.6 : 2.1);
      _m.compose(_s.clone().set(it.pos.x, it.pos.y + bob, it.pos.z), _q, _s);
      if (it.golden) this.goldMesh.setMatrixAt(gi++, _m);
      else this.normalMesh.setMatrixAt(ni++, _m);
      const pulse = 0.7 + Math.sin(this.t * 3 + it.phase) * 0.3;
      this.glowPos.set([it.pos.x, it.pos.y + bob, it.pos.z], k * 3);
      if (it.golden) this.glowCol.set([1.0 * pulse, 0.75 * pulse, 0.2 * pulse], k * 3);
      else this.glowCol.set([1.0 * pulse, 0.25 * pulse, 0.55 * pulse], k * 3);
      k++;
      if (it.golden && Math.random() < dt * 6) g.fx.sparkle(it.pos.clone().add(g.fx.rand(1.6)), 0xffe08a, 1, 2, 1, 0.8);
    }
    this.normalMesh.count = ni;
    this.goldMesh.count = gi;
    this.normalMesh.instanceMatrix.needsUpdate = true;
    this.goldMesh.instanceMatrix.needsUpdate = true;
    this.glow.geometry.setDrawRange(0, k);
    this.glow.geometry.attributes.position.needsUpdate = true;
    this.glow.geometry.attributes.color.needsUpdate = true;
    // respawn collected fruit somewhere in a ring around the player
    const before = this.items.length;
    this.items = this.items.filter((it) => !it.collected);
    for (let i = this.items.length; i < before; i++) this.spawn(p.pos);
  }

  nearest(pos) {
    let best = null, bd = Infinity;
    for (const it of this.items) {
      const d = it.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  dispose() {
    this.game.scene.remove(this.normalMesh, this.goldMesh, this.glow);
  }
}

/** Escape portal (port of Unity EscapeZone): a glowing rune ring with a sky beam. */
export class EscapeGate {
  constructor(game, pos) {
    this.game = game;
    this.pos = pos.clone();
    this.t = 0;
    this.radius = 15;
    const g = new THREE.Group();
    g.position.copy(pos);
    // stone ring
    const stone = new THREE.Mesh(
      new THREE.TorusGeometry(this.radius, 1.8, 8, 40),
      new THREE.MeshStandardMaterial({ color: 0x5a5a6a, roughness: 0.8, flatShading: true }),
    );
    g.add(stone);
    // rune band
    const runes = new THREE.Mesh(
      new THREE.TorusGeometry(this.radius - 1.6, 0.35, 6, 64),
      new THREE.MeshStandardMaterial({ color: 0x4af0ff, emissive: 0x2ad8ff, emissiveIntensity: 3 }),
    );
    g.add(runes);
    // standing stones around the ring
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), new THREE.MeshStandardMaterial({ color: 0x9af4ff, emissive: 0x3ad0ff, emissiveIntensity: 1.6, flatShading: true }));
      s.scale.set(0.8, 1.6, 0.8);
      s.position.set(Math.cos(a) * (this.radius + 1.5), Math.sin(a) * (this.radius + 1.5), 0);
      s.rotation.z = a - Math.PI / 2;
      g.add(s);
    }
    // swirling portal surface
    this.portalMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform float time;
        void main(){
          vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
          float swirl = sin(a * 5.0 + r * 12.0 - time * 3.0) * 0.5 + 0.5;
          float rings = sin(r * 30.0 - time * 6.0) * 0.5 + 0.5;
          vec3 c = mix(vec3(0.1, 0.5, 1.0), vec3(0.5, 1.0, 0.95), swirl) * (0.5 + rings * 0.5);
          float edge = smoothstep(1.0, 0.85, r);
          float core = smoothstep(0.5, 0.0, r);
          gl_FragColor = vec4(c * (edge * 0.9 + core * 1.5), edge * (0.55 + swirl * 0.35));
        }`,
    });
    const portal = new THREE.Mesh(new THREE.CircleGeometry(this.radius - 1.2, 48), this.portalMat);
    g.add(portal);
    // sky beam (visible from afar)
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x48e8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 1400, 16, 1, true), beamMat);
    beam.position.y = 700;
    this.beam = beam;
    game.scene.add(beam);
    beam.position.copy(pos).add(new THREE.Vector3(0, 700, 0));
    // face the player when spawned
    const toP = new THREE.Vector3().subVectors(game.player.pos, pos);
    toP.y = 0;
    g.rotation.y = Math.atan2(toP.x, toP.z);
    this.group = g;
    this.runes = runes;
    game.scene.add(g);
    game.world.colliders.push(this.stoneCollider = { pos: pos.clone().add(new THREE.Vector3(0, -this.radius - 1, 0)), r: 1.5, kind: 'gate' });
  }

  update(dt) {
    const g = this.game;
    this.t += dt;
    this.portalMat.uniforms.time.value = this.t;
    this.runes.material.emissiveIntensity = 2.5 + Math.sin(this.t * 4) * 0.8;
    this.beam.material.opacity = 0.16 + Math.sin(this.t * 2) * 0.05;
    // spiral particles
    for (let i = 0; i < 3; i++) {
      const a = this.t * 3 + i * 2.1;
      const local = new THREE.Vector3(Math.cos(a) * this.radius, Math.sin(a) * this.radius, 0);
      local.applyQuaternion(this.group.quaternion).add(this.pos);
      g.fx.glow.emit(local, g.fx.rand(1.5), new THREE.Color(0x6af4ff), 2.2, 0, 1.0, 0, 0.5);
    }
    // inside the portal?
    const p = g.player;
    const local = p.pos.clone().sub(this.pos).applyQuaternion(this.group.quaternion.clone().invert());
    return Math.hypot(local.x, local.y) < this.radius && Math.abs(local.z) < 6 + p.radius;
  }

  dispose() {
    this.game.scene.remove(this.group, this.beam);
    const i = this.game.world.colliders.indexOf(this.stoneCollider);
    if (i >= 0) this.game.world.colliders.splice(i, 1);
  }
}
