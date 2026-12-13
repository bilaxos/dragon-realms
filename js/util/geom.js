import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _v = new THREE.Vector3();

/**
 * Loft a cross-section along a path.
 * @param {THREE.Vector3[]} path  ordered points (dense enough; use curve.getSpacedPoints)
 * @param {(t:number)=>{rx:number, ry:number, ridge?:number, keel?:number}} profile  radius per path param t∈[0,1]
 * @param {object} opts
 *   radial: number of radial segments
 *   up: up-hint vector (default +Y)
 *   color: (t, angle, out:THREE.Color) => void   optional vertex color fn. angle: -PI/2 = bottom (belly)
 *   capStart / capEnd: close ends with a fan
 *   uvRepeat: [u, v]
 */
export function loft(path, profile, opts = {}) {
  const radial = opts.radial ?? 12;
  const upHint = opts.up ? opts.up.clone() : new THREE.Vector3(0, 1, 0);
  const n = path.length;
  const positions = [];
  const uvs = [];
  const uvs1 = []; // un-repeated uv (second channel, e.g. for rune emissive maps)
  const colors = [];
  const spineT = [];
  const indices = [];
  const col = new THREE.Color();
  const uvR = opts.uvRepeat ?? [1, 1];

  // cumulative length for uv.v
  const lens = [0];
  for (let i = 1; i < n; i++) lens.push(lens[i - 1] + path[i].distanceTo(path[i - 1]));
  const total = lens[n - 1] || 1;

  const T = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  let prevSide = null;

  for (let i = 0; i < n; i++) {
    const t = lens[i] / total;
    const p = path[i];
    if (i === 0) T.subVectors(path[1], path[0]);
    else if (i === n - 1) T.subVectors(path[n - 1], path[n - 2]);
    else T.subVectors(path[i + 1], path[i - 1]);
    T.normalize();
    side.crossVectors(upHint, T);
    if (side.lengthSq() < 1e-6) side.copy(prevSide ?? new THREE.Vector3(1, 0, 0));
    side.normalize();
    // keep side continuous
    if (prevSide && side.dot(prevSide) < 0) side.negate();
    prevSide = side.clone();
    up.crossVectors(T, side).normalize();

    const pr = profile(t);
    for (let j = 0; j <= radial; j++) {
      const a = -Math.PI / 2 + (j / radial) * Math.PI * 2; // start at bottom
      const c = Math.cos(a), s = Math.sin(a);
      let ry = pr.ry;
      if (pr.ridge && s > 0) ry *= 1 + pr.ridge * Math.pow(s, 10);
      if (pr.keel && s < 0) ry *= 1 + pr.keel * Math.pow(-s, 6);
      _v.copy(p).addScaledVector(side, c * pr.rx).addScaledVector(up, s * ry);
      if (pr.offsetY) _v.y += pr.offsetY;
      positions.push(_v.x, _v.y, _v.z);
      uvs.push((j / radial) * uvR[0], t * uvR[1]);
      uvs1.push(j / radial, t);
      spineT.push(t);
      if (opts.color) {
        opts.color(t, a, col);
        colors.push(col.r, col.g, col.b);
      }
    }
  }
  const row = radial + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const addCap = (ringIndex, tVal, flip) => {
    const center = path[ringIndex];
    const ci = positions.length / 3;
    positions.push(center.x, center.y, center.z);
    uvs.push(0.5, tVal * uvR[1]);
    uvs1.push(0.5, tVal);
    spineT.push(tVal);
    if (opts.color) {
      opts.color(tVal, 0, col);
      colors.push(col.r, col.g, col.b);
    }
    for (let j = 0; j < radial; j++) {
      const a = ringIndex * row + j, b = a + 1;
      if (flip) indices.push(ci, b, a);
      else indices.push(ci, a, b);
    }
  };
  if (opts.capStart) addCap(0, 0, true);
  if (opts.capEnd) addCap(n - 1, 1, false);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (opts.uv1) g.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs1, 2));
  g.setAttribute('spineT', new THREE.Float32BufferAttribute(spineT, 1));
  if (opts.color) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Tapered tube (horn, claw, bone, tine) along points. r0 at start, r1 at end. */
export function taperTube(points, r0, r1, radial = 8, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = opts.segments ?? Math.max(6, points.length * 4);
  const path = curve.getSpacedPoints(segs);
  const pow = opts.pow ?? 1;
  return loft(path, (t) => {
    const r = r1 + (r0 - r1) * Math.pow(1 - t, pow);
    return { rx: r * (opts.flatX ?? 1), ry: r * (opts.flatY ?? 1) };
  }, { radial, up: opts.up, color: opts.color, capStart: true, capEnd: r1 > 0.001 });
}

/** Paint every vertex of a geometry with one color (adds/overwrites 'color'). */
export function paint(geometry, color) {
  const c = new THREE.Color(color);
  const n = geometry.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geometry;
}

/** Vertical gradient paint along an axis between two colors. */
export function paintGradient(geometry, c0, c1, axis = 'y', min = null, max = null) {
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const lo = min ?? bb.min[axis];
  const hi = max ?? bb.max[axis];
  const a = new THREE.Color(c0), b = new THREE.Color(c1), c = new THREE.Color();
  const pos = geometry.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const idx = { x: 0, y: 1, z: 2 }[axis];
  for (let i = 0; i < pos.count; i++) {
    const v = pos.array[i * 3 + idx];
    const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
    c.copy(a).lerp(b, t);
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geometry;
}

/** Merge geometries after normalizing attributes (keeps position/normal/color/uv). */
export function mergeAll(geos, keep = ['position', 'normal', 'color', 'uv']) {
  const list = geos.map((g) => {
    let gg = g.index ? g : g;
    for (const name of Object.keys(gg.attributes)) {
      if (!keep.includes(name)) gg.deleteAttribute(name);
    }
    if (keep.includes('uv') && !gg.attributes.uv) {
      gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    }
    if (keep.includes('color') && !gg.attributes.color) paint(gg, 0xffffff);
    if (!gg.attributes.normal) gg.computeVertexNormals();
    return gg;
  });
  // all indexed or all non-indexed
  const anyIndexed = list.some((g) => g.index);
  const fixed = anyIndexed ? list.map((g) => (g.index ? g : toIndexed(g))) : list;
  return mergeGeometries(fixed, false);
}

function toIndexed(g) {
  const n = g.attributes.position.count;
  const idx = new Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(idx);
  return g;
}

/** Build a flat polygon fan geometry from 3D points (first point = fan center). */
export function fan(center, ring, closed = false) {
  const pos = [center.x, center.y, center.z];
  for (const p of ring) pos.push(p.x, p.y, p.z);
  const idx = [];
  const m = ring.length;
  for (let i = 0; i < m - 1; i++) idx.push(0, i + 1, i + 2);
  if (closed) idx.push(0, m, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Points along a quadratic sagging edge from a to b, pulled toward `pull` by `sag` (0..1). */
export function sagEdge(a, b, pull, sag, steps, wobble = null) {
  const pts = [];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    const k = Math.sin(Math.PI * t) * sag;
    p.lerp(pull, k);
    if (wobble) wobble(p, t, i);
    pts.push(p);
  }
  return pts;
}

export function v3(x, y, z) {
  return new THREE.Vector3(x, y, z);
}
