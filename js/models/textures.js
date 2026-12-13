import * as THREE from 'three';
import { mulberry32 } from '../util/rng.js';

// Procedurally generated textures (canvas). Cached: built once per session.
const cache = new Map();

/** True for the session-wide cached textures (never dispose those). */
export function isSharedTexture(tex) {
  for (const t of cache.values()) if (t === tex) return true;
  return false;
}

/** Dispose geometries, materials and their non-shared textures under `root`. */
export function disposeDeep(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const v of Object.values(m)) {
        if (v && v.isTexture && !isSharedTexture(v)) v.dispose();
      }
      if (m.uniforms) {
        for (const u of Object.values(m.uniforms)) {
          if (u.value && u.value.isTexture && !isSharedTexture(u.value)) u.value.dispose();
        }
      }
      m.dispose();
    }
  });
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Convert a grayscale height canvas into a tangent-space normal map canvas. */
function heightToNormal(src, strength = 2.0) {
  const w = src.width, h = src.height;
  const sctx = src.getContext('2d');
  const data = sctx.getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const H = (x, y) => data[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function toTexture(c, repeat = [1, 1], srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Overlapping fish-scale pattern → normal map. */
export function scaleNormalMap() {
  if (cache.has('scales')) return cache.get('scales');
  const S = 256;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  const cols = 8, rows = 10;
  const cw = S / cols, rh = S / rows;
  // draw rows from bottom to top so upper rows overlap lower ones (shingle look)
  for (let r = rows + 1; r >= -1; r--) {
    for (let k = -1; k <= cols; k++) {
      const cx = k * cw + (r % 2 ? cw / 2 : 0) + cw / 2;
      const cy = r * rh;
      const g = ctx.createRadialGradient(cx, cy - rh * 0.3, 1, cx, cy, cw * 0.72);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.65, '#9a9a9a');
      g.addColorStop(0.9, '#303030');
      g.addColorStop(1, '#000000');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw * 0.62, rh * 1.05, 0, 0, Math.PI);
      ctx.fill();
    }
  }
  const tex = toTexture(heightToNormal(c, 3.5));
  cache.set('scales', tex);
  return tex;
}

/** Wing membrane: soft veins + mottling (used as color map, multiplied with vertex color). */
export function membraneMap() {
  if (cache.has('membrane')) return cache.get('membrane');
  const S = 512;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(77);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, S, S);
  // mottling
  for (let i = 0; i < 260; i++) {
    const x = rng() * S, y = rng() * S, r = 6 + rng() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(200,200,200,${0.15 + rng() * 0.15})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // branching veins
  ctx.strokeStyle = 'rgba(90,70,80,0.55)';
  ctx.lineCap = 'round';
  const branch = (x, y, ang, len, w, depth) => {
    if (depth <= 0 || len < 6) return;
    const steps = 6;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let i = 0; i < steps; i++) {
      ang += (rng() - 0.5) * 0.35;
      x += Math.cos(ang) * (len / steps);
      y += Math.sin(ang) * (len / steps);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    branch(x, y, ang - 0.5 - rng() * 0.3, len * 0.62, w * 0.65, depth - 1);
    branch(x, y, ang + 0.5 + rng() * 0.3, len * 0.62, w * 0.65, depth - 1);
  };
  for (let i = 0; i < 9; i++) branch(rng() * S, rng() * S * 0.2, Math.PI / 2 + (rng() - 0.5), 150, 4, 5);
  const tex = toTexture(c, [1, 1], true);
  cache.set('membrane', tex);
  return tex;
}

/** Rune/glow stripes for high rarity dragons (emissive map). */
export function runeMap() {
  if (cache.has('runes')) return cache.get('runes');
  const W = 128, H = 512;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const rng = mulberry32(1234);
  // spine line on the top of the body (u≈0.5 is top because loft starts at bottom)
  ctx.strokeStyle = '#fff';
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 6;
  ctx.lineWidth = 3;
  for (let y = 8; y < H; y += 26) {
    // chevrons along the back
    ctx.beginPath();
    ctx.moveTo(W * 0.5 - 16, y + 10);
    ctx.lineTo(W * 0.5, y);
    ctx.lineTo(W * 0.5 + 16, y + 10);
    ctx.stroke();
    // little rune dots on flanks
    if (rng() > 0.4) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(W * 0.27 + rng() * 6, y + 8, 2.5, 0, Math.PI * 2);
      ctx.arc(W * 0.73 - rng() * 6, y + 8, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = toTexture(c, [1, 1], true);
  tex.channel = 1; // read from the un-repeated 'uv1' set of the body loft
  cache.set('runes', tex);
  return tex;
}

/** Soft round sprite for particles (sparkles, embers, snow). */
export function softDot() {
  if (cache.has('dot')) return cache.get('dot');
  const S = 64;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = toTexture(c, [1, 1], true);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('dot', tex);
  return tex;
}

/** Four-point star sprite (sparkle). */
export function starSprite() {
  if (cache.has('star')) return cache.get('star');
  const S = 64;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.15, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.moveTo(S / 2, 2); ctx.lineTo(S / 2 + 3, S / 2); ctx.lineTo(S / 2, S - 2); ctx.lineTo(S / 2 - 3, S / 2);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, S / 2); ctx.lineTo(S / 2, S / 2 + 3); ctx.lineTo(S - 2, S / 2); ctx.lineTo(S / 2, S / 2 - 3);
  ctx.closePath(); ctx.fill();
  const tex = toTexture(c, [1, 1], true);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('star', tex);
  return tex;
}

/** Wood planks texture (hunter craft). */
export function woodMap() {
  if (cache.has('wood')) return cache.get('wood');
  const W = 256, H = 256;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(99);
  const plank = 32;
  for (let y = 0; y < H; y += plank) {
    const base = 120 + rng() * 40;
    ctx.fillStyle = `rgb(${base + 40},${base * 0.62},${base * 0.36})`;
    ctx.fillRect(0, y, W, plank);
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = `rgba(60,30,10,${0.1 + rng() * 0.15})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const yy = y + rng() * plank;
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(W * 0.3, yy + (rng() - 0.5) * 6, W * 0.6, yy + (rng() - 0.5) * 6, W, yy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(30,15,5,0.7)';
    ctx.fillRect(0, y, W, 2);
    // nails
    ctx.fillStyle = 'rgba(40,40,40,0.8)';
    for (let x = 16; x < W; x += 64) ctx.fillRect(x + (y / plank % 2) * 32, y + 6, 3, 3);
  }
  const tex = toTexture(c, [1, 1], true);
  cache.set('wood', tex);
  return tex;
}

/** Patchwork fabric for balloons/sails. */
export function fabricMap() {
  if (cache.has('fabric')) return cache.get('fabric');
  const W = 256, H = 256;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(5);
  const cols = ['#b8432f', '#d9b36a', '#8d2d22', '#c8a060', '#a63a2a', '#e1c98f'];
  const n = 8;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = cols[i % cols.length];
    ctx.fillRect((i * W) / n, 0, W / n, H);
  }
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = cols[Math.floor(rng() * cols.length)];
    const x = rng() * W, y = rng() * H;
    ctx.fillRect(x, y, 14 + rng() * 20, 12 + rng() * 18);
  }
  ctx.strokeStyle = 'rgba(40,20,10,0.45)';
  ctx.setLineDash([4, 3]);
  for (let i = 0; i <= n; i++) {
    ctx.beginPath(); ctx.moveTo((i * W) / n, 0); ctx.lineTo((i * W) / n, H); ctx.stroke();
  }
  const tex = toTexture(c, [1, 1], true);
  cache.set('fabric', tex);
  return tex;
}
