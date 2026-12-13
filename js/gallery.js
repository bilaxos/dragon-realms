// Developer gallery: renders a grid of dragons for visual inspection.
// URL params: ?ids=1,2,3  &view=3q|side|front|top|back  &phase=0..6.28  &cols=4
import * as THREE from 'three';
import { loadCatalog, allDragons, getDragon } from './data/catalog.js';
import { DragonModel } from './models/dragon.js';
import { buildGyroHunter, buildAirshipHunter } from './models/hunters.js';

const params = new URLSearchParams(location.search);
await loadCatalog();

function pickCoverage() {
  const list = allDragons();
  const picked = [];
  const wings = new Set(), horns = new Set();
  for (const d of list) {
    if (!wings.has(d.wingType) || !horns.has(d.hornType)) {
      picked.push(d.id);
      wings.add(d.wingType);
      horns.add(d.hornType);
    }
    if (wings.size === 5 && horns.size === 9) break;
  }
  const r5 = list.find((d) => d.rarity === 5 && !picked.includes(d.id));
  const r4 = list.find((d) => d.rarity === 4 && !picked.includes(d.id));
  if (r4) picked.push(r4.id);
  if (r5) picked.push(r5.id);
  return picked.slice(0, 12);
}

const ids = params.has('hunters') ? [1, 2] : params.get('ids') ? params.get('ids').split(',').map(Number) : pickCoverage();
const cols = Number(params.get('cols') ?? Math.min(4, ids.length));
const rows = Math.ceil(ids.length / cols);
const view = params.get('view') ?? '3q';
const phase = params.has('phase') ? Number(params.get('phase')) : null;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);

// environment for PBR reflections
function makeEnv() {
  const s = new THREE.Scene();
  const g = new THREE.SphereGeometry(10, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
      vec3 c = mix(vec3(0.35,0.3,0.28), vec3(0.75,0.85,1.0), smoothstep(-0.2,0.6,h));
      c += vec3(1.0,0.9,0.7)*pow(max(0.,dot(normalize(vP), normalize(vec3(0.5,0.6,0.4)))),32.)*4.;
      gl_FragColor = vec4(c,1.); }`,
  });
  s.add(new THREE.Mesh(g, m));
  const pm = new THREE.PMREMGenerator(renderer);
  return pm.fromScene(s, 0.02).texture;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2233);
scene.environment = makeEnv();
scene.environmentIntensity = 0.8;
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x40302a, 1.2));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
sun.position.set(8, 12, 6);
scene.add(sun);

const hunterMode = params.has('hunters');
const dragons = hunterMode ? [buildGyroHunter(), buildAirshipHunter()].map((h, i) => {
  h.root.position.set(i * 60, 0, 0);
  scene.add(h.root);
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = i ? 'Zıpkın Zeplini' : 'Pervaneli Avcı';
  document.body.appendChild(label);
  const k = i ? 2.4 : 0.6;
  return { d: { scaleFactor: k, update: (dt) => h.animate(dt, performance.now() / 1000), flapPhase: 0 }, label, x: i * 60 };
}) : ids.map((id, i) => {
  const d = new DragonModel(getDragon(id));
  d.root.position.set(i * 60, 0, 0);
  scene.add(d.root);
  const label = document.createElement('div');
  label.className = 'label';
  const r = getDragon(id);
  label.textContent = `#${id} ${r.wingType} / ${r.hornType} / ${r.primaryColor}+${r.secondaryColor} R${r.rarity}`;
  document.body.appendChild(label);
  return { d, label, x: i * 60 };
});

const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
const views = {
  '3q': [13, 7, 14],
  side: [20, 2, 0.5],
  front: [0, 3, 20],
  top: [0.1, 24, 0],
  back: [-8, 6, -16],
};

let last = performance.now();
let frames = 0;
function render() {
  const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const W = innerWidth, H = innerHeight;
  const cw = W / cols, ch = H / rows;
  dragons.forEach(({ d, label, x }, i) => {
    if (phase !== null) {
      d.flapPhase = phase;
      d.update(0, { flap: 0 });
    } else {
      d.update(dt, { flap: 1.0 });
    }
    const c = i % cols, r = Math.floor(i / cols);
    const left = c * cw, bottom = H - (r + 1) * ch;
    renderer.setViewport(left, bottom, cw, ch);
    renderer.setScissor(left, bottom, cw - 2, ch - 2);
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    const v = views[view] ?? views['3q'];
    const k = d.scaleFactor;
    camera.position.set(x + v[0] * k, v[1] * k, v[2] * k);
    camera.lookAt(x, 0.5, -0.8);
    renderer.render(scene, camera);
    label.style.left = left + 6 + 'px';
    label.style.top = r * ch + 4 + 'px';
  });
  frames++;
  if (frames === 3) window.__ready = true;
  requestAnimationFrame(render);
}
render();
addEventListener('resize', () => renderer.setSize(innerWidth, innerHeight));
