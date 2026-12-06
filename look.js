// Shared "studio" look for the FORMA-6 pages: image-based lighting, soft shadows,
// vignette background, fog-faded floor with a fine grid, bloom on emissive parts,
// MSAA, and a cinema mode (auto-orbit, UI hidden) for recording videos.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
};

const PAL = {
  light: { top: '#f4f6f7', mid: '#dfe4e7', edge: '#b9c1c6', floor: 0xdde2e5, line: 'rgba(40,60,70,0.16)', line2: 'rgba(40,60,70,0.30)', fog: 0xd9dfe2, exposure: 0.85 },
  dark: { top: '#2a3238', mid: '#161b1f', edge: '#07090a', floor: 0x1b2125, line: 'rgba(170,200,210,0.07)', line2: 'rgba(170,200,210,0.15)', fog: 0x13171a, exposure: 0.9 },
};

function vignette(p) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  const lin = g.createLinearGradient(0, 0, 0, 512); lin.addColorStop(0, p.top); lin.addColorStop(1, p.mid);
  g.fillStyle = lin; g.fillRect(0, 0, 512, 512);
  const rad = g.createRadialGradient(256, 230, 120, 256, 256, 420); rad.addColorStop(0, 'rgba(0,0,0,0)'); rad.addColorStop(1, p.edge);
  g.globalAlpha = 0.55; g.fillStyle = rad; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// seeded value-noise layers on a canvas (cheap concrete look)
function rnd(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function concrete(g, W, strength = 1, seed = 11) {
  const R = rnd(seed);
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  for (const [n, a] of [[4, 0.10], [9, 0.08], [22, 0.06], [60, 0.05], [180, 0.05]]) {   // octaves: blotches -> grain
    const t = document.createElement('canvas'); t.width = t.height = n; const tg = t.getContext('2d'); const im = tg.createImageData(n, n);
    for (let i = 0; i < n * n; i++) { const v = R() * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    tg.putImageData(im, 0, 0);
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = a * strength; g.drawImage(t, 0, 0, W, W);
    g.globalCompositeOperation = 'screen'; g.globalAlpha = a * 0.5 * strength; g.drawImage(t, W * 0.37, W * 0.61, W, W); g.drawImage(t, W * 0.37 - W, W * 0.61 - W, W, W);
  }
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 9; i++) {                       // soft stains / tyre marks
    const x = R() * W, y = R() * W, r = W * (0.05 + R() * 0.16);
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(60,55,50,${0.07 * strength})`); gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < W * 3; i++) {                   // aggregate speckles
    const v = R() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${(0.05 + R() * 0.1) * strength})`;
    g.fillRect(R() * W, R() * W, 1 + R() * 1.6, 1 + R() * 1.6);
  }
  g.restore();
}
function roughTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, 512, 512); concrete(g, 512, 2.2, 23);   // polished patches read glossier
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function gridTex(p, cellPx = 256, major = 5) {
  const c = document.createElement('canvas'); c.width = c.height = cellPx * 2;
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  concrete(g, c.width, 1);
  const step = c.width / major;
  g.strokeStyle = p.line; g.lineWidth = 2;
  for (let i = 0; i <= major; i++) { g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, c.height); g.stroke(); g.beginPath(); g.moveTo(0, i * step); g.lineTo(c.width, i * step); g.stroke(); }
  g.strokeStyle = p.line2; g.lineWidth = 4; g.strokeRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/**
 * createStage(cell, opts) -> { renderer, scene, camera, controls, render, sun, floor, setCinema, onTheme }
 * opts: { center:[x,y], camPos:[x,y,z], target:[x,y,z], shadowExtent, gridCell (mm per major tile), floorSize, fogNear, fogFar }
 */
export function createStage(cell, o = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  cell.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.03).texture;

  const camera = new THREE.PerspectiveCamera(34, 1, 10, 40000);
  camera.up.set(0, 0, 1); camera.position.set(...(o.camPos || [980, -820, 640]));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...(o.target || [170, 0, 130])); controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 250; controls.maxDistance = o.maxDistance || 6000; controls.update();

  // lights: soft sky + one shadow-casting key + cool rim; IBL does most of the work
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6d7378, 0.35); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e8, 1.6);
  const ext = o.shadowExtent || 800, ctr = o.center || [120, 0];
  sun.position.set(ctr[0] + 600, ctr[1] - 500, 1500); sun.target.position.set(ctr[0], ctr[1], 0); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.radius = 4; sun.shadow.blurSamples = 16;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 100, far: 5000 });
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.6; scene.add(sun);
  const rim = new THREE.DirectionalLight(0xcfe6ff, 0.9); rim.position.set(ctr[0] - 900, ctr[1] + 900, 700); scene.add(rim);

  // floor
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xdde2e5, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.55 });
  const fs = o.floorSize || 16000, cellMm = o.gridCell || 500;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(fs, fs), floorMat);
  floor.position.set(ctr[0], ctr[1], 0); floor.receiveShadow = true; floor.name = 'floor'; scene.add(floor);

  // post: MSAA render target -> bloom (only bright emissive parts pass the threshold) -> tone map
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.28, 0.12, 2.6); composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const themeCbs = [];
  function applyTheme() {
    const p = PAL[isDark() ? 'dark' : 'light'];
    if (scene.background) scene.background.dispose();
    scene.background = vignette(p);
    scene.fog = new THREE.Fog(p.fog, o.fogNear || 2500, o.fogFar || 7500);
    floorMat.color.set(p.floor);
    if (floorMat.map) floorMat.map.dispose();
    const g = gridTex(p); g.repeat.set(fs / (cellMm * 2), fs / (cellMm * 2)); floorMat.map = g;
    if (!floorMat.roughnessMap) { const r = roughTex(); r.repeat.set(fs / 1700, fs / 1700); floorMat.roughnessMap = r; floorMat.roughness = 1; }
    floorMat.needsUpdate = true;
    renderer.toneMappingExposure = p.exposure;
    hemi.intensity = isDark() ? 0.25 : 0.35;
    for (const f of themeCbs) f(isDark());
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function resize() {
    const w = cell.clientWidth, h = cell.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(cell); resize();

  let cinema = false;
  function setCinema(on) {
    cinema = on; document.body.classList.toggle('cinema', on);
    controls.autoRotate = on; controls.autoRotateSpeed = 0.55;
    if (on) scrollTo(0, 0);              // on narrow screens the page may be scrolled down to the editor
    setTimeout(resize, 30);
  }
  // works at any time, including while a program runs
  document.addEventListener('click', e => { if (e.target.closest('[data-cinema]')) setCinema(!cinema); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && cinema) { setCinema(false); return; }
    const t = e.target, typing = t.closest && t.closest('input, textarea, select, [contenteditable], .CodeMirror');
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'c' || e.key === 'C' || e.key === 'с' || e.key === 'С')) setCinema(!cinema);
  });

  return {
    renderer, scene, camera, controls, sun, floor, bloom,
    render() { controls.update(); composer.render(); },
    setCinema, get cinema() { return cinema; },
    onTheme(f) { themeCbs.push(f); f(isDark()); },
    resize,
  };
}

// Make the robot's LED material actually glow and give the white shell a clear-coat sheen.
export function polishRobot(root) {
  root.traverse(m => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    const mat = m.material; if (!mat || mat.userData.polished) return;
    mat.userData.polished = true;
    if (/led/i.test(mat.name)) { mat.emissive = new THREE.Color(0x19f5c8); mat.emissiveIntensity = 4.5; mat.toneMapped = true; }
    else if (/pearl|white/i.test(mat.name)) { mat.roughness = 0.5; mat.metalness = 0.0; mat.envMapIntensity = 0.7; mat.color.multiplyScalar(0.97); addDetail(mat, 'plastic', { amount: 1.2 }); }
    else if (/steel/i.test(mat.name)) { mat.roughness = 0.42; mat.metalness = 0.8; mat.envMapIntensity = 0.6; addDetail(mat, 'brushed'); }
    else if (/graphite/i.test(mat.name)) { mat.roughness = 0.45; addDetail(mat, 'cast', { amount: 0.6 }); }
    else if (/glass/i.test(mat.name)) { mat.roughness = 0.38; }
  });
}

// ---------------------------------------------------------------------------
// Surface detail without UVs: 3D procedural noise in object space (so it sticks
// to moving parts and keeps a real-world scale in mm), driving color mottling,
// roughness variation and a micro bump. Optional floor grime (world z).
// kinds: powder (powder-coated sheet metal), brushed (aluminium/steel), cast,
//        rubber, wood, cardboard, plastic
const DETAIL_GLSL = /* glsl */`
varying vec3 vDetP; varying float vDetZ;
float dHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float dFbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * dNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
vec3 dBump(vec3 sp, vec3 n, float h){ vec3 dx = dFdx(sp), dy = dFdy(sp); vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1); vec2 dH = vec2(dFdx(h), dFdy(h)); vec3 g = sign(det) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(det) * n - g); }
`;
const DETAIL_KIND = { powder: 0, brushed: 1, cast: 2, rubber: 3, wood: 4, cardboard: 5, plastic: 6 };

export function addDetail(mat, kind = 'powder', o = {}) {
  const k = DETAIL_KIND[kind] ?? 0, amt = o.amount ?? 1, grime = o.grime ?? 0;
  mat.userData.detail = kind;
  mat.customProgramCacheKey = () => `det-${k}-${amt}-${grime}`;
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetP; varying float vDetZ;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vDetP = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        vDetZ = (modelMatrix * vec4(transformed, 1.0)).z;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + DETAIL_GLSL)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        vec3 P = vDetP; float fw = length(fwidth(P)) + 1e-4;
        float cVar = 0.0, rVar = 0.0, h = 0.0; vec3 tint = vec3(1.0);
        #if ${k} == 0
          cVar = (dFbm(P * 0.012) - 0.5) * 0.07;              // slow mottling
          rVar = (dFbm(P * 0.05) - 0.5) * 0.22;               // uneven sheen
          h = dNoise(P * 0.55) * 0.16 * (1.0 - smoothstep(0.6, 2.0, fw * 0.55));   // orange peel
        #elif ${k} == 1
          vec3 Q = P * vec3(0.02, 1.6, 1.6);                   // brushing along local x
          float s = dFbm(Q + vec3(0.0, dNoise(P * 0.01) * 4.0, 0.0));
          cVar = (s - 0.5) * 0.10; rVar = (s - 0.5) * 0.30 + (dFbm(P * 0.02) - 0.5) * 0.15;
          h = s * 0.25 * (1.0 - smoothstep(0.4, 1.5, fw * 1.6));
        #elif ${k} == 2
          float s = dFbm(P * 0.35);
          cVar = (s - 0.5) * 0.10; rVar = (s - 0.5) * 0.25; h = s * 0.6 * (1.0 - smoothstep(0.6, 2.0, fw * 0.35));
        #elif ${k} == 3
          float s = dNoise(P * 0.9);
          cVar = (dFbm(P * 0.03) - 0.5) * 0.12; rVar = (s - 0.5) * 0.1; h = s * 0.3 * (1.0 - smoothstep(0.6, 2.0, fw * 0.9));
        #elif ${k} == 4
          float g = P.y * 0.09 + P.z * 0.06 + dFbm(P * vec3(0.004, 0.03, 0.03)) * 3.5;
          float ring = smoothstep(0.35, 1.0, abs(fract(g) * 2.0 - 1.0)) * (0.6 + 0.4 * dNoise(P * vec3(0.02, 0.4, 0.4)));
          float knot = smoothstep(0.62, 0.8, dFbm(P * 0.02 + 3.0));
          tint = mix(vec3(1.04, 1.02, 0.98), vec3(0.80, 0.68, 0.54), ring * 0.45 + knot * 0.5);
          cVar = (dFbm(P * 0.004) - 0.5) * 0.18; rVar = ring * 0.08; h = ring * 0.12;
        #elif ${k} == 5
          float fib = dNoise(P * vec3(0.25, 2.5, 2.5)) * 0.6 + dNoise(P * 1.3) * 0.4;
          cVar = (dFbm(P * 0.02) - 0.5) * 0.16 + (fib - 0.5) * 0.06; rVar = (fib - 0.5) * 0.1;
          h = fib * 0.25 * (1.0 - smoothstep(0.6, 2.0, fw * 1.3));
        #else
          cVar = (dFbm(P * 0.02) - 0.5) * 0.05; rVar = (dFbm(P * 0.08) - 0.5) * 0.12;
          h = dNoise(P * 0.8) * 0.06 * (1.0 - smoothstep(0.6, 2.0, fw * 0.8));
        #endif
        cVar *= ${amt.toFixed(3)}; rVar *= ${amt.toFixed(3)}; h *= ${amt.toFixed(3)};
        float grime = ${grime.toFixed(3)} * (1.0 - smoothstep(0.0, 140.0, vDetZ)) * (0.55 + 0.45 * dFbm(P * 0.03 + 7.0));`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= tint * (1.0 + cVar);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.58, 0.52), grime);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + rVar + grime * 0.3, 0.04, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = dBump(-vViewPosition, normal, h);`);
  };
  mat.needsUpdate = true;
  return mat;
}
