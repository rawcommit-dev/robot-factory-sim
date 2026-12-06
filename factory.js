// FORMA-6 Factory: several robots, a linear rail, CNC machines, conveyors, vision, trays,
// pallets and bins on one floor; drag & drop layout builder; scripted in JS or Python.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createStage, polishRobot, addDetail } from './look.js';

const K = window.Kin, R = K.ROBOT, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap180 = a => { a = ((a + 180) % 360 + 360) % 360 - 180; return a; };

// ================= UI basics =================
const logEl = $('log');
let simTime = 0;
function log(msg, cls = '') {
  const line = document.createElement('div'); if (cls) line.className = cls;
  const t = document.createElement('span'); t.className = 't'; t.textContent = simTime.toFixed(2).padStart(7) + ' s  ';
  line.append(t, document.createTextNode(msg)); logEl.append(line);
  while (logEl.childElementCount > 400) logEl.firstChild.remove();
  logEl.scrollTop = logEl.scrollHeight;
}
function setState(txt, kind) { $('stateTxt').textContent = txt; $('dot').className = 'dot ' + (kind || ''); }
function showFault(msg) { const f = $('fault'); f.textContent = msg; f.classList.toggle('on', !!msg); }
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 't-' + b.dataset.t));
  if (b.dataset.t === 'script') editor.refresh();
  buildMode = b.dataset.t === 'build'; if (!buildMode) select(null);
}));

// ================= stage =================
const cell = $('cell');
const stage = createStage(cell, { center: [0, 0], camPos: [1250, -1650, 1250], target: [0, 0, 80], shadowExtent: 1300, gridCell: 500, fogNear: 4200, fogFar: 11000, maxDistance: 7000 });
const { scene, camera, controls, renderer } = stage;
$('cinema').addEventListener('click', () => stage.setCinema(!stage.cinema));
const labelR = new CSS2DRenderer(); labelR.domElement.className = 'labels'; cell.append(labelR.domElement);
new ResizeObserver(() => labelR.setSize(cell.clientWidth, cell.clientHeight)).observe(cell);
let labelsOn = true;
$('labels').addEventListener('click', e => { labelsOn = !labelsOn; labelR.domElement.style.display = labelsOn ? '' : 'none'; e.currentTarget.setAttribute('aria-pressed', labelsOn); });

// ================= materials & geometry helpers =================
const M = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0xdfe3e6, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6, envMapIntensity: 0.6 }),
  paint2: new THREE.MeshPhysicalMaterial({ color: 0xc3c9ce, roughness: 0.6, clearcoat: 0.1, clearcoatRoughness: 0.6, envMapIntensity: 0.6 }),
  graphite: new THREE.MeshStandardMaterial({ color: 0x23282c, roughness: 0.5, metalness: 0.15 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.6 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xa9b0b6, roughness: 0.55, metalness: 0.7, envMapIntensity: 0.6 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x858e95, roughness: 0.45, metalness: 0.8, envMapIntensity: 0.6 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1b1e21, roughness: 0.92 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.45 }),
  teal: new THREE.MeshStandardMaterial({ color: 0x0d8f84, roughness: 0.4 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x8fa9b5, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 0.35, side: THREE.DoubleSide }),
  wood: new THREE.MeshStandardMaterial({ color: 0xc89b63, roughness: 0.82 }),
  floorMark: new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.55, depthWrite: false }),
};
// surface detail: powder-coated sheet metal, brushed alu, cast frames, grime near the floor
addDetail(M.paint, 'powder', { grime: 0.55 }); addDetail(M.paint2, 'powder', { grime: 0.6 });
addDetail(M.graphite, 'cast', { grime: 0.5 }); addDetail(M.dark, 'cast', { amount: 0.6, grime: 0.4 });
addDetail(M.alu, 'brushed'); addDetail(M.steel, 'brushed', { grime: 0.35 });
addDetail(M.rubber, 'rubber'); addDetail(M.yellow, 'powder', { amount: 1.3, grime: 0.7 }); addDetail(M.teal, 'powder');
M.wood.color.set(0xd2a874); addDetail(M.wood, 'wood', { grime: 0.4 });
const led = (hex, i = 7) => new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: i, roughness: 0.4 });
const LED_OFF = new THREE.MeshStandardMaterial({ color: 0x2b3135, roughness: 0.4 });
function shadowed(m) { m.castShadow = m.receiveShadow = true; return m; }
function rbox(w, d, h, r, mat, x = 0, y = 0, z0 = 0, parent) {
  const rr = Math.max(0.01, Math.min(r, w / 2 - 0.01, d / 2 - 0.01, h / 2 - 0.01));
  const m = shadowed(new THREE.Mesh(new RoundedBoxGeometry(w, d, h, 3, rr), mat)); m.position.set(x, y, z0 + h / 2); if (parent) parent.add(m); return m;
}
function bx(w, d, h, mat, x = 0, y = 0, z0 = 0, parent) { const m = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat)); m.position.set(x, y, z0 + h / 2); if (parent) parent.add(m); return m; }
function cy(r, h, mat, x = 0, y = 0, z0 = 0, parent, segs = 40, axis = 'z') {
  const g = new THREE.CylinderGeometry(r, r, h, segs);
  if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  const m = shadowed(new THREE.Mesh(g, mat));
  if (axis === 'z') m.position.set(x, y, z0 + h / 2); else m.position.set(x, y, z0);
  if (parent) parent.add(m); return m;
}
function stackLight(parent, x, y, z0) {
  const g = new THREE.Group(); g.position.set(x, y, z0); parent.add(g);
  cy(4, 30, M.alu, 0, 0, 0, g, 16);
  const cols = [0x22c55e, 0xf59e0b, 0xef4444], segs = [];
  cols.forEach((c, i) => { const m = cy(9, 14, LED_OFF, 0, 0, 30 + i * 15, g, 24); segs.push({ m, on: led(c, 9) }); });
  cy(9.5, 3, M.graphite, 0, 0, 75, g, 24);
  return { set(state) { segs.forEach((s, i) => s.m.material = (state === 'green' && i === 0) || (state === 'amber' && i === 1) || (state === 'red' && i === 2) ? s.on : LED_OFF); } };
}
function dashedRing(parent, r, w = 4, n = 72) {
  for (let i = 0; i < n; i += 2) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.RingGeometry(r - w / 2, r + w / 2, 6, 1, a0, a1 - a0), M.floorMark); m.position.z = 0.6; m.renderOrder = 1; parent.add(m);
  }
}
function dashedStadium(parent, len, r, w = 4) {
  const n = Math.round(len / 40);
  for (const side of [-1, 1]) for (let i = 0; i < n; i += 2) { const m = new THREE.Mesh(new THREE.PlaneGeometry(len / n, w), M.floorMark); m.position.set(-len / 2 + (i + 0.5) * len / n, side * r, 0.6); parent.add(m); }
  for (const side of [-1, 1]) for (let i = 0; i < 36; i += 2) {
    const a0 = -Math.PI / 2 + (i / 36) * Math.PI, a1 = a0 + Math.PI / 36;
    const m = new THREE.Mesh(new THREE.RingGeometry(r - w / 2, r + w / 2, 4, 1, side > 0 ? a0 : a0 + Math.PI, a1 - a0), M.floorMark); m.position.set(side * len / 2, 0, 0.6); parent.add(m);
  }
}

// ================= parts =================
const PART_TYPES = {
  blank: { label: 'aluminium blank', shape: 'cyl', size: [40, 40, 30], mass: 0.1 },
  housing: { label: 'housing', shape: 'box', size: [40, 40, 24], mass: 0.05 },
  cap: { label: 'cap', shape: 'cyl', size: [30, 30, 20], mass: 0.02 },
  base: { label: 'base plate', shape: 'box', size: [50, 50, 20], mass: 0.08 },
  box: { label: 'carton', shape: 'box', size: [56, 40, 30], mass: 0.15 },
  product: { label: 'finished product', shape: 'box', size: [50, 50, 64], mass: 0.15, virtual: true },
};
const PM = {
  blank: new THREE.MeshStandardMaterial({ color: 0xa9b1b8, roughness: 0.48, metalness: 0.85 }),
  machined: new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.3, metalness: 0.9, envMapIntensity: 0.7 }),
  housing: new THREE.MeshPhysicalMaterial({ color: 0x2f6fd6, roughness: 0.5, clearcoat: 0.15 }),
  cap: new THREE.MeshPhysicalMaterial({ color: 0xf47230, roughness: 0.5, clearcoat: 0.15 }),
  base: new THREE.MeshStandardMaterial({ color: 0x59646d, roughness: 0.4, metalness: 0.5 }),
  box: new THREE.MeshStandardMaterial({ color: 0xbf9160, roughness: 0.92 }),
  tape: new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.6 }),
  hole: new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.7 }),
};
addDetail(PM.blank, 'cast', { amount: 0.8 }); addDetail(PM.machined, 'brushed', { amount: 0.5 });
addDetail(PM.housing, 'plastic'); addDetail(PM.cap, 'plastic'); addDetail(PM.base, 'cast', { amount: 0.7 });
addDetail(PM.box, 'cardboard'); addDetail(PM.tape, 'plastic', { amount: 0.6 });
function partGeo(t) {
  const [sx, sy, sz] = t.size;
  if (t.shape === 'cyl') {
    const r = sx / 2, c = Math.min(1.6, r * 0.1);
    const g = new THREE.LatheGeometry([[0, 0], [r - c, 0], [r, c], [r, sz - c], [r - c, sz], [0, sz]].map(([a, b]) => new THREE.Vector2(a, b)), 48);
    g.rotateX(Math.PI / 2); g.translate(0, 0, -sz / 2); return g;
  }
  return new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(2.5, sz / 4));
}
let parts = [], partSeq = 0, rng = mulberry(7);
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
class Part {
  constructor(type) {
    const t = PART_TYPES[type];
    this.id = ++partSeq; this.type = type; this.name = type + this.id; this.shape = t.shape; this.size = t.size.slice(); this.mass = t.mass;
    this.state = type === 'blank' ? 'raw' : 'ok'; this.defect = type === 'blank' && rng() < 0.12;
    this.mesh = shadowed(new THREE.Mesh(partGeo(t), PM[type])); this.mesh.userData.part = this;
    if (type === 'box') { const tp = bx(this.size[0] + 0.4, 12, 0.8, PM.tape, 0, 0, this.size[2] / 2 - 0.2, this.mesh); tp.castShadow = false; }
    if (type === 'base') for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cy(3, 0.6, PM.hole, a * 17, b * 17, this.size[2] / 2 - 0.3, this.mesh, 16);
    this.on = null; this.held = null; this.falling = false; this.vz = 0; this.settle = 0;
    scene.add(this.mesh); parts.push(this);
  }
  pose() {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(); this.mesh.getWorldPosition(p); this.mesh.getWorldQuaternion(q);
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(ax.y, ax.x) * R2D };
  }
  info() {
    const P = this.pose(), r2 = v => +v.toFixed(2);
    return { id: this.id, name: this.name, type: this.type, state: this.state, x: r2(P.x), y: r2(P.y), z: r2(P.z), top: r2(P.z + this.size[2] / 2), bottom: r2(P.z - this.size[2] / 2), yaw: r2(P.yaw), size: { x: this.size[0], y: this.size[1], z: this.size[2] }, stack: this.stack().map(p => p.type) };
  }
  stack() { const out = []; this.mesh.traverse(o => { if (o.userData.part && o.userData.part !== this) out.push(o.userData.part); }); return out; }
  totalMass() { return this.mass + this.stack().reduce((a, p) => a + p.mass, 0); }
  setMachined() {
    this.state = 'machined'; this.mesh.material = PM.machined;
    const [sx, , sz] = this.size;
    cy(sx * 0.18, 1, PM.hole, 0, 0, sz / 2 - 0.6, this.mesh, 32);
    const tor = shadowed(new THREE.Mesh(new THREE.TorusGeometry(sx / 2, 1.1, 8, 48), PM.hole)); tor.position.z = sz * 0.12; this.mesh.add(tor);
  }
}
const carried = p => { let o = p.mesh.parent; while (o) { if (o.userData.isTool) return true; o = o.parent; } return false; };
const isDesc = (p, anc) => { let o = p.mesh.parent; while (o) { if (o === anc.mesh) return true; o = o.parent; } return false; };
function detach(p) {
  if (p.on instanceof Part) scene.attach(p.mesh);
  else if (p.on && p.on.release) p.on.release(p);
  p.on = null;
}
function removePart(p) {
  detach(p);
  const all = [p, ...p.stack()];
  for (const q of all) { q.mesh.removeFromParent(); q.removed = true; }
  parts = parts.filter(q => !all.includes(q));
}
function spawnPart(type, x, y, zBottom, yaw = 0) {
  const p = new Part(type); p.mesh.position.set(x, y, zBottom + p.size[2] / 2); p.mesh.rotation.z = yaw * D2R; return p;
}
function resolvePart(ref) {
  if (ref instanceof Part) return ref;
  const id = typeof ref === 'object' && ref ? ref.id : ref;
  const p = parts.find(q => q.id === id || q.name === id);
  if (!p) throw new Error('Unknown part: ' + JSON.stringify(ref && ref.name || ref));
  return p;
}

// geometry tests
function inRect(px, py, r) { const c = Math.cos(-r.yaw * D2R), s = Math.sin(-r.yaw * D2R), dx = px - r.x, dy = py - r.y; return Math.abs(dx * c - dy * s) <= r.hx && Math.abs(dx * s + dy * c) <= r.hy; }
function inSolid(pt, b, m = 0) {
  if (pt[2] < b.z0 - m || pt[2] > b.z1 + m) return false;
  const c = Math.cos(-b.yaw * D2R), s = Math.sin(-b.yaw * D2R), dx = pt[0] - b.x, dy = pt[1] - b.y;
  return Math.abs(dx * c - dy * s) <= b.hx + m && Math.abs(dx * s + dy * c) <= b.hy + m;
}
function insidePart(o, pt, m = 0) {
  const P = o.pose(), c = Math.cos(-P.yaw * D2R), s = Math.sin(-P.yaw * D2R);
  const dx = pt[0] - P.x, dy = pt[1] - P.y, lx = dx * c - dy * s, ly = dx * s + dy * c, lz = pt[2] - P.z;
  const [sx, sy, sz] = o.size;
  if (Math.abs(lz) > sz / 2 + m) return false;
  if (o.shape === 'cyl') return Math.hypot(lx, ly) <= sx / 2 + m;
  return Math.abs(lx) <= sx / 2 + m && Math.abs(ly) <= sy / 2 + m;
}
function corners(o, P = o.pose()) {
  const c = Math.cos(P.yaw * D2R), s = Math.sin(P.yaw * D2R), [sx, sy] = o.size;
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [P.x + c * a * sx / 2 - s * b * sy / 2, P.y + s * a * sx / 2 + c * b * sy / 2]);
}
function overlap2d(a, b) {
  const A = corners(a), B = corners(b);
  for (const poly of [A, B]) for (let i = 0; i < 4; i++) {
    const p = poly[i], n = poly[(i + 1) % 4], ax = [-(n[1] - p[1]), n[0] - p[0]];
    const pr = P => P.map(v => v[0] * ax[0] + v[1] * ax[1]); const a1 = pr(A), b1 = pr(B);
    if (Math.max(...a1) < Math.min(...b1) - 0.01 || Math.max(...b1) < Math.min(...a1) - 0.01) return false;
  }
  return true;
}
function segDist(p1, q1, p2, q2) {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]], d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]], r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r); let s, t;
  if (a < 1e-9 && e < 1e-9) return Math.sqrt(dot(r, r));
  if (a < 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else { const c = dot(d1, r); if (e < 1e-9) { t = 0; s = clamp(-c / a, 0, 1); } else { const b = dot(d1, d2), den = a * e - b * b; s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); } } }
  const c1 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s], c2 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  return Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);
}

// ================= async plumbing: every await in a script is a "pending" we can cancel =================
const pending = new Set();
let waiters = [];
function defer() { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); const h = { res: v => { pending.delete(h); res(v); }, rej: e => { pending.delete(h); rej(e); } }; pending.add(h); return [p, h]; }
function waitUntil(pred) { guard(); const v = pred(); if (v) return Promise.resolve(v); const [p, h] = defer(); waiters.push({ pred, h }); p.catch(() => {}); return p; }
function abortAll(err) { waiters = []; for (const r of robots) r.task = null; for (const h of [...pending]) h.rej(err); }
let running = false, stopFlag = false, faulted = false;
class Stop extends Error { constructor() { super('Stopped'); this.code = 'STOP'; } }
function guard() { if (stopFlag) throw new Stop(); if (faulted) throw new Error('Cell is in protective stop'); }
function fault(msg) {
  if (faulted) return;
  faulted = true; showFault('Protective stop: ' + msg); setState('Fault', 'err'); log('FAULT: ' + msg, 'e');
  for (const it of items) it.light && it.light.set('red');
  abortAll(new Error(msg));
}

// ================= robot =================
let template = null;
const LINKS = ['link0', 'link1', 'link2', 'link3', 'link4', 'link5', 'link6', 'finger_l', 'finger_r'];
let robots = [];
class Robot {
  constructor(name, item) {
    this.name = name; this.item = item; this.q = R.home.slice(); this.gw = 40; this.task = null; this.held = null; this.heldOff = 0; this.heldYaw = 0; this.busyT = 0;
    this.mount = new THREE.Group();
    const J = this.J = [];
    J[0] = new THREE.Group(); this.mount.add(J[0]);
    J[1] = new THREE.Group(); J[1].position.set(0, 0, R.D1); J[0].add(J[1]);
    J[2] = new THREE.Group(); J[2].position.set(0, 0, R.L2); J[1].add(J[2]);
    J[3] = new THREE.Group(); J[3].position.set(R.A4, 0, 0); J[2].add(J[3]);
    J[4] = new THREE.Group(); J[4].position.set(R.L3 - R.A4, 0, 0); J[3].add(J[4]);
    J[5] = new THREE.Group(); J[4].add(J[5]); J[5].userData.isTool = true;
    this.fL = new THREE.Group(); this.fR = new THREE.Group(); J[5].add(this.fL, this.fR);
    this.parents = { link0: this.mount, link1: J[0], link2: J[1], link3: J[2], link4: J[3], link5: J[4], link6: J[5], finger_l: this.fL, finger_r: this.fR };
    if (template) this.attachModel();
    this.apply(); robots.push(this);
  }
  attachModel() {
    for (const [name, parent] of Object.entries(this.parents)) {
      const node = template.getObjectByName(name); if (!node) continue;
      const c = node.clone(); const drop = []; c.traverse(o => { if (o !== c && LINKS.includes(o.name)) drop.push(o); }); drop.forEach(o => o.removeFromParent());
      c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
      const holder = new THREE.Group(); holder.rotation.x = Math.PI / 2; holder.scale.setScalar(1000); holder.add(c); parent.add(holder);
      holder.traverse(o => { if (o.isMesh) o.userData.item = this.item; });
    }
  }
  apply() {
    const q = this.q, J = this.J;
    J[0].rotation.z = q[0] * D2R; J[1].rotation.y = q[1] * D2R; J[2].rotation.y = q[2] * D2R;
    J[3].rotation.x = q[3] * D2R; J[4].rotation.y = q[4] * D2R; J[5].rotation.x = q[5] * D2R;
    this.fL.position.y = this.gw / 2; this.fR.position.y = -this.gw / 2;
  }
  base() { this.mount.updateWorldMatrix(true, false); const e = this.mount.matrixWorld.elements; return { x: e[12], y: e[13], z: e[14], yaw: Math.atan2(e[1], e[0]) * R2D }; }
  toLocal(p) {
    const b = this.base(), c = Math.cos(-b.yaw * D2R), s = Math.sin(-b.yaw * D2R), dx = p.x - b.x, dy = p.y - b.y;
    return { x: dx * c - dy * s, y: dx * s + dy * c, z: p.z - b.z, rx: p.rx ?? 180, ry: p.ry ?? 0, rz: wrap180((p.rz ?? 0) - b.yaw) };
  }
  ptW(v, b = this.base()) { const c = Math.cos(b.yaw * D2R), s = Math.sin(b.yaw * D2R); return [b.x + c * v[0] - s * v[1], b.y + s * v[0] + c * v[1], b.z + v[2]]; }
  poseW(l) { const b = this.base(), p = this.ptW([l.x, l.y, l.z], b); return { x: p[0], y: p[1], z: p[2], rx: l.rx, ry: l.ry, rz: wrap180(l.rz + b.yaw) }; }
  // ---- motion primitives ----
  run(t) { guard(); if (this.task) throw new Error(this.name + ' is busy: await the previous command first'); const [p, h] = defer(); this.task = Object.assign(t, { t: 0, h }); return p; }
  joints(target) {
    if (Array.isArray(target)) { if (target.length !== 6) throw new Error(this.name + '.moveJ: 6 joint angles required'); return target.map(Number); }
    const l = this.toLocal(target), s = K.ik(l, this.q);
    if (!s) throw new K.MotionError('REACH', `${this.name}: pose out of reach (x ${(+target.x).toFixed(0)}, y ${(+target.y).toFixed(0)}, z ${(+target.z).toFixed(0)})`);
    return s;
  }
  moveJ(target, opt = {}) { guard(); return this.run({ kind: 'move', plan: K.planJoint(this.q, this.joints(target), opt) }); }
  moveL(pose, opt = {}) { guard(); return this.moveLocal(this.toLocal(pose), opt); }
  moveLocal(l, opt = {}) { guard(); return this.run({ kind: 'move', plan: K.planLinear(this.q, l, opt) }); }
  moveRel(d = {}, opt = {}) { const p = this.poseW(K.fk(this.q)); return this.moveL({ x: p.x + (d.dx || 0), y: p.y + (d.dy || 0), z: p.z + (d.dz || 0), rx: p.rx, ry: p.ry, rz: p.rz + (d.drz || 0) }, opt); }
  home(opt) { return this.moveJ(R.home, opt); }
  open(width = R.gripper.max) {
    guard(); width = clamp(width, R.gripper.min, R.gripper.max);
    const h = this.held;
    if (h) { scene.attach(h.mesh); const P = h.pose(); h.mesh.rotation.set(0, 0, P.yaw * D2R); h.held = null; h.falling = true; h.vz = 0; this.held = null; }
    return this.run({ kind: 'grip', target: width });
  }
  close() {
    guard();
    const f = K.fkFrames(this.q), F6 = f.F[5], b = this.base(), tcp = this.ptW(f.tcp, b);
    const uL = [F6.R[1], F6.R[4], F6.R[7]], c = Math.cos(b.yaw * D2R), s = Math.sin(b.yaw * D2R);
    const u = [c * uL[0] - s * uL[1], s * uL[0] + c * uL[1], uL[2]];
    let target = 0, obj = null;
    for (const o of parts) {
      if (carried(o) || o.falling || !insidePart(o, tcp, 1)) continue;
      const ext = gripExtent(o, u);
      if (ext < this.gw - 0.3) { target = ext; obj = o; }
    }
    return this.run({ kind: 'grip', target, obj });
  }
  railTo(pos, opt = {}) {
    guard(); const rail = this.item.type === 'railrobot' ? this.item : null;
    if (!rail) throw new Error(this.name + ' is not on a rail');
    const s1 = clamp(+pos, -rail.travel, rail.travel), s0 = rail.s, d = Math.abs(s1 - s0);
    if (d < 0.05) return Promise.resolve();
    const v = clamp(opt.speed || 450, 1, 600), a = 1200, ta = v / a;
    const T = d > v * ta ? d / v + ta : 2 * Math.sqrt(d / a);
    return this.run({ kind: 'rail', rail, s0, s1, T, v, a });
  }
  // ---- high-level skills ----
  async retreat(j1 = 0) {
    const L = K.fk(this.q), tuck = R.home.slice(); tuck[0] = clamp(j1, -165, 165);
    const T = K.fk(tuck);
    if (Math.hypot(L.x - T.x, L.y - T.y, L.z - T.z) < 5) return;
    const r = Math.hypot(L.x, L.y), zs = Math.max(L.z, 215);
    if (r > 190) {
      if (zs - L.z > 1) await this.moveLocal({ ...L, z: zs }, { speed: 180 });
      const k = 170 / r; await this.moveLocal({ ...L, x: L.x * k, y: L.y * k, z: zs }, { speed: 220 });
    }
    await this.moveJ(tuck);
  }
  // swing at a short reach first, then extend: avoids sweeping the tool through nearby machines
  async approach(p, opt = {}) {
    const l = this.toLocal(p), phi = Math.atan2(l.y, l.x) * R2D;
    if (Math.abs(wrap180(phi - this.q[0])) > 20) await this.retreat(phi);
    await this.moveJ(p, opt);
  }
  async near(target) {
    guard(); const rail = this.item.type === 'railrobot' ? this.item : null; if (!rail) return;
    const s = rail.railPosFor(target);
    if (Math.abs(s - rail.s) < 3) return;
    await this.retreat(0); await this.railTo(s);
  }
  pickRz(o) {
    const P = o.pose(), b = this.base(), cands = [], top = P.z + o.size[2] / 2, d = Math.max(4, Math.min(12, o.size[2] - 14));
    const solids = items.flatMap(it => it.solids());
    for (let k = -2; k <= 2; k++) {
      const rz = wrap180(P.yaw + 90 * k), l = this.toLocal({ x: P.x, y: P.y, z: top - d, rz }), sol = K.ik(l, this.q); if (!sol) continue;
      const F6 = K.fkFrames(sol).F[5], c = Math.cos(b.yaw * D2R), s = Math.sin(b.yaw * D2R), uL = [F6.R[1], F6.R[4], F6.R[7]];
      const ext = gripExtent(o, [c * uL[0] - s * uL[1], s * uL[0] + c * uL[1], uL[2]]), w = Math.min(R.gripper.max, ext + 20);
      const L6 = v => { const r = F6.R, p = F6.p; return this.ptW([p[0] + r[0] * v[0] + r[1] * v[1] + r[2] * v[2], p[1] + r[3] * v[0] + r[4] * v[1] + r[5] * v[2], p[2] + r[6] * v[0] + r[7] * v[1] + r[8] * v[2]], b); };
      const tips = [L6([R.D6 + 102, w / 2 + 6, 0]), L6([R.D6 + 102, -w / 2 - 6, 0]), L6([R.D6 + 96, w / 2 + 6, 0]), L6([R.D6 + 96, -w / 2 - 6, 0])];
      let clash = 0;
      for (const q of parts) if (q !== o && !carried(q) && !q.falling && !isDesc(q, o) && tips.some(t => insidePart(q, t, 3))) clash++;
      for (const so of solids) if (tips.some(t => inSolid(t, so, 2))) clash++;
      const dq = sol.reduce((a, v, i) => a + Math.abs(v - this.q[i]), 0);
      cands.push({ rz, ext, dq, clash });
    }
    cands.sort((a, b2) => (a.clash - b2.clash) || (Math.round(a.ext) - Math.round(b2.ext)) || a.dq - b2.dq);
    if (!cands.length) throw new K.MotionError('REACH', `${this.name}: ${o.name} is out of reach`);
    return cands[0];
  }
  async pick(ref, opt = {}) {
    guard(); if (this.held) throw new Error(`${this.name}: already holding ${this.held.name}`);
    const o = resolvePart(ref), P = o.pose(), top = P.z + o.size[2] / 2, d = Math.max(4, Math.min(12, o.size[2] - 14));
    const { rz, ext } = this.pickRz(o);
    if (ext > R.gripper.max - 2) throw new Error(`${this.name}: ${o.name} is too wide for the gripper (${ext.toFixed(0)} mm)`);
    if (this.gw < ext + 8) await this.open(Math.min(R.gripper.max, ext + 20));
    await this.approach({ x: P.x, y: P.y, z: top + 80, rz }, { speed: opt.speed || 100 });
    await this.moveL({ x: P.x, y: P.y, z: top - d, rz }, { speed: 90 });
    const g = await this.close();
    if (!g.holding) throw new Error(`${this.name}: failed to grasp ${o.name}`);
    await this.moveL({ x: P.x, y: P.y, z: top + 80, rz }, { speed: 160 });
    return o.info();
  }
  placeTarget(t) {
    if (t && t.id != null && t.top != null) {   // a part: place on top of its stack
      const o = resolvePart(t); let best = null;
      for (const q of [o, ...o.stack()]) { const P = q.pose(), top = P.z + q.size[2] / 2; if (!best || top > best.z) best = { x: P.x, y: P.y, z: top, rz: P.yaw }; }
      return best;
    }
    return t;
  }
  toolRzFor(t) {
    const cur = this.poseW(K.fk(this.q)).rz, h = this.held;
    if (t.rz == null || h.shape === 'cyl') return cur;
    const step = h.size[0] === h.size[1] ? 90 : 180;
    let best = null;
    for (let k = -4; k <= 4; k++) { const rz = wrap180(t.rz - this.heldYaw + k * step), d = Math.abs(wrap180(rz - cur)); if (!best || d < best.d) best = { rz, d }; }
    return best.rz;
  }
  async place(target, opt = {}) {
    guard(); if (!this.held) throw new Error(`${this.name}: nothing to place`);
    const t = this.placeTarget(target), rz = this.toolRzFor(t), z = t.z + 0.5 + this.heldOff;
    await this.approach({ x: t.x, y: t.y, z: z + 80, rz }, { speed: opt.speed || 100 });
    await this.moveL({ x: t.x, y: t.y, z, rz }, { speed: 70 });
    await this.open(Math.min(R.gripper.max, this.gw + 12));
    await this.moveL({ x: t.x, y: t.y, z: z + 80, rz }, { speed: 160 });
  }
  async drop(target, opt = {}) {
    guard(); if (!this.held) throw new Error(`${this.name}: nothing to drop`);
    const t = this.placeTarget(target), rz = this.toolRzFor(t), z = t.z + 10 + this.heldOff;
    await this.approach({ x: t.x, y: t.y, z: z + 40, rz }, { speed: opt.speed || 100 });
    await this.moveL({ x: t.x, y: t.y, z, rz }, { speed: 100 });
    await this.open(R.gripper.max);
    await this.moveL({ x: t.x, y: t.y, z: z + 60, rz }, { speed: 160 });
  }
  // ---- per tick ----
  step(dt) {
    const t = this.task; if (!t) return;
    t.t += dt; this.busyT += dt;
    if (t.kind === 'move') {
      this.q = t.plan.at(Math.min(t.t, t.plan.T)); this.apply();
      if (t.t >= t.plan.T) { this.task = null; t.h.res(); }
    } else if (t.kind === 'rail') {
      const { s0, s1, T, v, a } = t, d = Math.abs(s1 - s0), dir = Math.sign(s1 - s0), tt = Math.min(t.t, T);
      const ta = Math.min(v / a, T / 2), vp = a * ta;
      const x = tt < ta ? 0.5 * a * tt * tt : tt < T - ta ? 0.5 * a * ta * ta + vp * (tt - ta) : d - 0.5 * a * (T - tt) ** 2;
      t.rail.setS(s0 + dir * Math.min(d, x));
      if (t.t >= T) { t.rail.setS(s1); this.task = null; t.h.res(); }
    } else if (t.kind === 'grip') {
      const dir = Math.sign(t.target - this.gw), st = R.gripper.speed * dt;
      this.gw = Math.abs(t.target - this.gw) <= st ? t.target : this.gw + dir * st; this.apply();
      if (this.gw === t.target) {
        if (t.obj) {
          const o = t.obj; detach(o); this.J[5].attach(o.mesh); o.held = this; this.held = o;
          const tcp = this.poseW(K.fk(this.q)), P = o.pose();
          this.heldOff = tcp.z - (P.z - o.size[2] / 2); this.heldYaw = wrap180(P.yaw - tcp.rz);
        }
        this.task = null; t.h.res({ width: +this.gw.toFixed(1), holding: !!t.obj });
      }
    }
  }
  probe() {
    const f = K.fkFrames(this.q), F6 = f.F[5], b = this.base();
    const L6 = v => { const r = F6.R, p = F6.p; return [p[0] + r[0] * v[0] + r[1] * v[1] + r[2] * v[2], p[1] + r[3] * v[0] + r[4] * v[1] + r[5] * v[2], p[2] + r[6] * v[0] + r[7] * v[1] + r[8] * v[2]]; };
    const tipsL = [L6([R.D6 + 102, this.gw / 2 + 6, 0]), L6([R.D6 + 102, -this.gw / 2 - 6, 0])];
    const bodyL = []; for (const y of [-40, 0, 40]) for (const z of [-22, 22]) bodyL.push(L6([R.D6 + 44, y, z]));
    const mid = [(f.F[2].p[0] + f.F[4].p[0]) / 2, (f.F[2].p[1] + f.F[4].p[1]) / 2, (f.F[2].p[2] + f.F[4].p[2]) / 2];
    const W = v => this.ptW(v, b);
    return { b, f, tool: [...tipsL, ...bodyL, f.flange].map(W), arm: [f.F[2].p, f.F[3].p, f.F[4].p, mid].map(W), local: { body: bodyL, f },
      chain: [[b.x, b.y, b.z], W(f.F[1].p), W(f.F[2].p), W(f.F[4].p), W(f.tcp)] };
  }
  collide(pr, solids) {
    const { tool, arm, local } = pr;
    if (tool.some(p => p[2] < 0.5) || arm.some(p => p[2] < 25)) return 'the floor';
    for (const p of [local.f.F[4].p, local.f.flange, ...local.body]) if (Math.hypot(p[0], p[1]) < 80 && p[2] < 200) { window.__hit = { kind: 'base', p, q: this.q.slice(), task: this.task && this.task.kind, held: this.held && this.held.name }; return 'its own base'; }
    for (const s of solids) {
      for (const [i, p] of tool.entries()) if (inSolid(p, s, 1)) { window.__hit = { kind: 'tool' + i, p, s, q: this.q.slice() }; return s.name; }
      for (const [i, p] of arm.entries()) if (inSolid(p, s, 28)) { window.__hit = { kind: 'arm' + i, p, s, q: this.q.slice() }; return s.name; }
    }
    for (const o of parts) {
      if (o.falling || carried(o)) continue;
      for (const [i, p] of tool.entries()) if (insidePart(o, p, -0.5)) { window.__hit = { kind: 'toolpart' + i, p, o: o.info(), q: this.q.slice(), gw: this.gw, task: this.task && this.task.kind }; return o.name; }
    }
    const h = this.held;
    if (h) {
      const P = h.pose(), bottom = P.z - h.size[2] / 2, pts = [...corners(h, P).map(c => [c[0], c[1], bottom]), [P.x, P.y, bottom]];
      if (bottom < -0.5) return `the floor (held ${h.name})`;
      for (const s of solids) for (const p of pts) if (inSolid(p, s, -0.5)) return `${s.name} (held ${h.name})`;
      for (const o of parts) {
        if (o === h || o.falling || carried(o) || isDesc(o, h)) continue;
        const Q = o.pose(), top = Q.z + o.size[2] / 2;
        if (overlap2d(h, o) && bottom < top - 1 && P.z + h.size[2] / 2 > Q.z - o.size[2] / 2) { window.__hit = { kind: 'held', h: h.info(), o: o.info() }; return `${o.name} (held ${h.name})`; }
      }
    }
    return null;
  }
  api() {
    const r = this, a = {
      name: r.name,
      moveJ: (t, o) => r.moveJ(t, o || {}), moveL: (p, o) => r.moveL(p, o || {}), moveRel: (d, o) => r.moveRel(d, o || {}), home: o => r.home(o || {}),
      pick: (p, o) => r.pick(p, o || {}), place: (t, o) => r.place(t, o || {}), drop: (t, o) => r.drop(t, o || {}),
      open: w => r.open(w), close: () => r.close(), near: t => r.near(t), retreat: () => r.retreat(0), railTo: (s, o) => r.railTo(s, o || {}),
      joints: () => r.q.map(v => +v.toFixed(3)), pose: () => { const p = r.poseW(K.fk(r.q)); return { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), rx: +p.rx.toFixed(2), ry: +p.ry.toFixed(2), rz: +p.rz.toFixed(2) }; },
      ik: p => K.ik(r.toLocal(p), r.q) || undefined,
      reach: p => !!K.ik(r.toLocal({ ...p, z: (p.z ?? 0) + (p.top != null ? 0 : 0) }), r.q),
    };
    Object.defineProperties(a, {
      holding: { get: () => r.held ? r.held.info() : null, enumerable: true },
      width: { get: () => +r.gw.toFixed(1), enumerable: true },
      busy: { get: () => !!r.task, enumerable: true },
      rail: { get: () => r.item.type === 'railrobot' ? +r.item.s.toFixed(1) : null, enumerable: true },
    });
    return a;
  }
}
function gripExtent(o, u) {
  const P = o.pose(), c = Math.cos(P.yaw * D2R), s = Math.sin(P.yaw * D2R), [sx, sy, sz] = o.size;
  return o.shape === 'cyl' ? sx * Math.hypot(u[0], u[1]) + sz * Math.abs(u[2]) : Math.abs(u[0] * c + u[1] * s) * sx + Math.abs(-u[0] * s + u[1] * c) * sy + Math.abs(u[2]) * sz;
}

// ================= items (machines) =================
let items = [];
const TYPES = {};
class Item {
  constructor(spec) {
    Object.assign(this, { type: spec.type, name: spec.name, x: spec.x || 0, y: spec.y || 0, rot: spec.rot || 0 });
    this.props = { ...(this.constructor.defaults || {}), ...(spec.props || {}) };
    this.group = new THREE.Group(); scene.add(this.group); this.group.userData.item = this;
    this.busyT = 0; this.light = null;
    this.build();
    this.group.traverse(o => { if (o.isMesh) o.userData.item = this; });
    const div = document.createElement('div'); div.className = 'lbl'; div.innerHTML = '<b></b><span></span>';
    this.label = new CSS2DObject(div); this.label.position.set(0, 0, this.labelZ || 200); this.group.add(this.label);
    this.place();
  }
  place() { this.group.position.set(this.x, this.y, 0); this.group.rotation.z = this.rot * D2R; this.group.updateMatrixWorld(true); }
  W(lx, ly, lz = 0) { const c = Math.cos(this.rot * D2R), s = Math.sin(this.rot * D2R); return [this.x + c * lx - s * ly, this.y + s * lx + c * ly, lz]; }
  solid(lx, ly, hx, hy, z0, z1) { const p = this.W(lx, ly); return { x: p[0], y: p[1], hx, hy, z0, z1, yaw: this.rot, name: this.name }; }
  rect(lx, ly, hx, hy, z, extra = {}) { const p = this.W(lx, ly); return { x: p[0], y: p[1], hx, hy, z, yaw: this.rot, ...extra }; }
  solids() { return []; } surfaces() { return []; } update() {} status() { return ''; }
  dispose() { this.group.traverse(o => { if (o.isCSS2DObject) o.element.remove(); }); this.group.removeFromParent(); }
  spec() { return { type: this.type, name: this.name, x: Math.round(this.x), y: Math.round(this.y), rot: this.rot, props: { ...this.props } }; }
  footprint() { return [200, 200]; }
  pose(lx, ly, z) { const p = this.W(lx, ly); return { x: +p[0].toFixed(2), y: +p[1].toFixed(2), z, rz: wrap180(this.rot) }; }
}

class RobotCell extends Item {
  static defaults = {};
  build() {
    const g = this.group;
    rbox(230, 230, 12, 5, M.graphite, 0, 0, 0, g);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cy(6, 4, M.steel, a * 95, b * 95, 12, g, 16);
    dashedRing(g, 540);
    this.robot = new Robot(this.name, this); this.robot.mount.position.z = 12; g.add(this.robot.mount);
    this.labelZ = 560;
  }
  footprint() { return [230, 230]; }
  status() { const r = this.robot; return r.held ? 'holding ' + r.held.type : r.task ? 'moving' : 'idle'; }
  api() { return this.robot.api(); }
  dispose() { robots = robots.filter(r => r !== this.robot); super.dispose(); }
}
class RailRobot extends Item {
  static defaults = { length: 1500 };
  build() {
    const g = this.group, L = this.props.length;
    this.travel = L / 2 - 135;
    rbox(L, 200, 10, 3, M.graphite, 0, 0, 0, g);
    for (const y of [-70, 70]) { rbox(L - 20, 40, 30, 4, M.alu, 0, y, 10, g); bx(L - 24, 8, 2, M.dark, 0, y, 39, g); }
    for (const x of [-L / 2 + 14, L / 2 - 14]) rbox(22, 190, 46, 4, M.yellow, x, 0, 10, g);
    rbox(L - 60, 26, 16, 3, M.dark, 0, 118, 0, g);
    this.chain = bx(1, 22, 22, M.rubber, 0, 118, 16, g);
    this.car = new THREE.Group(); g.add(this.car);
    rbox(240, 216, 14, 5, M.paint2, 0, 0, 40, this.car);
    bx(240, 3, 3, led(0x19f5c8, 2.5), 0, -108.5, 47, this.car);
    bx(240, 3, 3, led(0x19f5c8, 2.5), 0, 108.5, 47, this.car);
    this.robot = new Robot(this.name, this); this.robot.mount.position.z = 54; this.car.add(this.robot.mount);
    dashedStadium(g, 2 * this.travel, 540);
    this.labelZ = 600; this.s = 0; this.setS(0);
  }
  setS(s) { this.s = s; this.car.position.x = s; const a = Math.min(0, s), b = Math.max(0, s); this.chain.scale.x = Math.max(1, b - a); this.chain.position.x = (a + b) / 2; this.label && this.label.position.set(s, 0, this.labelZ); }
  railPosFor(t) { const c = Math.cos(-this.rot * D2R), s = Math.sin(-this.rot * D2R), dx = t.x - this.x, dy = t.y - this.y; return clamp(dx * c - dy * s, -this.travel, this.travel); }
  solids() { const L = this.props.length; return [this.solid(0, 0, L / 2, 100, 0, 40)]; }
  footprint() { return [this.props.length, 240]; }
  status() { const r = this.robot; return (r.held ? 'holding ' + r.held.type : r.task ? (r.task.kind === 'rail' ? 'travelling' : 'moving') : 'idle') + ` · rail ${this.s.toFixed(0)}`; }
  api() { return this.robot.api(); }
  dispose() { robots = robots.filter(r => r !== this.robot); super.dispose(); }
}

function beltTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#25292d'; g.fillRect(0, 0, 128, 64);
  g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 6;
  for (let x = -64; x < 192; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
class Conveyor extends Item {
  static defaults = { length: 600, mode: 'in', part: 'blank', every: 7, speed: 90, gates: '' };
  build() {
    const g = this.group, L = this.props.length, H = 100;
    this.H = H; this.list = []; this.timer = 0; this.count = 0; this.spawned = 0;
    this.tex = beltTexture(); this.tex.repeat.set(L / 60, 1);
    const beltMat = addDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, map: this.tex, roughness: 0.85 }), 'rubber');
    bx(L, 112, 6, beltMat, 0, 0, H - 6, g);
    for (const y of [-63, 63]) { rbox(L + 20, 14, 32, 3, M.alu, 0, y, H - 26, g); bx(L + 16, 2, 2, M.dark, 0, y < 0 ? -70.5 : 70.5, H - 12, g); }
    for (const x of [-L / 2, L / 2]) cy(15, 112, M.steel, x, 0, H - 15, g, 32, 'y');
    const legs = Math.max(2, Math.round(L / 500) + 1);
    for (let i = 0; i < legs; i++) { const x = -L / 2 + 40 + i * (L - 80) / (legs - 1); for (const y of [-55, 55]) rbox(30, 30, H - 26, 3, M.graphite, x, y, 0, g); bx(24, 100, 20, M.graphite, x, 0, 20, g); rbox(44, 130, 6, 2, M.dark, x, 0, 0, g); }
    rbox(70, 50, 60, 6, M.paint, -L / 2 + 50, -95, H - 60, g); cy(18, 40, M.alu, -L / 2 + 50, -95, H - 72, g, 24);
    this.gates = String(this.props.gates || '').split(',').map(s => s.trim()).filter(Boolean).map(Number).filter(v => isFinite(v));
    this.stops = this.gates.map(u => { const m = rbox(12, 90, 16, 2, M.yellow, u + 31, 0, H - 14, g); return { u, m, passed: new Set() }; });
    if (this.props.mode !== 'out') {
      this.eye = []; for (const y of [-80, 80]) { rbox(14, 14, 50, 3, M.graphite, L / 2 - 30, y, H - 10, g); this.eye.push(cy(4, 4, LED_OFF, L / 2 - 30, y * 0.92, H + 26, g, 12, 'y')); }
      this.eyeOn = led(0x22c55e, 6); this.eyeOff = LED_OFF;
    } else { rbox(150, 170, 70, 6, M.paint2, L / 2 + 85, 0, 0, g); bx(130, 150, 2, M.dark, L / 2 + 85, 0, 70, g); }
    this.labelZ = 230;
  }
  footprint() { return [this.props.length + 40, 170]; }
  local(p) { const P = p.pose(), c = Math.cos(-this.rot * D2R), s = Math.sin(-this.rot * D2R), dx = P.x - this.x, dy = P.y - this.y; return [dx * c - dy * s, dx * s + dy * c]; }
  half(p) { return p.size[0] / 2; }
  land(p) { const [u, v] = this.local(p); this.list.push({ p, u, v: clamp(v, -40, 40) }); p.settle = 1.2; p.mesh.rotation.z = (this.rot + Math.round((p.pose().yaw - this.rot) / 90) * 90) * D2R; }
  release(p) { this.list = this.list.filter(e => e.p !== p); this.pause = 2.5; }
  update(dt) {
    const L = this.props.length; let V = this.props.speed;
    if (this.pause > 0) { this.pause -= dt; if (this.props.mode !== 'out') V = 0; }
    this.tex.offset.x -= V * dt / 60 * (this.props.mode === 'out' || this.list.length ? 1 : 0.4);
    if (this.props.mode !== 'out') {
      this.timer -= dt;
      const clear = !this.list.some(e => e.u - this.half(e.p) < -L / 2 + 70);
      if (this.timer <= 0 && clear && this.list.length < 8) {
        const p = new Part(this.props.part); const u = -L / 2 + 10 + p.size[0] / 2; const w = this.W(u, 0, this.H + p.size[2] / 2);
        p.mesh.position.set(w[0], w[1], w[2]); p.mesh.rotation.z = this.rot * D2R; p.on = this; this.list.push({ p, u, v: 0 }); this.spawned++;
        this.timer = this.props.every;
      }
    }
    this.list.sort((a, b) => b.u - a.u);
    let ahead = null;
    for (const e of this.list) {
      const h = this.half(e.p); let lim = this.props.mode === 'out' ? Infinity : L / 2 - 12 - h;
      if (ahead) lim = Math.min(lim, ahead.u - this.half(ahead.p) - h - 24);
      for (const [i, st] of this.stops.entries()) if (!st.passed.has(e.p.id) && e.u <= st.u + 0.01) lim = Math.min(lim, st.u);
      if (e.p.settle > 0) e.p.settle -= dt; else e.u = Math.min(e.u + V * dt, Math.max(e.u, lim));
      const w = this.W(e.u, e.v, this.H + e.p.size[2] / 2); e.p.mesh.position.set(w[0], w[1], w[2]);
      ahead = e;
    }
    if (this.props.mode === 'out' || this.stops.length) for (const e of [...this.list]) if (e.u > L / 2 + 10) { removePart(e.p); this.count++; }
    for (const st of this.stops) { const passing = this.list.some(e => st.passed.has(e.p.id) && Math.abs(e.u - st.u) < 60); st.m.position.z = this.H - 14 + 8 + (passing ? -16 : 0); }
    if (this.eye) { const on = !!this.atEnd(); for (const m of this.eye) m.material = on ? this.eyeOn : this.eyeOff; }
  }
  atEnd() { const L = this.props.length; const e = this.list.find(e => e.u >= L / 2 - 12 - this.half(e.p) - 0.5 && e.p.settle <= 0); return e ? e.p : null; }
  atGate(i) { const st = this.stops[i]; if (!st) throw new Error(`${this.name}: no gate ${i}`); const e = this.list.find(e => Math.abs(e.u - st.u) < 0.5 && !st.passed.has(e.p.id) && e.p.settle <= 0); return e ? e.p : null; }
  solids() { const L = this.props.length; return [this.solid(0, 0, L / 2 + 10, 72, 0, this.H - 1), this.solid(0, -63, L / 2 + 10, 8, this.H - 1, this.H + 6), this.solid(0, 63, L / 2 + 10, 8, this.H - 1, this.H + 6)]; }
  surfaces() { const L = this.props.length; return [this.rect(0, 0, L / 2, 56, this.H, { owner: this })]; }
  status() { return this.props.mode === 'out' ? `${this.count} out` : this.stops.length ? `${this.list.length} on line` : `${this.list.length} waiting`; }
  api() {
    const c = this, a = {
      name: c.name,
      next: () => { const p = c.atEnd(); return p ? p.info() : null; },
      waitPart: () => waitUntil(() => { const p = c.atEnd(); return p && p.info(); }),
      dropPoint: () => c.pose(-c.props.length / 2 + 70, 0, c.H),
      arrive: i => waitUntil(() => { const p = c.atGate(i); return p && p.info(); }),
      at: i => { const p = c.atGate(i); return p ? p.info() : null; },
      release: i => { const p = c.atGate(i); if (p) c.stops[i].passed.add(p.id); return !!p; },
      station: i => { const st = c.stops[i]; if (!st) throw new Error(`${c.name}: no gate ${i}`); return c.pose(st.u, 0, c.H); },
    };
    Object.defineProperties(a, { count: { get: () => c.count, enumerable: true }, parts: { get: () => c.list.map(e => e.p.info()), enumerable: true } });
    return a;
  }
}

class CNC extends Item {
  static defaults = { cycle: 20 };
  build() {
    const g = this.group;
    this.FIX = [0, -40, 125]; this.done = 0; this.state = 'idle'; this.door = 'closed'; this.doorA = 0; this.doorTarget = 0; this.part = null; this.prog = 0; this.dur = 0;
    rbox(300, 300, 100, 8, M.paint, 0, 0, 0, g); bx(286, 286, 10, M.dark, 0, 0, 0, g);
    bx(296, 2, 3, led(0x19f5c8, 7), 0, -150.5, 92, g);
    bx(262, 262, 8, M.steel, 0, 0, 100, g);
    cy(26, 17, M.steel, this.FIX[0], this.FIX[1], 108, g, 40);
    for (let i = 0; i < 3; i++) { const a = i * 2 * Math.PI / 3; const j = bx(8, 14, 10, M.graphite, this.FIX[0] + Math.cos(a) * 24, this.FIX[1] + Math.sin(a) * 24, 118, g); j.rotation.z = a; }
    for (const x of [-144, 144]) rbox(12, 300, 230, 3, M.paint, x, 0, 100, g);
    rbox(300, 12, 230, 3, M.paint, 0, 144, 100, g);
    rbox(300, 130, 12, 3, M.paint, 0, 85, 318, g);
    rbox(300, 12, 60, 3, M.paint, 0, -144, 100, g);
    const pnl = new THREE.Group(); pnl.position.set(-172, -100, 230); pnl.rotation.z = Math.PI; g.add(pnl);
    rbox(30, 90, 120, 6, M.graphite, -6, 0, -60, pnl);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(76, 56), led(0x0e7d74, 1.6)); scr.rotation.set(Math.PI / 2, Math.PI / 2, 0); scr.position.set(9.5, 0, 14); pnl.add(scr);
    this.screen = scr;
    // hood: hinged at the top, flips up and back
    this.hood = new THREE.Group(); this.hood.position.set(0, 20, 330); g.add(this.hood);
    const hf = (w, d, h, x, y, z) => rbox(w, d, h, 2, M.graphite, x, y, z, this.hood);
    hf(300, 170, 6, 0, -85, -12); hf(300, 10, 172, 0, -168, -172);
    const gl1 = new THREE.Mesh(new THREE.PlaneGeometry(260, 140), M.glass); gl1.position.set(0, -90, -5); this.hood.add(gl1);
    const gl2 = new THREE.Mesh(new THREE.PlaneGeometry(260, 140), M.glass); gl2.rotation.x = Math.PI / 2; gl2.position.set(0, -174, -88); this.hood.add(gl2);
    for (const x of [-120, 120]) rbox(16, 6, 20, 2, M.alu, x, -175, -60, this.hood);
    // spindle
    this.ram = new THREE.Group(); g.add(this.ram);
    rbox(70, 70, 90, 6, M.paint2, 0, 0, 0, this.ram);
    cy(20, 26, M.steel, 0, 0, -26, this.ram, 32);
    this.tool = new THREE.Group(); this.tool.position.z = -26; this.ram.add(this.tool);
    cy(5, 22, M.steel, 0, 0, -22, this.tool, 16); bx(2, 11, 18, M.dark, 0, 0, -20, this.tool);
    this.ramIdle = [0, 90, 220]; this.ramWork = [this.FIX[0], this.FIX[1], 0];
    this.ram.position.set(...this.ramIdle);
    this.inner = bx(260, 6, 3, led(0xd9f7ff, 0.3), 0, 136, 314, g);
    this.light = stackLight(g, 128, 128, 330); this.light.set('amber');
    const n = 40, pos = new Float32Array(n * 3); this.sparkGeo = new THREE.BufferGeometry(); this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const sm = new THREE.PointsMaterial({ size: 2.6, color: new THREE.Color(5, 2.4, 0.7), toneMapped: false }); this.sparks = new THREE.Points(this.sparkGeo, sm); this.sparks.visible = false; g.add(this.sparks);
    this.labelZ = 440;
  }
  footprint() { return [340, 300]; }
  fixture() { return this.pose(this.FIX[0], this.FIX[1], this.FIX[2]); }
  surfaces() { return [this.rect(this.FIX[0], this.FIX[1], 22, 22, this.FIX[2], { owner: this }), this.rect(0, 0, 130, 130, 108)]; }
  land(p) { if (inRect(p.pose().x, p.pose().y, this.rect(this.FIX[0], this.FIX[1], 22, 22, 0))) this.part = p; }
  release(p) { if (this.part === p) this.part = null; }
  solids() {
    const s = [this.solid(0, 0, 150, 150, 0, 100), this.solid(-144, 0, 6, 150, 100, 330), this.solid(144, 0, 6, 150, 100, 330), this.solid(0, 144, 150, 6, 100, 330),
      this.solid(0, 85, 150, 65, 318, 330), this.solid(0, -144, 150, 6, 100, 160), this.solid(-172, -100, 22, 45, 170, 290)];
    if (this.doorA < 0.98) s.push(this.solid(0, -144, 150, 6, 160, 330), this.solid(0, -65, 150, 85, 318, 330));
    const rp = this.ram.position; s.push(this.solid(rp.x, rp.y, 36, 36, rp.z - 50, rp.z + 90));
    return s;
  }
  update(dt) {
    const prev = this.doorA;
    if (this.doorA !== this.doorTarget) { const st = dt / 1.4; this.doorA = Math.abs(this.doorTarget - this.doorA) <= st ? this.doorTarget : this.doorA + Math.sign(this.doorTarget - this.doorA) * st; }
    this.hood.rotation.x = -this.doorA * 108 * D2R;
    if (prev > this.doorA && this.doorA < 0.9) {     // closing: anything in the opening?
      const zone = { ...this.solid(0, -65, 140, 85, 160, 330), name: this.name };
      for (const r of robots) { const pr = r.probe(); if ([...pr.tool, ...pr.arm].some(p => inSolid(p, zone, 0))) return fault(`${this.name} door closed on ${r.name}`); }
      for (const p of parts) if (!p.falling && p !== this.part && insidePart(p, this.W(0, -70, 0), 0)) { }
    }
    this.door = this.doorA === 0 ? 'closed' : this.doorA === 1 ? 'open' : 'moving';
    // spindle
    let tgt = this.ramIdle;
    if (this.state === 'running') {
      this.prog += dt; this.busyT += dt; const k = this.prog / this.dur;
      const top = this.part ? this.FIX[2] + this.part.size[2] : 160;
      tgt = [this.ramWork[0] + Math.sin(this.prog * 2.2) * 9, this.ramWork[1] + Math.cos(this.prog * 1.7) * 9, top + 48 + 26 - (k > 0.08 && k < 0.92 ? 3 : -20)];
      this.tool.rotation.z += dt * 140;
      const cutting = k > 0.1 && k < 0.9;
      this.sparks.visible = cutting;
      if (cutting) { const a = this.sparkGeo.attributes.position; for (let i = 0; i < a.count; i++) { const r = 8 + Math.random() * 22, t = Math.random() * 6.283; a.setXYZ(i, this.ram.position.x + Math.cos(t) * r, this.ram.position.y + Math.sin(t) * r, top + Math.random() * 12); } a.needsUpdate = true; }
      if (this.prog >= this.dur) { this.state = 'idle'; this.sparks.visible = false; if (this.part) this.part.setMachined(); this.light.set('amber'); this.inner.material = led(0xd9f7ff, 0.3); this.done++; log(`${this.name}: cycle complete`); }
    }
    const rp = this.ram.position, sp = 260 * dt;
    for (const [i, ax] of ['x', 'y', 'z'].entries()) { const d = tgt[i] - rp[ax]; rp[ax] += Math.abs(d) <= sp ? d : Math.sign(d) * sp; }
  }
  openDoor() { guard(); if (this.state === 'running') throw new Error(`${this.name}: cannot open the door while running`); this.doorTarget = 1; return waitUntil(() => this.doorA === 1); }
  closeDoor() { guard(); this.doorTarget = 0; return waitUntil(() => this.doorA === 0); }
  start(sec) {
    guard();
    if (this.doorA !== 0) throw new Error(`${this.name}: close the door before starting`);
    if (!this.part) throw new Error(`${this.name}: no part in the fixture`);
    if (this.state === 'running') throw new Error(`${this.name}: already running`);
    this.state = 'running'; this.prog = 0; this.dur = +(sec || this.props.cycle); this.light.set('green'); this.inner.material = led(0xd9f7ff, 6);
    log(`${this.name}: cycle start (${this.dur} s)`);
    return waitUntil(() => this.state !== 'running');
  }
  status() { return this.state === 'running' ? `running ${Math.round(100 * this.prog / this.dur)} %` : (this.part ? (this.part.state === 'machined' ? 'part done' : 'loaded') : 'empty') + (this.door === 'open' ? ' · door open' : ''); }
  api() {
    const c = this, a = {
      name: c.name, openDoor: () => c.openDoor(), closeDoor: () => c.closeDoor(), start: s => c.start(s), run: s => c.start(s),
      done: () => waitUntil(() => c.state !== 'running'), fixture: () => c.fixture(),
    };
    Object.defineProperties(a, {
      state: { get: () => c.state, enumerable: true }, door: { get: () => c.door, enumerable: true },
      part: { get: () => c.part ? c.part.info() : null, enumerable: true }, cycles: { get: () => c.done || 0, enumerable: true },
    });
    return a;
  }
}

class Vision extends Item {
  static defaults = {};
  build() {
    const g = this.group; this.part = null; this.scan = 0; this.result = null; this.checks = 0; this.fails = 0;
    rbox(220, 200, 80, 8, M.paint, 0, 0, 0, g); bx(206, 186, 10, M.dark, 0, 0, 0, g);
    bx(216, 2, 3, led(0x19f5c8, 7), 0, -100.5, 72, g);
    cy(42, 10, M.steel, 0, 0, 80, g, 48);
    const ring = shadowed(new THREE.Mesh(new THREE.TorusGeometry(30, 2, 8, 48), M.graphite)); ring.position.z = 90.5; g.add(ring);
    for (const x of [-96, 96]) rbox(16, 16, 250, 3, M.graphite, x, 92, 80, g);
    rbox(210, 26, 22, 4, M.graphite, 0, 92, 320, g);
    this.cam = new THREE.Group(); this.cam.position.set(0, 86, 312); this.cam.rotation.x = -0.62; g.add(this.cam);
    rbox(44, 44, 56, 5, M.paint2, 0, 0, -28, this.cam); cy(14, 14, M.dark, 0, 0, -42, this.cam, 32);
    this.ringMat = led(0xffffff, 0.4);
    const rl = new THREE.Mesh(new THREE.TorusGeometry(19, 2.6, 10, 48), this.ringMat); rl.position.z = -40; this.cam.add(rl);
    this.laser = new THREE.Mesh(new THREE.PlaneGeometry(90, 1.4), led(0xff2a2a, 8)); this.laser.position.z = 125; this.laser.visible = false; g.add(this.laser);
    this.labelZ = 380;
  }
  footprint() { return [220, 210]; }
  nest() { return this.pose(0, 0, 90); }
  surfaces() { return [this.rect(0, 0, 42, 42, 90, { owner: this })]; }
  land(p) { this.part = p; }
  release(p) { if (this.part === p) { this.part = null; this.ringMat.color.set(0xffffff); this.ringMat.emissive.set(0xffffff); this.ringMat.emissiveIntensity = 0.4; } }
  solids() { return [this.solid(0, 0, 110, 100, 0, 80), this.solid(-96, 92, 8, 8, 80, 330), this.solid(96, 92, 8, 8, 80, 330), this.solid(0, 92, 105, 13, 320, 342), this.solid(0, 86, 26, 26, 262, 335)]; }
  update(dt) {
    if (this.scan > 0) {
      this.scan -= dt; this.busyT += dt;
      const k = 1 - this.scan / 1.6; this.laser.visible = true; this.laser.position.y = -40 + 80 * (0.5 - 0.5 * Math.cos(k * Math.PI * 2)); this.laser.position.z = 92 + (this.part ? this.part.size[2] : 0) + 1;
      if (this.scan <= 0) {
        this.laser.visible = false; const p = this.part;
        const ok = !!p && p.state === 'machined' && !p.defect; this.result = ok; this.checks++; if (!ok) this.fails++;
        const c = ok ? 0x22c55e : 0xef4444; this.ringMat.color.set(c); this.ringMat.emissive.set(c); this.ringMat.emissiveIntensity = 8;
        if (p) p.state = ok ? 'ok' : 'reject';
        log(`${this.name}: ${p ? p.name : 'nothing'} → ${ok ? 'OK' : 'REJECT'}${p && p.defect && p.state !== 'raw' ? ' (surface defect)' : p && p.state === 'raw' ? ' (not machined)' : ''}`, ok ? 'o' : 'e');
      }
    }
  }
  check() {
    guard(); if (!this.part) throw new Error(`${this.name}: no part on the nest`);
    this.scan = 1.6; this.result = null; this.ringMat.color.set(0xffffff); this.ringMat.emissive.set(0xffffff); this.ringMat.emissiveIntensity = 7;
    return waitUntil(() => this.scan <= 0 && this.result !== null && { ok: this.result, part: this.part.info() });
  }
  status() { return this.scan > 0 ? 'scanning' : this.part ? (this.result === null ? 'part on nest' : this.result ? 'last: OK' : 'last: REJECT') : `${this.checks} checked`; }
  api() { const c = this, a = { name: c.name, check: () => c.check(), nest: () => c.nest() }; Object.defineProperties(a, { part: { get: () => c.part ? c.part.info() : null, enumerable: true } }); return a; }
}

class Tray extends Item {
  static defaults = { part: 'housing', cols: 3, rows: 2, refill: true };
  build() {
    const g = this.group, { cols, rows } = this.props, pitch = 64, w = cols * pitch + 24, d = rows * pitch + 24;
    this.pitch = pitch; this.Z = 60; this.slotParts = []; this.refillT = -1;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) rbox(18, 18, 50, 3, M.graphite, a * (w / 2 - 14), b * (d / 2 - 14), 0, g);
    rbox(w, d, 10, 4, M.graphite, 0, 0, 50, g);
    for (let i = 0; i < cols * rows; i++) { const [x, y] = this.slotXY(i); rbox(pitch - 10, pitch - 10, 1.5, 2, M.dark, x, y, 59.4, g); }
    rbox(w, 4, 8, 1.5, M.teal, 0, -d / 2 + 2, 60, g);
    this.w = w; this.d = d; this.labelZ = 160; this.fill();
  }
  slotXY(i) { const { cols, rows } = this.props, c = i % cols, r = Math.floor(i / cols); return [(c - (cols - 1) / 2) * this.pitch, ((rows - 1) / 2 - r) * this.pitch]; }
  fill() { const n = this.props.cols * this.props.rows; for (let i = 0; i < n; i++) { const [x, y] = this.slotXY(i), w = this.W(x, y); const p = spawnPart(this.props.part, w[0], w[1], this.Z, this.rot); p.on = this; } }
  mine() { return parts.filter(p => p.on === this); }
  release() {}
  land(p) { p.on = this; }
  footprint() { return [this.w, this.d]; }
  update(dt) {
    if (!this.props.refill) return;
    if (this.mine().length === 0) { if (this.refillT < 0) this.refillT = 4; this.refillT -= dt; if (this.refillT <= 0) { this.fill(); this.refillT = -1; log(`${this.name}: refilled by operator`); } }
  }
  solids() { return [this.solid(0, 0, this.w / 2, this.d / 2, 0, this.Z)]; }
  surfaces() { return [this.rect(0, 0, this.w / 2, this.d / 2, this.Z, { owner: this })]; }
  status() { const n = this.mine().length; return n ? `${n} × ${this.props.part}` : 'empty – refilling'; }
  api() {
    const c = this, first = () => { const ps = c.mine().filter(p => !p.falling && !carried(p)); ps.sort((a, b) => a.id - b.id); return ps[0] ? ps[0].info() : null; };
    const a = { name: c.name, next: first, waitPart: () => waitUntil(first) };
    Object.defineProperties(a, { count: { get: () => c.mine().length, enumerable: true } });
    return a;
  }
}

class Pallet extends Item {
  static defaults = { part: 'box', cols: 2, rows: 2, layers: 3, gap: 20 };
  build() {
    const g = this.group, t = PART_TYPES[this.props.part] || PART_TYPES.box, { cols, rows, gap } = this.props;
    this.ps = t.size; const w = cols * (t.size[0] + gap) + gap, d = rows * (t.size[1] + gap) + gap; this.w = w; this.d = d; this.Z = 24;
    for (const y of [-d / 2 + 10, 0, d / 2 - 10]) rbox(w, 20, 6, 1, M.wood, 0, y, 0, g);
    for (const x of [-w / 2 + 12, 0, w / 2 - 12]) for (const y of [-d / 2 + 10, 0, d / 2 - 10]) rbox(22, 20, 12, 1.5, M.wood, x, y, 6, g);
    const n = Math.max(3, Math.round(w / 32)); for (let i = 0; i < n; i++) rbox((w / n) - 5, d, 6, 1, M.wood, -w / 2 + (i + 0.5) * w / n, 0, 18, g);
    this.labelZ = 60 + this.props.layers * t.size[2];
  }
  slot(i) {
    const { cols, rows, layers, gap } = this.props, per = cols * rows, cap = per * layers;
    if (i < 0 || i >= cap) throw new Error(`${this.name}: slot ${i} out of range (0…${cap - 1})`);
    const L = Math.floor(i / per), j = i % per, c = j % cols, r = Math.floor(j / cols), [sx, sy, sz] = this.ps;
    return this.pose((c - (cols - 1) / 2) * (sx + gap), (r - (rows - 1) / 2) * (sy + gap), this.Z + L * sz);
  }
  contents() { const r = this.rect(0, 0, this.w / 2, this.d / 2, 0); const ty = this.props.part === 'product' ? 'base' : this.props.part; return parts.filter(p => p.type === ty && !carried(p) && !p.falling && inRect(p.pose().x, p.pose().y, r) && p.pose().z < 400); }
  land() {} release() {}
  footprint() { return [this.w, this.d]; }
  solids() { return [this.solid(0, 0, this.w / 2, this.d / 2, 0, this.Z)]; }
  surfaces() { return [this.rect(0, 0, this.w / 2, this.d / 2, this.Z, { owner: this })]; }
  capacity() { return this.props.cols * this.props.rows * this.props.layers; }
  status() { return `${this.contents().length} / ${this.capacity()}`; }
  api() {
    const c = this, a = { name: c.name, slot: i => c.slot(i) };
    Object.defineProperties(a, { count: { get: () => c.contents().length, enumerable: true }, capacity: { get: () => c.capacity(), enumerable: true }, full: { get: () => c.contents().length >= c.capacity(), enumerable: true } });
    return a;
  }
}

class Bin extends Item {
  static defaults = {};
  build() {
    const g = this.group; this.count = 0; this.H = 120;
    rbox(160, 160, 8, 3, M.paint2, 0, 0, 0, g);
    for (const [x, y, w, d] of [[-77, 0, 6, 160], [77, 0, 6, 160], [0, -77, 160, 6], [0, 77, 160, 6]]) rbox(w, d, this.H - 8, 2, M.paint2, x, y, 8, g);
    for (const [x, y, w, d] of [[-77, 0, 8, 164], [77, 0, 8, 164], [0, -77, 164, 8], [0, 77, 164, 8]]) bx(w, d, 6, M.yellow, x, y, this.H - 6, g);
    this.labelZ = 190;
  }
  footprint() { return [160, 160]; }
  dropPoint() { return this.pose(0, 0, this.H + 20); }
  solids() { return [this.solid(-77, 0, 4, 82, 0, this.H), this.solid(77, 0, 4, 82, 0, this.H), this.solid(0, -77, 82, 4, 0, this.H), this.solid(0, 77, 82, 4, 0, this.H)]; }
  surfaces() { return [this.rect(0, 0, 72, 72, 8, { owner: this })]; }
  land(p) { this.count++; p.binT = 0.6; this.pend = (this.pend || []).concat(p); }
  update(dt) { if (this.pend) for (const p of [...this.pend]) { p.binT -= dt; if (p.binT <= 0) { removePart(p); this.pend = this.pend.filter(q => q !== p); } } }
  release() {}
  status() { return `${this.count} rejected`; }
  api() { const c = this, a = { name: c.name, dropPoint: () => c.dropPoint() }; Object.defineProperties(a, { count: { get: () => c.count, enumerable: true } }); return a; }
}

Object.assign(TYPES, { robot: RobotCell, railrobot: RailRobot, conveyor: Conveyor, cnc: CNC, vision: Vision, tray: Tray, pallet: Pallet, bin: Bin });
const PALETTE = [
  ['robot', 'Robot', {}], ['railrobot', 'Robot on rail', {}], ['cnc', 'CNC machine', {}], ['conveyor', 'Infeed conveyor', { mode: 'in' }],
  ['conveyor', 'Outfeed conveyor', { mode: 'out', length: 450 }], ['conveyor', 'Assembly line', { mode: 'line', length: 1500, part: 'base', every: 9, gates: '-400,0,400' }],
  ['vision', 'Vision station', {}], ['tray', 'Parts tray', {}], ['pallet', 'Pallet', {}], ['bin', 'Reject bin', {}],
];
const NAME_BASE = { robot: 'robot', railrobot: 'robot', cnc: 'cnc', conveyor: 'conveyor', vision: 'vision', tray: 'tray', pallet: 'pallet', bin: 'bin' };

// ================= scenarios =================
const SCENARIOS = {
  tending: {
    title: 'CNC machine tending',
    layout: [
      { type: 'railrobot', name: 'robot1', x: 0, y: 0, rot: 0, props: { length: 1500 } },
      { type: 'cnc', name: 'cnc1', x: -330, y: 330, rot: 0, props: { cycle: 20 } },
      { type: 'cnc', name: 'cnc2', x: 230, y: 330, rot: 0, props: { cycle: 20 } },
      { type: 'conveyor', name: 'infeed', x: -440, y: -300, rot: 0, props: { length: 600, mode: 'in', part: 'blank', every: 6, speed: 90 } },
      { type: 'vision', name: 'vision', x: 160, y: -305, rot: 180 },
      { type: 'conveyor', name: 'outfeed', x: 540, y: -300, rot: 0, props: { length: 420, mode: 'out', speed: 90 } },
      { type: 'bin', name: 'rejects', x: 590, y: 300, rot: 0 },
    ],
    js: `// CNC machine tending: one robot on a linear rail keeps two CNC machines busy.
// Blanks arrive on the infeed conveyor; finished parts are checked by the vision
// station and go to the outfeed conveyor (good) or the reject bin (bad).
const CYCLES = 3;

async function unloadAndSort(cnc) {
  await cnc.done();                       // wait for the cycle to finish
  await cnc.openDoor();
  await robot1.near(cnc.fixture());       // drive the rail to the machine
  await robot1.pick(cnc.part);
  await robot1.near(vision.nest());
  await robot1.place(vision.nest());
  const result = await vision.check();
  await robot1.pick(result.part);
  const dest = result.ok ? outfeed.dropPoint() : rejects.dropPoint();
  await robot1.near(dest);
  if (result.ok) await robot1.place(dest);
  else await robot1.drop(dest);
}

async function load(cnc) {
  const blank = await infeed.waitPart();
  await robot1.near(blank);
  await robot1.pick(blank);
  if (cnc.door !== 'open') await cnc.openDoor();
  await robot1.near(cnc.fixture());
  await robot1.place(cnc.fixture());
  await robot1.retreat();
  await cnc.closeDoor();
  cnc.start();      // no await: the machine cuts while the robot serves the other one
}

for (let i = 0; i < CYCLES; i++) {
  for (const cnc of [cnc1, cnc2]) {
    if (cnc.part) await unloadAndSort(cnc);
    await load(cnc);
  }
}
for (const cnc of [cnc1, cnc2]) await unloadAndSort(cnc);
await robot1.retreat();
await sleep(5000);                        // let the last part ride out
log('Shift done:', outfeed.count, 'good,', rejects.count, 'rejected');
`,
    py: `# CNC machine tending: one robot on a rail keeps two CNC machines busy.
CYCLES = 3

async def unload_and_sort(cnc):
    await cnc.done()
    await cnc.openDoor()
    await robot1.near(cnc.fixture())
    await robot1.pick(cnc.part)
    await robot1.near(vision.nest())
    await robot1.place(vision.nest())
    result = await vision.check()
    await robot1.pick(result.part)
    dest = outfeed.dropPoint() if result.ok else rejects.dropPoint()
    await robot1.near(dest)
    if result.ok:
        await robot1.place(dest)
    else:
        await robot1.drop(dest)

async def load(cnc):
    blank = await infeed.waitPart()
    await robot1.near(blank)
    await robot1.pick(blank)
    if cnc.door != "open":
        await cnc.openDoor()
    await robot1.near(cnc.fixture())
    await robot1.place(cnc.fixture())
    await robot1.retreat()
    await cnc.closeDoor()
    cnc.start()          # no await: the machine cuts while the robot moves on

for i in range(CYCLES):
    for cnc in (cnc1, cnc2):
        if cnc.part:
            await unload_and_sort(cnc)
        await load(cnc)
for cnc in (cnc1, cnc2):
    await unload_and_sort(cnc)
await robot1.retreat()
await sleep(5000)
log("Shift done:", outfeed.count, "good,", rejects.count, "rejected")
`,
  },
  assembly: {
    title: 'Assembly line (3 robots)',
    layout: [
      { type: 'conveyor', name: 'line', x: 0, y: 0, rot: 0, props: { length: 1500, mode: 'line', part: 'base', every: 9, speed: 110, gates: '-420,0,420' } },
      { type: 'robot', name: 'robot1', x: -420, y: -300, rot: 0 },
      { type: 'robot', name: 'robot2', x: 0, y: -300, rot: 0 },
      { type: 'robot', name: 'robot3', x: 420, y: -300, rot: 0 },
      { type: 'tray', name: 'housings', x: -420, y: -590, rot: 0, props: { part: 'housing', cols: 3, rows: 2 } },
      { type: 'tray', name: 'caps', x: 0, y: -590, rot: 0, props: { part: 'cap', cols: 3, rows: 2 } },
      { type: 'pallet', name: 'finished', x: 420, y: -585, rot: 0, props: { part: 'product', cols: 3, rows: 2, layers: 1, gap: 22 } },
    ],
    js: `// Assembly line: base plates ride the conveyor and stop at three gates.
// robot1 adds a housing, robot2 adds a cap, robot3 moves finished products to a pallet.
// All three robots work at the same time (Promise.all).
const N = 6;

async function station(robot, tray, gate) {
  for (let i = 0; i < N; i++) {
    const part = await tray.waitPart();
    await robot.pick(part);
    const product = await line.arrive(gate);   // wait until a product stops at our gate
    await robot.place(product);                // put the part on top of it
    await robot.home();
    line.release(gate);                        // let the product go on
  }
}

async function unload() {
  for (let i = 0; i < N; i++) {
    const product = await line.arrive(2);
    await robot3.pick(product);
    await robot3.place(finished.slot(i));
    await robot3.home();
  }
}

await Promise.all([station(robot1, housings, 0), station(robot2, caps, 1), unload()]);
log('Built', finished.count, 'products');
`,
    py: `# Assembly line: three robots work in parallel (asyncio.gather).
import asyncio
N = 6

async def station(robot, tray, gate):
    for i in range(N):
        part = await tray.waitPart()
        await robot.pick(part)
        product = await line.arrive(gate)
        await robot.place(product)
        await robot.home()
        line.release(gate)

async def unload():
    for i in range(N):
        product = await line.arrive(2)
        await robot3.pick(product)
        await robot3.place(finished.slot(i))
        await robot3.home()

await asyncio.gather(station(robot1, housings, 0), station(robot2, caps, 1), unload())
log("Built", finished.count, "products")
`,
  },
  palletizing: {
    title: 'Palletizing',
    layout: [
      { type: 'robot', name: 'robot1', x: 0, y: 0, rot: 0 },
      { type: 'conveyor', name: 'boxes', x: -250, y: -290, rot: 0, props: { length: 700, mode: 'in', part: 'box', every: 4, speed: 110 } },
      { type: 'pallet', name: 'palletA', x: -195, y: 200, rot: 0, props: { part: 'box', cols: 2, rows: 2, layers: 3 } },
      { type: 'pallet', name: 'palletB', x: 195, y: 200, rot: 0, props: { part: 'box', cols: 2, rows: 2, layers: 3 } },
    ],
    js: `// Palletizing: stack cartons from the conveyor onto two pallets, 2 × 2 per layer, 3 layers.
for (const pallet of [palletA, palletB]) {
  for (let i = 0; i < pallet.capacity; i++) {
    const box = await boxes.waitPart();
    await robot1.pick(box);
    await robot1.place(pallet.slot(i));
  }
  log(pallet.name, 'full:', pallet.count, 'cartons');
}
await robot1.home();
`,
    py: `# Palletizing: stack cartons onto two pallets, 2 x 2 per layer, 3 layers.
for pallet in (palletA, palletB):
    for i in range(pallet.capacity):
        box = await boxes.waitPart()
        await robot1.pick(box)
        await robot1.place(pallet.slot(i))
    log(pallet.name, "full:", pallet.count, "cartons")
await robot1.home()
`,
  },
};

// ================= layout management =================
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
let layout = null, scenarioKey = store.get('fx-scenario') || 'tending';
try { layout = JSON.parse(store.get('fx-layout') || 'null'); } catch (e) { layout = null; }
if (!Array.isArray(layout)) layout = SCENARIOS[scenarioKey] ? SCENARIOS[scenarioKey].layout : SCENARIOS.tending.layout;
const saveLayout = () => { layout = items.map(i => i.spec()); store.set('fx-layout', JSON.stringify(layout)); };

function buildAll() {
  for (const it of items) it.dispose();
  for (const p of parts) p.mesh.removeFromParent();
  items = []; parts = []; robots = []; partSeq = 0; rng = mulberry(7); waiters = [];
  for (const s of layout) addItem(s, false);
  renderSel(); updateKpi();
}
function addItem(spec, save = true) {
  const C = TYPES[spec.type]; if (!C) return null;
  const it = new C(spec); items.push(it); if (save) saveLayout(); return it;
}
function uniqueName(base) { let i = 1; while (items.some(it => it.name === base + i)) i++; return base + i; }

// ================= builder (drag & drop) =================
let buildMode = true, sel = null, drag = null;
const selBox = new THREE.Box3Helper(new THREE.Box3(), 0x2dd4bf); selBox.visible = false; scene.add(selBox);
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
function pickItem(e) {
  const r = renderer.domElement.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(items.map(i => i.group), true);
  for (const h of hits) { let o = h.object; while (o && !o.userData.item) o = o.parent; if (o && o.userData.item instanceof Item) return o.userData.item; }
  return null;
}
function floorPoint(e) { const r = renderer.domElement.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); const p = new THREE.Vector3(); return ray.ray.intersectPlane(plane, p) ? p : null; }
function select(it) { sel = it; refreshSel(); renderSel(); }
function refreshSel() { selBox.visible = !!sel; if (sel) { sel.group.updateMatrixWorld(true); selBox.box.setFromObject(sel.group, true); } }
renderer.domElement.addEventListener('pointerdown', e => {
  if (!buildMode || running || e.button !== 0) return;
  const it = pickItem(e); select(it);
  if (it) { const p = floorPoint(e); if (p) { drag = { it, dx: it.x - p.x, dy: it.y - p.y, moved: false }; controls.enabled = false; renderer.domElement.setPointerCapture(e.pointerId); } }
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!drag) return; const p = floorPoint(e); if (!p) return;
  const snap = v => Math.round(v / 10) * 10;
  drag.it.x = snap(p.x + drag.dx); drag.it.y = snap(p.y + drag.dy); drag.it.place(); drag.moved = true;
  for (const pp of parts) if (pp.on === drag.it) { /* parts on trays are rebuilt on reset */ }
  refreshSel(); renderSelPos();
});
renderer.domElement.addEventListener('pointerup', () => { if (drag) { controls.enabled = true; if (drag.moved) { saveLayout(); rebuildKeepCam(); } drag = null; } });
addEventListener('keydown', e => {
  if (!buildMode || !sel || running) return;
  if (e.target.closest && e.target.closest('input,textarea,select,.CodeMirror')) return;
  if (e.key === 'r' || e.key === 'R') { sel.rot = (sel.rot + 90) % 360; saveLayout(); rebuildKeepCam(sel.name); }
  if (e.key === 'Delete' || e.key === 'Backspace') { deleteSel(); }
});
function deleteSel() { if (!sel) return; const n = sel.name; layout = layout.filter(s => s.name !== n); items = items.filter(i => i !== sel); sel.dispose(); sel = null; saveLayout(); rebuildKeepCam(); }
function rebuildKeepCam(selName) { const n = selName || (sel && sel.name); buildAll(); if (n) { const it = items.find(i => i.name === n); select(it || null); } else select(null); }

$('palette').innerHTML = PALETTE.map((p, i) => `<button class="b" data-i="${i}">+ ${p[1]}</button>`).join('');
$('palette').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || running) return;
  const [type, , props] = PALETTE[+b.dataset.i];
  const t = controls.target, spec = { type, name: uniqueName(props.mode === 'out' ? 'outfeed' : props.mode === 'line' ? 'line' : NAME_BASE[type]), x: Math.round(t.x / 10) * 10, y: Math.round(t.y / 10) * 10, rot: 0, props: { ...props } };
  layout.push(spec); store.set('fx-layout', JSON.stringify(layout)); buildAll(); select(items.find(i => i.name === spec.name)); log(`Added ${spec.name}. Drag it into place; R rotates, Delete removes.`);
});
$('scenario').innerHTML = Object.entries(SCENARIOS).map(([k, s]) => `<option value="${k}">${s.title}</option>`).join('');
$('scenario').value = SCENARIOS[scenarioKey] ? scenarioKey : 'tending';
$('loadScenario').addEventListener('click', () => loadScenario($('scenario').value));
$('clearAll').addEventListener('click', () => { if (running) return; layout = []; store.set('fx-layout', '[]'); buildAll(); select(null); });
function loadScenario(k) {
  if (running) return; scenarioKey = k; store.set('fx-scenario', k);
  layout = JSON.parse(JSON.stringify(SCENARIOS[k].layout)); store.set('fx-layout', JSON.stringify(layout));
  clearFault(); buildAll(); select(null); simTime = 0;
  editor.setValue(SCENARIOS[k][lang]); exSel.value = k; $('scenario').value = k;
  log(`Loaded scenario: ${SCENARIOS[k].title}`, 'o');
}
const PROPS = {
  railrobot: [['length', 'Rail length, mm', 'number', 600, 3000, 50]],
  conveyor: [['length', 'Length, mm', 'number', 200, 3000, 50], ['mode', 'Mode', ['in', 'out', 'line']], ['part', 'Spawns', ['blank', 'box', 'base', 'housing', 'cap']], ['every', 'Every, s', 'number', 1, 60, 0.5], ['speed', 'Belt speed, mm/s', 'number', 20, 300, 10], ['gates', 'Gate positions (line)', 'text']],
  cnc: [['cycle', 'Cycle time, s', 'number', 2, 300, 1]],
  tray: [['part', 'Part', ['housing', 'cap', 'blank', 'box']], ['cols', 'Columns', 'number', 1, 6, 1], ['rows', 'Rows', 'number', 1, 4, 1], ['refill', 'Auto refill', 'check']],
  pallet: [['part', 'Pattern for', ['box', 'product', 'blank', 'housing']], ['cols', 'Columns', 'number', 1, 5, 1], ['rows', 'Rows', 'number', 1, 5, 1], ['layers', 'Layers', 'number', 1, 6, 1], ['gap', 'Gap, mm', 'number', 10, 60, 2]],
};
function renderSel() {
  const box = $('selProps');
  if (!sel) { box.innerHTML = '<p class="note">Click a machine in the 3D view to select it. Drag to move (10 mm snap), <kbd>R</kbd> rotates by 90°, <kbd>Delete</kbd> removes it. Names are the variables you use in scripts.</p>'; return; }
  const f = PROPS[sel.type] || [];
  box.innerHTML = `<div class="props">
    <label>Name<input id="pName" value="${sel.name}" spellcheck="false"></label>
    <label>X, mm<input id="pX" type="number" step="10" value="${Math.round(sel.x)}"></label>
    <label>Y, mm<input id="pY" type="number" step="10" value="${Math.round(sel.y)}"></label>
    <label>Rotation<select id="pRot">${[0, 90, 180, 270].map(a => `<option ${a === sel.rot ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
    ${f.map(([k, l, t, mn, mx, st]) => Array.isArray(t) ? `<label>${l}<select data-k="${k}">${t.map(o => `<option ${String(sel.props[k]) === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`
      : t === 'check' ? `<label class="ck"><input type="checkbox" data-k="${k}" ${sel.props[k] ? 'checked' : ''}> ${l}</label>`
      : `<label>${l}<input data-k="${k}" type="${t}" ${t === 'number' ? `min="${mn}" max="${mx}" step="${st}"` : ''} value="${sel.props[k] ?? ''}"></label>`).join('')}
  </div><div class="row"><button class="b" id="pRotate">⟳ Rotate 90°</button><button class="b" id="pDelete">✕ Delete</button></div><p class="err" id="pErr"></p>`;
  const apply = () => {
    const nm = $('pName').value.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nm) || RESERVED.has(nm)) { $('pErr').textContent = 'Name must be a valid identifier (letters, digits, _), not a reserved word.'; return; }
    if (items.some(i => i !== sel && i.name === nm)) { $('pErr').textContent = 'Another machine already has this name.'; return; }
    sel.name = nm; sel.x = +$('pX').value; sel.y = +$('pY').value; sel.rot = +$('pRot').value;
    box.querySelectorAll('[data-k]').forEach(el => { const k = el.dataset.k; sel.props[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; });
    saveLayout(); rebuildKeepCam(nm);
  };
  box.querySelectorAll('input,select').forEach(el => el.addEventListener('change', apply));
  $('pRotate').addEventListener('click', () => { sel.rot = (sel.rot + 90) % 360; saveLayout(); rebuildKeepCam(sel.name); });
  $('pDelete').addEventListener('click', deleteSel);
}
function renderSelPos() { if (sel && $('pX')) { $('pX').value = Math.round(sel.x); $('pY').value = Math.round(sel.y); } }
const RESERVED = new Set(['cell', 'log', 'sleep', 'await', 'async', 'function', 'const', 'let', 'var', 'for', 'if', 'else', 'while', 'return', 'class', 'new', 'this', 'import', 'from', 'def', 'in', 'is', 'not', 'and', 'or', 'pass', 'lambda', 'True', 'False', 'None', 'asyncio', 'Promise', 'Math', 'JSON', 'console', 'window', 'document', 'Kin']);

// ================= simulation tick =================
function tick(dt) {
  if (!faulted) {
    for (const r of robots) r.step(dt);
    for (const it of items) it.update(dt);
  }
  // falling parts
  for (const p of parts) if (p.falling) {
    p.vz -= 9810 * dt; p.mesh.position.z += p.vz * dt;
    const P = p.pose(), bottom = P.z - p.size[2] / 2, sup = supportFor(p, bottom - p.vz * dt);
    if (bottom <= sup.z) {
      p.mesh.position.z += sup.z - bottom; p.falling = false; p.vz = 0;
      if (sup.owner instanceof Part) { sup.owner.mesh.attach(p.mesh); p.on = sup.owner; }
      else if (sup.owner) { p.on = sup.owner; sup.owner.land && sup.owner.land(p); }
      else p.on = null;
    }
  }
  if (!faulted && robots.length) {
    const solids = items.flatMap(it => it.solids()), probes = robots.map(r => r.probe());
    for (let i = 0; i < robots.length; i++) { const c = robots[i].collide(probes[i], solids); if (c) return fault(`${robots[i].name} collided with ${c}`); }
    for (let i = 0; i < robots.length; i++) for (let j = i + 1; j < robots.length; j++) {
      const A = probes[i].chain, B = probes[j].chain;
      for (let a = 0; a < A.length - 1; a++) for (let b = 0; b < B.length - 1; b++) if (segDist(A[a], A[a + 1], B[b], B[b + 1]) < 70) return fault(`${robots[i].name} collided with ${robots[j].name}`);
    }
  }
  if (waiters.length) { const ws = waiters; waiters = []; for (const w of ws) { let v; try { v = w.pred(); } catch (e) { w.h.rej(e); continue; } if (v) w.h.res(v); else waiters.push(w); } }
}
function supportFor(p, prevBottom) {
  const P = p.pose(); let best = { z: 0, owner: null };
  for (const it of items) for (const s of it.surfaces()) if (s.z <= prevBottom + 3 && s.z > best.z && inRect(P.x, P.y, s)) best = { z: s.z, owner: s.owner || null };
  for (const o of parts) {
    if (o === p || o.falling || carried(o) || isDesc(o, p)) continue;
    const t = o.pose().z + o.size[2] / 2; if (t <= prevBottom + 3 && t > best.z && overlap2d(p, o)) best = { z: t, owner: o };
  }
  return best;
}

// ================= script runtime =================
function scriptEnv() {
  const env = {};
  for (const it of items) env[it.name] = it.api();
  env.cell = {
    parts: () => parts.map(p => p.info()), items: () => items.map(i => ({ name: i.name, type: i.type, status: i.status() })),
    stats: () => stats(), get time() { return +simTime.toFixed(2); },
  };
  env.log = (...a) => log(a.map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)).join(' '));
  env.sleep = ms => { const t1 = simTime + ms / 1000; return waitUntil(() => simTime >= t1 - 1e-9); };
  return env;
}
function stats() {
  const produced = items.reduce((a, i) => a + (i.type === 'conveyor' && i.props.mode === 'out' ? i.count : 0) + (i.type === 'pallet' ? i.contents().length : 0), 0);
  const rejected = items.reduce((a, i) => a + (i.type === 'bin' ? i.count : 0), 0);
  return { time: +simTime.toFixed(1), produced, rejected, perHour: simTime > 1 ? +(produced / simTime * 3600).toFixed(1) : 0 };
}
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let runStart = 0;
async function runProgram(label, body) {
  if (running) return;
  if (faulted) clearFault();
  running = true; stopFlag = false; setUi(); select(null); runStart = simTime;
  setState('Running', 'run'); log('▶ ' + label, 'o');
  try { await body(); log('■ Finished', 'o'); setState('Ready'); }
  catch (e) {
    if (e.code === 'STOP' || stopFlag) { log('■ Stopped by operator'); setState('Stopped'); }
    else if (!faulted) { log('Error: ' + e.message, 'e'); setState('Error', 'err'); showFault(e.message); }
  }
  running = false; setUi();
}
function runJs(code) { const env = scriptEnv(), names = Object.keys(env); return new AsyncFunction(...names, code)(...names.map(n => env[n])); }
const PY_PRELUDE = `
import js
from js import Object
from pyodide.ffi import to_js
class _D(dict):
    def __getattr__(self, k):
        try: return self[k]
        except KeyError: raise AttributeError(k)
def _w(v):
    if isinstance(v, dict): return _D({k: _w(x) for k, x in v.items()})
    if isinstance(v, (list, tuple)): return [_w(x) for x in v]
    return v
def _py(v):
    if hasattr(v, "to_py"):
        try: return _w(v.to_py())
        except Exception: return v
    return v
def _js(v):
    if isinstance(v, _W): return v._o
    return to_js(v, dict_converter=Object.fromEntries)
async def _aw(p): return _py(await p)
class _W:
    def __init__(self, o): object.__setattr__(self, "_o", o)
    def __getattr__(self, k):
        v = getattr(self._o, k)
        if callable(v):
            def f(*a, **kw):
                args = [_js(x) for x in a]
                if kw: args.append(_js(kw))
                r = v(*args)
                return _aw(r) if hasattr(r, "then") else _py(r)
            return f
        return _py(v)
    def __repr__(self): return "<" + str(getattr(self._o, "name", "object")) + ">"
_E = js.__fx
for _k in Object.keys(_E):
    if _k not in ("log", "sleep"): globals()[_k] = _W(getattr(_E, _k))
def log(*a): _E.log(" ".join(str(x) for x in a))
async def sleep(ms): await _E.sleep(ms)
`;
let pyReady = null;
function loadPy() {
  if (pyReady) return pyReady;
  pyReady = new Promise((res, rej) => {
    log('Loading Python (Pyodide, ~10 MB, one time)…');
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
    s.onload = async () => { try { const py = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/' }); log('Python ready', 'o'); res(py); } catch (e) { rej(e); } };
    s.onerror = () => rej(new Error('Failed to load Pyodide')); document.head.append(s);
  });
  pyReady.catch(() => { pyReady = null; });
  return pyReady;
}
async function runPython(code) {
  const py = await loadPy(); window.__fx = scriptEnv();
  const ns = py.globals.get('dict')();
  try { await py.runPythonAsync(PY_PRELUDE, { globals: ns }); await py.runPythonAsync(code, { globals: ns }); }
  catch (e) {
    if (stopFlag) throw new Stop();
    const lines = String(e.message || e).trim().split('\n').filter(Boolean);
    let msg = lines[lines.length - 1].replace(/^(pyodide\.ffi\.)?JsException: (Error: )?/, '');
    const ln = [...String(e.message).matchAll(/File "<exec>", line (\d+)/g)].pop();
    if (ln && !faulted) msg += ` (line ${ln[1]})`;
    throw new Error(msg);
  } finally { ns.destroy(); }
}

// ---------- editor ----------
const exSel = $('examples'), langSel = $('lang');
let lang = store.get('fx-lang') === 'py' ? 'py' : 'js';
const editor = CodeMirror.fromTextArea($('code'), { mode: 'javascript', lineNumbers: true, tabSize: 2, indentUnit: 2, extraKeys: { 'Ctrl-Enter': () => runScript(), 'Cmd-Enter': () => runScript(), Tab: cm => cm.replaceSelection(lang === 'py' ? '    ' : '  ') } });
exSel.innerHTML = Object.entries(SCENARIOS).map(([k, s]) => `<option value="${k}">${s.title}</option>`).join('');
function setLang(l, keep) {
  lang = l; langSel.value = l; store.set('fx-lang', l);
  editor.setOption('mode', l === 'py' ? 'python' : 'javascript'); editor.setOption('indentUnit', l === 'py' ? 4 : 2);
  if (!keep) editor.setValue(store.get('fx-code-' + l) || SCENARIOS[scenarioKey][l]);
}
setLang(lang); exSel.value = scenarioKey;
editor.on('change', () => store.set('fx-code-' + lang, editor.getValue()));
langSel.addEventListener('change', () => setLang(langSel.value));
$('loadEx').addEventListener('click', () => editor.setValue(SCENARIOS[exSel.value][lang]));
const runScript = () => runProgram(lang === 'py' ? 'Python program' : 'JS program', lang === 'py' ? () => runPython(editor.getValue()) : () => runJs(editor.getValue()));
function stopScript() { stopFlag = true; abortAll(new Stop()); }
function clearFault() { faulted = false; showFault(''); setState('Ready'); for (const it of items) if (it.type === 'cnc') it.light.set(it.state === 'running' ? 'green' : 'amber'); }
$('run').addEventListener('click', runScript);
$('stop').addEventListener('click', stopScript);
$('reset').addEventListener('click', () => { stopScript(); stopFlag = false; clearFault(); buildAll(); simTime = 0; log('Cell reset'); });
let tscale = 1; $('tscale').addEventListener('change', e => tscale = +e.target.value);
function setUi() {
  $('run').disabled = running; $('stop').disabled = !running;
  document.querySelectorAll('#t-build button, #t-build input, #t-build select').forEach(x => x.disabled = running);
}

// ================= model =================
const onModel = g => {
  template = g.scene; polishRobot(template);
  for (const r of robots) r.attachModel();
  $('loading').remove();
};
const onModelErr = err => { $('loading').textContent = 'Failed to load the model: ' + (err.message || err); };
if (window.FORMA6_GLB) { const bin = Uint8Array.from(atob(window.FORMA6_GLB), c => c.charCodeAt(0)); new GLTFLoader().parse(bin.buffer, '', onModel, onModelErr); }
else new GLTFLoader().load('forma6.glb', onModel, undefined, onModelErr);

// ================= stats & labels =================
function updateKpi() {
  const s = stats(), t = Math.floor(simTime), mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(t % 60).padStart(2, '0');
  $('kProduced').textContent = s.produced; $('kRejected').textContent = s.rejected; $('kRate').textContent = s.perHour; $('kTime').textContent = `${mm}:${ss}`;
}
function updateLabels() {
  for (const it of items) { const el = it.label.element; el.children[0].textContent = it.name; el.children[1].textContent = it.status(); el.classList.toggle('busy', /running|moving|travelling|scanning/.test(it.status())); }
}
function updateStats() {
  const el = $('statRows'); const T = Math.max(1e-6, simTime);
  el.innerHTML = items.map(it => {
    const busy = it.robot ? it.robot.busyT : it.busyT, u = Math.min(100, 100 * busy / T), util = it.type === 'cnc' || it.robot || it.type === 'vision';
    return `<tr><td><b>${it.name}</b><br><small>${it.type}</small></td><td>${it.status()}</td><td class="n">${util ? `<div class="ub"><i style="width:${u.toFixed(0)}%"></i></div>${u.toFixed(0)} %` : '–'}</td></tr>`;
  }).join('');
}

// ================= main loop =================
let last = performance.now(), frame = 0, simAcc = 0;
const TICK = 0.005;
function loop(now) {
  const dtReal = Math.min(0.05, (now - last) / 1000); last = now;
  simAcc += dtReal * tscale;
  while (simAcc >= TICK) { tick(TICK); simTime += TICK; simAcc -= TICK; }
  stage.render(); if (labelsOn) labelR.render(scene, camera);
  if (++frame % 6 === 0) { updateLabels(); updateKpi(); if (sel) refreshSel(); }
  if (frame % 30 === 0 && document.querySelector('#t-stats.on')) updateStats();
  requestAnimationFrame(loop);
}
buildAll(); setUi(); requestAnimationFrame(loop);
log('Factory ready. Pick a scenario on the Build tab, or press ▶ Run.', 'o');

window.__fx = null;
window.__factory = { pickItem, get buildMode() { return buildMode; }, get sel() { return sel; }, get drag() { return drag; }, items: () => items, robots: () => robots, parts: () => parts, runScript, loadScenario, setLang, editor, stats, camera, controls, stage,
  get running() { return running; }, get faulted() { return faulted; },
  async test(sc, l = 'js', max = 900) {
    setLang(l, true); if (sc) loadScenario(sc); window.__hit = null;
    const p = runScript(); let n = 0; while (n++ < max * 4 && running) { this.advance(0.25); await new Promise(r => setTimeout(r, 0)); } await p;
    return [...document.querySelectorAll('#log div')].map(d => d.textContent).slice(-16).join('\n') + '\nHIT ' + JSON.stringify(window.__hit) + '\nSTATS ' + JSON.stringify(stats());
  },
  advance(sec) { for (let k = 0; k < Math.round(sec / TICK); k++) { tick(TICK); simTime += TICK; } updateLabels(); updateKpi(); } };
