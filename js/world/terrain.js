import * as THREE from 'three';
import { Noise, smoothstep, clamp, lerp } from '../util/rng.js';

export const TERRAIN_SIZE = 3600;

/** Volcano cone layout (shared by terrain + effects). */
export const VOLCANOES = [
  { x: -420, z: 260, r: 420, h: 330 },
  { x: 560, z: -380, r: 330, h: 250 },
  { x: 260, z: 720, r: 260, h: 190 },
  { x: -700, z: -620, r: 300, h: 230 },
];

function makeHeightFn(kind, seed) {
  const n = new Noise(seed);
  if (kind === 'winter') {
    return (x, z) => {
      const r = Math.hypot(x, z);
      const base = n.fbm2(x / 650, z / 650, 4) * 40;
      const mountMask = 0.25 + 0.75 * smoothstep(250, 1250, r);
      const mount = n.ridged2(x / 480 + 10, z / 480 - 4, 5) * 260 * mountMask;
      const rim = smoothstep(1150, 1700, r) * 300;
      const lakeD = Math.hypot(x - 260, z + 180);
      const lake = smoothstep(340, 60, lakeD) * 70;
      const lake2D = Math.hypot(x + 380, z - 420);
      const lake2 = smoothstep(220, 40, lake2D) * 55;
      return base + mount + rim - lake - lake2 - 5;
    };
  }
  if (kind === 'volcano') {
    return (x, z) => {
      const r = Math.hypot(x, z);
      let h = n.fbm2(x / 500, z / 500, 5) * 40 + n.ridged2(x / 300, z / 300, 4) * 70 * smoothstep(100, 900, r) + 8;
      for (const v of VOLCANOES) {
        const d = Math.hypot(x - v.x, z - v.z);
        if (d < v.r) {
          const k = 1 - d / v.r;
          let cone = v.h * Math.pow(k, 1.6) + n.noise2(x / 40, z / 40) * 6 * k;
          const cr = v.r * 0.13;
          const rimH = v.h * Math.pow(1 - cr / v.r, 1.6);
          if (d < cr) cone = rimH - (cr - d) * 1.1;
          h = Math.max(h, cone + h * 0.4);
        }
      }
      // lava valleys
      const river = Math.abs(n.noise2(x / 900 + 3, z / 900 - 7));
      h -= smoothstep(0.12, 0.0, river) * 28 * (1 - smoothstep(900, 1300, r));
      h += smoothstep(1150, 1700, r) * 280;
      return h;
    };
  }
  if (kind === 'ocean') {
    return (x, z) => {
      const r = Math.hypot(x, z);
      let isl = n.fbm2(x / 520, z / 520, 5);
      isl += 0.42 * smoothstep(380, 0, Math.hypot(x - 300, z - 200)); // a guaranteed big island
      isl += 0.38 * smoothstep(300, 0, Math.hypot(x + 520, z + 380));
      let h = (isl - 0.24) * 240;
      if (h > 0) h = h * 0.6 + Math.pow(h / 60, 2.2) * 30; // beaches flat, peaks sharp
      h += n.ridged2(x / 160, z / 160, 3) * 18 * smoothstep(5, 40, h);
      h = Math.max(h, -45 + n.fbm2(x / 200, z / 200, 3) * 8);
      return h - smoothstep(1300, 1800, r) * 10;
    };
  }
  return () => -1000;
}

const PALETTES = {
  winter: (h, slope, j, out) => {
    const snow = new THREE.Color(0xf4f8ff), snowShade = new THREE.Color(0xc9daf0);
    const rock = new THREE.Color(0x5b6477), rockDark = new THREE.Color(0x3c4252);
    if (slope < 0.72) out.copy(rockDark).lerp(rock, j);
    else if (slope < 0.8) out.copy(rock).lerp(snowShade, (slope - 0.72) / 0.08);
    else out.copy(snowShade).lerp(snow, clamp(j * 0.8 + (h > 120 ? 0.3 : 0), 0, 1));
    if (h < 6) out.lerp(new THREE.Color(0xa8c8e0), 0.4);
    return 0;
  },
  volcano: (h, slope, j, out) => {
    const basalt = new THREE.Color(0x2a2223), ash = new THREE.Color(0x4a3e3c), scorch = new THREE.Color(0x15100f);
    out.copy(basalt).lerp(ash, j * (slope > 0.8 ? 1 : 0.4));
    if (slope < 0.65) out.lerp(scorch, 0.5);
    // glowing near lava level
    const glow = smoothstep(16, 6, h);
    if (glow > 0) out.lerp(new THREE.Color(0xc8400c), glow * 0.7);
    return glow;
  },
  ocean: (h, slope, j, out) => {
    const sand = new THREE.Color(0xf0dca0), grass = new THREE.Color(0x5fb04a), grassDark = new THREE.Color(0x3a8a3a);
    const rock = new THREE.Color(0x8a8278), seabed = new THREE.Color(0x2f8f8a), deep = new THREE.Color(0x14506a);
    if (h < -2) out.copy(seabed).lerp(deep, clamp(-h / 40, 0, 1));
    else if (h < 7) out.copy(sand).lerp(new THREE.Color(0xe2c888), j);
    else if (slope < 0.78) out.copy(rock).lerp(new THREE.Color(0x6a645c), j);
    else out.copy(grass).lerp(grassDark, j);
    if (h > 110 && slope > 0.8) out.lerp(rock, 0.5);
    return 0;
  },
};

/**
 * Faceted (flat shaded) terrain mesh with per-face colors.
 * Returns { mesh, heightAt(x,z), normalAt }.
 */
export function createTerrain(kind, seed = 7, segments = 200) {
  const fn = makeHeightFn(kind, seed);
  const S = TERRAIN_SIZE;
  const N = segments;
  const step = S / N;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let iz = 0; iz <= N; iz++) {
    for (let ix = 0; ix <= N; ix++) {
      const x = -S / 2 + ix * step, z = -S / 2 + iz * step;
      heights[iz * (N + 1) + ix] = fn(x, z);
    }
  }
  const H = (ix, iz) => heights[clamp(iz, 0, N) * (N + 1) + clamp(ix, 0, N)];

  const heightAt = (x, z) => {
    const fx = (x + S / 2) / step, fz = (z + S / 2) / step;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return fn(x, z);
    const tx = fx - ix, tz = fz - iz;
    // match triangle split used by mesh (a-b-c / b-d-c with diagonal b→c)
    const h00 = H(ix, iz), h10 = H(ix + 1, iz), h01 = H(ix, iz + 1), h11 = H(ix + 1, iz + 1);
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  };
  const normalAt = (x, z, out = new THREE.Vector3()) => {
    const e = step;
    out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
    return out;
  };

  // build non-indexed faceted geometry
  const tris = N * N * 2;
  const pos = new Float32Array(tris * 9);
  const col = new Float32Array(tris * 9);
  const glow = new Float32Array(tris * 3);
  const pal = PALETTES[kind];
  const jn = new Noise(seed + 99);
  const c = new THREE.Color();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), e = new THREE.Vector3(), nrm = new THREE.Vector3();
  let p = 0, g = 0;
  const pushTri = (x0, z0, x1, z1, x2, z2, y0, y1, y2) => {
    a.set(x0, y0, z0); b.set(x1, y1, z1); d.set(x2, y2, z2);
    nrm.subVectors(d, a).cross(e.subVectors(b, a)).normalize();
    if (nrm.y < 0) nrm.negate();
    const cx = (x0 + x1 + x2) / 3, cz = (z0 + z1 + z2) / 3, cy = (y0 + y1 + y2) / 3;
    const j = clamp(0.5 + jn.noise2(cx / 60, cz / 60) * 0.5 + (jn.noise2(cx * 0.37, cz * 0.37)) * 0.15, 0, 1);
    const gl = pal(cy, nrm.y, j, c);
    for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]]) {
      pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
      col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
      p += 3;
      glow[g++] = gl;
    }
  };
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x0 = -S / 2 + ix * step, z0 = -S / 2 + iz * step;
      const x1 = x0 + step, z1 = z0 + step;
      const h00 = H(ix, iz), h10 = H(ix + 1, iz), h01 = H(ix, iz + 1), h11 = H(ix + 1, iz + 1);
      // counter-clockwise when seen from above (+Y)
      pushTri(x0, z0, x0, z1, x1, z0, h00, h01, h10);
      pushTri(x1, z0, x0, z1, x1, z1, h10, h01, h11);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0, flatShading: true });
  if (kind === 'volcano') {
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * vGlow * vGlow * 1.1;');
    };
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, heightAt, normalAt, size: S };
}

/** Animated low-poly liquid surface (ocean waves, lava, ice). Follows the player (snapped) to look endless. */
export function createLiquid(type, level, color) {
  const size = type === 'ice' ? 3600 : 4200;
  const seg = type === 'ice' ? 1 : 150;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  let mat;
  if (type === 'ocean') {
    mat = new THREE.MeshPhysicalMaterial({
      color, roughness: 0.12, metalness: 0.05, flatShading: true, transparent: true, opacity: 0.86,
      clearcoat: 1, clearcoatRoughness: 0.1,
    });
  } else if (type === 'lava') {
    mat = new THREE.MeshStandardMaterial({
      color: 0x3a0a00, emissive: color, emissiveIntensity: 1.0, roughness: 0.7, flatShading: true,
    });
    // dark crust veins
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWPos; uniform float uTime;
          float lh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          float ln(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(lh(i),lh(i+vec2(1,0)),f.x), mix(lh(i+vec2(0,1)),lh(i+vec2(1,1)),f.x), f.y); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec2 q = vWPos.xz * 0.02 + vec2(uTime * 0.03, uTime * 0.017);
          float crust = ln(q) * 0.6 + ln(q * 2.7 - uTime * 0.05) * 0.4;
          float hot = smoothstep(0.35, 0.75, crust);
          totalEmissiveRadiance *= mix(0.1, 1.25, hot);`);
    };
  } else {
    mat = new THREE.MeshPhysicalMaterial({
      color, roughness: 0.08, metalness: 0.0, clearcoat: 1, transparent: true, opacity: 0.82,
    });
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = level;
  mesh.receiveShadow = type !== 'lava';
  mesh.name = 'liquid';
  const base = geo.attributes.position.array.slice();
  const amp = type === 'ocean' ? 1.6 : type === 'lava' ? 1.2 : 0;
  const speed = type === 'lava' ? 0.25 : 1;
  const snap = (size / seg) * 2;
  mesh.userData.update = (t, playerPos) => {
    if (type !== 'ice') {
      mesh.position.x = Math.round(playerPos.x / snap) * snap;
      mesh.position.z = Math.round(playerPos.z / snap) * snap;
    }
    if (mat.userData.shader) mat.userData.shader.uniforms.uTime.value = t;
    if (!amp) return;
    const arr = geo.attributes.position.array;
    const ox = mesh.position.x, oz = mesh.position.z;
    const ts = t * speed;
    for (let i = 0; i < arr.length; i += 3) {
      const x = base[i] + ox, z = base[i + 2] + oz;
      arr[i + 1] = (Math.sin(x * 0.035 + ts * 1.3) + Math.sin(z * 0.028 - ts * 1.1) * 0.8 + Math.sin((x + z) * 0.07 + ts * 2.1) * 0.35) * amp * 0.5;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return mesh;
}
