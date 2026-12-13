import * as THREE from 'three';
import { mergeAll, paint, paintGradient, taperTube, v3 } from '../util/geom.js';
import { mulberry32, Noise, rand, clamp, lerp, smoothstep } from '../util/rng.js';

// ---------------------------------------------------------------- helpers
function jitter(geo, amount, rng, keepBottom = false) {
  const pos = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, [(rng() - 0.5) * amount, (rng() - 0.5) * amount, (rng() - 0.5) * amount]);
    const j = map.get(key);
    if (keepBottom && pos.getY(i) < 0.001) continue;
    pos.setXYZ(i, pos.getX(i) + j[0], pos.getY(i) + j[1], pos.getZ(i) + j[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

export const ni = (g) => (g.index ? g.toNonIndexed() : g);

const flatMat = (opts = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, ...opts });

// ---------------------------------------------------------------- trees
export function pineGeometry(rng, snowy = true) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.35, 0.55, 3, 6);
  trunk.translate(0, 1.5, 0);
  paint(trunk, 0x5a3b26);
  parts.push(trunk);
  const layers = 4;
  const green = new THREE.Color().setHSL(0.36 + rng() * 0.04, 0.45, 0.2 + rng() * 0.06);
  for (let i = 0; i < layers; i++) {
    const r = lerp(3.6, 1.3, i / (layers - 1));
    const h = lerp(4.2, 3.2, i / (layers - 1));
    const y = 2.2 + i * 2.3;
    const cone = new THREE.ConeGeometry(r, h, 7, 1);
    cone.translate(0, y + h / 2, 0);
    jitter(cone, 0.35, rng);
    // snow on the top part of each cone
    const pos = cone.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const yy = pos.getY(k) - y;
      c.copy(green);
      if (snowy && yy > h * 0.35) c.lerp(new THREE.Color(0xf2f7ff), 0.85);
      else if (snowy && yy > h * 0.1) c.lerp(new THREE.Color(0xdbe8f7), 0.25);
      cols.set([c.r, c.g, c.b], k * 3);
    }
    cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(cone);
  }
  return ni(mergeAll(parts, ['position', 'normal', 'color']));
}

export function deadTreeGeometry(rng) {
  const parts = [];
  const trunk = taperTube([v3(0, 0, 0), v3(0.3, 4, 0.2), v3(-0.2, 8, 0)], 0.6, 0.15, 6);
  parts.push(trunk);
  for (let i = 0; i < 4; i++) {
    const y = 3 + i * 1.3;
    const a = rng() * Math.PI * 2;
    const len = 2.5 - i * 0.4;
    parts.push(taperTube([v3(0, y, 0), v3(Math.cos(a) * len * 0.6, y + 1, Math.sin(a) * len * 0.6), v3(Math.cos(a) * len, y + 1.8, Math.sin(a) * len)], 0.25, 0.04, 5));
  }
  const g = mergeAll(parts.map((p) => paint(p, 0x1c1614)), ['position', 'normal', 'color']);
  return ni(g);
}

export function palmGeometry(rng) {
  const parts = [];
  const lean = rng() * 0.6;
  const top = v3(lean * 3, 10, 0);
  const trunk = taperTube([v3(0, 0, 0), v3(lean * 0.5, 4, 0), v3(lean * 1.6, 7.5, 0), top], 0.55, 0.32, 6, { segments: 14 });
  // ring bands on the trunk
  const pos = trunk.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const band = Math.sin(pos.getY(i) * 4) > 0.3 ? 0.85 : 1;
    cols.set([0.55 * band, 0.4 * band, 0.26 * band], i * 3);
  }
  trunk.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  parts.push(trunk);
  const leaves = 7;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + rng() * 0.3;
    const len = 5 + rng() * 1.5;
    const leaf = new THREE.BufferGeometry();
    const pts = [];
    const seg = 6;
    for (let s = 0; s <= seg; s++) {
      const u = s / seg;
      const d = u * len;
      const y = Math.sin(u * Math.PI * 0.8) * 1.4 - u * u * 2.6;
      const w = Math.sin(Math.PI * u) * 0.9;
      pts.push([d, y, -w], [d, y + 0.15, 0], [d, y, w]);
    }
    const arr = [], col = [];
    const g1 = new THREE.Color(0x3f9a3a), g2 = new THREE.Color(0x7acb4a);
    for (let s = 0; s < seg; s++) {
      const q = (k) => pts[s * 3 + k], r = (k) => pts[(s + 1) * 3 + k];
      const quads = [[q(0), r(0), q(1)], [q(1), r(0), r(1)], [q(1), r(1), q(2)], [q(2), r(1), r(2)]];
      for (const tri of quads) {
        for (const p of tri) {
          arr.push(...p);
          const c = g1.clone().lerp(g2, s / seg);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    leaf.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    leaf.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    leaf.rotateY(a);
    leaf.translate(top.x, top.y, top.z);
    leaf.computeVertexNormals();
    parts.push(leaf);
  }
  const coco = new THREE.IcosahedronGeometry(0.45, 0);
  coco.translate(top.x, top.y - 0.4, top.z);
  parts.push(paint(coco, 0x5a3a1a));
  return ni(mergeAll(parts, ['position', 'normal', 'color']));
}

export function bushGeometry(rng, color = 0x3a8a3a) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.IcosahedronGeometry(1 + rng() * 0.6, 0);
    g.translate((rng() - 0.5) * 2, 0.6 + rng() * 0.4, (rng() - 0.5) * 2);
    parts.push(paint(g, new THREE.Color(color).offsetHSL(0, 0, (rng() - 0.5) * 0.08)));
  }
  return ni(mergeAll(parts, ['position', 'normal', 'color']));
}

export function rockGeometry(rng, color = 0x777777, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.attributes.position;
  const n = new Noise(Math.floor(rng() * 9999));
  for (let i = 0; i < pos.count; i++) {
    const p = v3(pos.getX(i), pos.getY(i), pos.getZ(i));
    const k = 1 + n.noise2(p.x * 1.3 + p.z, p.y * 1.3) * 0.28;
    p.multiplyScalar(k);
    p.y *= 0.7;
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  const ng = ni(g);
  ng.computeVertexNormals();
  paintGradient(ng, new THREE.Color(color).multiplyScalar(0.7), new THREE.Color(color), 'y');
  return ng;
}

/** Scatter an instanced mesh over terrain. */
export function scatter(geo, material, count, placer, rng) {
  const mesh = new THREE.InstancedMesh(geo, material, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0;
  let tries = 0;
  while (n < count && tries < count * 20) {
    tries++;
    const r = placer(rng);
    if (!r) continue;
    p.copy(r.pos);
    q.setFromEuler(new THREE.Euler(r.tilt?.x ?? 0, r.rotY ?? rng() * Math.PI * 2, r.tilt?.z ?? 0));
    s.setScalar(r.scale ?? 1);
    if (r.scaleY) s.y *= r.scaleY;
    m.compose(p, q, s);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------------------------------------------------------------- clouds
export function cloudGeometry(rng, color = 0xffffff, dark = false) {
  const parts = [];
  const blobs = 6 + Math.floor(rng() * 5);
  for (let i = 0; i < blobs; i++) {
    const r = 0.5 + rng() * 0.6;
    const g = new THREE.IcosahedronGeometry(r, 1);
    const x = (i / blobs - 0.5) * 3 + (rng() - 0.5) * 0.6;
    g.scale(1, 0.75, 1);
    g.translate(x, (rng() - 0.3) * 0.4 + (1 - Math.abs(x) / 2) * 0.35, (rng() - 0.5) * 1.2);
    parts.push(g);
  }
  const geo = ni(mergeAll(parts, ['position', 'normal']));
  geo.computeVertexNormals();
  const base = new THREE.Color(color);
  paintGradient(geo, dark ? base.clone().multiplyScalar(0.5) : base.clone().multiplyScalar(0.78).lerp(new THREE.Color(0xaab8d8), 0.25), base, 'y');
  return geo;
}

// ---------------------------------------------------------------- floating island
export function floatingIsland(rng, radius) {
  const group = new THREE.Group();
  const n = new Noise(Math.floor(rng() * 10000));
  // underside: jagged inverted cone (lathe)
  const pts = [];
  const depth = radius * (1.2 + rng() * 0.6);
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const r = radius * Math.pow(1 - u, 0.8) * (0.9 + rng() * 0.15) + 0.5;
    pts.push(new THREE.Vector2(r, -u * depth));
  }
  pts[pts.length - 1].x = 0.2;
  const under = new THREE.LatheGeometry(pts, 11);
  const pos = under.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > -0.01) continue;
    const k = 1 + n.noise2(x * 0.2 + y * 0.1, z * 0.2) * 0.25;
    pos.setXYZ(i, x * k, y + n.noise2(x * 0.3, z * 0.3) * 2, z * k);
  }
  const underNI = ni(under);
  underNI.computeVertexNormals();
  // stratified rock colors
  const up = underNI.attributes.position;
  const ucol = new Float32Array(up.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < up.count; i++) {
    const y = up.getY(i);
    const band = Math.sin(y * 0.9) * 0.5 + 0.5;
    c.setHex(0x8a6a50).lerp(new THREE.Color(0x5a4a42), band * 0.6).lerp(new THREE.Color(0x3a2f2c), clamp(-y / depth, 0, 1) * 0.6);
    if (y > -1.5) c.setHex(0x6a4a30);
    ucol.set([c.r, c.g, c.b], i * 3);
  }
  underNI.setAttribute('color', new THREE.BufferAttribute(ucol, 3));
  // top: grassy disc
  const top = new THREE.CylinderGeometry(radius + 0.5, radius + 0.8, 1.6, 11, 1);
  top.translate(0, 0.4, 0);
  jitter(top, 0.6, rng);
  paintGradient(top, 0x6a4a30, 0x76c25a, 'y');
  const geo = mergeAll([underNI, ni(top)], ['position', 'normal', 'color']);
  const mesh = new THREE.Mesh(geo, flatMat());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  // small trees + rocks on top
  const treeCount = Math.floor(radius / 5);
  for (let i = 0; i < treeCount; i++) {
    const a = rng() * Math.PI * 2, d = rng() * radius * 0.75;
    const tg = rng() > 0.4 ? roundTreeGeometry(rng) : pineGeometry(rng, false);
    const t = new THREE.Mesh(tg, flatMat());
    t.position.set(Math.cos(a) * d, 1.1, Math.sin(a) * d);
    t.scale.setScalar(0.6 + rng() * 0.6);
    t.castShadow = true;
    group.add(t);
  }
  // waterfall
  if (rng() > 0.45 && radius > 14) {
    const a = rng() * Math.PI * 2;
    const wf = new THREE.Mesh(
      new THREE.PlaneGeometry(4, depth * 1.6, 1, 8),
      new THREE.MeshStandardMaterial({ color: 0xbfeaff, emissive: 0x6ac8ff, emissiveIntensity: 0.4, transparent: true, opacity: 0.7, side: THREE.DoubleSide, roughness: 0.2 }),
    );
    wf.position.set(Math.cos(a) * (radius + 0.6), -depth * 0.8 + 0.5, Math.sin(a) * (radius + 0.6));
    wf.lookAt(wf.position.x * 2, wf.position.y, wf.position.z * 2);
    group.add(wf);
  }
  return { group, depth };
}

export function roundTreeGeometry(rng) {
  const trunk = new THREE.CylinderGeometry(0.3, 0.45, 3, 5);
  trunk.translate(0, 1.5, 0);
  paint(trunk, 0x6a4a2a);
  const crown = new THREE.IcosahedronGeometry(2.2 + rng() * 0.6, 0);
  crown.scale(1, 1.1, 1);
  crown.translate(0, 4.4, 0);
  jitter(crown, 0.5, rng);
  const hue = rng() > 0.8 ? 0.95 : 0.28 + rng() * 0.06; // some pink blossom trees
  paint(crown, new THREE.Color().setHSL(hue, 0.55, hue > 0.9 ? 0.72 : 0.38));
  return ni(mergeAll([trunk, crown], ['position', 'normal', 'color']));
}

// ---------------------------------------------------------------- asteroid
export function asteroidGeometry(rng, detail = 2, crystal = false) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const n = new Noise(Math.floor(rng() * 9999));
  const pos = g.attributes.position;
  const sx = 0.7 + rng() * 0.6, sy = 0.6 + rng() * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const p = v3(pos.getX(i), pos.getY(i), pos.getZ(i));
    let k = 1 + n.noise2(p.x * 1.7 + p.z * 0.6, p.y * 1.7) * 0.25;
    // craters
    const cr = n.noise2(p.x * 3.1 - p.y, p.z * 3.1);
    if (cr > 0.55) k -= (cr - 0.55) * 0.5;
    p.multiplyScalar(k);
    p.x *= sx; p.y *= sy;
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  const ng = ni(g);
  ng.computeVertexNormals();
  const base = new THREE.Color().setHSL(0.07 + rng() * 0.05, 0.15 + rng() * 0.1, 0.28 + rng() * 0.1);
  paintGradient(ng, base.clone().multiplyScalar(0.6), base, 'y');
  if (!crystal) return ng;
  // crystal growths
  const crystals = [];
  for (let i = 0; i < 5; i++) {
    const dir = v3(rng() - 0.5, rng() - 0.3, rng() - 0.5).normalize();
    const len = 0.5 + rng() * 0.7;
    const cg = new THREE.CylinderGeometry(0, 0.16, len, 5);
    cg.translate(0, len / 2 + 0.6, 0);
    cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), dir));
    crystals.push(cg);
  }
  return { rock: ng, crystals: ni(mergeAll(crystals, ['position', 'normal'])) };
}

// ---------------------------------------------------------------- planet
export function ringedPlanet(radius = 700) {
  const group = new THREE.Group();
  // gas giant: canvas texture with bands
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  const rng = mulberry32(42);
  const cols = ['#e3b588', '#c98a5a', '#f0d6b0', '#a8653c', '#d9a070', '#8a4f30'];
  let y = 0;
  while (y < 256) {
    const h = 6 + rng() * 22;
    ctx.fillStyle = cols[Math.floor(rng() * cols.length)];
    ctx.fillRect(0, y, 512, h);
    y += h;
  }
  ctx.filter = 'blur(3px)';
  ctx.drawImage(c, 0, 0);
  ctx.filter = 'none';
  // storm
  ctx.fillStyle = 'rgba(180,70,40,0.8)';
  ctx.beginPath(); ctx.ellipse(330, 170, 34, 16, 0, 0, Math.PI * 2); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 32),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, fog: false }),
  );
  group.add(planet);
  // atmosphere rim
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.04, 64, 32),
    new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float r = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(vec3(1.0,0.7,0.45)*r*1.4, r); }',
    }),
  );
  group.add(atmo);
  // rings
  const rc = document.createElement('canvas');
  rc.width = 512; rc.height = 8;
  const rctx = rc.getContext('2d');
  for (let x = 0; x < 512; x++) {
    const a = (0.3 + 0.7 * Math.abs(Math.sin(x * 0.07) * Math.sin(x * 0.013))) * (x < 40 || x > 490 ? 0.2 : 1);
    const l = 160 + Math.sin(x * 0.2) * 40;
    rctx.fillStyle = `rgba(${l + 40},${l + 10},${l - 20},${a})`;
    rctx.fillRect(x, 0, 1, 8);
  }
  const rtex = new THREE.CanvasTexture(rc);
  rtex.colorSpace = THREE.SRGBColorSpace;
  const ringGeo = new THREE.RingGeometry(radius * 1.35, radius * 2.3, 128, 1);
  // map u radially
  const rp = ringGeo.attributes.position, ruv = ringGeo.attributes.uv;
  for (let i = 0; i < rp.count; i++) {
    const d = Math.hypot(rp.getX(i), rp.getY(i));
    ruv.setXY(i, (d - radius * 1.35) / (radius * 0.95), 0.5);
  }
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: rtex, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2 + 0.35;
  group.add(ring);
  return group;
}
