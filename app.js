import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createStage, polishRobot, isDark, addDetail } from './look.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

const K = window.Kin, R = K.ROBOT, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const $ = id => document.getElementById(id);

// ================= UI basics =================
const logEl = $('log');
let simTime = 0;
function log(msg, cls = '') {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  const t = document.createElement('span'); t.className = 't'; t.textContent = simTime.toFixed(2).padStart(7) + ' s  ';
  line.append(t, document.createTextNode(msg));
  logEl.append(line); logEl.scrollTop = logEl.scrollHeight;
}
function setState(txt, kind) { $('stateTxt').textContent = txt; $('dot').className = 'dot ' + (kind || ''); }
function showFault(msg) { const f = $('fault'); f.textContent = msg; f.classList.toggle('on', !!msg); }

document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 't-' + b.dataset.t));
  if (b.dataset.t === 'script') editor.refresh();
  if (b.dataset.t === 'load') drawChart();
}));

// ================= three.js scene (Z-up, millimetres) =================
const cell = $('cell');
const stage = createStage(cell, { center: [120, 0], camPos: [980, -820, 640], target: [170, 0, 130], shadowExtent: 700, gridCell: 250, fogNear: 2600, fogFar: 6500 });
const { renderer, scene, camera, controls } = stage;
const dark = isDark;
$('cinema').addEventListener('click', () => stage.setCinema(!stage.cinema));

// ================= robot kinematic tree =================
const J = [];
const base = new THREE.Group(); scene.add(base);
J[0] = new THREE.Group(); base.add(J[0]);
J[1] = new THREE.Group(); J[1].position.set(0, 0, R.D1); J[0].add(J[1]);
J[2] = new THREE.Group(); J[2].position.set(0, 0, R.L2); J[1].add(J[2]);
J[3] = new THREE.Group(); J[3].position.set(R.A4, 0, 0); J[2].add(J[3]);
J[4] = new THREE.Group(); J[4].position.set(R.L3 - R.A4, 0, 0); J[3].add(J[4]);
J[5] = new THREE.Group(); J[4].add(J[5]);
const fingerL = new THREE.Group(), fingerR = new THREE.Group(); J[5].add(fingerL, fingerR);
const linkParent = { link0: base, link1: J[0], link2: J[1], link3: J[2], link4: J[3], link5: J[4], link6: J[5], finger_l: fingerL, finger_r: fingerR };

let q = R.home.slice(), gw = 40;
function applyQ() {
  J[0].rotation.z = q[0] * D2R; J[1].rotation.y = q[1] * D2R; J[2].rotation.y = q[2] * D2R;
  J[3].rotation.x = q[3] * D2R; J[4].rotation.y = q[4] * D2R; J[5].rotation.x = q[5] * D2R;
  fingerL.position.y = gw / 2; fingerR.position.y = -gw / 2;
}
applyQ();

const onModel = g => {
  for (const [name, parent] of Object.entries(linkParent)) {
    const node = g.scene.getObjectByName(name); if (!node) continue;
    const holder = new THREE.Group(); holder.rotation.x = Math.PI / 2; holder.scale.setScalar(1000); // glTF Y-up metres -> Z-up mm
    holder.add(node); parent.add(holder);
    polishRobot(node);
  }
  $('loading').remove();
};
const onModelErr = err => { $('loading').textContent = 'Failed to load the model: ' + (err.message || err); };
if (window.FORMA6_GLB) {   // model embedded as base64 (model.js) so the page works from any host
  const bin = Uint8Array.from(atob(window.FORMA6_GLB), c => c.charCodeAt(0));
  new GLTFLoader().parse(bin.buffer, '', onModel, onModelErr);
} else new GLTFLoader().load('forma6.glb', onModel, undefined, onModelErr);

// TCP marker
const tcpMark = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 8), new THREE.MeshBasicMaterial({ color: 0x2dd4bf }));
tcpMark.position.set(R.D6 + R.TOOL, 0, 0); J[5].add(tcpMark);

// ================= work cell: zones & objects =================
const ZONES = [
  { name: 'A', color: '#e5484d', x: 60, y: -290 },
  { name: 'B', color: '#3e63dd', x: 60, y: 290 },
  { name: 'C', color: '#30a46c', x: 250, y: 230 },
];
for (const z of ZONES) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshStandardMaterial({ color: z.color, transparent: true, opacity: 0.28, roughness: 1 }));
  m.position.set(z.x, z.y, 0.4); m.receiveShadow = true; scene.add(m);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(90, 90)), new THREE.LineBasicMaterial({ color: z.color }));
  e.position.copy(m.position); scene.add(e);
}
const INITIAL = [
  { name: 'red', color: '#e5484d', shape: 'box', x: 250, y: -130, size: [30, 30, 30], yaw: 0, mass: 0.03 },
  { name: 'blue', color: '#3e63dd', shape: 'box', x: 290, y: 20, size: [30, 30, 30], yaw: 25, mass: 0.03 },
  { name: 'green', color: '#30a46c', shape: 'box', x: 220, y: 140, size: [30, 30, 30], yaw: -15, mass: 0.03 },
  { name: 'yellow', color: '#f5b400', shape: 'cyl', x: 330, y: -60, size: [28, 28, 40], yaw: 0, mass: 0.03 },
  { name: 'white', color: '#f1f3f5', shape: 'box', x: 190, y: -10, size: [40, 26, 20], yaw: 50, mass: 0.025 },
];
let objects = [];
function makeObject(spec, id) {
  const [sx, sy, sz] = spec.size;
  const geo = spec.shape === 'cyl' ? new THREE.CylinderGeometry(sx / 2, sx / 2, sz, 36).rotateX(Math.PI / 2) : new THREE.BoxGeometry(sx, sy, sz);
  const mesh = new THREE.Mesh(geo, addDetail(new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.55 }), 'plastic', { amount: 1.5 }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(spec.x, spec.y, sz / 2); mesh.rotation.z = spec.yaw * D2R;
  scene.add(mesh);
  return { id, name: spec.name, color: spec.color, shape: spec.shape, size: [sx, sy, sz], mass: spec.mass, mesh, held: false, vz: 0, falling: false };
}
function resetObjects() { for (const o of objects) o.mesh.removeFromParent(); objects = INITIAL.map(makeObject); }
resetObjects();

function objPose(o) {
  const p = new THREE.Vector3(), qt = new THREE.Quaternion(); o.mesh.getWorldPosition(p); o.mesh.getWorldQuaternion(qt);
  const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(qt);
  return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(ax.y, ax.x) * R2D };
}
// point inside an (upright) object, with margin
function inside(o, pt, m = 0) {
  const P = objPose(o), c = Math.cos(-P.yaw * D2R), s = Math.sin(-P.yaw * D2R);
  const dx = pt[0] - P.x, dy = pt[1] - P.y;
  const lx = dx * c - dy * s, ly = dx * s + dy * c, lz = pt[2] - P.z;
  const [sx, sy, sz] = o.size;
  if (Math.abs(lz) > sz / 2 + m) return false;
  if (o.shape === 'cyl') return Math.hypot(lx, ly) <= sx / 2 + m;
  return Math.abs(lx) <= sx / 2 + m && Math.abs(ly) <= sy / 2 + m;
}
// 2D footprint overlap via separating axis
function corners(o) {
  const P = objPose(o), c = Math.cos(P.yaw * D2R), s = Math.sin(P.yaw * D2R), [sx, sy] = o.size;
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [P.x + c * a * sx / 2 - s * b * sy / 2, P.y + s * a * sx / 2 + c * b * sy / 2]);
}
function overlap2d(a, b) {
  const A = corners(a), B = corners(b);
  for (const poly of [A, B]) for (let i = 0; i < 4; i++) {
    const p = poly[i], n = poly[(i + 1) % 4], ax = [-(n[1] - p[1]), n[0] - p[0]];
    const pr = P => P.map(v => v[0] * ax[0] + v[1] * ax[1]);
    const a1 = pr(A), b1 = pr(B);
    if (Math.max(...a1) < Math.min(...b1) - 0.01 || Math.max(...b1) < Math.min(...a1) - 0.01) return false;
  }
  return true;
}
function supportTop(o) {
  let top = 0;
  for (const b of objects) if (b !== o && !b.held && !b.falling && overlap2d(o, b)) top = Math.max(top, objPose(b).z + b.size[2] / 2);
  return top;
}

// ================= safety checks (same geometry as kin.js frames) =================
const L6pt = (F, v) => { const r = F.R, p = F.p; return [p[0] + r[0] * v[0] + r[1] * v[1] + r[2] * v[2], p[1] + r[3] * v[0] + r[4] * v[1] + r[5] * v[2], p[2] + r[6] * v[0] + r[7] * v[1] + r[8] * v[2]]; };
function checkCollisions() {
  const f = K.fkFrames(q), F6 = f.F[5];
  const tips = [L6pt(F6, [R.D6 + 102, gw / 2 + 6, 0]), L6pt(F6, [R.D6 + 102, -gw / 2 - 6, 0])];
  const body = [];
  for (const y of [-40, 0, 40]) for (const z of [-22, 22]) body.push(L6pt(F6, [R.D6 + 44, y, z]));
  const pts = [...tips, ...body, f.flange, f.F[4].p, f.F[3].p];
  if (pts.some(p => p[2] < 0.5)) return 'Collision with the table';
  for (const p of [f.F[4].p, f.flange, ...body]) if (Math.hypot(p[0], p[1]) < 95 && p[2] < 240) return 'Collision with the robot base';
  for (const o of objects) {
    if (o.held || o.falling) continue;
    for (const p of [...tips, ...body]) if (inside(o, p, -0.5)) return `Gripper collided with object "${o.name}"`;
  }
  const h = objects.find(o => o.held);
  if (h) {
    const P = objPose(h), bottom = P.z - h.size[2] / 2;
    if (bottom < -0.5) return `Object "${h.name}" hit the table`;
    for (const o of objects) if (o !== h && !o.falling && overlap2d(h, o) && bottom < objPose(o).z + o.size[2] / 2 - 1 && P.z + h.size[2] / 2 > objPose(o).z - o.size[2] / 2) return `Object "${h.name}" collided with "${o.name}"`;
  }
  return null;
}

// ================= executor =================
let task = null;          // {kind, plan|..., t, res, rej}
let running = false, stopFlag = false, faulted = false;
class Stop extends Error { constructor() { super('Stopped'); this.code = 'STOP'; } }
function guard() { if (stopFlag) throw new Stop(); if (faulted) throw new Error('Robot is in protective stop'); }
function runTask(t) { return new Promise((res, rej) => { task = Object.assign(t, { t: 0, res, rej }); }); }

function fault(msg) {
  faulted = true; showFault('Protective stop: ' + msg); setState('Fault', 'err'); log('FAULT: ' + msg, 'e');
  if (task) { const r = task.rej; task = null; r(new Error(msg)); }
}

let rec = null;   // joint trajectory of the current/last program, sampled every 10 ms of sim time
function tick(dt) {
  if (rec && rec.on) {
    if (++rec.n % 2 === 0) { rec.q.push(q.slice()); const h = objects.find(o => o.held); rec.m.push(h ? h.mass : 0); }  // tick is exactly 5 ms
  }
  for (const o of objects) if (o.falling) {
    o.vz -= 9810 * dt; const P = o.mesh.position; P.z += o.vz * dt;
    const top = supportTop(o) + o.size[2] / 2;
    if (P.z <= top) { P.z = top; o.falling = false; o.vz = 0; }
  }
  if (!task) return;
  task.t += dt;
  if (task.kind === 'move') {
    const T = task.plan.T, t = Math.min(task.t, T);
    q = task.plan.at(t); applyQ();
    const c = checkCollisions(); if (c) return fault(c);
    if (task.t >= T) { const r = task.res; task = null; r(); }
  } else if (task.kind === 'grip') {
    const dir = Math.sign(task.target - gw), step = R.gripper.speed * dt;
    gw = Math.abs(task.target - gw) <= step ? task.target : gw + dir * step; applyQ();
    if (gw === task.target) {
      if (task.obj) { task.obj.held = true; J[5].attach(task.obj.mesh); }
      const r = task.res, res = { width: +gw.toFixed(1), holding: !!task.obj }; task = null; r(res);
    }
  } else if (task.kind === 'wait') {
    if (task.t >= task.T) { const r = task.res; task = null; r(); }
  }
}

// ================= robot API exposed to scripts =================
const fmtPose = p => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), rx: +p.rx.toFixed(2), ry: +p.ry.toFixed(2), rz: +p.rz.toFixed(2) });
function toJoints(target) {
  if (Array.isArray(target)) { if (target.length !== 6) throw new Error('moveJ: 6 joint angles required'); return target.map(Number); }
  const s = K.ik(target, q); if (!s) throw new K.MotionError('REACH', 'Pose unreachable: ' + K.fmtP({ rx: 0, ry: 0, rz: 0, ...target })); return s;
}
const robot = {
  async moveJ(target, opt = {}) { guard(); const plan = K.planJoint(q, toJoints(target), opt); return runTask({ kind: 'move', plan }); },
  async moveL(pose, opt = {}) { guard(); const plan = K.planLinear(q, { rx: 0, ry: 0, rz: 0, ...pose }, opt); return runTask({ kind: 'move', plan }); },
  async moveRel(d = {}, opt = {}) { const p = K.fk(q); return robot.moveL({ x: p.x + (d.dx || 0), y: p.y + (d.dy || 0), z: p.z + (d.dz || 0), rx: p.rx + (d.drx || 0), ry: p.ry + (d.dry || 0), rz: p.rz + (d.drz || 0) }, opt); },
  async home(opt) { return robot.moveJ(R.home, opt); },
  joints: () => q.map(v => +v.toFixed(3)),
  pose: () => fmtPose(K.fk(q)),
  ik: (p, seed) => K.ik({ rx: 0, ry: 0, rz: 0, ...p }, seed || q) || undefined,
  fk: j => fmtPose(K.fk(j)),
  limits: R.limits.map(l => l.slice()),
};
const gripper = {
  get width() { return +gw.toFixed(1); },
  get holding() { return objects.some(o => o.held); },
  async open(width = R.gripper.max) {
    guard(); width = Math.max(R.gripper.min, Math.min(R.gripper.max, width));
    const h = objects.find(o => o.held);
    if (h) { scene.attach(h.mesh); h.held = false; const P = objPose(h); h.mesh.rotation.set(0, 0, P.yaw * D2R); h.falling = true; h.vz = 0; }
    return runTask({ kind: 'grip', target: width });
  },
  async close() {
    guard();
    const F6 = K.fkFrames(q).F[5], tcp = L6pt(F6, [R.D6 + R.TOOL, 0, 0]);
    const u = [F6.R[1], F6.R[4], F6.R[7]];           // opening axis (link6 Y) in base frame
    let target = 0, obj = null;
    for (const o of objects) {
      if (o.held || o.falling || !inside(o, tcp, 1)) continue;
      const P = objPose(o), c = Math.cos(P.yaw * D2R), s = Math.sin(P.yaw * D2R), [sx, sy, sz] = o.size;
      const ext = o.shape === 'cyl' ? sx * Math.hypot(u[0], u[1]) + sz * Math.abs(u[2])
        : Math.abs(u[0] * c + u[1] * s) * sx + Math.abs(-u[0] * s + u[1] * c) * sy + Math.abs(u[2]) * sz;
      if (ext < gw - 0.3) { target = ext; obj = o; }
    }
    return runTask({ kind: 'grip', target, obj });
  },
};
const sim = {
  objects: () => objects.map(o => { const P = objPose(o); return { id: o.id, name: o.name, color: o.color, shape: o.shape, x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2), size: { x: o.size[0], y: o.size[1], z: o.size[2] }, yaw: +P.yaw.toFixed(2), mass: o.mass, held: o.held }; }),
  zones: () => ZONES.map(z => ({ ...z })),
};
const sleep = ms => { guard(); return runTask({ kind: 'wait', T: ms / 1000 }); };


// ================= script editor & runner =================
const EXAMPLES = {
  'Pick & place (red → zone A)': `// Pick the red cube and place it in the red zone A
const DOWN = { rx: 180, ry: 0 };          // gripper points down

async function pick(o) {
  const top = o.z + o.size.z / 2;
  await gripper.open(Math.min(60, Math.max(o.size.x, o.size.y) + 20));
  await robot.moveJ({ x: o.x, y: o.y, z: top + 60, ...DOWN, rz: o.yaw });
  await robot.moveL({ x: o.x, y: o.y, z: top - 12, ...DOWN, rz: o.yaw }, { speed: 80 });
  const g = await gripper.close();
  if (!g.holding) throw new Error('Failed to grasp ' + o.name);
  await robot.moveRel({ dz: 70 }, { speed: 120 });
}

async function place(x, y, z, rz = 0) {   // z = height of the object bottom
  const h = held.size.z;
  await robot.moveJ({ x, y, z: z + h + 60, ...DOWN, rz });
  await robot.moveL({ x, y, z: z + h - 12 + 0.5, ...DOWN, rz }, { speed: 60 });
  await gripper.open(50);
  await robot.moveRel({ dz: 60 }, { speed: 120 });
}

const red = sim.objects().find(o => o.name === 'red');
const A = sim.zones().find(z => z.name === 'A');
let held = red;
await robot.home();
await pick(red);
await place(A.x, A.y, 0);
await robot.home();
log('Done:', JSON.stringify(robot.pose()));
`,
  'Sort by color': `// Put each cube into the zone of its color
const DOWN = { rx: 180, ry: 0 };
const zoneFor = { red: 'A', blue: 'B', green: 'C' };

for (const name of ['red', 'blue', 'green']) {
  const o = sim.objects().find(o => o.name === name);
  const z = sim.zones().find(z => z.name === zoneFor[name]);
  const top = o.z + o.size.z / 2;
  await gripper.open(50);
  await robot.moveJ({ x: o.x, y: o.y, z: top + 60, ...DOWN, rz: o.yaw });
  await robot.moveL({ x: o.x, y: o.y, z: top - 12, ...DOWN, rz: o.yaw }, { speed: 100 });
  await gripper.close();
  await robot.moveRel({ dz: 80 });
  await robot.moveJ({ x: z.x, y: z.y, z: o.size.z + 80, ...DOWN, rz: 0 });
  await robot.moveL({ x: z.x, y: z.y, z: o.size.z - 11.5, ...DOWN, rz: 0 }, { speed: 80 });
  await gripper.open(50);
  await robot.moveRel({ dz: 80 });
  log(name, '→ zone', zoneFor[name]);
}
await robot.home();
`,
  'Three-cube tower': `// Stack the cubes on top of each other in zone C
const DOWN = { rx: 180, ry: 0 };
const C = sim.zones().find(z => z.name === 'C');
let level = 0;                             // tower top height, mm

for (const name of ['red', 'blue', 'green']) {
  const o = sim.objects().find(o => o.name === name);
  const top = o.z + o.size.z / 2, h = o.size.z;
  await gripper.open(50);
  await robot.moveJ({ x: o.x, y: o.y, z: top + 60, ...DOWN, rz: o.yaw });
  await robot.moveL({ x: o.x, y: o.y, z: top - 12, ...DOWN, rz: o.yaw }, { speed: 100 });
  await gripper.close();
  await robot.moveRel({ dz: level + 60 });
  await robot.moveJ({ x: C.x, y: C.y, z: level + h + 60, ...DOWN, rz: 0 });
  await robot.moveL({ x: C.x, y: C.y, z: level + h - 12 + 0.5, ...DOWN, rz: 0 }, { speed: 40 });
  await gripper.open(50);
  await robot.moveRel({ dz: 50 }, { speed: 80 });
  level += h;
  log('Tower height', level, 'mm');
}
await robot.home();
`,
  'Square with straight lines (moveL)': `// TCP traces a 120 mm square at 80 mm height — linear interpolation test
const P = { x: 200, y: -60, z: 80, rx: 180, ry: 0, rz: 0 };
await robot.moveJ(P);
for (const [dx, dy] of [[120, 0], [0, 120], [-120, 0], [0, -120]]) {
  await robot.moveRel({ dx, dy }, { speed: 150 });
}
log('Pose:', JSON.stringify(robot.pose()));
await robot.home();
`,
  'Limits & faults (error example)': `// This program deliberately drives the gripper into the table — the controller will stop the robot
await robot.moveJ({ x: 250, y: 0, z: 60, rx: 180, ry: 0, rz: 0 });
await robot.moveL({ x: 250, y: 0, z: -20, rx: 180, ry: 0, rz: 0 }, { speed: 50 });
`,
};
// ---------- Python examples (same API, same behaviour) ----------
const EXAMPLES_PY = {
  'Pick & place (Python)': `# Pick the red cube and place it in the red zone A
DOWN = dict(rx=180, ry=0)

async def pick(o):
    top = o.z + o.size.z / 2
    await gripper.open(min(60, max(o.size.x, o.size.y) + 20))
    await robot.moveJ(dict(x=o.x, y=o.y, z=top + 60, rz=o.yaw, **DOWN))
    await robot.moveL(dict(x=o.x, y=o.y, z=top - 12, rz=o.yaw, **DOWN), speed=80)
    g = await gripper.close()
    if not g.holding:
        raise RuntimeError("Failed to grasp " + o.name)
    await robot.moveRel(dz=70, speed=120)

async def place(x, y, h, rz=0):          # h = object height
    await robot.moveJ(dict(x=x, y=y, z=h + 60, rz=rz, **DOWN))
    await robot.moveL(dict(x=x, y=y, z=h - 11.5, rz=rz, **DOWN), speed=60)
    await gripper.open(50)
    await robot.moveRel(dz=60, speed=120)

red = next(o for o in sim.objects() if o.name == "red")
A = next(z for z in sim.zones() if z.name == "A")
await robot.home()
await pick(red)
await place(A.x, A.y, red.size.z)
await robot.home()
log("Done:", robot.pose())
`,
  'Sort by color (Python)': `# Put each cube into the zone of its color
DOWN = dict(rx=180, ry=0)
zone_for = {"red": "A", "blue": "B", "green": "C"}
zones = {z.name: z for z in sim.zones()}

for name, zn in zone_for.items():
    o = next(o for o in sim.objects() if o.name == name)
    z = zones[zn]
    top = o.z + o.size.z / 2
    await gripper.open(50)
    await robot.moveJ(dict(x=o.x, y=o.y, z=top + 60, rz=o.yaw, **DOWN))
    await robot.moveL(dict(x=o.x, y=o.y, z=top - 12, rz=o.yaw, **DOWN), speed=100)
    await gripper.close()
    await robot.moveRel(dz=80)
    await robot.moveJ(dict(x=z.x, y=z.y, z=o.size.z + 80, rz=0, **DOWN))
    await robot.moveL(dict(x=z.x, y=z.y, z=o.size.z - 11.5, rz=0, **DOWN), speed=80)
    await gripper.open(50)
    await robot.moveRel(dz=80)
    log(name, "→ zone", zn)
await robot.home()
`,
  'Square with straight lines (Python)': `# TCP traces a 120 mm square at 80 mm height
await robot.moveJ(dict(x=200, y=-60, z=80, rx=180, ry=0, rz=0))
for dx, dy in [(120, 0), (0, 120), (-120, 0), (0, -120)]:
    await robot.moveRel(dx=dx, dy=dy, speed=150)
log("Pose:", robot.pose())
await robot.home()
`,
};
const EX = { js: EXAMPLES, py: EXAMPLES_PY };

// ---------- editor with language switch ----------
const sel = $('examples'), langSel = $('lang');
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
let lang = store.get('forma6-lang') === 'py' ? 'py' : 'js';
const editor = CodeMirror.fromTextArea($('code'), { mode: 'javascript', lineNumbers: true, tabSize: 2, indentUnit: 2, extraKeys: { 'Ctrl-Enter': () => runScript(), 'Cmd-Enter': () => runScript(), Tab: cm => cm.replaceSelection(lang === 'py' ? '    ' : '  ') } });
function setLang(l, keepText) {
  lang = l; langSel.value = l; store.set('forma6-lang', l);
  editor.setOption('mode', l === 'py' ? 'python' : 'javascript');
  editor.setOption('indentUnit', l === 'py' ? 4 : 2);
  sel.innerHTML = Object.keys(EX[l]).map(k => `<option>${k}</option>`).join('');
  if (!keepText) editor.setValue(store.get('forma6-code-en-' + l) || EX[l][Object.keys(EX[l])[0]]);
}
setLang(lang);
editor.on('change', () => store.set('forma6-code-en-' + lang, editor.getValue()));
langSel.addEventListener('change', () => setLang(langSel.value));
$('loadEx').addEventListener('click', () => editor.setValue(EX[lang][sel.value]));

// ---------- program runner (JS, Python, taught points) ----------
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const userLog = (...a) => log(a.map(v => typeof v === 'object' ? JSON.stringify(v) : String(v)).join(' '));
async function runProgram(label, body) {
  if (running) return;
  if (faulted) clearFault();
  running = true; stopFlag = false; setUi();
  rec = { q: [q.slice()], m: [0], n: 0, on: true };
  setState('Running', 'run'); log('▶ ' + label, 'o');
  try {
    await body();
    log('■ Finished', 'o'); setState('Ready');
  } catch (e) {
    if (e.code === 'STOP' || stopFlag) { log('■ Stopped by operator'); setState('Stopped'); }
    else if (!faulted) { log('Error: ' + e.message, 'e'); setState('Error', 'err'); showFault(e.message); }
  }
  rec.on = false; running = false; setUi(); updateLoads();
}
const runScript = () => runProgram(lang === 'py' ? 'Python program' : 'JS program', lang === 'py' ? () => runPython(editor.getValue()) : () => new AsyncFunction('robot', 'gripper', 'sim', 'log', 'sleep', 'Kin', editor.getValue())(robot, gripper, sim, userLog, sleep, K));

// ---------- Python (Pyodide) bridge ----------
window.__forma = {
  moveJ: (t, o) => robot.moveJ(t, o || {}), moveL: (p, o) => robot.moveL(p, o || {}), moveRel: (d, o) => robot.moveRel(d, o || {}),
  home: o => robot.home(o || {}), joints: () => robot.joints(), pose: () => robot.pose(), ik: p => robot.ik(p), fk: j => robot.fk(j),
  gopen: w => gripper.open(w), gclose: () => gripper.close(), gwidth: () => gripper.width, gholding: () => gripper.holding,
  objects: () => sim.objects(), zones: () => sim.zones(), log: s => log(String(s)), sleep: ms => sleep(ms),
};
const PY_PRELUDE = `
import js
from js import Object
from pyodide.ffi import to_js
_A = js.__forma
class _D(dict):
    def __getattr__(self, k):
        try: return self[k]
        except KeyError: raise AttributeError(k)
def _w(v):
    if isinstance(v, dict): return _D({k: _w(x) for k, x in v.items()})
    if isinstance(v, (list, tuple)): return [_w(x) for x in v]
    return v
def _py(v): return _w(v.to_py()) if hasattr(v, "to_py") else v
def _js(v): return to_js(v, dict_converter=Object.fromEntries)
class _Robot:
    async def moveJ(self, target, **o): await _A.moveJ(_js(target), _js(o))
    async def moveL(self, pose, **o): await _A.moveL(_js(pose), _js(o))
    async def moveRel(self, d=None, **o):
        d = dict(d or {}); opt = {k: o.pop(k) for k in ("speed", "accel") if k in o}; d.update(o)
        await _A.moveRel(_js(d), _js(opt))
    async def home(self, **o): await _A.home(_js(o))
    def joints(self): return _py(_A.joints())
    def pose(self): return _py(_A.pose())
    def ik(self, pose):
        r = _A.ik(_js(pose))
        return None if r is None else _py(r)
    def fk(self, j): return _py(_A.fk(_js(j)))
    move_j = moveJ; move_l = moveL; move_rel = moveRel
class _Gripper:
    async def open(self, width=60): await _A.gopen(width)
    async def close(self): return _py(await _A.gclose())
    @property
    def width(self): return _A.gwidth()
    @property
    def holding(self): return bool(_A.gholding())
class _Sim:
    def objects(self): return _py(_A.objects())
    def zones(self): return _py(_A.zones())
robot, gripper, sim = _Robot(), _Gripper(), _Sim()
def log(*a): _A.log(" ".join(str(x) for x in a))
async def sleep(ms): await _A.sleep(ms)
`;
let pyReady = null;
function loadPy() {
  if (pyReady) return pyReady;
  pyReady = new Promise((res, rej) => {
    log('Loading Python (Pyodide, ~10 MB, one time)…');
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js';
    s.onload = async () => { try { const py = await loadPyodide({ indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/' }); log('Python ready', 'o'); res(py); } catch (e) { rej(e); } };
    s.onerror = () => rej(new Error('Failed to load Pyodide'));
    document.head.append(s);
  });
  pyReady.catch(() => { pyReady = null; });
  return pyReady;
}
async function runPython(code) {
  const py = await loadPy();
  const ns = py.globals.get('dict')();
  try {
    await py.runPythonAsync(PY_PRELUDE, { globals: ns });
    await py.runPythonAsync(code, { globals: ns });
  } catch (e) {
    if (stopFlag) throw new Stop();
    const lines = String(e.message || e).trim().split('\n').filter(Boolean);
    let msg = lines[lines.length - 1].replace(/^(pyodide\.ffi\.)?JsException: (Error: )?/, '');
    const ln = [...String(e.message).matchAll(/File "<exec>", line (\d+)/g)].pop();
    if (ln && !faulted) msg += ` (line ${ln[1]})`;
    throw new Error(msg);
  } finally { ns.destroy(); }
}

function stopScript() { stopFlag = true; if (task) { const r = task.rej; task = null; r(new Stop()); } }
function clearFault() { faulted = false; showFault(''); setState('Ready'); }
$('run').addEventListener('click', runScript);
$('stop').addEventListener('click', stopScript);
$('reset').addEventListener('click', () => { stopScript(); stopFlag = false; clearFault(); for (const o of objects) if (o.held) scene.attach(o.mesh); resetObjects(); q = R.home.slice(); gw = 40; applyQ(); syncJog(); log('Scene reset'); });
let tscale = 1; $('tscale').addEventListener('change', e => tscale = +e.target.value);

// ================= jog pendant =================
const jog = $('jog');
jog.innerHTML = R.limits.map((l, i) => `<b>J${i + 1}</b><input type="range" id="j${i}" min="${l[0]}" max="${l[1]}" step="0.5" aria-label="Joint ${i + 1}"><output id="jo${i}"></output>`).join('');
function syncJog() { for (let i = 0; i < 6; i++) { $('j' + i).value = q[i]; $('jo' + i).textContent = q[i].toFixed(1) + '°'; } $('gw').value = gw; $('gwo').textContent = gw.toFixed(0) + ' mm'; }
for (let i = 0; i < 6; i++) $('j' + i).addEventListener('input', e => { if (running) return; const prev = q.slice(); q[i] = +e.target.value; applyQ(); const c = checkCollisions(); if (c) { q = prev; applyQ(); showFault(c); } else showFault(''); syncJog(); });
$('gw').addEventListener('input', e => { if (running || gripper.holding) return; gw = +e.target.value; applyQ(); syncJog(); });
const PAD = [['X−', 'dx', -1], ['X+', 'dx', 1], ['Y−', 'dy', -1], ['Y+', 'dy', 1], ['Z−', 'dz', -1], ['Z+', 'dz', 1], ['Rz−', 'drz', -1], ['Rz+', 'drz', 1]];
$('cpad').innerHTML = PAD.map((p, i) => `<button class="b" data-i="${i}">${p[0]}</button>`).join('');
$('cpad').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || running) return;
  const [, key, sgn] = PAD[+b.dataset.i], st = +$('step').value;
  running = true; stopFlag = false; setUi(); clearFault();
  try { await robot.moveRel({ [key]: sgn * st }, { speed: 100 }); } catch (err) { if (!faulted) showFault(err.message); }
  running = false; setUi();
});
$('toHome').addEventListener('click', async () => { if (running) return; running = true; stopFlag = false; setUi(); clearFault(); try { await robot.home(); } catch (err) { if (!faulted) showFault(err.message); } running = false; setUi(); });
function insert(line) { const doc = editor.getDoc(); doc.replaceRange(line + '\n', { line: doc.getCursor().line + 1, ch: 0 }); document.querySelector('[data-t=script]').click(); }
$('copyJ').addEventListener('click', () => insert(`await robot.moveJ([${q.map(v => +v.toFixed(2)).join(', ')}])` + (lang === 'py' ? '' : ';')));
$('copyL').addEventListener('click', () => { const p = robot.pose(); insert(lang === 'py' ? `await robot.moveL(dict(x=${p.x}, y=${p.y}, z=${p.z}, rx=${p.rx}, ry=${p.ry}, rz=${p.rz}))` : `await robot.moveL({ x: ${p.x}, y: ${p.y}, z: ${p.z}, rx: ${p.rx}, ry: ${p.ry}, rz: ${p.rz} });`); });
function setUi() {
  $('run').disabled = running; $('stop').disabled = !running;
  jog.querySelectorAll('input').forEach(x => x.disabled = running); $('gw').disabled = running;
  $('cpad').querySelectorAll('button').forEach(x => x.disabled = running);
  document.querySelectorAll('#t-teach button, #steps input').forEach(x => x.disabled = running);
}
syncJog();

// ================= TCP drag handle (teach in 3D) =================
const handle = new THREE.Object3D(); scene.add(handle);
const tcx = new TransformControls(camera, renderer.domElement);
tcx.setSpace('world'); tcx.setSize(0.75); tcx.attach(handle); scene.add(tcx);
let dragging = false, handleOn = true;
tcx.addEventListener('dragging-changed', e => { dragging = e.value; controls.enabled = !e.value; });
tcx.addEventListener('objectChange', () => {
  if (!dragging || running) return;
  const p = K.fk(q), s = K.ik({ ...p, x: handle.position.x, y: handle.position.y, z: handle.position.z }, q);
  if (!s) return;
  const prev = q; q = s; applyQ();
  const c = checkCollisions();
  if (c) { q = prev; applyQ(); showFault(c); } else showFault('');
  syncJog();
});
function syncHandle() {
  const vis = handleOn && !running;
  tcx.visible = vis; tcx.enabled = vis;
  if (!dragging) { const p = K.fk(q); handle.position.set(p.x, p.y, p.z); }
}
$('toggleHandle').addEventListener('click', e => { handleOn = !handleOn; e.target.textContent = handleOn ? 'TCP handle: on' : 'TCP handle: off'; });

// ================= taught points =================
let steps = [];
try { steps = JSON.parse(store.get('forma6-steps') || '[]'); } catch (e) { steps = []; }
const saveSteps = () => store.set('forma6-steps', JSON.stringify(steps));
const r1 = v => +v.toFixed(1), r2 = v => +v.toFixed(2);
function stepText(s) {
  if (s.k === 'J') return ['moveJ', `${s.speed} % · [${s.q.map(r1).join(', ')}]`];
  if (s.k === 'L') { const p = K.fk(s.q); return ['moveL', `${s.speed} mm/s · x ${r1(p.x)} y ${r1(p.y)} z ${r1(p.z)}`]; }
  if (s.k === 'open') return ['Open gripper', s.w + ' mm'];
  if (s.k === 'close') return ['Close gripper', 'until contact'];
  return ['Wait', s.ms + ' ms'];
}
function renderSteps(cur = -1) {
  $('steps').innerHTML = steps.map((s, i) => {
    const [a, b] = stepText(s), mv = s.k === 'J' || s.k === 'L';
    const field = mv ? `<input class="spd" type="number" min="1" max="${s.k === 'J' ? 100 : 250}" value="${s.speed}" data-f="speed" data-i="${i}" aria-label="Speed">`
      : s.k === 'open' ? `<input class="spd" type="number" min="0" max="60" value="${s.w}" data-f="w" data-i="${i}" aria-label="Width">`
      : s.k === 'wait' ? `<input class="spd" type="number" min="0" step="100" value="${s.ms}" data-f="ms" data-i="${i}" aria-label="ms">` : '';
    return `<li class="${i === cur ? 'cur' : ''}"><div class="lbl">${a}<small>${b}</small></div><div class="act">${field}
      ${mv ? `<button class="b" data-a="go" data-i="${i}" title="Go to">→</button><button class="b" data-a="re" data-i="${i}" title="Overwrite with current pose">⟳</button>` : ''}
      <button class="b" data-a="up" data-i="${i}" title="Move up">↑</button><button class="b" data-a="del" data-i="${i}" title="Delete">✕</button></div></li>`;
  }).join('');
}
const addStep = s => { steps.push(s); saveSteps(); renderSteps(); };
$('addJ').addEventListener('click', () => addStep({ k: 'J', q: q.map(r2), speed: 50 }));
$('addL').addEventListener('click', () => addStep({ k: 'L', q: q.map(r2), speed: 100 }));
$('addOpen').addEventListener('click', () => addStep({ k: 'open', w: 50 }));
$('addClose').addEventListener('click', () => addStep({ k: 'close' }));
$('addWait').addEventListener('click', () => addStep({ k: 'wait', ms: 500 }));
$('clearSteps').addEventListener('click', () => { if (!running) { steps = []; saveSteps(); renderSteps(); } });
$('steps').addEventListener('change', e => { const t = e.target; if (t.dataset.f) { steps[+t.dataset.i][t.dataset.f] = Math.max(0, +t.value || 0); saveSteps(); renderSteps(); } });
$('steps').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || running) return;
  const i = +b.dataset.i, a = b.dataset.a;
  if (a === 'del') steps.splice(i, 1);
  if (a === 'up' && i > 0) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
  if (a === 're') steps[i].q = q.map(r2);
  saveSteps(); renderSteps();
  if (a === 'go') { running = true; stopFlag = false; setUi(); clearFault(); try { await robot.moveJ(steps[i].q, { speed: 50 }); } catch (err) { if (!faulted) showFault(err.message); } running = false; setUi(); }
});
async function execStep(s) {
  if (s.k === 'J') return robot.moveJ(s.q, { speed: s.speed });
  if (s.k === 'L') return robot.moveL(K.fk(s.q), { speed: s.speed });
  if (s.k === 'open') return gripper.open(s.w);
  if (s.k === 'close') return gripper.close();
  return sleep(s.ms);
}
$('playSteps').addEventListener('click', () => {
  if (!steps.length) return;
  runProgram('Taught program', async () => {
    do { for (let i = 0; i < steps.length; i++) { renderSteps(i); await execStep(steps[i]); } } while ($('loopSteps').checked && !stopFlag);
  }).then(() => renderSteps());
});
function stepsCode(l) {
  const lines = steps.map(s => {
    if (s.k === 'J') return l === 'py' ? `await robot.moveJ([${s.q.join(', ')}], speed=${s.speed})` : `await robot.moveJ([${s.q.join(', ')}], { speed: ${s.speed} });`;
    if (s.k === 'L') { const p = K.fk(s.q), v = [p.x, p.y, p.z, p.rx, p.ry, p.rz].map(r2); return l === 'py' ? `await robot.moveL(dict(x=${v[0]}, y=${v[1]}, z=${v[2]}, rx=${v[3]}, ry=${v[4]}, rz=${v[5]}), speed=${s.speed})` : `await robot.moveL({ x: ${v[0]}, y: ${v[1]}, z: ${v[2]}, rx: ${v[3]}, ry: ${v[4]}, rz: ${v[5]} }, { speed: ${s.speed} });`; }
    if (s.k === 'open') return `await gripper.open(${s.w})` + (l === 'py' ? '' : ';');
    if (s.k === 'close') return 'await gripper.close()' + (l === 'py' ? '' : ';');
    return `await sleep(${s.ms})` + (l === 'py' ? '' : ';');
  });
  return (l === 'py' ? '# Taught program (teach by demonstration)\n' : '// Taught program (teach by demonstration)\n') + lines.join('\n') + '\n';
}
for (const [id, l] of [['stepsToJs', 'js'], ['stepsToPy', 'py']]) $(id).addEventListener('click', () => {
  if (!steps.length) return;
  setLang(l, true); editor.setValue(stepsCode(l)); document.querySelector('[data-t=script]').click(); log('Taught program moved to the editor (' + (l === 'py' ? 'Python' : 'JavaScript') + ')');
});
renderSteps();

// ================= loads: charts, peaks, live bars =================
const SERIES = { light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'], dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'] };
const col = i => SERIES[dark() ? 'dark' : 'light'][i];
let metric = 'util', shown = [true, true, true, true, true, true], L = [];
const METRIC = { util: { f: (s, i) => s.util[i] * 100, unit: '%', lbl: 'motor load' }, spd: { f: (s, i) => s.spd[i], unit: '°/s', lbl: 'joint speed' }, tau: { f: (s, i) => s.tau[i], unit: 'N·m', lbl: 'output torque' } };
const capOut = d => d.hold * d.ratio * d.eff;
$('drives').innerHTML = R.drive.map((d, i) => `<tr><td>J${i + 1}</td><td>${d.motor}</td><td>${d.reducer}</td><td class="n">${capOut(d).toFixed(1)} N·m</td></tr>`).join('');
$('liveBars').innerHTML = R.drive.map((d, i) => `<b>J${i + 1}</b><div class="bt"><i id="lb${i}" style="width:0"></i></div><output id="lbo${i}">0 %</output>`).join('');
function renderLegend() {
  $('legend').innerHTML = shown.map((on, i) => `<button aria-pressed="${on}" data-i="${i}"><i style="background:${col(i)}"></i>J${i + 1}</button>`).join('');
}
$('legend').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; shown[+b.dataset.i] = !shown[+b.dataset.i]; renderLegend(); drawChart(); });
document.querySelectorAll('.seg .b').forEach(b => b.addEventListener('click', () => { metric = b.dataset.m; document.querySelectorAll('.seg .b').forEach(x => x.classList.toggle('on', x === b)); drawChart(); }));
$('payload').addEventListener('input', e => { $('payloado').textContent = '+' + (+e.target.value).toFixed(2) + ' kg'; updateLoads(); });
function updateLoads() {
  if (!rec || rec.q.length < 4) return;
  const extra = +$('payload').value;
  L = K.loads(rec.q, 0.01, rec.m.map(m => m + extra));
  drawChart(); renderPeaks();
}
function renderPeaks() {
  $('peaks').tBodies[0].innerHTML = R.drive.map((d, i) => {
    let t = 0, u = 0, v = 0, r = 0;
    for (const s of L) { t = Math.max(t, Math.abs(s.tau[i])); u = Math.max(u, s.util[i]); v = Math.max(v, Math.abs(s.spd[i])); r = Math.max(r, Math.abs(s.rpm[i])); }
    const st = u > 1 ? ['st-bad', '✕ overload'] : u > 0.7 ? ['st-warn', '▲ marginal'] : ['st-ok', '✓ OK'];
    const rs = r > d.rpmMax ? ' <span class="st-bad">✕</span>' : '';
    return `<tr><td>J${i + 1}</td><td class="n">${t.toFixed(2)}</td><td class="n">${Math.round(u * 100)}</td><td class="n">${Math.round(v)}</td><td class="n">${Math.round(r)}${rs}</td><td class="${st[0]}">${st[1]}</td></tr>`;
  }).join('');
}
const cv = $('chartCv'), tip = $('tip');
let hoverX = null;
function drawChart() {
  const box = $('chart'), W = box.clientWidth, H = box.clientHeight;
  $('chartEmpty').style.display = L.length ? 'none' : 'grid';
  const dpr = Math.min(2, devicePixelRatio); cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!L.length || !W) return;
  const cs = getComputedStyle(document.body), ink = cs.getPropertyValue('--mute').trim() || '#888', line = cs.getPropertyValue('--line').trim() || '#ddd';
  const M = METRIC[metric], pad = { l: 44, r: 12, t: 12, b: 24 }, pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  let lo = 0, hi = metric === 'util' ? 100 : 1;
  for (const s of L) for (let i = 0; i < 6; i++) if (shown[i]) { const v = M.f(s, i); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = hi - lo || 1; hi += span * 0.06; if (lo < 0) lo -= span * 0.06;
  const T = L[L.length - 1].t, X = t => pad.l + (t / T) * pw, Y = v => pad.t + (1 - (v - lo) / (hi - lo)) * ph;
  g.font = '11px "IBM Plex Mono", monospace'; g.fillStyle = ink; g.strokeStyle = line; g.lineWidth = 1;
  const step = niceStep((hi - lo) / 4);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke(); g.textAlign = 'right'; g.fillText(fmtN(v), pad.l - 6, y + 4); }
  g.textAlign = 'center';
  const ts = niceStep(T / Math.max(2, Math.floor(pw / 70)));
  for (let t = 0; t <= T + 1e-9; t += ts) g.fillText(fmtN(t) + ' s', X(t), H - 6);
  if (metric === 'util') { const y = Y(100); g.save(); g.setLineDash([4, 4]); g.strokeStyle = cs.getPropertyValue('--bad').trim(); g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke(); g.restore(); g.textAlign = 'left'; g.fillText('motor limit', pad.l + 4, y - 4); }
  const stride = Math.max(1, Math.floor(L.length / (pw * 1.5)));
  g.lineWidth = 2; g.lineJoin = 'round';
  for (let i = 0; i < 6; i++) {
    if (!shown[i]) continue;
    g.strokeStyle = col(i); g.beginPath();
    for (let k = 0; k < L.length; k += stride) { const x = X(L[k].t), y = Y(M.f(L[k], i)); k ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  if (hoverX != null) {
    const t = Math.max(0, Math.min(T, (hoverX - pad.l) / pw * T)), k = Math.min(L.length - 1, Math.round(t / T * (L.length - 1))), s = L[k], x = X(s.t);
    g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, pad.t + ph); g.stroke();
    for (let i = 0; i < 6; i++) if (shown[i]) { g.fillStyle = col(i); g.strokeStyle = cs.getPropertyValue('--soft').trim(); g.lineWidth = 2; g.beginPath(); g.arc(x, Y(M.f(s, i)), 4, 0, 7); g.fill(); g.stroke(); }
    tip.innerHTML = `${s.t.toFixed(2)} s · ${M.lbl}<br>` + shown.map((on, i) => on ? `<span style="color:${col(i)}">●</span> J${i + 1} ${fmtN(M.f(s, i))} ${M.unit}` : '').filter(Boolean).join('<br>');
    tip.style.display = 'block';
    const tw = tip.offsetWidth; tip.style.left = (x + 12 + tw > W ? x - tw - 12 : x + 12) + 'px'; tip.style.top = '8px';
  } else tip.style.display = 'none';
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
function fmtN(v) { const a = Math.abs(v); return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(2).replace(/\.?0+$/, '') || '0'; }
cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); hoverX = e.clientX - r.left; drawChart(); });
cv.addEventListener('pointerleave', () => { hoverX = null; drawChart(); });
const chartRo = new ResizeObserver(() => drawChart()); chartRo.observe($('chart'));
renderLegend();
function liveLoads() {
  if (!rec || !rec.on || rec.q.length < 3) return;
  const n = rec.q.length, s = K.loads(rec.q.slice(n - 3), 0.01, rec.m.slice(n - 3).map(m => m + +$('payload').value))[0];
  if (!s) return;
  for (let i = 0; i < 6; i++) { const u = s.util[i] * 100, el = $('lb' + i); el.style.width = Math.min(100, u) + '%'; el.className = u > 100 ? 'over' : u > 70 ? 'hi' : ''; $('lbo' + i).textContent = Math.round(u) + ' %'; }
}


// ================= main loop =================
const readout = $('readout');
let last = performance.now(), frame = 0, simAcc = 0;
const TICK = 0.005;
function loop(now) {
  const dtReal = Math.min(0.05, (now - last) / 1000); last = now;
  simAcc += dtReal * tscale;
  while (simAcc >= TICK) { tick(TICK); simTime += TICK; simAcc -= TICK; }   // fixed 5 ms controller ticks
  stage.render();
  if (++frame % 4 === 0) {
    const p = K.fk(q);
    readout.innerHTML = q.map((v, i) => `<span>J${i + 1} ${v.toFixed(1)}°</span>`).join('') +
      `<span>TCP x ${p.x.toFixed(1)} y ${p.y.toFixed(1)} z ${p.z.toFixed(1)}</span><span>rx ${p.rx.toFixed(1)} ry ${p.ry.toFixed(1)} rz ${p.rz.toFixed(1)}</span><span>gripper ${gw.toFixed(1)} mm${gripper.holding ? ' · holding' : ''}</span>`;
    if (!running) syncJogOutputsOnly();
    liveLoads();
  }
  syncHandle();
  requestAnimationFrame(loop);
}
function syncJogOutputsOnly() { for (let i = 0; i < 6; i++) $('jo' + i).textContent = q[i].toFixed(1) + '°'; }
requestAnimationFrame(loop);
// test hook: advance simulated time synchronously (used for automated checks)
window.__sim = { robot, gripper, sim, runScript, camera, controls, setLang, editor, get steps() { return steps; }, get loads() { return L; }, get running() { return running; }, get q() { return q; },
  advance(sec) { for (let k = 0; k < Math.round(sec / TICK); k++) { tick(TICK); simTime += TICK; } } };
