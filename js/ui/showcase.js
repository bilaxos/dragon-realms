import * as THREE from 'three';
import { DragonModel } from '../models/dragon.js';
import { createSky } from '../world/sky.js';
import { BIOME_DEFS } from '../world/biomes.js';
import { rockGeometry, cloudGeometry } from '../world/props.js';
import { createWeather } from '../world/particles.js';
import { mulberry32 } from '../util/rng.js';
import { softDot } from '../models/textures.js';

/** 3D background for menus: the selected dragon hovering above a rocky peak under its home-biome sky. */
export class Showcase {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 12000);
    this.t = 0;
    this.offsetX = 0;
    this.targetOffsetX = 0;
    this.dragon = null;
    this.biome = null;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sun.position.set(12, 18, 10);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20;
    this.rim = new THREE.DirectionalLight(0x88ccff, 2.2);
    this.rim.position.set(-10, 6, -14);
    this.scene.add(this.hemi, this.sun, this.rim);

    // rocky peak the dragon hovers over
    const rng = mulberry32(3);
    const peak = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const g = rockGeometry(rng, 0x6a6470, 1);
      const m = new THREE.Mesh(g, rockMat);
      const s = i === 0 ? 7 : 2 + rng() * 3.5;
      m.scale.set(s * (1 + rng() * 0.3), s * (i === 0 ? 1.6 : 1), s);
      m.position.set(i === 0 ? 0 : (rng() - 0.5) * 14, i === 0 ? -9 : -6 - rng() * 3, i === 0 ? 0 : (rng() - 0.5) * 10);
      m.castShadow = m.receiveShadow = true;
      peak.add(m);
    }
    this.peak = peak;
    this.scene.add(peak);
    // clouds below
    const cloudMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.18, roughness: 1, transparent: true, opacity: 0.95 });
    this.clouds = [];
    for (let i = 0; i < 16; i++) {
      const c = new THREE.Mesh(cloudGeometry(rng, 0xffffff), cloudMat);
      const a = rng() * Math.PI * 2, d = 25 + rng() * 90;
      c.position.set(Math.cos(a) * d, -16 - rng() * 18, Math.sin(a) * d);
      c.scale.setScalar(6 + rng() * 10);
      c.rotation.y = rng() * 6;
      this.clouds.push(c);
      this.scene.add(c);
    }
    // floating motes
    this.motes = createWeather('motes');
    this.scene.add(this.motes);
    // glow disc under the dragon
    this.disc = new THREE.Mesh(
      new THREE.CircleGeometry(9, 48),
      new THREE.MeshBasicMaterial({ map: softDot(), color: 0x66ccff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.disc.rotation.x = -Math.PI / 2;
    this.disc.position.y = 0.5;
    this.scene.add(this.disc);
  }

  setBiome(id) {
    if (this.biome === id) return;
    this.biome = id;
    const d = BIOME_DEFS[id];
    if (this.sky) {
      this.scene.remove(this.sky);
      this.sky.material.dispose();
    }
    // darker below the horizon than in-game so the dragon pops against the backdrop
    const top = new THREE.Color(d.sky.top), hor = new THREE.Color(d.sky.horizon);
    const below = top.clone().lerp(hor, 0.45);
    const skyCfg = { ...d.sky, bottom: below.getHex() };
    this.sky = createSky(skyCfg);
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(top.clone().lerp(hor, 0.6).getHex(), 0.0011);
    this.hemi.color.set(d.hemi.sky);
    this.hemi.groundColor.set(d.hemi.ground);
    this.sun.color.set(d.sun.color);
    // env map for reflections
    const envScene = new THREE.Scene();
    envScene.add(createSky(d.sky));
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.envRT?.dispose();
    this.envRT = pm.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.45;
    pm.dispose();
    const dark = id === 'Volcano' || id === 'Space';
    for (const c of this.clouds) c.visible = id !== 'Space';
    this.clouds[0].material.color.set(dark ? 0x554444 : 0xffffff);
    this.clouds[0].material.emissiveIntensity = dark ? 0.02 : 0.18;
  }

  setDragon(rec) {
    if (this.dragon && this.dragon.rec.id === rec.id) return;
    if (this.dragon) {
      this.scene.remove(this.dragon.root);
      this.dragon.dispose();
    }
    this.dragon = new DragonModel(rec, { quality: this.quality });
    this.scene.add(this.dragon.root);
    this.disc.material.color.set(this.dragon.glow);
    this.setBiome(rec.biome);
    this.spin = 0;
  }

  /** 0 = centred (main menu), 1 = dragon on the right (hangar), -1 = left */
  setLayout(mode) {
    this.targetOffsetX = mode;
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    this.offsetX += (this.targetOffsetX - this.offsetX) * Math.min(1, dt * 3);
    if (this.dragon) {
      const d = this.dragon;
      d.update(dt, { flap: 0.55, glide: 0.25 + Math.sin(t * 0.4) * 0.25, idle: true, turn: Math.sin(t * 0.3) * 0.4 });
      d.root.position.set(0, 4 + Math.sin(t * 1.1) * 0.6, 0);
      d.root.rotation.y = -0.6 + Math.sin(t * 0.25) * 0.5;
      d.root.rotation.z = Math.sin(t * 0.5) * 0.05;
    }
    this.disc.material.opacity = 0.35 + Math.sin(t * 2) * 0.1;
    for (const [i, c] of this.clouds.entries()) c.position.x += Math.sin(t * 0.1 + i) * dt * 0.8;
    const k = this.dragon?.scaleFactor ?? 1;
    const dist = 30 * k;
    const ang = 0.9 + Math.sin(t * 0.12) * 0.25;
    this.camera.position.set(Math.sin(ang) * dist, 8 * k + Math.sin(t * 0.2) * 1.5, Math.cos(ang) * dist);
    const look = new THREE.Vector3(0, 3.2, 0);
    this.camera.lookAt(look);
    // shift the frame so the dragon sits beside the UI panel
    this.camera.setViewOffset(innerWidth, innerHeight, -this.offsetX * innerWidth * 0.22, 0, innerWidth, innerHeight);
    this.sky?.userData.update(t, this.camera.position);
    this.motes.userData.update(dt, t, this.camera.position);
  }
}
