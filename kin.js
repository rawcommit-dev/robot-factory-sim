/* FORMA-6 kinematics + motion planner.
 * Pure, deterministic, no DOM. The same file is meant to run against the
 * simulator and against the real robot (browser or Node), so a script produces
 * the same joint trajectory in both.
 * Units: mm, degrees (API), radians (internal). Base frame Z-up.
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  const ROBOT = {
    name: 'FORMA-6',
    D1: 180, L2: 200, L3: 200, A4: 120, D6: 60, TOOL: 90,   // mm
    limits: [[-170, 170], [-100, 100], [-135, 150], [-180, 180], [-120, 120], [-360, 360]],
    vmax: [120, 100, 120, 200, 200, 300],      // deg/s  (100 % speed)
    amax: [300, 250, 300, 600, 600, 900],      // deg/s^2
    lin: { v: 250, a: 800, w: 180, aw: 600 },  // mm/s, mm/s^2, deg/s, deg/s^2
    gripper: { min: 0, max: 60, speed: 40 },   // mm, mm/s
    dt: 0.01,                                   // trajectory sample period, s (100 Hz)
    home: [0, -20, 40, 0, 70, 0],
  };

  // ---------- 3x3 / vec helpers (row-major arrays) ----------
  const mm = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return C; };
  const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
  const tr = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
  const Rx = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
  const Ry = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
  const Rz = a => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const norm = a => Math.hypot(a[0], a[1], a[2]);
  // tool frame relative to link-6 frame: tool Z = link6 X (approach), tool X = link6 Z
  const C_TOOL = [0, 0, 1, 0, -1, 0, 1, 0, 0];

  function eulerToR(rx, ry, rz) { return mm(Rz(rz * D2R), mm(Ry(ry * D2R), Rx(rx * D2R))); }
  function rToEuler(R) {
    const ry = Math.asin(Math.max(-1, Math.min(1, -R[6])));
    let rx, rz;
    if (Math.abs(Math.cos(ry)) > 1e-6) { rx = Math.atan2(R[7], R[8]); rz = Math.atan2(R[3], R[0]); }
    else { rx = 0; rz = Math.atan2(-R[1], R[4]); }
    return [rx * R2D, ry * R2D, rz * R2D];
  }
  const poseToRT = p => ({ R: eulerToR(p.rx || 0, p.ry || 0, p.rz || 0), t: [p.x, p.y, p.z] });
  function rtToPose(R, t) { const e = rToEuler(R); return { x: t[0], y: t[1], z: t[2], rx: e[0], ry: e[1], rz: e[2] }; }

  // ---------- forward kinematics ----------
  // returns frames of every joint (for collision checks) and the TCP pose
  function fkFrames(qDeg) {
    const q = qDeg.map(v => v * D2R), K = ROBOT;
    const F = [];
    let R = Rz(q[0]), p = [0, 0, 0];
    F.push({ R, p });                                   // link1
    p = add(p, mv(R, [0, 0, K.D1])); R = mm(R, Ry(q[1])); F.push({ R, p });  // link2 (shoulder)
    p = add(p, mv(R, [0, 0, K.L2])); R = mm(R, Ry(q[2])); F.push({ R, p });  // link3 (elbow)
    p = add(p, mv(R, [K.A4, 0, 0])); R = mm(R, Rx(q[3])); F.push({ R, p });  // link4
    p = add(p, mv(R, [K.L3 - K.A4, 0, 0])); R = mm(R, Ry(q[4])); F.push({ R, p }); // link5 wrist centre
    R = mm(R, Rx(q[5])); F.push({ R, p });                                    // link6
    const flange = add(p, mv(R, [K.D6, 0, 0]));
    const tcp = add(p, mv(R, [K.D6 + K.TOOL, 0, 0]));
    const tip = add(p, mv(R, [K.D6 + K.TOOL + 14, 0, 0]));
    return { F, flange, tcp, tip, Rtool: mm(R, C_TOOL) };
  }
  function fk(qDeg) { const f = fkFrames(qDeg); return rtToPose(f.Rtool, f.tcp); }

  // ---------- inverse kinematics (analytic, spherical wrist) ----------
  const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  function ikAll(pose, q4hint) {
    const K = ROBOT, { R, t } = poseToRT(pose);
    const R6 = mm(R, tr(C_TOOL));
    const w = sub(t, scl([R6[0], R6[3], R6[6]], K.D6 + K.TOOL));
    const sols = [];
    const rr = Math.hypot(w[0], w[1]), s = w[2] - K.D1;
    for (const shoulder of [1, -1]) {
      const q1 = shoulder > 0 ? Math.atan2(w[1], w[0]) : wrap(Math.atan2(w[1], w[0]) + Math.PI);
      const r = shoulder * rr;
      const sin3 = (K.L2 * K.L2 + K.L3 * K.L3 - (r * r + s * s)) / (2 * K.L2 * K.L3);
      if (Math.abs(sin3) > 1 + 1e-9) continue;
      const a = Math.asin(Math.max(-1, Math.min(1, sin3)));
      for (const q3 of [a, wrap(Math.PI - a)]) {
        const vx = K.L3 * Math.cos(q3), vz = K.L2 - K.L3 * Math.sin(q3);
        const q2 = wrap(Math.atan2(r, s) - Math.atan2(vx, vz));
        const M = mm(tr(mm(Rz(q1), Ry(q2 + q3))), R6);
        const c5 = Math.max(-1, Math.min(1, M[0]));
        const b = Math.acos(c5);
        if (Math.sin(b) < 1e-6) {
          const q4 = (q4hint || 0) * D2R;
          const phi = Math.atan2(M[7], M[4]);
          sols.push([q1, q2, q3, q4, c5 > 0 ? 0 : Math.PI, wrap(phi - q4)]);
        } else {
          const q4 = Math.atan2(M[3], -M[6]), q6 = Math.atan2(M[1], M[2]);
          sols.push([q1, q2, q3, q4, b, q6]);
          sols.push([q1, q2, q3, wrap(q4 + Math.PI), -b, wrap(q6 + Math.PI)]);
        }
      }
    }
    return sols.map(sv => sv.map(v => v * R2D));
  }
  function withinLimits(q) { return q.every((v, i) => v >= ROBOT.limits[i][0] - 1e-6 && v <= ROBOT.limits[i][1] + 1e-6); }
  // choose the solution closest to `seed` (shifting by ±360 where the joint range allows it)
  function ik(pose, seed) {
    seed = seed || ROBOT.home;
    const W = [1.2, 1.5, 1.2, 0.6, 0.6, 0.4];
    let best = null, bestCost = Infinity;
    for (const s0 of ikAll(pose, seed[3])) {
      const s = s0.slice();
      for (let i = 0; i < 6; i++) {
        for (const k of [-360, 360]) {
          const alt = s[i] + k;
          if (alt >= ROBOT.limits[i][0] && alt <= ROBOT.limits[i][1] && Math.abs(alt - seed[i]) < Math.abs(s[i] - seed[i])) s[i] = alt;
        }
      }
      if (!withinLimits(s)) continue;
      const cost = s.reduce((acc, v, i) => acc + W[i] * Math.abs(v - seed[i]), 0);
      if (cost < bestCost) { bestCost = cost; best = s; }
    }
    return best; // null = unreachable / outside joint limits
  }

  // ---------- trapezoidal profile on s in [0,1] ----------
  function trapezoid(vs, as) {
    let ta = vs / as, T;
    if (as * ta * ta >= 1) { ta = Math.sqrt(1 / as); vs = as * ta; T = 2 * ta; }
    else T = 2 * ta + (1 - as * ta * ta) / vs;
    const s = t => {
      if (t <= 0) return 0; if (t >= T) return 1;
      if (t < ta) return 0.5 * as * t * t;
      if (t > T - ta) { const u = T - t; return 1 - 0.5 * as * u * u; }
      return 0.5 * as * ta * ta + vs * (t - ta);
    };
    return { T, s };
  }

  class MotionError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

  // ---------- planners: return {T, at(t) -> joints} ----------
  function planJoint(q0, q1, opt = {}) {
    if (!withinLimits(q1)) throw new MotionError('LIMIT', 'Target is outside joint limits: ' + fmtQ(q1));
    const sp = (opt.speed ?? 100) / 100, ac = (opt.accel ?? 100) / 100;
    let vs = Infinity, as = Infinity;
    for (let i = 0; i < 6; i++) {
      const dq = Math.abs(q1[i] - q0[i]); if (dq < 1e-9) continue;
      vs = Math.min(vs, ROBOT.vmax[i] * sp / dq); as = Math.min(as, ROBOT.amax[i] * ac / dq);
    }
    if (!isFinite(vs)) return { T: 0, at: () => q1.slice() };
    const p = trapezoid(vs, as);
    return { T: p.T, at: t => { const s = p.s(t); return q0.map((v, i) => v + (q1[i] - v) * s); } };
  }

  // rotation interpolation (axis-angle of R0^T R1)
  function rotLog(R) {
    const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), th = Math.acos(c);
    if (th < 1e-9) return [0, 0, 0];
    if (Math.PI - th < 1e-6) { // 180 deg: axis from diagonal
      const ax = [Math.sqrt(Math.max(0, (R[0] + 1) / 2)), Math.sqrt(Math.max(0, (R[4] + 1) / 2)), Math.sqrt(Math.max(0, (R[8] + 1) / 2))];
      if (R[1] < 0) ax[1] = -ax[1]; if (R[2] < 0) ax[2] = -ax[2];
      return scl(ax, th / norm(ax));
    }
    const k = th / (2 * Math.sin(th));
    return [(R[7] - R[5]) * k, (R[2] - R[6]) * k, (R[3] - R[1]) * k];
  }
  function rotExp(v) {
    const th = norm(v); if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const [x, y, z] = scl(v, 1 / th), c = Math.cos(th), s = Math.sin(th), C = 1 - c;
    return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  }

  function planLinear(q0, poseTarget, opt = {}) {
    const f0 = fkFrames(q0), R0 = f0.Rtool, p0 = f0.tcp;
    const { R: R1, t: p1 } = poseToRT(poseTarget);
    const dp = sub(p1, p0), Lp = norm(dp);
    const lg = rotLog(mm(tr(R0), R1)), Lr = norm(lg) * R2D;
    const sp = (opt.speed ?? ROBOT.lin.v), ac = (opt.accel ?? ROBOT.lin.a);
    const pathAt = s => ({ R: mm(R0, rotExp(scl(lg, s))), t: add(p0, scl(dp, s)) });
    // dense pre-pass: IK along the path, detect unreachable points and singular regions
    const N = Math.max(20, Math.ceil(Math.max(Lp / 2, Lr / 2)));
    const qs = [q0.slice()];
    let seed = q0.slice(), maxDq = new Array(6).fill(0);
    for (let k = 1; k <= N; k++) {
      const P = pathAt(k / N), pose = rtToPose(P.R, P.t);
      const q = ik(pose, seed);
      if (!q) throw new MotionError('REACH', `Linear move unreachable (at ${Math.round(100 * k / N)} % of the path): ` + fmtP(pose));
      for (let i = 0; i < 6; i++) {
        const d = Math.abs(q[i] - seed[i]);
        if (d > 25) throw new MotionError('CONFIG', 'Configuration change / singularity on the linear path — use moveJ');
        maxDq[i] = Math.max(maxDq[i], d * N);    // |dq/ds|
      }
      qs.push(q); seed = q;
    }
    let vs = Infinity, as = Infinity;
    if (Lp > 1e-6) { vs = Math.min(vs, sp / Lp); as = Math.min(as, ac / Lp); }
    if (Lr > 1e-6) { vs = Math.min(vs, ROBOT.lin.w / Lr); as = Math.min(as, ROBOT.lin.aw / Lr); }
    for (let i = 0; i < 6; i++) if (maxDq[i] > 1e-9) { vs = Math.min(vs, ROBOT.vmax[i] / maxDq[i]); as = Math.min(as, ROBOT.amax[i] / maxDq[i]); }
    if (!isFinite(vs)) return { T: 0, at: () => q0.slice() };
    const prof = trapezoid(vs, as);
    return {
      T: prof.T,
      at: t => { // exact IK on the straight path; the dense table only picks the branch (identical on sim and real)
        const s = prof.s(t), u = s * N, k = Math.min(N - 1, Math.floor(u)), f = u - k;
        const seed = qs[k].map((v, i) => v + (qs[k + 1][i] - v) * f);
        const P = pathAt(s);
        return ik(rtToPose(P.R, P.t), seed) || seed;
      },
    };
  }

  const fmtQ = q => '[' + q.map(v => v.toFixed(1)).join(', ') + ']';
  const fmtP = p => `{x:${p.x.toFixed(1)}, y:${p.y.toFixed(1)}, z:${p.z.toFixed(1)}, rx:${p.rx.toFixed(1)}, ry:${p.ry.toFixed(1)}, rz:${p.rz.toFixed(1)}}`;

  // sample a plan at the fixed controller period (what gets streamed to hardware)
  function sample(plan) { const out = [], n = Math.max(1, Math.ceil(plan.T / ROBOT.dt)); for (let k = 1; k <= n; k++) out.push(plan.at(Math.min(plan.T, k * ROBOT.dt))); return out; }

  // ---------- drive train & mass model (estimates for the recommended build) ----------
  // motor: holding torque N·m, rotor inertia kg·m², max rpm; ratio; efficiency
  ROBOT.drive = [
    { motor: 'NEMA23 1.26 N·m', reducer: 'strain wave 50:1', hold: 1.26, rotor: 2.8e-5, rpmMax: 1200, ratio: 50, eff: 0.70 },
    { motor: 'NEMA23 1.26 N·m', reducer: 'strain wave 50:1', hold: 1.26, rotor: 2.8e-5, rpmMax: 1200, ratio: 50, eff: 0.70 },
    { motor: 'NEMA23 1.26 N·m', reducer: 'strain wave 50:1', hold: 1.26, rotor: 2.8e-5, rpmMax: 1200, ratio: 50, eff: 0.70 },
    { motor: 'NEMA17 0.45 N·m', reducer: 'planetary 15:1', hold: 0.45, rotor: 6.8e-6, rpmMax: 900, ratio: 15, eff: 0.80 },
    { motor: 'NEMA17 0.45 N·m', reducer: 'planetary 15:1', hold: 0.45, rotor: 6.8e-6, rpmMax: 900, ratio: 15, eff: 0.80 },
    { motor: 'NEMA17 0.45 N·m', reducer: 'planetary 10:1', hold: 0.45, rotor: 6.8e-6, rpmMax: 900, ratio: 10, eff: 0.80 },
  ];
  // point masses in link frames (frame index as in fkFrames().F), mm / kg
  ROBOT.masses = [
    { f: 1, p: [0, 70, 100], m: 0.60, name: 'upper arm' },
    { f: 1, p: [0, 100, 200], m: 0.75, name: 'J3 drive' },
    { f: 2, p: [40, 0, 0], m: 0.45, name: 'forearm' },
    { f: 2, p: [-20, 0, 0], m: 0.45, name: 'J4 drive' },
    { f: 3, p: [40, 0, 0], m: 0.35, name: 'wrist fork + J5 drive' },
    { f: 4, p: [25, 0, 0], m: 0.25, name: 'wrist + J6 drive' },
    { f: 5, p: [ROBOT.D6 + 25, 0, 0], m: 0.30, name: 'flange + gripper' },
  ];
  // usable motor torque falls with speed (simple linear stepper model)
  const motorAvail = (d, rpm) => d.hold * Math.max(0.2, 1 - 0.55 * Math.abs(rpm) / d.rpmMax);

  /* Loads along a joint trajectory sampled every dt seconds.
   * qs: array of joint arrays (deg); payload: kg at TCP (number or per-sample array).
   * Returns per-sample torque at the joint output (N·m), joint speed (deg/s), motor rpm,
   * and utilisation = required motor torque / usable motor torque at that rpm. */
  function loads(qs, dt, payload = 0) {
    const n = qs.length, out = [];
    if (n < 3) return out;
    const g = [0, 0, -9.81];
    const pts = qs.map((q, k) => {
      const f = fkFrames(q);
      const P = ROBOT.masses.map(ms => ({ f: ms.f, m: ms.m, r: add(f.F[ms.f].p, mv(f.F[ms.f].R, ms.p)) }));
      P.push({ f: 5, m: Array.isArray(payload) ? payload[k] : payload, r: f.tcp });
      const ax = [2, 1, 1, 0, 1, 0].map((c, i) => [f.F[i].R[c], f.F[i].R[3 + c], f.F[i].R[6 + c]]);
      return { P, ax, jp: f.F.map(F => F.p) };
    });
    for (let k = 1; k < n - 1; k++) {
      const cur = pts[k], tau = [], spd = [], rpm = [], util = [];
      for (let i = 0; i < 6; i++) {
        let t = 0;
        cur.P.forEach((pm, j) => {
          if (pm.f < i || !pm.m) return;
          const a = scl(add(sub(pts[k + 1].P[j].r, scl(pm.r, 2)), pts[k - 1].P[j].r), 1e-3 / (dt * dt)); // m/s²
          const F = scl(sub(a, g), pm.m);
          const r = scl(sub(pm.r, cur.jp[i]), 1e-3);
          const c = [r[1] * F[2] - r[2] * F[1], r[2] * F[0] - r[0] * F[2], r[0] * F[1] - r[1] * F[0]];
          t += c[0] * cur.ax[i][0] + c[1] * cur.ax[i][1] + c[2] * cur.ax[i][2];
        });
        const d = ROBOT.drive[i];
        const qd = (qs[k + 1][i] - qs[k - 1][i]) / (2 * dt);                      // deg/s
        const qdd = (qs[k + 1][i] - 2 * qs[k][i] + qs[k - 1][i]) / (dt * dt) * D2R; // rad/s²
        const motorT = Math.abs(t) / (d.ratio * d.eff) + d.rotor * d.ratio * Math.abs(qdd);
        const r = qd / 6 * d.ratio;                                                 // motor rpm
        tau.push(t); spd.push(qd); rpm.push(r); util.push(motorT / motorAvail(d, r));
      }
      out.push({ t: k * dt, tau, spd, rpm, util });
    }
    return out;
  }

  const api = { ROBOT, fk, fkFrames, ik, ikAll, withinLimits, planJoint, planLinear, sample, eulerToR, rToEuler, MotionError, fmtQ, fmtP, loads };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Kin = api;
})(typeof self !== 'undefined' ? self : this);
