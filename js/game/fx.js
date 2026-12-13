import * as THREE from 'three';
import { softDot } from '../models/textures.js';

/**
 * Pooled CPU particle system rendered as a single Points draw call with per-particle
 * color, size and alpha. One instance for additive glow, one for normal-blended smoke/debris.
 */
class ParticlePool {
  constructor(max, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('palpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: softDot() }, scale: { value: innerHeight / 2 } },
      vertexShader: /* glsl */ `
        attribute float psize; attribute float palpha; attribute vec3 color;
        varying vec3 vColor; varying float vAlpha; uniform float scale;
        void main() {
          vColor = color; vAlpha = palpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * scale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
          if (palpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor, t.a * vAlpha);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }

  emit(p, v, color, size0, size1, life, grav = 0, drag = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.size0[i] = size0; this.size1[i] = size1;
    this.life[i] = life; this.maxLife[i] = life;
    this.grav[i] = grav; this.drag[i] = drag;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3;
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt; this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const u = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.size[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * u;
      this.alpha[i] = Math.min(1, (1 - u) * 1.6) * (u < 0.08 ? u / 0.08 : 1);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.psize.needsUpdate = true;
    g.attributes.palpha.needsUpdate = true;
  }
}

const _v = new THREE.Vector3();
const _c = new THREE.Color();

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.glow = new ParticlePool(5000, true);
    this.smoke = new ParticlePool(2500, false);
    scene.add(this.glow.points, this.smoke.points);
    this.transients = []; // meshes with custom update(dt) → false when done
    this.pixelRatio = 1;
    this._onResize = () => this.setPixelRatio(this.pixelRatio);
    addEventListener('resize', this._onResize);
  }

  /** Point sizes are in device pixels: scale with the renderer's pixel ratio. */
  setPixelRatio(pr) {
    this.pixelRatio = pr;
    const s = (innerHeight / 2) * pr;
    this.glow.points.material.uniforms.scale.value = s;
    this.smoke.points.material.uniforms.scale.value = s;
  }

  rand(s = 1) {
    return _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2 * s);
  }

  sparkle(p, color, n = 8, speed = 8, size = 1.2, life = 0.6) {
    _c.set(color);
    for (let i = 0; i < n; i++) this.glow.emit(p, this.rand(speed), _c, size, 0, life * (0.6 + Math.random() * 0.6), 0, 1.5);
  }

  explosion(p, scale = 1, color = 0xff8a2a) {
    _c.set(color);
    const white = new THREE.Color(0xfff2c0);
    this.glow.emit(p, _v.set(0, 0, 0), white, 22 * scale, 30 * scale, 0.25);
    for (let i = 0; i < 40 * scale; i++) this.glow.emit(p, this.rand(26 * scale), _c, 4 * scale, 0, 0.5 + Math.random() * 0.6, 4, 2.2);
    for (let i = 0; i < 20 * scale; i++) {
      const v = this.rand(10 * scale);
      v.y = Math.abs(v.y) + 4;
      this.smoke.emit(p, v, _c.setHex(0x3a3330), 6 * scale, 22 * scale, 1.8 + Math.random(), -2, 1.2);
    }
    this.shockRing(p, color, 18 * scale, 0.45);
  }

  smokePuff(p, color = 0x555555, size = 4, life = 1.2) {
    this.smoke.emit(p, this.rand(2).add(_v.set(0, 3, 0)), _c.setHex(color), size, size * 3, life, -1, 0.8);
  }

  fireTrail(p, color, size = 2.4) {
    _c.set(color);
    this.glow.emit(p, this.rand(1.5), _c, size, 0.2, 0.35, 0, 0.5);
  }

  coinBurst(p, n = 10) {
    _c.setHex(0xffd34a);
    for (let i = 0; i < n; i++) {
      const v = this.rand(10);
      v.y = Math.abs(v.y) + 6;
      this.glow.emit(p, v, _c, 1.6, 0.6, 0.9, 12, 0.8);
    }
  }

  /** Expanding glowing ring (shockwave). */
  shockRing(p, color, radius, life, normal = null) {
    const geo = new THREE.RingGeometry(0.8, 1, 48);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(p);
    if (normal) m.lookAt(p.clone().add(normal));
    else m.rotation.x = -Math.PI / 2;
    this.scene.add(m);
    let t = 0;
    this.transients.push((dt, camera) => {
      t += dt;
      const u = t / life;
      m.scale.setScalar(1 + u * radius);
      mat.opacity = 0.9 * (1 - u);
      if (!normal && camera) m.lookAt(camera.position);
      if (u >= 1) { this.scene.remove(m); geo.dispose(); mat.dispose(); return false; }
      return true;
    });
  }

  /** Jagged lightning bolt between two points. */
  lightning(a, b, color = 0xbfe6ff) {
    const pts = [];
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      if (i > 0 && i < n) p.add(this.rand(3.5));
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    // thick glow along the bolt
    _c.set(color);
    for (const p of pts) this.glow.emit(p, _v.set(0, 0, 0), _c, 5, 1, 0.35);
    let t = 0;
    this.transients.push((dt) => {
      t += dt;
      mat.opacity = Math.max(0, 1 - t / 0.35) * (Math.random() > 0.3 ? 1 : 0.3);
      if (t > 0.35) { this.scene.remove(line); geo.dispose(); mat.dispose(); return false; }
      return true;
    });
  }

  /** Debris chunks (e.g. wooden planks of a destroyed hunter craft). */
  debris(p, color = 0x7a4a2a, n = 8, scale = 1) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
    for (let i = 0; i < n; i++) {
      const geo = new THREE.BoxGeometry((0.4 + Math.random()) * scale, 0.2 * scale, (0.8 + Math.random() * 1.5) * scale);
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(p);
      const v = this.rand(16 * scale);
      v.y = Math.abs(v.y) + 6;
      const spin = this.rand(8).clone();
      this.scene.add(m);
      let t = 0;
      this.transients.push((dt) => {
        t += dt;
        v.y -= 30 * dt;
        m.position.addScaledVector(v, dt);
        m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt;
        if (Math.random() < 0.3) this.smoke.emit(m.position, _v.set(0, 1, 0), _c.setHex(0x444444), 1.5, 4, 0.8);
        if (t > 2.2) { this.scene.remove(m); geo.dispose(); if (i === n - 1) mat.dispose(); return false; }
        return true;
      });
    }
  }

  update(dt, camera) {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.transients = this.transients.filter((fn) => fn(dt, camera));
  }

  dispose() {
    removeEventListener('resize', this._onResize);
    this.scene.remove(this.glow.points, this.smoke.points);
  }
}
