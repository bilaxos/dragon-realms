import * as THREE from 'three';
import { loft, taperTube, mergeAll, paint, v3 } from '../util/geom.js';
import { woodMap, fabricMap } from './textures.js';
import { lerp } from '../util/rng.js';

/* Hunter craft models. Forward = +Z, up = +Y.
   Materials from M() are shared by every hunter; per-craft materials are tagged userData.own. */

/** Free a destroyed craft: its geometries plus the materials it owns (shared ones stay). */
export function disposeCraft(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (m.userData.own) m.dispose();
  });
}

const own = (m) => { m.userData.own = true; return m; };

const mats = {};
function M() {
  if (mats.ready) return mats;
  const wood = woodMap().clone();
  wood.repeat.set(1, 3);
  wood.needsUpdate = true;
  mats.wood = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.8, color: 0xffffff });
  mats.darkWood = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.85 });
  mats.metal = new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.35, metalness: 0.85 });
  mats.brass = new THREE.MeshStandardMaterial({ color: 0xc9953a, roughness: 0.3, metalness: 0.9 });
  mats.cloth = new THREE.MeshStandardMaterial({ color: 0xb02a22, roughness: 0.9, side: THREE.DoubleSide });
  mats.leather = new THREE.MeshStandardMaterial({ color: 0x5a3a24, roughness: 0.75 });
  mats.coat = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.8 });
  mats.skin = new THREE.MeshStandardMaterial({ color: 0xe0ab84, roughness: 0.7 });
  mats.hood = new THREE.MeshStandardMaterial({ color: 0x7a1e1a, roughness: 0.85 });
  mats.glow = new THREE.MeshStandardMaterial({ color: 0xffb040, emissive: 0xff8a20, emissiveIntensity: 3 });
  mats.goggle = new THREE.MeshStandardMaterial({ color: 0x9ae8ff, emissive: 0x40c8ff, emissiveIntensity: 1.5, roughness: 0.1 });
  mats.rope = new THREE.LineBasicMaterial({ color: 0x3a2a1a });
  const fab = fabricMap().clone();
  fab.repeat.set(2, 1);
  fab.needsUpdate = true;
  mats.balloon = new THREE.MeshStandardMaterial({ map: fab, roughness: 0.85 });
  mats.blade = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.6, side: THREE.DoubleSide });
  mats.ready = true;
  return mats;
}

function hull(length, width, height) {
  const path = [];
  for (let i = 0; i <= 24; i++) path.push(v3(0, Math.pow(Math.abs(i / 24 - 0.5) * 2, 3) * height * 0.5, -length / 2 + (i / 24) * length));
  const g = loft(path, (t) => {
    const k = Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.6;
    return { rx: width * 0.5 * k + 0.02, ry: height * 0.55 * k + 0.02, keel: 0.25 };
  }, { radial: 14, uvRepeat: [2, 1] });
  // cut open the top: squash vertices above y>0 a little to form the deck rim
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > height * 0.15) pos.setY(i, height * 0.15 + (pos.getY(i) - height * 0.15) * 0.15);
  g.computeVertexNormals();
  return g;
}

function rider(m) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.6, 4, 10), m.coat);
  body.position.y = 0.55;
  g.add(body);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 6, 14), m.leather);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.42;
  g.add(belt);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), m.skin);
  head.position.y = 1.25;
  g.add(head);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.7, 10, 1, true), m.hood);
  hood.position.set(0, 1.5, -0.08);
  hood.rotation.x = -0.35;
  g.add(hood);
  const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.hood);
  hoodBack.position.set(0, 1.28, -0.04);
  hoodBack.rotation.x = -0.6;
  g.add(hoodBack);
  for (const s of [-1, 1]) {
    const gog = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10), m.goggle);
    gog.rotation.x = Math.PI / 2;
    gog.position.set(s * 0.11, 1.3, 0.24);
    g.add(gog);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.5, 3, 6), m.coat);
    arm.position.set(s * 0.38, 0.75, 0.25);
    arm.rotation.x = -1.1;
    g.add(arm);
  }
  // scarf streaming back
  const scarf = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.1, 1, 4), m.cloth);
  scarf.position.set(0.1, 1.05, -0.6);
  scarf.rotation.x = -1.2;
  g.add(scarf);
  g.userData.scarf = scarf;
  return g;
}

function propeller(blades, len, width, m) {
  const g = new THREE.Group();
  for (let i = 0; i < blades; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, width), m.blade);
    b.position.x = len / 2;
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / blades) * Math.PI * 2;
    b.rotation.x = 0.25;
    pivot.add(b);
    g.add(pivot);
  }
  const hub = new THREE.Mesh(new THREE.SphereGeometry(width * 0.5, 10, 8), m.brass);
  g.add(hub);
  return g;
}

function lantern(m) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), m.glow);
  g.add(core);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.18, 4), m.metal);
  cap.position.y = 0.3;
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  const bars = [];
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const b = new THREE.CylinderGeometry(0.02, 0.02, 0.42, 4);
    b.translate(x * 0.14, 0, z * 0.14);
    bars.push(b);
  }
  g.add(new THREE.Mesh(mergeAll(bars, ['position', 'normal']), m.metal));
  return g;
}

function crossbow(m, scale = 1) {
  const g = new THREE.Group();
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.5), m.darkWood);
  g.add(stock);
  const arms = taperTube([v3(-1.0, 0, -0.35), v3(-0.5, 0, 0.05), v3(0, 0, 0.15), v3(0.5, 0, 0.05), v3(1.0, 0, -0.35)], 0.07, 0.07, 6);
  g.add(new THREE.Mesh(arms, m.leather));
  const string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v3(-1, 0, -0.35), v3(0, 0, -0.45), v3(1, 0, -0.35)]), own(new THREE.LineBasicMaterial({ color: 0xdddddd })));
  g.add(string);
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 5), m.darkWood);
  bolt.rotation.x = Math.PI / 2;
  bolt.position.set(0, 0.1, 0.25);
  g.add(bolt);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.25, 5), m.glow);
  tip.rotation.x = Math.PI / 2;
  tip.position.set(0, 0.1, 0.95);
  g.add(tip);
  g.scale.setScalar(scale);
  g.userData.tip = tip;
  return g;
}

/** Fast gyrocopter with a crossbow-wielding hunter. ~5.5 units long. */
export function buildGyroHunter(variant = 0) {
  const m = M();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hullMesh = new THREE.Mesh(hull(4.2, 1.9, 1.4), m.wood);
  body.add(hullMesh);
  // gunwale rim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 6, 24), m.darkWood);
  rim.scale.set(0.92, 2.05, 1);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.2;
  body.add(rim);
  // brass nose cap + keel
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), m.brass);
  nose.position.set(0, 0.0, 2.1);
  body.add(nose);
  // rider
  const r = rider(m);
  r.position.set(0, -0.1, -0.2);
  body.add(r);
  // mast + rotor
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.2, 6), m.metal);
  mast.position.set(0, 1.5, -0.9);
  body.add(mast);
  const rotor = propeller(3, 3.4, 0.38, m);
  rotor.position.set(0, 2.62, -0.9);
  body.add(rotor);
  // tail boom
  const boom = new THREE.Mesh(taperTube([v3(0, 0.1, -1.8), v3(0, 0.35, -3.2), v3(0, 0.6, -4.4)], 0.2, 0.08, 6), m.darkWood);
  body.add(boom);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(-1.1, 0.1); finShape.lineTo(-0.9, 1.2); finShape.lineTo(-0.2, 0.4); finShape.closePath();
  const fin = new THREE.Mesh(new THREE.ShapeGeometry(finShape), m.cloth);
  fin.rotation.y = Math.PI / 2;
  fin.position.set(0, 0.6, -3.6);
  body.add(fin);
  const tailProp = propeller(2, 0.7, 0.18, m);
  tailProp.rotation.z = Math.PI / 2;
  tailProp.position.set(0.12, 0.75, -4.35);
  body.add(tailProp);
  // stub wings with cloth
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.8), m.cloth);
    w.position.set(s * 1.5, -0.05, 0.2);
    w.rotation.z = s * 0.12;
    body.add(w);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 4), m.metal);
    strut.position.set(s * 1.1, 0.25, 0.2);
    strut.rotation.z = s * 1.2;
    body.add(strut);
  }
  // crossbow on the bow
  const cb = crossbow(m, 0.85);
  cb.position.set(0, 0.55, 1.55);
  body.add(cb);
  // lantern
  const lan = lantern(m);
  lan.position.set(-0.75, -0.25, 1.3);
  body.add(lan);
  // pennant
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 4), m.darkWood);
  pole.position.set(0.7, 0.9, -1.6);
  body.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.4, 4, 1), m.cloth);
  flag.position.set(0.7, 1.4, -2.05);
  flag.rotation.y = Math.PI / 2;
  body.add(flag);

  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return {
    root, body,
    muzzle: cb.userData.tip,
    animate(dt, t) {
      rotor.rotation.y += dt * 22;
      tailProp.rotation.y += dt * 30;
      r.userData.scarf.rotation.z = Math.sin(t * 9) * 0.25;
      const pos = flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(t * 10 + pos.getX(i) * 4) * 0.08 * (pos.getX(i) + 0.45));
      pos.needsUpdate = true;
    },
    hitSpheres: [{ offset: v3(0, 0.3, 0), r: 2.8 }],
    size: 5.5,
  };
}

/** Slow armoured airship with a harpoon cannon and searchlight. ~22 units long. */
export function buildAirshipHunter() {
  const m = M();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  // balloon
  const balloonGeo = new THREE.SphereGeometry(1, 32, 18);
  balloonGeo.scale(4.6, 4.2, 11);
  const balloon = new THREE.Mesh(balloonGeo, m.balloon);
  balloon.position.y = 5;
  body.add(balloon);
  for (const z of [-6, -1.5, 3]) {
    const k = Math.sqrt(1 - (z / 11) ** 2);
    const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 6, 32), m.leather);
    band.scale.set(4.62 * k, 4.22 * k, 1);
    band.position.set(0, 5, z);
    body.add(band);
  }
  // tail fins (cross)
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(-3.2, 0); finShape.lineTo(-4, 3.2); finShape.lineTo(-1.2, 1.4); finShape.closePath();
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.ShapeGeometry(finShape), m.cloth);
    const g = new THREE.Group();
    fin.rotation.y = Math.PI / 2;
    fin.position.set(0, 1.6, -7.2);
    g.add(fin);
    g.rotation.z = (i / 4) * Math.PI * 2;
    g.position.set(0, 5, 0);
    body.add(g);
  }
  // gondola
  const gondola = new THREE.Mesh(hull(9, 3, 2.2), m.wood);
  gondola.position.y = -2.4;
  body.add(gondola);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 6, 28), m.darkWood);
  rim.scale.set(1.45, 4.4, 1);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -2.05;
  body.add(rim);
  // cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2, 1.4, 2.6), m.darkWood);
  cabin.position.set(0, -1.3, -1.8);
  body.add(cabin);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 2.9, 3, 1), m.cloth);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.y = Math.PI / 2;
  roof.position.set(0, -0.35, -1.8);
  body.add(roof);
  for (const s of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5), m.glow);
    win.position.set(s * 1.01, -1.2, -1.8);
    win.rotation.y = s * Math.PI / 2;
    body.add(win);
  }
  // ropes from gondola to balloon
  const ropePts = [];
  for (const s of [-1, 1]) for (const z of [-3.5, 0, 3.5]) ropePts.push(v3(s * 1.4, -1.9, z), v3(s * 3.2, 3.0, z * 1.4));
  body.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropePts), m.rope));
  // side propeller nacelles
  const props = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 6), m.metal);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(s * 2.6, -1.6, -2.5);
    body.add(arm);
    const nac = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.2, 4, 10), m.brass);
    nac.rotation.x = Math.PI / 2;
    nac.position.set(s * 3.9, -1.6, -2.5);
    body.add(nac);
    const p = propeller(4, 1.2, 0.3, m);
    p.rotation.x = Math.PI / 2;
    p.position.set(s * 3.9, -1.6, -3.4);
    body.add(p);
    props.push(p);
  }
  // crew
  const crew = rider(m);
  crew.position.set(0.6, -2.3, 1.2);
  body.add(crew);
  const crew2 = rider(m);
  crew2.position.set(-0.7, -2.3, -3.5);
  crew2.rotation.y = 2.5;
  body.add(crew2);
  // harpoon cannon on a swivel (aims at target)
  const turret = new THREE.Group();
  turret.position.set(0, -1.6, 3.6);
  body.add(turret);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.5, 10), m.metal);
  turret.add(base);
  const barrelPivot = new THREE.Group();
  barrelPivot.position.y = 0.45;
  turret.add(barrelPivot);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 10), m.metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 1.0;
  barrelPivot.add(barrel);
  for (const z of [0.2, 1.0, 1.9]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.06, 6, 12), m.brass);
    ring.position.z = z;
    barrelPivot.add(ring);
  }
  const harpoonTip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 6), m.metal);
  harpoonTip.rotation.x = Math.PI / 2;
  harpoonTip.position.z = 2.55;
  barrelPivot.add(harpoonTip);
  const muzzleGlow = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), own(new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
  muzzleGlow.position.z = 2.4;
  barrelPivot.add(muzzleGlow);
  // searchlight cone
  const lightPivot = new THREE.Group();
  lightPivot.position.set(0, -2.6, 4.6);
  body.add(lightPivot);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 0.6, 10), m.brass);
  lamp.rotation.x = Math.PI / 2;
  lightPivot.add(lamp);
  const coneGeo = new THREE.ConeGeometry(6, 40, 20, 1, true);
  coneGeo.translate(0, -20, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const cone = new THREE.Mesh(coneGeo, own(new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
  lightPivot.add(cone);
  // lanterns along the gondola
  for (const s of [-1, 1]) for (const z of [-3, 2]) {
    const l = lantern(m);
    l.position.set(s * 1.65, -2.6, z);
    body.add(l);
  }
  root.traverse((o) => { if (o.isMesh && o !== cone) o.castShadow = true; });
  cone.castShadow = false;
  return {
    root, body,
    turret, barrelPivot, muzzleGlow, lightPivot, cone,
    muzzle: harpoonTip,
    animate(dt, t) {
      props.forEach((p) => (p.rotation.y += dt * 14));
      balloon.scale.set(1 + Math.sin(t * 1.3) * 0.01, 1, 1);
    },
    hitSpheres: [
      { offset: v3(0, 5, 5), r: 4.6 },
      { offset: v3(0, 5, -1), r: 5.0 },
      { offset: v3(0, 5, -6.5), r: 4.0 },
      { offset: v3(0, -2, 0), r: 2.8 },
      { offset: v3(0, -2, 3.5), r: 2.2 },
    ],
    size: 22,
  };
}

/** Projectile models. */
export function buildHarpoon() {
  const m = M();
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3, 6), m.darkWood);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 6), m.metal);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 1.8;
  g.add(tip);
  for (const s of [-1, 1]) {
    const barb = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 4), m.metal);
    barb.rotation.x = -Math.PI / 2 - 0.5 * s;
    barb.rotation.z = 0;
    barb.position.set(0, s * 0.18, 1.45);
    g.add(barb);
  }
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5040, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.position.z = 1.8;
  g.add(glow);
  return g;
}

export function buildBolt() {
  const m = M();
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 5), m.darkWood);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 5), m.glow);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.9;
  g.add(tip);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.35), m.cloth);
  fl.position.z = -0.7;
  fl.rotation.y = Math.PI / 2;
  g.add(fl);
  return g;
}
