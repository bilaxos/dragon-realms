// Dev page: ?biome=WinterForest&cam=x,y,z&look=x,y,z&dragon=5
import * as THREE from 'three';
import { Renderer } from './core/renderer.js';
import { World } from './world/world.js';
import { loadCatalog, getDragon } from './data/catalog.js';
import { DragonModel } from './models/dragon.js';

const q = new URLSearchParams(location.search);
await loadCatalog();
const r = new Renderer(document.body, q.get('quality') ?? 'high');
const world = new World(q.get('biome') ?? 'WinterForest', r.renderer, q.get('quality') ?? 'high');
const cam = new THREE.PerspectiveCamera(70, 1, 0.3, 9000);
const sp = world.spawnPoint();
const c = q.get('cam') ? q.get('cam').split(',').map(Number) : [sp.x, sp.y + 8, sp.z - 30];
const l = q.get('look') ? q.get('look').split(',').map(Number) : [sp.x, sp.y, sp.z + 60];
cam.position.set(...c);
cam.lookAt(...l);
const dragon = new DragonModel(getDragon(Number(q.get('dragon') ?? 5)));
dragon.root.position.copy(sp);
world.scene.add(dragon.root);
r.renderer.toneMappingExposure = world.def.exposure;
let last = performance.now(), frames = 0;
function loop() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  dragon.update(dt, { flap: 1 });
  world.update(dt, cam, sp);
  r.render(world.scene, cam);
  if (++frames === 5) window.__ready = true;
  requestAnimationFrame(loop);
}
loop();
