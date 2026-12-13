import * as THREE from 'three';
import { loft, taperTube, paint, mergeAll, fan, sagEdge, v3 } from '../util/geom.js';
import { mulberry32, clamp, lerp, smoothstep } from '../util/rng.js';
import { scaleNormalMap, membraneMap, runeMap, softDot, disposeDeep } from './textures.js';
import { COLOR_HEX, COLOR_MAT, ELEMENT } from '../data/catalog.js';

/*
  Procedural dragon built from a catalog record.
  Local frame: forward = +Z, up = +Y, right = +X. Total length ≈ 11 units at scale 1.
  Body/neck/tail is one SkinnedMesh driven by a bone chain (smooth sway).
  Head, wings, legs, spikes are attached to bones.
*/

const SPINE_POINTS = [
  v3(0, 0.55, -7.4), v3(0, 0.28, -5.4), v3(0, 0.05, -3.3), v3(0, 0.0, -1.5),
  v3(0, 0.1, 0.3), v3(0, 0.35, 1.7), v3(0, 0.85, 2.75), v3(0, 1.35, 3.5),
];
// radius keys along arc-length t (0 = tail tip, 1 = neck end)
const RADIUS_KEYS = [
  [0, 0.03], [0.08, 0.11], [0.2, 0.22], [0.33, 0.4], [0.46, 0.72], [0.56, 0.9],
  [0.66, 0.9], [0.75, 0.74], [0.84, 0.5], [0.93, 0.4], [1, 0.36],
];
const BONE_T = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.62, 0.74, 0.84, 0.92, 1.0];
const ROOT = 6;

function keyed(keys, t) {
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / (t1 - t0);
      const s = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * s;
    }
  }
  return keys[keys.length - 1][1];
}

const tmpC = new THREE.Color();

export class DragonModel {
  constructor(rec, options = {}) {
    this.rec = rec;
    this.rng = mulberry32(rec.id * 9973 + 17);
    this.time = this.rng() * 10;
    this.flapPhase = this.rng() * Math.PI * 2;
    this.breath = 0;
    this.root = new THREE.Group();
    this.root.name = 'Dragon#' + rec.id;
    this.quality = options.quality ?? 'high';

    this.primary = new THREE.Color(COLOR_HEX[rec.primaryColor] ?? 0x888888);
    this.secondary = new THREE.Color(COLOR_HEX[rec.secondaryColor] ?? 0xdddddd);
    if (rec.primaryColor === rec.secondaryColor) {
      // keep belly readable when both colors are the same
      this.secondary = this.secondary.clone().offsetHSL(0.04, -0.05, 0.18);
    }
    this.element = ELEMENT[rec.biome] ?? ELEMENT.WinterForest;
    this.glow = new THREE.Color(this.element.glow);

    const lum = this.primary.r * 0.3 + this.primary.g * 0.59 + this.primary.b * 0.11;
    this.hornColor = lum < 0.35 ? new THREE.Color(0xe9dcc0) : new THREE.Color(0x2c2630);
    this.clawColor = new THREE.Color(0x1d1a20);

    this.scaleFactor = 0.88 + rec.rarity * 0.05 + (rec.power / 205) * 0.18;
    this.girth = 0.92 + this.rng() * 0.18;
    this.pattern = ['plain', 'bands', 'spots', 'stripes'][Math.floor(this.rng() * 4)];

    this.makeMaterials();
    this.buildBody();
    this.buildHead();
    this.buildSpikes();
    this.buildLegs();
    this.buildWings();
    this.buildTailTip();
    if (rec.rarity >= 5) this.buildAura();

    this.root.scale.setScalar(this.scaleFactor);
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
      }
    });
  }

  // ---------------------------------------------------------------- materials
  makeMaterials() {
    const rec = this.rec;
    const hint = COLOR_MAT[rec.primaryColor] ?? { metalness: 0.08, roughness: 0.48 };
    // shared textures (never cloned): tiling is baked into each mesh's uvs
    const scales = scaleNormalMap();

    this.bodyMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: hint.roughness,
      metalness: hint.metalness,
      normalMap: scales,
      normalScale: new THREE.Vector2(0.55, 0.55),
      clearcoat: hint.clearcoat ?? 0.25,
      clearcoatRoughness: 0.4,
      sheen: 0.4,
      sheenColor: this.secondary.clone().multiplyScalar(0.6),
      sheenRoughness: 0.5,
      iridescence: hint.iridescence ?? (rec.rarity >= 3 ? 0.55 : 0),
      iridescenceIOR: 1.6,
    });
    if (rec.rarity >= 4) {
      this.bodyMat.emissiveMap = runeMap();
      this.bodyMat.emissive = this.glow.clone();
      this.bodyMat.emissiveIntensity = rec.rarity >= 5 ? 2.2 : 1.4;
    }
    this.headMat = this.bodyMat.clone();
    this.headMat.emissiveMap = null;
    this.headMat.emissive = new THREE.Color(0);

    this.hornMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.35, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.3,
    });
    this.clawMat = new THREE.MeshStandardMaterial({ color: this.clawColor, roughness: 0.3, metalness: 0.2 });
    this.toothMat = new THREE.MeshStandardMaterial({ color: 0xfff6e0, roughness: 0.35 });
    this.eyeMat = new THREE.MeshStandardMaterial({
      color: this.glow, emissive: this.glow, emissiveIntensity: 1.8, roughness: 0.2,
    });
    this.pupilMat = new THREE.MeshBasicMaterial({ color: 0x050308 });
    this.darkMat = new THREE.MeshStandardMaterial({ color: 0x120c10, roughness: 0.9 });
    this.mouthMat = new THREE.MeshStandardMaterial({
      color: 0x5a0f1c, emissive: new THREE.Color(this.element.breath), emissiveIntensity: 0.0, roughness: 0.6,
    });
    this.membraneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: membraneMap(),
      side: THREE.DoubleSide,
      roughness: 0.62,
      metalness: 0.05,
      emissive: this.secondary.clone().multiplyScalar(0.06),
    });
    this.featherMat = new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, metalness: 0.0,
    });
    this.crystalMat = new THREE.MeshPhysicalMaterial({
      color: this.secondary.clone().lerp(this.glow, 0.45),
      emissive: this.glow,
      emissiveIntensity: 0.75,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.82,
      flatShading: true,
      side: THREE.DoubleSide,
      iridescence: 0.7,
    });
    this.finMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.15,
      iridescence: 0.9, iridescenceIOR: 1.8, transparent: true, opacity: 0.94,
    });
  }

  // ---------------------------------------------------------------- body
  spinePos(t) {
    const i = Math.round(t * (this.spinePath.length - 1));
    return this.spinePath[i].clone();
  }
  spineTangent(t) {
    const n = this.spinePath.length - 1;
    const i = Math.round(t * n);
    const a = this.spinePath[Math.max(0, i - 1)], b = this.spinePath[Math.min(n, i + 1)];
    return b.clone().sub(a).normalize();
  }
  radiusAt(t) {
    return keyed(RADIUS_KEYS, t) * this.girth;
  }

  buildBody() {
    const curve = new THREE.CatmullRomCurve3(SPINE_POINTS);
    this.spinePath = curve.getSpacedPoints(90);
    const prim = this.primary, sec = this.secondary;
    const dark = prim.clone().multiplyScalar(0.55);
    const pattern = this.pattern;
    const rng = this.rng;
    const spotSeed = rng() * 100;

    const geo = loft(this.spinePath, (t) => {
      const r = this.radiusAt(t);
      return { rx: r, ry: r * 1.1, ridge: 0.14, keel: t > 0.4 && t < 0.8 ? 0.12 : 0.04 };
    }, {
      radial: this.quality === 'low' ? 12 : 18,
      capStart: true,
      capEnd: true,
      uvRepeat: [7, 26],
      uv1: true,
      color: (t, a, out) => {
        const s = Math.sin(a);
        const belly = smoothstep(-0.25, -0.7, s);
        out.copy(prim);
        // darker dorsal stripe
        out.lerp(dark, smoothstep(0.75, 1.0, s) * 0.55);
        // patterns on flanks
        if (pattern === 'bands' && t < 0.5) {
          const band = Math.sin(t * 60) > 0.55 ? 1 : 0;
          out.lerp(sec, band * 0.55 * (1 - belly));
        } else if (pattern === 'spots') {
          const sp = Math.sin(t * 47 + spotSeed) * Math.sin(a * 5 + t * 13);
          if (sp > 0.6 && s > -0.2) out.lerp(sec, 0.5);
        } else if (pattern === 'stripes') {
          const st = Math.sin(t * 38 + Math.cos(a) * 2.0);
          if (st > 0.65 && s > -0.3) out.lerp(dark, 0.6);
        }
        out.lerp(sec, belly);
        // belly plate seams
        if (belly > 0.6 && Math.sin(t * 150) > 0.82) out.multiplyScalar(0.8);
        // tail tip slightly darker
        out.lerp(dark, (1 - smoothstep(0.0, 0.25, t)) * 0.3);
      },
    });

    // skinning
    const tAttr = geo.attributes.spineT;
    const count = tAttr.count;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    for (let v = 0; v < count; v++) {
      const t = tAttr.array[v];
      let i = 0;
      while (i < BONE_T.length - 2 && t > BONE_T[i + 1]) i++;
      const w = clamp((t - BONE_T[i]) / (BONE_T[i + 1] - BONE_T[i]), 0, 1);
      const ws = w * w * (3 - 2 * w);
      skinIndex[v * 4] = i;
      skinIndex[v * 4 + 1] = i + 1;
      skinWeight[v * 4] = 1 - ws;
      skinWeight[v * 4 + 1] = ws;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));

    // bones
    this.boneAbs = BONE_T.map((t) => this.spinePos(t));
    const bones = BONE_T.map(() => new THREE.Bone());
    bones.forEach((b, i) => (b.name = 'b' + i));
    bones[ROOT].position.copy(this.boneAbs[ROOT]);
    for (let i = ROOT - 1; i >= 0; i--) {
      bones[i + 1].add(bones[i]);
      bones[i].position.copy(this.boneAbs[i]).sub(this.boneAbs[i + 1]);
    }
    for (let i = ROOT + 1; i < bones.length; i++) {
      bones[i - 1].add(bones[i]);
      bones[i].position.copy(this.boneAbs[i]).sub(this.boneAbs[i - 1]);
    }
    this.bones = bones;

    const mesh = new THREE.SkinnedMesh(geo, this.bodyMat);
    mesh.add(bones[ROOT]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false;
    this.body = mesh;
    this.root.add(mesh);
  }

  /** Attach an object (positioned in model space) to bone i. */
  attach(obj, boneIndex, absPos) {
    obj.position.copy(absPos).sub(this.boneAbs[boneIndex]);
    this.bones[boneIndex].add(obj);
    return obj;
  }

  nearestBone(t) {
    let best = 0, bd = 9;
    BONE_T.forEach((bt, i) => {
      const d = Math.abs(bt - t);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  // ---------------------------------------------------------------- head
  buildHead() {
    const head = new THREE.Group();
    head.name = 'head';
    this.head = head;
    const prim = this.primary, sec = this.secondary;
    const dark = prim.clone().multiplyScalar(0.6);
    const hs = 1.0 + this.rng() * 0.1; // head size variance

    // skull
    const skullPath = new THREE.CatmullRomCurve3([
      v3(0, 0.0, -0.35), v3(0, 0.1, 0.15), v3(0, 0.08, 0.7), v3(0, 0.0, 1.25), v3(0, -0.06, 1.7), v3(0, -0.1, 2.0),
    ]).getSpacedPoints(36);
    const RX = [[0, 0.36], [0.2, 0.44], [0.42, 0.38], [0.65, 0.27], [0.88, 0.2], [1, 0.12]];
    const RY = [[0, 0.36], [0.2, 0.4], [0.42, 0.3], [0.65, 0.21], [0.88, 0.16], [1, 0.09]];
    const skullGeo = loft(skullPath, (t) => ({ rx: keyed(RX, t) * hs, ry: keyed(RY, t) * hs, ridge: 0.18 }), {
      radial: 16, capStart: true, capEnd: true, uvRepeat: [4, 4],
      color: (t, a, out) => {
        const s = Math.sin(a);
        out.copy(prim).lerp(dark, smoothstep(0.7, 1, s) * 0.4).lerp(sec, smoothstep(-0.2, -0.8, s));
      },
    });
    const skull = new THREE.Mesh(skullGeo, this.headMat);
    head.add(skull);
    // rounded nose tip
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.12 * hs, 14, 10), this.headMat);
    nose.scale.set(1.2, 0.75, 1.1);
    nose.position.set(0, -0.09 * hs, 1.93 * hs);
    paint(nose.geometry, prim.clone().lerp(sec, 0.35));
    head.add(nose);
    this.skull = skull;

    // jaw (pivot near back)
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -0.14 * hs, 0.02);
    const jawPath = new THREE.CatmullRomCurve3([
      v3(0, -0.02, -0.05), v3(0, -0.07, 0.6), v3(0, -0.1, 1.25), v3(0, -0.08, 1.8),
    ]).getSpacedPoints(24);
    const jawGeo = loft(jawPath, (t) => ({ rx: lerp(0.33, 0.12, t) * hs, ry: lerp(0.14, 0.06, t) * hs }), {
      radial: 12, capStart: true, capEnd: true, uvRepeat: [3, 3],
      color: (t, a, out) => out.copy(sec).lerp(prim, smoothstep(0.2, 0.9, Math.sin(a)) * 0.6),
    });
    const jaw = new THREE.Mesh(jawGeo, this.headMat);
    jawPivot.add(jaw);
    // mouth interior (glows when breathing)
    const mouthGeo = loft(jawPath.map((p) => p.clone().add(v3(0, 0.07, 0))), (t) => ({ rx: lerp(0.24, 0.05, t) * hs, ry: 0.015 }), { radial: 8, capStart: true, capEnd: true });
    const mouth = new THREE.Mesh(mouthGeo, this.mouthMat);
    jawPivot.add(mouth);
    head.add(jawPivot);
    this.jaw = jawPivot;

    // teeth
    const toothGeo = new THREE.ConeGeometry(0.035, 0.14, 5);
    const teethUp = [], teethDown = [];
    for (let k = 0; k < 6; k++) {
      const z = 0.75 + k * 0.19;
      const tt = (z + 0.35) / 2.35;
      const x = keyed(RX, tt) * hs * 0.82;
      const big = k === 4 ? 1.6 : 1;
      for (const sx of [-1, 1]) {
        const g = toothGeo.clone();
        g.rotateX(Math.PI); // point down
        g.scale(big, big, big);
        g.translate(sx * x, -0.12 * hs - 0.05 * big, z);
        teethUp.push(g);
        if (k < 5) {
          const g2 = toothGeo.clone();
          g2.translate(sx * x * 0.85, 0.04, z - 0.05);
          teethDown.push(g2);
        }
      }
    }
    head.add(new THREE.Mesh(mergeAll(teethUp, ['position', 'normal']), this.toothMat));
    jawPivot.add(new THREE.Mesh(mergeAll(teethDown, ['position', 'normal']), this.toothMat));

    // eyes
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.095 * hs, 16, 12), this.eyeMat);
      eye.scale.set(0.7, 0.75, 1.1);
      eye.position.set(sx * 0.31 * hs, 0.2 * hs, 0.62);
      eye.userData.fpHide = true;
      head.add(eye);
      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12 * hs, 0.05), this.pupilMat);
      pupil.position.set(sx * 0.375 * hs, 0.2 * hs, 0.64);
      pupil.userData.fpHide = true;
      head.add(pupil);
      // brow ridge
      const brow = new THREE.Mesh(
        taperTube([v3(sx * 0.18, 0.33, 0.95), v3(sx * 0.34, 0.33, 0.62), v3(sx * 0.4, 0.36, 0.3)].map((p) => p.multiplyScalar(hs)), 0.03, 0.08, 6, {
          color: (t, a, out) => out.copy(dark),
        }),
        this.hornMat,
      );
      brow.userData.fpHide = true;
      head.add(brow);
      // nostril
      const nos = new THREE.Mesh(new THREE.SphereGeometry(0.032 * hs, 8, 6), this.darkMat);
      nos.scale.set(1, 0.6, 1.3);
      nos.position.set(sx * 0.1 * hs, 0.0, 1.9 * hs);
      head.add(nos);
      // cheek frill spike
      const cheek = new THREE.Mesh(
        taperTube([v3(sx * 0.34, -0.06, 0.2), v3(sx * 0.6, 0.0, -0.2), v3(sx * 0.82, 0.08, -0.5)].map((p) => p.multiplyScalar(hs)), 0.08, 0.0, 6, {
          color: (t, a, out) => out.copy(this.hornColor).lerp(sec, 0.3),
          flatY: 0.5,
        }),
        this.hornMat,
      );
      cheek.userData.fpHide = true;
      head.add(cheek);
    }

    this.buildHorns(head, hs);

    // anchors
    this.mouthAnchor = new THREE.Object3D();
    this.mouthAnchor.position.set(0, -0.12, 2.15 * hs);
    head.add(this.mouthAnchor);
    this.eyeAnchor = new THREE.Object3D();
    this.eyeAnchor.position.set(0, 0.72 * hs, 0.38);
    head.add(this.eyeAnchor);

    head.rotation.x = 0.18;
    const neckEnd = BONE_T.length - 1;
    this.attach(head, neckEnd, this.boneAbs[neckEnd].clone().add(v3(0, 0.02, -0.05)));
  }

  buildHorns(head, hs) {
    const type = this.rec.hornType;
    const hc = this.hornColor;
    const tipC = hc.clone().lerp(new THREE.Color(0x000000), hc.r > 0.5 ? 0.55 : -0.0);
    const tipLight = hc.r > 0.5 ? hc.clone().multiplyScalar(0.45) : hc.clone().lerp(new THREE.Color(0xffffff), 0.25);
    const hornColor = (t, a, out) => out.copy(hc).lerp(tipLight, t);
    const parts = [];
    const crystals = [];
    const side = (fn) => [-1, 1].forEach((s) => fn(s));
    const B = (s) => v3(s * 0.22, 0.34, 0.05);

    switch (type) {
      case 'Short':
        side((s) => {
          const b = B(s);
          parts.push(taperTube([b, b.clone().add(v3(s * 0.08, 0.22, -0.18)), b.clone().add(v3(s * 0.1, 0.3, -0.42))], 0.1, 0.012, 8, { color: hornColor }));
        });
        parts.push(taperTube([v3(0, 0.12, 1.55), v3(0, 0.26, 1.5), v3(0, 0.34, 1.38)], 0.06, 0.008, 6, { color: hornColor }));
        break;
      case 'Curved':
        side((s) => {
          const b = B(s);
          parts.push(taperTube([
            b, b.clone().add(v3(s * 0.12, 0.32, -0.25)), b.clone().add(v3(s * 0.28, 0.52, -0.72)),
            b.clone().add(v3(s * 0.34, 0.42, -1.2)), b.clone().add(v3(s * 0.3, 0.18, -1.48)),
          ], 0.12, 0.006, 10, { color: hornColor, segments: 26 }));
        });
        break;
      case 'Backward':
        side((s) => {
          const b = B(s);
          parts.push(taperTube([b, b.clone().add(v3(s * 0.08, 0.16, -0.6)), b.clone().add(v3(s * 0.14, 0.26, -1.7))], 0.11, 0.004, 9, { color: hornColor, segments: 20 }));
          const c = v3(s * 0.3, 0.16, -0.05);
          parts.push(taperTube([c, c.clone().add(v3(s * 0.1, 0.06, -0.45)), c.clone().add(v3(s * 0.14, 0.1, -0.9))], 0.07, 0.004, 7, { color: hornColor }));
        });
        break;
      case 'Spiral':
        side((s) => {
          const b = B(s);
          const d = v3(s * 0.45, 0.55, -0.75).normalize();
          const ref = Math.abs(d.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
          const u = new THREE.Vector3().crossVectors(d, ref).normalize();
          const w = new THREE.Vector3().crossVectors(d, u).normalize();
          const pts = [];
          const L = 1.35;
          for (let k = 0; k <= 30; k++) {
            const q = k / 30;
            const ang = q * Math.PI * 2 * 2.2 * s;
            const R = 0.16 * (1 - q * 0.75);
            pts.push(b.clone().addScaledVector(d, L * q).addScaledVector(u, Math.cos(ang) * R).addScaledVector(w, Math.sin(ang) * R));
          }
          parts.push(taperTube(pts, 0.11, 0.006, 8, { color: hornColor, segments: 60 }));
        });
        break;
      case 'Twin':
        side((s) => {
          const b = B(s);
          parts.push(taperTube([b, b.clone().add(v3(s * 0.1, 0.3, -0.35)), b.clone().add(v3(s * 0.22, 0.45, -0.95)), b.clone().add(v3(s * 0.25, 0.4, -1.25))], 0.1, 0.005, 9, { color: hornColor, segments: 22 }));
          const c = v3(s * 0.3, 0.22, -0.12);
          parts.push(taperTube([c, c.clone().add(v3(s * 0.22, 0.08, -0.4)), c.clone().add(v3(s * 0.4, 0.05, -0.8))], 0.08, 0.004, 8, { color: hornColor, segments: 16 }));
        });
        break;
      case 'Antler':
        side((s) => {
          const b = B(s);
          const p1 = b.clone().add(v3(s * 0.12, 0.35, -0.3));
          const p2 = b.clone().add(v3(s * 0.32, 0.75, -0.45));
          const p3 = b.clone().add(v3(s * 0.42, 1.1, -0.7));
          parts.push(taperTube([b, p1, p2, p3], 0.075, 0.02, 8, { color: hornColor, segments: 22 }));
          parts.push(taperTube([p1, p1.clone().add(v3(s * 0.02, 0.28, 0.22))], 0.045, 0.01, 6, { color: hornColor }));
          parts.push(taperTube([p2, p2.clone().add(v3(s * 0.05, 0.3, 0.18))], 0.04, 0.01, 6, { color: hornColor }));
          parts.push(taperTube([p2, p2.clone().add(v3(s * 0.28, 0.12, -0.1))], 0.035, 0.008, 6, { color: hornColor }));
        });
        break;
      case 'Crowned': {
        const n = 7;
        for (let k = 0; k < n; k++) {
          const ang = lerp(-1.35, 1.35, k / (n - 1));
          const base = v3(Math.sin(ang) * 0.36, 0.22 + Math.cos(ang) * 0.17, -0.18);
          const dir = v3(Math.sin(ang) * 0.6, Math.cos(ang) * 0.75 + 0.2, -0.6).normalize();
          const len = k === 3 ? 0.85 : 0.45 + (1 - Math.abs(k - 3) / 3) * 0.2;
          parts.push(taperTube([base, base.clone().addScaledVector(dir, len * 0.55).add(v3(0, 0.03, 0)), base.clone().addScaledVector(dir, len)], 0.07, 0.004, 7, { color: hornColor }));
        }
        break;
      }
      case 'Crystal': {
        const crystal = (pos, dir, len, r) => {
          const g = new THREE.CylinderGeometry(0, r, len * 0.35, 6, 1);
          g.translate(0, len * 0.825, 0);
          const body = new THREE.CylinderGeometry(r, r * 0.8, len * 0.65, 6, 1);
          body.translate(0, len * 0.325, 0);
          const m = mergeAll([g, body], ['position', 'normal']);
          const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), dir.clone().normalize());
          m.applyQuaternion(q);
          m.translate(pos.x, pos.y, pos.z);
          crystals.push(m);
        };
        side((s) => {
          crystal(B(s), v3(s * 0.3, 0.8, -0.6), 0.85, 0.08);
          crystal(B(s).add(v3(s * 0.08, -0.04, -0.1)), v3(s * 0.7, 0.6, -0.5), 0.5, 0.06);
          crystal(B(s).add(v3(-s * 0.08, 0.02, 0.1)), v3(s * 0.05, 1, -0.2), 0.42, 0.05);
        });
        crystal(v3(0, 0.3, 0.9), v3(0, 1, 0.25), 0.35, 0.05);
        break;
      }
      case 'None':
      default:
        for (let k = 0; k < 4; k++) {
          const z = 0.9 - k * 0.32;
          parts.push(taperTube([v3(0, 0.3 + (k === 0 ? -0.05 : 0), z), v3(0, 0.42, z - 0.12)], 0.06, 0.01, 6, { color: hornColor }));
        }
    }
    if (parts.length) {
      const m = new THREE.Mesh(mergeAll(parts.map((g) => { g.scale(hs, hs, hs); return g; }), ['position', 'normal', 'color']), this.hornMat);
      m.userData.fpHide = true;
      head.add(m);
      this.hornMesh = m;
    }
    if (crystals.length) {
      const m = new THREE.Mesh(mergeAll(crystals.map((g) => { g.scale(hs, hs, hs); return g; }), ['position', 'normal']), this.crystalMat);
      m.userData.fpHide = true;
      head.add(m);
      this.hornMesh = m;
    }
  }

  // ---------------------------------------------------------------- dorsal spikes
  buildSpikes() {
    const crystalSpikes = this.rec.hornType === 'Crystal' || this.rec.wingType === 'Crystal';
    const hc = this.hornColor;
    const sec = this.secondary;
    const perBone = new Map();
    for (let t = 0.06; t <= 0.9; t += 0.052) {
      const p = this.spinePos(t);
      const T = this.spineTangent(t);
      const r = this.radiusAt(t) * 1.1 * 1.14;
      const up = new THREE.Vector3().crossVectors(T, v3(1, 0, 0)).normalize();
      if (up.y < 0) up.negate();
      const base = p.clone().addScaledVector(up, r * 0.92);
      const mid = Math.sin(Math.PI * clamp((t - 0.02) / 0.85, 0, 1));
      const h = 0.14 + 0.5 * mid * (crystalSpikes ? 1.15 : 1);
      let g;
      if (crystalSpikes) {
        g = new THREE.CylinderGeometry(0, 0.08 + 0.06 * mid, h, 5, 1);
        g.translate(0, h / 2, 0);
        g.rotateX(-0.35);
      } else {
        g = taperTube([v3(0, -0.05, 0.1), v3(0, h * 0.6, -h * 0.2), v3(0, h, -h * 0.75)], 0.07 + 0.13 * mid, 0.004, 7, {
          flatX: 0.4, pow: 0.7,
          color: (tt, a, out) => out.copy(hc).lerp(sec, 0.35).lerp(hc, tt),
        });
      }
      // orient perpendicular to spine tangent
      const ang = Math.atan2(T.y, T.z);
      g.rotateX(-ang);
      g.translate(base.x, base.y, base.z);
      const bi = this.nearestBone(t);
      // express in bone-local space
      g.translate(-this.boneAbs[bi].x, -this.boneAbs[bi].y, -this.boneAbs[bi].z);
      if (!perBone.has(bi)) perBone.set(bi, []);
      perBone.get(bi).push(g);
    }
    for (const [bi, list] of perBone) {
      const geo = mergeAll(list, crystalSpikes ? ['position', 'normal'] : ['position', 'normal', 'color']);
      const m = new THREE.Mesh(geo, crystalSpikes ? this.crystalMat : this.hornMat);
      this.bones[bi].add(m);
    }
  }

  // ---------------------------------------------------------------- legs
  buildLegs() {
    const prim = this.primary, sec = this.secondary;
    const legColor = (t, a, out) => out.copy(prim).lerp(sec, smoothstep(-0.2, -0.9, Math.sin(a)) * 0.6);
    const make = (front, s) => {
      const k = front ? 0.72 : 1.0;
      const t = front ? 0.7 : 0.5;
      const p = this.spinePos(t);
      const r = this.radiusAt(t);
      const hip = p.clone().add(v3(s * r * 0.62, -r * 0.45, 0));
      const knee = hip.clone().add(v3(s * 0.12 * k, -0.55 * k, 0.3 * k));
      const ankle = knee.clone().add(v3(s * 0.04 * k, -0.28 * k, -0.62 * k));
      const foot = ankle.clone().add(v3(0, -0.06 * k, -0.32 * k));
      const parts = [
        taperTube([hip.clone().add(v3(-s * 0.1, 0.3, -0.1)), hip.clone().add(v3(0, 0.02, 0.05)), hip.clone().lerp(knee, 0.6).add(v3(0, 0, 0.08)), knee], 0.42 * k * this.girth, 0.13 * k, 12, { color: legColor, pow: 0.6 }),
        taperTube([knee, knee.clone().lerp(ankle, 0.5), ankle], 0.14 * k, 0.09 * k, 8, { color: legColor }),
        taperTube([ankle, foot], 0.1 * k, 0.07 * k, 8, { color: legColor }),
      ];
      const claws = [];
      for (let c = -1; c <= 1; c++) {
        const b = foot.clone().add(v3(c * 0.07 * k * s, 0, 0));
        claws.push(taperTube([b, b.clone().add(v3(c * 0.05 * k * s, -0.08 * k, -0.16 * k)), b.clone().add(v3(c * 0.06 * k * s, -0.2 * k, -0.2 * k))], 0.04 * k, 0.003, 5));
      }
      const bi = this.nearestBone(t);
      const off = this.boneAbs[bi];
      const legGeo = mergeAll(parts, ['position', 'normal', 'color']);
      legGeo.translate(-off.x, -off.y, -off.z);
      const clawGeo = mergeAll(claws, ['position', 'normal']);
      clawGeo.translate(-off.x, -off.y, -off.z);
      const legMat = this.bodyMat.clone();
      legMat.normalMap = this.headMat.normalMap;
      legMat.emissiveMap = null;
      legMat.emissive = new THREE.Color(0);
      this.bones[bi].add(new THREE.Mesh(legGeo, legMat));
      this.bones[bi].add(new THREE.Mesh(clawGeo, this.clawMat));
    };
    for (const s of [-1, 1]) {
      make(false, s);
      make(true, s);
    }
  }

  // ---------------------------------------------------------------- wings
  buildWings() {
    const type = this.rec.wingType;
    const spanK = { Sail: 1.12, Frilled: 1.0, Fin: 0.88, 'Broad Feather': 1.05, Crystal: 1.02 }[type] ?? 1;
    const span = spanK * (0.95 + this.rng() * 0.12);
    const t = 0.74;
    const p = this.spinePos(t);
    const r = this.radiusAt(t);
    this.wings = [];
    for (const s of [-1, 1]) {
      const w = this.makeWing(type, span);
      w.root.scale.x = s;
      const shoulder = p.clone().add(v3(s * r * 0.42, r * 0.78, 0));
      this.attach(w.root, 7, shoulder);
      this.wings.push(w);
    }
  }

  makeWing(type, span) {
    const prim = this.primary, sec = this.secondary;
    const primDark = prim.clone().multiplyScalar(0.7);
    const root = new THREE.Group();
    const inner = new THREE.Group();
    root.add(inner);
    const X = (x, y, z) => v3(x * span, y, z);
    const S = v3(0, 0, 0);
    const Bp = v3(0.05, -0.08, -2.55);
    const E = X(2.0, 0.35, 0.3);
    const Et = X(2.25, 0.02, -2.15);
    const W = X(4.3, 0.55, 0.7);
    let tips;
    if (type === 'Fin') {
      tips = [X(6.4, 0.3, 0.1), X(6.5, 0.15, -0.9), X(6.0, 0.05, -1.9), X(5.1, 0.0, -2.6), X(3.9, -0.02, -2.8)];
    } else if (type === 'Frilled') {
      tips = [X(7.0, 0.25, -0.2), X(6.7, 0.1, -1.6), X(5.7, 0.0, -2.7), X(4.2, -0.05, -3.0)];
    } else {
      tips = [X(7.3, 0.2, -0.3), X(6.6, 0.0, -2.0), X(5.1, -0.05, -3.05)];
    }
    const outer = new THREE.Group();
    outer.position.copy(E);
    inner.add(outer);
    const axisOuter = Et.clone().sub(E).normalize();
    const rel = (p) => p.clone().sub(E);

    const boneColor = (tt, a, out) => out.copy(primDark).lerp(prim, 0.3);
    // arm bones
    const humerus = taperTube([S, S.clone().lerp(E, 0.5).add(v3(0, 0.12, 0.05)), E], 0.2, 0.11, 10, { color: boneColor });
    const forearm = taperTube([v3(0, 0, 0), rel(W).multiplyScalar(0.5).add(v3(0, 0.08, 0.04)), rel(W)], 0.11, 0.075, 8, { color: boneColor });
    const knuckle = new THREE.SphereGeometry(0.1, 10, 8);
    knuckle.translate(rel(W).x, rel(W).y, rel(W).z);
    paint(knuckle, primDark);
    const thumb = taperTube([rel(W), rel(W).add(v3(0.12, 0.08, 0.3)), rel(W).add(v3(0.05, 0.0, 0.48))], 0.06, 0.004, 6);
    paint(thumb, this.clawColor);

    const armMatMesh = (geo) => new THREE.Mesh(geo, this.hornMat.clone());
    const innerBones = [humerus];
    const outerBones = [forearm, knuckle, thumb];

    const membraneColor = (center, maxD, banded) => (geo) => {
      const pos = geo.attributes.position;
      const cols = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      const tmp = new THREE.Vector3();
      const edge = sec.clone();
      const base = prim.clone().lerp(sec, 0.25).multiplyScalar(0.8);
      for (let i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i);
        let d = clamp(tmp.distanceTo(center) / maxD, 0, 1);
        c.copy(base).lerp(edge, smoothstep(0.1, 1.0, d));
        if (banded && Math.sin(d * 22) > 0.4) c.lerp(primDark, 0.45);
        cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      // planar uv
      const uvs = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uvs[i * 2] = pos.getX(i) / 8 + 0.5;
        uvs[i * 2 + 1] = pos.getZ(i) / 8 + 0.5;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      return geo;
    };

    if (type === 'Broad Feather') {
      this.buildFeathers(inner, outer, { S, Bp, E, Et, W, tips, rel, span });
      // fill arm with bones visible a bit
    } else {
      // ---- membranes (Sail, Frilled, Fin, Crystal)
      const sag = { Sail: 0.26, Frilled: 0.14, Fin: 0.1, Crystal: 0.18 }[type];
      const steps = type === 'Frilled' ? 12 : 7;
      const zig = type === 'Frilled'
        ? (p, tt, i) => { p.y += (i % 2 ? 0.06 : -0.06); p.z += (i % 2 ? 0.1 : -0.04); }
        : null;
      // outer ring around W
      const ring = [];
      const all = [...tips, Et];
      for (let k = 0; k < all.length; k++) {
        ring.push(rel(all[k]));
        if (k < all.length - 1) ring.push(...sagEdge(rel(all[k]), rel(all[k + 1]), rel(W), sag, steps, zig));
      }
      ring.push(v3(0, 0, 0)); // E (in outer space)
      const outerGeo = fan(rel(W), ring, false);
      // inner fan around S: E, Et, scallop.., Bp
      const innerRing = [E, Et, ...sagEdge(Et, Bp, S, sag * 0.8, steps, zig), Bp];
      const innerGeo = fan(S, innerRing, false);

      if (type === 'Crystal') {
        const shard = (geo, group) => {
          const shards = crystalShards(geo);
          group.add(new THREE.Mesh(shards, this.crystalMat));
        };
        shard(innerGeo, inner);
        shard(outerGeo, outer);
      } else {
        const mat = type === 'Fin' ? this.finMat : this.membraneMat;
        membraneColor(S, 4.2 * span, type === 'Frilled')(innerGeo);
        membraneColor(rel(W), 4.0 * span, type === 'Frilled')(outerGeo);
        // map center of outer coloring: distance from wrist; fix to wing-space coloring for Fin stripes
        if (type === 'Fin') {
          // rays: radial stripes
          const pos = outerGeo.attributes.position, col = outerGeo.attributes.color;
          const w = rel(W);
          for (let i = 0; i < pos.count; i++) {
            const ang = Math.atan2(pos.getZ(i) - w.z, pos.getX(i) - w.x);
            if (Math.sin(ang * 14) > 0.5) {
              tmpC.fromBufferAttribute(col, i).lerp(prim, 0.5);
              col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
            }
          }
        }
        inner.add(new THREE.Mesh(innerGeo, mat));
        outer.add(new THREE.Mesh(outerGeo, mat));
      }
      // finger bones
      for (const tip of tips) {
        const a = rel(W), b = rel(tip);
        const mid = a.clone().lerp(b, 0.5).add(v3(0, 0.06, 0.12));
        const thick = type === 'Fin' ? 0.035 : 0.065;
        outerBones.push(taperTube([a, mid, b], thick, 0.012, 6, { color: boneColor }));
      }
      // trailing spur at Et
      innerBones.push(taperTube([E, E.clone().lerp(Et, 0.5).add(v3(0.05, 0.05, 0)), Et], 0.05, 0.015, 6, { color: boneColor }));
    }

    const ib = armMatMesh(mergeAll(innerBones, ['position', 'normal', 'color']));
    ib.material.vertexColors = true;
    inner.add(ib);
    const ob = armMatMesh(mergeAll(outerBones, ['position', 'normal', 'color']));
    ob.material.vertexColors = true;
    outer.add(ob);

    return { root, inner, outer, axisOuter };
  }

  buildFeathers(inner, outer, ctx) {
    const { S, E, W, rel, span } = ctx;
    const prim = this.primary, sec = this.secondary;
    const rng = this.rng;
    const feather = (len, width, cBase, cTip, bend = 0.12) => {
      // flat vane with central rib, lying in XZ plane, pointing +X
      const n = 10;
      const pos = [], col = [], idx = [];
      const c = new THREE.Color();
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const x = u * len;
        const w = Math.sin(Math.PI * Math.pow(u, 0.75)) * width * (u > 0.85 ? (1 - u) / 0.15 * 0.9 + 0.1 : 1);
        const y = -bend * u * u * len * 0.3;
        c.copy(cBase).lerp(cTip, smoothstep(0.35, 1, u));
        // left, rib, right
        pos.push(x, y, -w * 0.5, x, y + 0.025, 0, x, y, w * 0.5);
        for (let k = 0; k < 3; k++) {
          const shade = k === 1 ? 0.75 : 1;
          col.push(c.r * shade, c.g * shade, c.b * shade);
        }
        if (i < n) {
          const a = i * 3;
          idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const place = (g, at, dirAngle, lift = 0) => {
      // dirAngle: rotation around Y; 0 → +X, -PI/2 → -Z (backward)
      g.rotateY(dirAngle);
      g.translate(at.x, at.y + lift, at.z);
      return g;
    };
    const primDark = prim.clone().multiplyScalar(0.75);
    const tipCol = sec.clone();
    // primaries on outer (fan from wrist)
    const outerParts = [];
    const w = rel(W);
    const NP = 10;
    for (let i = 0; i < NP; i++) {
      const u = i / (NP - 1);
      const ang = lerp(0.15, -1.45, u);
      const len = lerp(3.3, 2.5, u) * span;
      const at = w.clone().lerp(v3(0, 0, 0), u * 0.75).add(v3(0, 0.01 * i, 0));
      outerParts.push(place(feather(len, 0.55, primDark, tipCol), at, ang + (rng() - 0.5) * 0.04, -0.01 * i));
    }
    // coverts on outer
    for (let i = 0; i < 7; i++) {
      const u = i / 6;
      const at = w.clone().lerp(v3(0, 0, 0), u).add(v3(0, 0.08, 0));
      outerParts.push(place(feather(1.2, 0.45, prim, prim.clone().lerp(sec, 0.3)), at, -1.35 + (u - 0.5) * 0.3, 0.06));
    }
    outer.add(new THREE.Mesh(mergeAll(outerParts, ['position', 'normal', 'color']), this.featherMat));
    // secondaries on inner (along humerus, pointing back)
    const innerParts = [];
    const NS = 9;
    for (let i = 0; i < NS; i++) {
      const u = i / (NS - 1);
      const at = S.clone().lerp(E, lerp(0.05, 1.05, u));
      const len = lerp(2.4, 2.5, u) * (0.95 + rng() * 0.08);
      innerParts.push(place(feather(len, 0.6, primDark, tipCol, 0.05), at, -Math.PI / 2 - 0.05 + u * 0.12, -0.02));
    }
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const at = S.clone().lerp(E, u).add(v3(0, 0.1, 0));
      innerParts.push(place(feather(1.25, 0.5, prim, prim.clone().lerp(sec, 0.3)), at, -Math.PI / 2 + 0.1, 0.06));
    }
    inner.add(new THREE.Mesh(mergeAll(innerParts, ['position', 'normal', 'color']), this.featherMat));
  }

  // ---------------------------------------------------------------- tail tip
  buildTailTip() {
    const type = this.rec.wingType;
    const p = this.spinePos(0.03);
    const T = this.spineTangent(0.03).negate(); // pointing backward
    const group = new THREE.Group();
    const prim = this.primary, sec = this.secondary;
    let geo, mat = this.membraneMat;
    if (type === 'Fin') {
      // vertical fish fin
      const pts = [v3(0, 0, 0.3), v3(0, 0.75, -0.9), v3(0, 0.35, -0.55), v3(0, 0, -0.8), v3(0, -0.35, -0.55), v3(0, -0.75, -0.9)];
      geo = fan(v3(0, 0, 0), [pts[0], pts[1], pts[2], pts[3], pts[4], pts[5], pts[0]]);
      paintGradientRadial(geo, prim, sec, 1.0);
      mat = this.finMat;
    } else if (type === 'Broad Feather') {
      const parts = [];
      for (let i = 0; i < 5; i++) {
        const ang = lerp(-0.6, 0.6, i / 4);
        const g = new THREE.PlaneGeometry(0.35, 1.5, 1, 4);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0, -0.75);
        g.rotateY(ang);
        paintGradientRadial(g, prim, sec, 1.5);
        parts.push(g);
      }
      geo = mergeAll(parts, ['position', 'normal', 'color', 'uv']);
      mat = this.featherMat;
    } else if (type === 'Crystal') {
      const parts = [];
      for (let i = 0; i < 3; i++) {
        const g = new THREE.CylinderGeometry(0, 0.12, 0.9 - i * 0.2, 6);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0, -0.45);
        g.rotateY((i - 1) * 0.45);
        parts.push(g);
      }
      geo = mergeAll(parts, ['position', 'normal']);
      mat = this.crystalMat;
    } else {
      // spade
      const ring = [v3(0, 0, 0.25), v3(0.55, 0, -0.15), v3(0.32, 0, -0.55), v3(0, 0, -1.05), v3(-0.32, 0, -0.55), v3(-0.55, 0, -0.15), v3(0, 0, 0.25)];
      geo = fan(v3(0, 0.04, -0.3), ring);
      paintGradientRadial(geo, prim.clone().multiplyScalar(0.8), sec, 1.0);
      membraneUV(geo);
    }
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    // align group -Z with tangent T (tail pointing back): object's -Z → T
    group.quaternion.setFromUnitVectors(v3(0, 0, -1), T);
    this.attach(group, 0, p);
  }

  buildAura() {
    const n = 90;
    const pos = new Float32Array(n * 3);
    const rng = this.rng;
    this.auraSeeds = [];
    for (let i = 0; i < n; i++) {
      const t = rng();
      this.auraSeeds.push({ t, a: rng() * Math.PI * 2, r: 1.3 + rng() * 1.2, sp: 0.4 + rng() * 0.8 });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({
      color: this.glow, size: 0.22, map: softDot(), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    this.aura = new THREE.Points(g, m);
    this.aura.frustumCulled = false;
    this.root.add(this.aura);
  }

  // ---------------------------------------------------------------- runtime
  /**
   * @param {number} dt
   * @param {{flap?:number, glide?:number, turn?:number, pitch?:number, breath?:number, idle?:boolean}} s
   */
  update(dt, s = {}) {
    this.time += dt;
    const flapRate = s.flap ?? 1.1; // flaps per second
    const glide = s.glide ?? 0;
    const turn = s.turn ?? 0;
    const pitch = s.pitch ?? 0;
    this.flapPhase += dt * flapRate * Math.PI * 2;
    const ph = this.flapPhase;
    const amp = lerp(1, 0.18, glide);

    for (const w of this.wings) {
      const innerA = 0.12 + amp * 0.62 * Math.sin(ph) + glide * 0.08;
      const sweep = amp * 0.16 * Math.cos(ph) - glide * 0.12;
      w.inner.rotation.set(0, sweep, innerA, 'YXZ');
      const outerA = -amp * 0.5 * Math.sin(ph - 1.0) - 0.06 - glide * 0.05;
      w.outer.quaternion.setFromAxisAngle(w.axisOuter, outerA);
    }
    // body undulation in sync with flaps
    const bob = Math.sin(ph + Math.PI) * 0.06 * amp;
    this.body.position.y = bob;

    // tail sway
    const sway = 0.08 + 0.05 * (1 - glide);
    for (let i = 0; i < ROOT; i++) {
      const k = (ROOT - i) / ROOT; // 1 at tail tip
      const b = this.bones[i];
      b.rotation.y = Math.sin(this.time * 1.7 - i * 0.55) * sway * k + turn * 0.1 * k;
      b.rotation.x = Math.sin(this.time * 1.3 - i * 0.5) * 0.04 * k + pitch * 0.05 * k;
    }
    // neck
    for (let i = ROOT + 1; i < this.bones.length; i++) {
      const k = (i - ROOT) / (this.bones.length - 1 - ROOT);
      const b = this.bones[i];
      b.rotation.y = -turn * 0.12 * k + Math.sin(this.time * 0.9) * 0.03 * k;
      b.rotation.x = -pitch * 0.06 * k + Math.sin(ph) * 0.02;
    }
    // jaw + breath glow
    const breathTarget = s.breath ?? 0;
    this.breath += (breathTarget - this.breath) * Math.min(1, dt * 10);
    const idleJaw = s.idle ? Math.max(0, Math.sin(this.time * 0.7)) * 0.08 : 0.02;
    this.jaw.rotation.x = idleJaw + this.breath * 0.42;
    this.mouthMat.emissiveIntensity = this.breath * 4;

    if (this.aura) {
      const pos = this.aura.geometry.attributes.position;
      this.auraSeeds.forEach((sd, i) => {
        const tt = sd.t;
        const p = this.spinePos(0.1 + tt * 0.8);
        const a = sd.a + this.time * sd.sp;
        pos.setXYZ(i, p.x + Math.cos(a) * sd.r, p.y + Math.sin(a) * sd.r * 0.7 + Math.sin(this.time * 2 + i) * 0.2, p.z + Math.sin(a * 0.5) * 0.4);
      });
      pos.needsUpdate = true;
    }
  }

  /** First-person: hide parts that would clip the camera. */
  setFirstPerson(on) {
    this.root.traverse((o) => {
      if (o.userData.fpHide) o.visible = !on;
    });
  }

  dispose() {
    this.body.skeleton.dispose(); // frees the bone-matrix DataTexture
    disposeDeep(this.root);
  }
}

// ------------------------------------------------------------------ helpers
function paintGradientRadial(geo, c0, c1, maxD) {
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)) / maxD;
    c.copy(c0).lerp(c1, clamp(d, 0, 1));
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

function membraneUV(geo) {
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / 3 + 0.5;
    uvs[i * 2 + 1] = pos.getZ(i) / 3 + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Turn every triangle of a fan into a slightly inset, thick crystal shard. */
function crystalShards(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index.array;
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const cen = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(pos, idx[i]);
    b.fromBufferAttribute(pos, idx[i + 1]);
    c.fromBufferAttribute(pos, idx[i + 2]);
    cen.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    const k = 0.86;
    const A = cen.clone().lerp(a, k), B = cen.clone().lerp(b, k), C = cen.clone().lerp(c, k);
    n.subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)).normalize().multiplyScalar(0.05);
    const top = cen.clone().add(n.clone().multiplyScalar(1.6));
    const bot = cen.clone().sub(n.clone().multiplyScalar(1.6));
    // two pyramids sharing the triangle rim → faceted gem shard
    out.push(A.x, A.y, A.z, B.x, B.y, B.z, top.x, top.y, top.z);
    out.push(B.x, B.y, B.z, C.x, C.y, C.z, top.x, top.y, top.z);
    out.push(C.x, C.y, C.z, A.x, A.y, A.z, top.x, top.y, top.z);
    out.push(B.x, B.y, B.z, A.x, A.y, A.z, bot.x, bot.y, bot.z);
    out.push(C.x, C.y, C.z, B.x, B.y, B.z, bot.x, bot.y, bot.z);
    out.push(A.x, A.y, A.z, C.x, C.y, C.z, bot.x, bot.y, bot.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

export function buildDragon(rec, options) {
  return new DragonModel(rec, options);
}
