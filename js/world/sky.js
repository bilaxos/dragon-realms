import * as THREE from 'three';

/** Big shader sky dome: gradient, sun disc + halo, stars, aurora, nebula. */
export function createSky(cfg) {
  const uniforms = {
    topColor: { value: new THREE.Color(cfg.top) },
    horizonColor: { value: new THREE.Color(cfg.horizon) },
    bottomColor: { value: new THREE.Color(cfg.bottom) },
    sunDir: { value: new THREE.Vector3(...cfg.sunDir).normalize() },
    sunColor: { value: new THREE.Color(cfg.sunColor) },
    sunSize: { value: cfg.sunSize ?? 0.9995 },
    stars: { value: cfg.stars ?? 0 },
    aurora: { value: cfg.aurora ?? 0 },
    nebula: { value: cfg.nebula ?? 0 },
    nebulaA: { value: new THREE.Color(cfg.nebulaA ?? 0x5a2a8a) },
    nebulaB: { value: new THREE.Color(cfg.nebulaB ?? 0x1a5a8a) },
    time: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor, horizonColor, bottomColor, sunDir, sunColor, nebulaA, nebulaB;
      uniform float sunSize, stars, aurora, nebula, time;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizonColor, topColor, pow(smoothstep(0.0, 0.85, h), 0.7));
        col = mix(col, bottomColor, smoothstep(0.0, -0.35, h));
        // sun
        float sd = dot(d, normalize(sunDir));
        col += sunColor * smoothstep(sunSize, sunSize + 0.0004, sd) * 6.0;
        col += sunColor * pow(max(sd, 0.0), 180.0) * 1.2;
        col += sunColor * pow(max(sd, 0.0), 8.0) * 0.18;
        // nebula
        if (nebula > 0.0) {
          float n1 = fbm(d * 2.2 + vec3(0.0, time * 0.002, 0.0));
          float n2 = fbm(d * 4.0 + 7.3);
          col += nebulaA * pow(n1, 3.0) * 2.6 * nebula + nebulaB * pow(n2, 4.0) * 3.0 * nebula;
        }
        // stars
        if (stars > 0.0) {
          vec3 sp = d * 380.0;
          vec3 cell = floor(sp);
          float r = hash(cell);
          float tw = 0.7 + 0.3 * sin(time * 2.0 + r * 50.0);
          float star = step(0.9975, r) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5)) * tw;
          col += vec3(star) * stars * 2.2 * smoothstep(-0.1, 0.15, h);
        }
        // aurora curtains
        if (aurora > 0.0 && h > 0.0) {
          float band = 0.0;
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float wave = sin(d.x * (3.0 + fi) + time * 0.15 * (1.0 + fi * 0.3) + fi * 2.0) * 0.08;
            float y = 0.28 + fi * 0.09 + wave + (noise(vec3(d.x * 6.0, time * 0.05, fi)) - 0.5) * 0.06;
            float curtain = smoothstep(0.12, 0.0, abs(h - y)) * (0.6 + 0.4 * noise(vec3(d.x * 30.0, d.z * 30.0, time * 0.3)));
            band += curtain * (1.0 - fi * 0.25);
          }
          vec3 ac = mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.3, 1.0), smoothstep(0.3, 0.5, h));
          col += ac * band * aurora * 0.9;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.userData.update = (t, camPos) => {
    uniforms.time.value = t;
    mesh.position.copy(camPos);
  };
  return mesh;
}
