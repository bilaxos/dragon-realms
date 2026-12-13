import * as THREE from 'three';
import { softDot, starSprite } from '../models/textures.js';
import { mulberry32 } from '../util/rng.js';

const PRESETS = {
  snow: { count: 1800, color: 0xffffff, size: 0.9, box: 160, vel: [0, -6, 0], swirl: 2.5, opacity: 0.9, additive: false },
  embers: { count: 1200, color: 0xff7a2a, size: 0.8, box: 170, vel: [0, 5, 0], swirl: 3, opacity: 1, additive: true },
  motes: { count: 700, color: 0xfff0c0, size: 0.7, box: 160, vel: [0.5, 0.6, 0], swirl: 1.2, opacity: 0.8, additive: true },
  spray: { count: 500, color: 0xffffff, size: 0.5, box: 140, vel: [2, 0.2, 0], swirl: 1, opacity: 0.5, additive: true },
  stars: { count: 900, color: 0xcfd8ff, size: 0.6, box: 200, vel: [0, 0, 0], swirl: 0, opacity: 0.9, additive: true, streak: true },
};

/** Weather particles that live in a box around the camera and wrap. */
export function createWeather(kind) {
  const P = PRESETS[kind];
  if (!P) return null;
  const rng = mulberry32(11);
  const n = P.count;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (rng() - 0.5) * P.box;
    pos[i * 3 + 1] = (rng() - 0.5) * P.box;
    pos[i * 3 + 2] = (rng() - 0.5) * P.box;
    seed[i] = rng() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: P.color, size: P.size, map: kind === 'stars' ? starSprite() : softDot(), transparent: true, opacity: P.opacity,
    depthWrite: false, blending: P.additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  const local = pos.slice(); // positions relative to box origin
  const half = P.box / 2;
  pts.userData.update = (dt, t, camPos, playerVel) => {
    const arr = geo.attributes.position.array;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const s = seed[i];
      local[k] += (P.vel[0] + Math.sin(t * 0.7 + s) * P.swirl) * dt;
      local[k + 1] += (P.vel[1] + Math.cos(t * 0.5 + s) * P.swirl * 0.3) * dt;
      local[k + 2] += (P.vel[2] + Math.cos(t * 0.6 + s * 1.3) * P.swirl) * dt;
      // wrap relative to camera so the field always surrounds the viewer
      for (let a = 0; a < 3; a++) {
        let v = local[k + a] - camPos.getComponent(a);
        if (v > half) local[k + a] -= P.box;
        else if (v < -half) local[k + a] += P.box;
        arr[k + a] = local[k + a];
      }
    }
    geo.attributes.position.needsUpdate = true;
  };
  // initialise around origin; first update will wrap around camera
  return pts;
}
