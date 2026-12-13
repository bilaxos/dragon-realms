import * as THREE from 'three';
import { BIOME_DEFS } from './biomes.js';
import { createSky } from './sky.js';
import { createTerrain, createLiquid, VOLCANOES } from './terrain.js';
import {
  pineGeometry, deadTreeGeometry, palmGeometry, bushGeometry, rockGeometry, scatter, cloudGeometry,
  floatingIsland, asteroidGeometry, ringedPlanet, roundTreeGeometry,
} from './props.js';
import { createWeather } from './particles.js';
import { mulberry32, Noise, rand, clamp, smoothstep } from '../util/rng.js';
import { softDot, disposeDeep } from '../models/textures.js';

const flat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, ...o });

/**
 * A playable biome world.
 * Provides collision queries: floorAt(x,z), colliders (spheres), bounds.
 */
export class World {
  constructor(biomeId, renderer, quality = 'high') {
    this.def = BIOME_DEFS[biomeId];
    this.id = biomeId;
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.colliders = []; // {pos: Vector3, r: number, kind}
    this.updaters = [];
    this.rng = mulberry32(1000 + biomeId.length * 77);
    this.time = 0;
    const d = this.def;
    this.bounds = { radius: d.bounds, minY: d.terrain ? -50 : d.floor ? d.floor.y - 20 : -520, maxY: d.terrain ? 520 : 520 };

    // sky + fog + lights
    this.sky = createSky(d.sky);
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(d.fog.color, d.fog.density);
    this.scene.background = new THREE.Color(d.fog.color);
    const hemi = new THREE.HemisphereLight(d.hemi.sky, d.hemi.ground, d.hemi.intensity);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(d.sun.color, d.sun.intensity);
    this.sunDir = new THREE.Vector3(...d.sky.sunDir).normalize();
    sun.castShadow = quality !== 'low';
    sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    const sc = sun.shadow.camera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 1; sc.far = 900;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    // environment map from the sky for PBR reflections
    const envScene = new THREE.Scene();
    envScene.add(createSky(d.sky));
    const pm = new THREE.PMREMGenerator(renderer);
    this.envRT = pm.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();

    // ground
    this.terrain = null;
    if (d.terrain) {
      this.terrain = createTerrain(d.terrain, 7 + d.terrain.length, quality === 'low' ? 140 : 200);
      this.scene.add(this.terrain.mesh);
    }
    this.liquid = null;
    if (d.water) {
      this.liquid = createLiquid(d.water.type, d.water.level, d.water.color);
      this.scene.add(this.liquid);
    }

    const builders = {
      WinterForest: () => this.buildWinter(),
      Volcano: () => this.buildVolcano(),
      SkyIslands: () => this.buildSkyIslands(),
      Ocean: () => this.buildOcean(),
      Space: () => this.buildSpace(),
    };
    builders[biomeId]();
    if (d.clouds) this.buildClouds(d.clouds);

    this.weather = createWeather(d.weather);
    if (this.weather) this.scene.add(this.weather);
  }

  // ------------------------------------------------------------ queries
  /** Height of the solid/liquid floor at (x,z) and its kind. */
  floorAt(x, z) {
    let h = -Infinity, kind = null;
    if (this.terrain) { h = this.terrain.heightAt(x, z); kind = 'ground'; }
    if (this.def.water && this.def.water.level > h) { h = this.def.water.level; kind = this.def.water.type; }
    if (this.def.floor && this.def.floor.y > h) { h = this.def.floor.y; kind = this.def.floor.type; }
    return { h, kind };
  }

  /** Random point in the air, away from colliders. */
  randomAirPoint(rng = Math.random, minAlt = 18, maxAlt = 110, maxR = null, near = null, nearR = 0) {
    const R = (maxR ?? this.bounds.radius * 0.85);
    for (let tries = 0; tries < 60; tries++) {
      let x, z;
      if (near) {
        const a = rng() * Math.PI * 2, d = nearR * (0.4 + rng() * 0.6);
        x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d;
        if (Math.hypot(x, z) > R) continue;
      } else {
        const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * R;
        x = Math.cos(a) * d; z = Math.sin(a) * d;
      }
      let y;
      const f = this.floorAt(x, z);
      if (this.id === 'Space') y = (rng() - 0.5) * 360;
      else y = Math.max(f.h, this.def.floor ? this.def.floor.y : -1e9) + minAlt + rng() * (maxAlt - minAlt);
      if (this.id === 'SkyIslands') y = 10 + rng() * 200;
      const p = new THREE.Vector3(x, y, z);
      if (p.y < f.h + minAlt * 0.6) continue;
      if (this.collides(p, 8)) continue;
      return p;
    }
    return new THREE.Vector3(0, 120, 0);
  }

  collides(p, radius) {
    for (const c of this.colliders) {
      if (c.pos.distanceToSquared(p) < (c.r + radius) * (c.r + radius)) return c;
    }
    return null;
  }

  spawnPoint() {
    const p = this.def.terrain ? new THREE.Vector3(0, 0, -900) : new THREE.Vector3(0, 60, -900);
    if (this.def.terrain) p.y = Math.max(this.floorAt(p.x, p.z).h, 0) + 70;
    if (this.id === 'Space') p.set(0, 0, -900);
    while (this.collides(p, 20)) p.y += 15;
    return p;
  }

  // ------------------------------------------------------------ biomes
  buildWinter() {
    const rng = this.rng;
    const t = this.terrain;
    const count = this.quality === 'low' ? 1400 : 3200;
    const placer = (minH, maxH, minSlope) => (r) => {
      const x = (r() - 0.5) * 3000, z = (r() - 0.5) * 3000;
      const h = t.heightAt(x, z);
      if (h < minH || h > maxH) return null;
      const n = t.normalAt(x, z);
      if (n.y < minSlope) return null;
      return { pos: new THREE.Vector3(x, h - 0.3, z), scale: 0.8 + r() * 1.0, tilt: { x: (n.x) * 0.2, z: -n.z * 0.2 } };
    };
    const pineMat = flat();
    for (let v = 0; v < 3; v++) {
      this.scene.add(scatter(pineGeometry(rng, true), pineMat, Math.floor(count / 3), placer(5, 210, 0.82), rng));
    }
    this.scene.add(scatter(rockGeometry(rng, 0x8a93a6), flat(), 260, (r) => {
      const p = placer(3, 400, 0.6)(r);
      if (p) { p.scale = 1.5 + r() * 4; p.scaleY = 0.8; }
      return p;
    }, rng));
    // snowy boulders around lakes
    this.scene.add(scatter(rockGeometry(rng, 0xe8f0fa), flat(), 120, placer(0, 40, 0.7), rng));
    // ice crystals glowing near lakes
    const crystalGeo = new THREE.OctahedronGeometry(1, 0);
    crystalGeo.scale(0.6, 2.2, 0.6);
    const crystalMat = new THREE.MeshPhysicalMaterial({ color: 0xbff4ff, emissive: 0x3ad8ff, emissiveIntensity: 0.9, roughness: 0.05, transparent: true, opacity: 0.85, flatShading: true });
    this.scene.add(scatter(crystalGeo, crystalMat, 90, (r) => {
      const p = placer(-10, 30, 0.6)(r);
      if (p) { p.scale = 1.5 + r() * 2.5; p.pos.y += 1.5; }
      return p;
    }, rng));
  }

  buildVolcano() {
    const rng = this.rng;
    const t = this.terrain;
    const placer = (minH, maxH, minSlope) => (r) => {
      const x = (r() - 0.5) * 3000, z = (r() - 0.5) * 3000;
      const h = t.heightAt(x, z);
      if (h < minH || h > maxH) return null;
      if (t.normalAt(x, z).y < minSlope) return null;
      return { pos: new THREE.Vector3(x, h - 0.2, z), scale: 0.9 + r() * 0.9 };
    };
    const deadMat = flat();
    this.scene.add(scatter(deadTreeGeometry(rng), deadMat, 500, placer(14, 120, 0.8), rng));
    this.scene.add(scatter(deadTreeGeometry(rng), deadMat, 500, placer(14, 120, 0.8), rng));
    this.scene.add(scatter(rockGeometry(rng, 0x3a3030), flat(), 400, (r) => {
      const p = placer(8, 400, 0.5)(r);
      if (p) p.scale = 2 + r() * 6;
      return p;
    }, rng));
    // obsidian spires
    const spire = new THREE.ConeGeometry(3, 26, 5);
    spire.translate(0, 12, 0);
    const spireMat = new THREE.MeshPhysicalMaterial({ color: 0x18121c, roughness: 0.15, metalness: 0.3, clearcoat: 1, flatShading: true });
    this.scene.add(scatter(spire, spireMat, 80, (r) => {
      const p = placer(10, 140, 0.75)(r);
      if (p) { p.scale = 0.7 + r() * 1.3; p.tilt = { x: (r() - 0.5) * 0.4, z: (r() - 0.5) * 0.4 }; }
      return p;
    }, rng));

    // crater lava + smoke + glowing light
    const lavaMat = new THREE.MeshStandardMaterial({ color: 0x220400, emissive: 0xff5a00, emissiveIntensity: 2.4, roughness: 0.6 });
    this.smokes = [];
    for (const v of VOLCANOES) {
      const cr = v.r * 0.13;
      const rimH = t.heightAt(v.x + cr, v.z);
      const lava = new THREE.Mesh(new THREE.CircleGeometry(cr * 0.95, 20), lavaMat);
      lava.rotation.x = -Math.PI / 2;
      lava.position.set(v.x, rimH - cr * 0.55, v.z);
      this.scene.add(lava);
      const light = new THREE.PointLight(0xff5a1a, 4, 260, 1.2);
      light.position.set(v.x, rimH + 20, v.z);
      this.scene.add(light);
      this.colliders.push({ pos: new THREE.Vector3(v.x, rimH + 15, v.z), r: cr * 0.8, kind: 'crater', hot: true });
      this.smokes.push(this.makeSmoke(new THREE.Vector3(v.x, rimH, v.z), cr));
    }
    // periodic eruptions: glowing lava bombs (purely visual, plus hazard handled in game)
    this.lavaBombs = [];
    const bombGeo = new THREE.IcosahedronGeometry(2.2, 0);
    const bombMat = new THREE.MeshStandardMaterial({ color: 0x220a00, emissive: 0xff6a10, emissiveIntensity: 3, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(bombGeo, bombMat);
      m.visible = false;
      this.scene.add(m);
      this.lavaBombs.push({ mesh: m, vel: new THREE.Vector3(), alive: false });
    }
    this.eruptTimer = 4;
    this.updaters.push((dt) => this.updateVolcano(dt));
  }

  makeSmoke(at, radius) {
    const n = 70;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const life = new Float32Array(n);
    for (let i = 0; i < n; i++) life[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0x3a302e, size: 130, map: softDot(), transparent: true, opacity: 0.32, depthWrite: false, sizeAttenuation: true });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    const seeds = Array.from({ length: n }, () => [Math.random() - 0.5, Math.random() - 0.5]);
    this.updaters.push((dt) => {
      for (let i = 0; i < n; i++) {
        life[i] += dt * 0.07;
        if (life[i] > 1) life[i] -= 1;
        const L = life[i];
        pos[i * 3] = at.x + seeds[i][0] * radius * (0.6 + L * 3) + L * 120;
        pos[i * 3 + 1] = at.y + L * 380;
        pos[i * 3 + 2] = at.z + seeds[i][1] * radius * (0.6 + L * 3);
      }
      geo.attributes.position.needsUpdate = true;
    });
    return pts;
  }

  updateVolcano(dt) {
    this.eruptTimer -= dt;
    if (this.eruptTimer <= 0) {
      this.eruptTimer = 6 + Math.random() * 6;
      const v = VOLCANOES[Math.floor(Math.random() * VOLCANOES.length)];
      const rim = this.terrain.heightAt(v.x + v.r * 0.13, v.z);
      let fired = 0;
      for (const b of this.lavaBombs) {
        if (b.alive || fired >= 5) continue;
        b.alive = true;
        fired++;
        b.mesh.visible = true;
        b.mesh.position.set(v.x, rim, v.z);
        const a = Math.random() * Math.PI * 2;
        b.vel.set(Math.cos(a) * (20 + Math.random() * 40), 90 + Math.random() * 50, Math.sin(a) * (20 + Math.random() * 40));
      }
      this.onEruption?.(new THREE.Vector3(v.x, rim, v.z));
    }
    for (const b of this.lavaBombs) {
      if (!b.alive) continue;
      b.vel.y -= 40 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += dt * 3;
      if (b.mesh.position.y < this.floorAt(b.mesh.position.x, b.mesh.position.z).h) {
        b.alive = false;
        b.mesh.visible = false;
      }
    }
  }

  buildOcean() {
    const rng = this.rng;
    const t = this.terrain;
    const placer = (minH, maxH, minSlope) => (r) => {
      const x = (r() - 0.5) * 3200, z = (r() - 0.5) * 3200;
      const h = t.heightAt(x, z);
      if (h < minH || h > maxH) return null;
      if (t.normalAt(x, z).y < minSlope) return null;
      return { pos: new THREE.Vector3(x, h - 0.2, z), scale: 0.8 + r() * 0.7 };
    };
    const m = flat();
    for (let v = 0; v < 3; v++) this.scene.add(scatter(palmGeometry(rng), m, 260, placer(2, 40, 0.85), rng));
    this.scene.add(scatter(bushGeometry(rng), m, 700, placer(8, 120, 0.8), rng));
    this.scene.add(scatter(roundTreeGeometry(rng), m, 500, placer(15, 140, 0.84), rng));
    this.scene.add(scatter(rockGeometry(rng, 0x9a9288), flat(), 300, (r) => {
      const x = (r() - 0.5) * 3000, z = (r() - 0.5) * 3000;
      const h = t.heightAt(x, z);
      if (h > 6 || h < -25) return null;
      return { pos: new THREE.Vector3(x, h, z), scale: 3 + r() * 8 };
    }, rng));
    // sea stacks and rock arches
    const archMat = flat();
    for (let i = 0; i < 9; i++) {
      const a = rng() * Math.PI * 2, d = 300 + rng() * 900;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (t.heightAt(x, z) > 0) continue;
      const R = 22 + rng() * 18;
      const g = new THREE.TorusGeometry(R, 6 + rng() * 3, 6, 14, Math.PI);
      const pos = g.attributes.position;
      const n = new Noise(i + 5);
      for (let k = 0; k < pos.count; k++) {
        const px = pos.getX(k), py = pos.getY(k), pz = pos.getZ(k);
        const j = 1 + n.noise2(px * 0.1, py * 0.1 + pz * 0.1) * 0.25;
        pos.setXYZ(k, px * j, py * j, pz * j);
      }
      const geo = g.toNonIndexed();
      geo.computeVertexNormals();
      const cols = new Float32Array(geo.attributes.position.count * 3);
      for (let k = 0; k < geo.attributes.position.count; k++) {
        const y = geo.attributes.position.getY(k);
        const c = new THREE.Color(0x8a7e70).lerp(new THREE.Color(0x5fa04a), y > R * 0.95 ? 0.8 : 0).lerp(new THREE.Color(0x4a4038), y < 6 ? 0.6 : 0);
        cols.set([c.r, c.g, c.b], k * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const arch = new THREE.Mesh(geo, archMat);
      arch.position.set(x, -4, z);
      arch.rotation.y = rng() * Math.PI;
      arch.castShadow = arch.receiveShadow = true;
      this.scene.add(arch);
      // colliders on the two pillars + top
      const right = new THREE.Vector3(Math.cos(arch.rotation.y), 0, -Math.sin(arch.rotation.y));
      for (const k of [-1, 1]) this.colliders.push({ pos: new THREE.Vector3(x, 8, z).addScaledVector(right, k * R), r: 11, kind: 'rock' });
      this.colliders.push({ pos: new THREE.Vector3(x, R - 2, z), r: 9, kind: 'rock' });
    }
    // lighthouse on the big island
    const lh = this.lighthouse(new THREE.Vector3(300, t.heightAt(300, 200), 200));
    this.scene.add(lh);
  }

  lighthouse(at) {
    const g = new THREE.Group();
    const parts = [];
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.CylinderGeometry(3.4 - i * 0.35, 3.8 - i * 0.35, 5, 10);
      seg.translate(0, 2.5 + i * 5, 0);
      const pos = seg.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const c = new THREE.Color(i % 2 ? 0xd8322a : 0xf4f0e8);
      for (let k = 0; k < pos.count; k++) cols.set([c.r, c.g, c.b], k * 3);
      seg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      parts.push(seg);
    }
    const segMat = flat({ flatShading: false });
    parts.forEach((p) => {
      const m = new THREE.Mesh(p, segMat);
      m.castShadow = true;
      g.add(m);
    });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffcc, emissive: 0xfff2a0, emissiveIntensity: 4 }));
    lamp.position.y = 27.5;
    g.add(lamp);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3, 10), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5 }));
    roof.position.y = 31;
    g.add(roof);
    g.position.copy(at);
    this.colliders.push({ pos: at.clone().add(new THREE.Vector3(0, 15, 0)), r: 8, kind: 'rock' });
    return g;
  }

  buildSkyIslands() {
    const rng = this.rng;
    // cloud sea floor (puffy displaced plane)
    const size = 4400, seg = 110;
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2);
    const n = new Noise(3);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = Math.pow(Math.abs(n.fbm2(x / 130, z / 130, 4)), 0.7) * 48 + Math.max(0, n.noise2(x / 45, z / 45)) * 10;
      pos.setY(i, h);
    }
    const sea = g.toNonIndexed();
    sea.computeVertexNormals();
    const cols = new Float32Array(sea.attributes.position.count * 3);
    for (let i = 0; i < sea.attributes.position.count; i++) {
      const y = sea.attributes.position.getY(i);
      const c = new THREE.Color(0xd9c8e6).lerp(new THREE.Color(0xfff8f2), clamp(y / 30, 0, 1));
      cols.set([c.r, c.g, c.b], i * 3);
    }
    sea.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const seaMesh = new THREE.Mesh(sea, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, emissive: 0xffe2d0, emissiveIntensity: 0.18 }));
    seaMesh.position.y = this.def.floor.y - 12;
    seaMesh.receiveShadow = true;
    this.scene.add(seaMesh);
    this.updaters.push((dt, t) => { seaMesh.position.x = Math.sin(t * 0.05) * 20; });

    // floating islands
    const islands = 34;
    for (let i = 0; i < islands; i++) {
      const R = i < 4 ? 40 + rng() * 25 : 10 + rng() * 22;
      const a = rng() * Math.PI * 2, d = 120 + Math.sqrt(rng()) * 1150;
      const p = new THREE.Vector3(Math.cos(a) * d, -10 + rng() * 210, Math.sin(a) * d);
      if (this.collides(p, R * 1.6)) continue;
      const { group, depth } = floatingIsland(rng, R);
      group.position.copy(p);
      group.rotation.y = rng() * Math.PI * 2;
      this.scene.add(group);
      const bobPhase = rng() * Math.PI * 2;
      const baseY = p.y;
      // colliders: top slab + underside cone approximation
      const top = { pos: p.clone().add(new THREE.Vector3(0, -R * 0.25, 0)), r: R * 0.95, kind: 'island' };
      const mid = { pos: p.clone().add(new THREE.Vector3(0, -depth * 0.5, 0)), r: R * 0.55, kind: 'island' };
      this.colliders.push(top, mid);
      this.updaters.push((dt, t) => {
        const y = baseY + Math.sin(t * 0.35 + bobPhase) * 1.5;
        group.position.y = y;
        top.pos.y = y - R * 0.25;
        mid.pos.y = y - depth * 0.5;
      });
    }
    // distant giant islands outside the bounds (scenery)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rng() * 0.3;
      const { group } = floatingIsland(rng, 120 + rng() * 80);
      group.position.set(Math.cos(a) * 2100, 40 + rng() * 260, Math.sin(a) * 2100);
      this.scene.add(group);
    }
  }

  buildSpace() {
    const rng = this.rng;
    // ringed gas giant
    const planet = ringedPlanet(800);
    planet.position.set(-1500, 350, 2700);
    planet.rotation.z = 0.25;
    this.scene.add(planet);
    this.updaters.push((dt) => { planet.rotation.y += dt * 0.005; });
    // small moon
    const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(160, 3), new THREE.MeshStandardMaterial({ color: 0xa8a0b8, roughness: 1, flatShading: true }));
    moon.position.set(2200, -400, -1500);
    this.scene.add(moon);
    // asteroid field (instanced variants)
    const rockMat = flat({ roughness: 0.95 });
    for (let v = 0; v < 4; v++) {
      const geo = asteroidGeometry(rng, 1);
      const mesh = scatter(geo, rockMat, 160, (r) => {
        const a = r() * Math.PI * 2, d = 80 + Math.sqrt(r()) * 1250;
        return { pos: new THREE.Vector3(Math.cos(a) * d, (r() - 0.5) * 500, Math.sin(a) * d), scale: 2 + r() * 7, tilt: { x: r() * 6, z: r() * 6 } };
      }, rng);
      mesh.castShadow = false;
      this.scene.add(mesh);
      // spin
      this.updaters.push((dt) => { mesh.rotation.y += dt * 0.01 * (v + 1); });
    }
    // big collidable asteroids, some crystal-bearing
    const crystalMat = new THREE.MeshPhysicalMaterial({ color: 0xd8a8ff, emissive: 0xa050ff, emissiveIntensity: 1.6, roughness: 0.05, flatShading: true });
    for (let i = 0; i < 30; i++) {
      const R = 18 + rng() * 45;
      const a = rng() * Math.PI * 2, d = 150 + Math.sqrt(rng()) * 1100;
      const p = new THREE.Vector3(Math.cos(a) * d, (rng() - 0.5) * 360, Math.sin(a) * d);
      if (this.collides(p, R * 1.5)) continue;
      const crystal = rng() > 0.55;
      const res = asteroidGeometry(rng, 2, crystal);
      const geo = crystal ? res.rock : res;
      const m = new THREE.Mesh(geo, rockMat);
      m.scale.setScalar(R);
      m.position.copy(p);
      m.rotation.set(rng() * 6, rng() * 6, rng() * 6);
      m.castShadow = true;
      m.receiveShadow = true;
      if (crystal) m.add(new THREE.Mesh(res.crystals, crystalMat));
      this.scene.add(m);
      const spin = (rng() - 0.5) * 0.1;
      this.updaters.push((dt) => { m.rotation.y += dt * spin; });
      this.colliders.push({ pos: p, r: R * 0.85, kind: 'asteroid' });
    }
    // drifting space dust bands
  }

  buildClouds(cfg) {
    const rng = this.rng;
    const dark = this.id === 'Volcano';
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 1, emissive: new THREE.Color(cfg.color), emissiveIntensity: dark ? 0.05 : 0.22,
      transparent: true, opacity: dark ? 0.92 : 0.96,
    });
    for (let v = 0; v < 3; v++) {
      const mesh = scatter(cloudGeometry(rng, cfg.color, dark), mat, Math.floor(cfg.count / 3), (r) => {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 1700;
        const s = cfg.scale[0] + r() * (cfg.scale[1] - cfg.scale[0]);
        return { pos: new THREE.Vector3(Math.cos(a) * d, cfg.height[0] + r() * (cfg.height[1] - cfg.height[0]), Math.sin(a) * d), scale: s / 3, rotY: r() * 6 };
      }, rng);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.scene.add(mesh);
      this.updaters.push((dt, t) => { mesh.position.x = Math.sin(t * 0.01 + v) * 40; });
    }
  }

  // ------------------------------------------------------------ frame
  update(dt, camera, focus) {
    this.time += dt;
    const t = this.time;
    this.sky.userData.update(t, camera.position);
    if (this.liquid) this.liquid.userData.update(t, focus);
    if (this.weather) this.weather.userData.update(dt, t, camera.position);
    for (const u of this.updaters) u(dt, t);
    // shadow camera follows the focus point
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 400);
    this.sun.target.position.copy(focus);
  }

  dispose() {
    disposeDeep(this.scene);
    this.sun.shadow.map?.dispose();
    this.sun.dispose();
    this.envRT.dispose();
  }
}
