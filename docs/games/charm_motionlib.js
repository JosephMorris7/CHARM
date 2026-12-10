/* CHARM Motion Library: ~50 hand-built actions + a small text parser ("walk then backflip", "dance for 10 seconds").
   An action is a function of time that returns limb directions in the character frame [L,U,F] (the same frame the Avatar class uses)
   plus whole-body movement (lift / yaw / pitch / roll). It works for every rigged character, whatever its proportions.
   NOT a generative AI model: it understands the actions listed here and their synonyms. */
import { legBob } from '/CHARM/games/charm_motion.js';

const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };           // smoothstep 0..1
const tri = (x) => 0.5 - 0.5 * Math.cos(x * TAU);                                // 0..1..0 per cycle
const sw = (a, lat = 0) => [lat, -Math.cos(a), Math.sin(a)];                     // limb hanging down, swung forward by a (rad, negative = back)
const seg = (u, a, b) => clamp((u - a) / (b - a), 0, 1);                         // progress of u inside [a,b]

const stand = () => ({
  hips: [0, 1, 0], spine: [0, 1, 0.02], spine1: [0, 1, 0.02], spine2: [0, 1, 0.02], neck: [0, 1, 0.03],
  lArm: [0.22, -1, 0.04], lFore: [0.1, -1, 0.25], rArm: [-0.22, -1, 0.04], rFore: [-0.1, -1, 0.25],
  lUp: [0.06, -1, 0], lLeg: [0.05, -1, 0], rUp: [-0.06, -1, 0], rLeg: [-0.05, -1, 0] });
const torso = (d, f, side = 0, neckF = 0.03) => { d.hips = [-side * 0.3, 1, -f * 0.25]; d.spine = [side, 1, f]; d.spine1 = [side, 1, f]; d.spine2 = [side, 1, f]; d.neck = [0, 1, neckF - f * 0.3]; return d; };
const bothArms = (d, l, lf, r, rf) => { d.lArm = l; d.lFore = lf; d.rArm = r; d.rFore = rf; return d; };
const mir = (v) => [-v[0], v[1], v[2]];
const guard = (d) => bothArms(d, [0.12, -0.55, 0.65], [-0.1, 0.75, 0.65], [-0.12, -0.55, 0.65], [0.1, 0.75, 0.65]);

/* locomotion cycle shared by walk / run / march ... phase in rad */
function gait(ph, o = {}) {
  const { leg = 0.45, knee = 0.45, arm = 0.4, elbow = 0.35, lean = 0.03, hipsw = 0 } = o;
  const s = (p) => Math.sin(ph + p), c = (p) => Math.cos(ph + p);
  const d = stand();
  torso(d, lean, 0);
  d.lUp = sw(leg * s(0) + (o.legBias || 0), 0.05); d.lLeg = sw(leg * s(0) + (o.legBias || 0) - knee * Math.max(0, c(0)) - (o.kneeBase || 0), 0.04);
  d.rUp = sw(leg * s(PI) + (o.legBias || 0), -0.05); d.rLeg = sw(leg * s(PI) + (o.legBias || 0) - knee * Math.max(0, c(PI)) - (o.kneeBase || 0), -0.04);
  d.lArm = sw(-arm * s(PI), 0.2); d.lFore = sw(-arm * s(PI) + elbow, 0.1);
  d.rArm = sw(-arm * s(0), -0.2); d.rFore = sw(-arm * s(0) + elbow, -0.1);
  if (hipsw) d.hips = [hipsw * Math.sin(ph), 1, 0];
  return d;
}

/* ---------------------------------------------------------------------------------------------------------------
   The actions. dur = seconds for one cycle (loop) or for the whole move (one-shot). fn(t, u) -> pose
   pose = { d: dirs, lift, x, z, yaw, pitch, roll, bob }. bob defaults to "feet stay on the floor" (legBob).
   cat: Move / Jump & flip / Dance / Fight / Gesture / Exercise / Rest
   --------------------------------------------------------------------------------------------------------------- */
const A = {};
const add = (id, name, cat, dur, loop, fn) => { A[id] = { id, name, cat, dur, loop, fn }; };

add('idle', 'Stand still', 'Rest', 3, true, (t) => { const d = stand(), b = Math.sin(t * 1.8) * 0.015; d.lArm[2] += b; d.rArm[2] += b; return { d, bob: b * 0.4 }; });

/* ---- move ---- */
add('walk', 'Walk', 'Move', 1.8, true, (t) => ({ d: gait(t * 7, {}), lift: Math.abs(Math.sin(t * 7)) * 0.02 }));
add('run', 'Run', 'Move', 1.2, true, (t) => ({ d: gait(t * 11, { leg: 0.75, knee: 0.95, arm: 0.8, elbow: 1.25, lean: 0.16, legBias: 0.1 }), lift: Math.abs(Math.sin(t * 11)) * 0.06 }));
add('sprint', 'Sprint', 'Move', 1.0, true, (t) => ({ d: gait(t * 14, { leg: 0.9, knee: 1.25, arm: 0.95, elbow: 1.3, lean: 0.3, legBias: 0.15 }), lift: Math.abs(Math.sin(t * 14)) * 0.09 }));
add('march', 'March', 'Move', 2, true, (t) => { const d = gait(t * 5.5, { leg: 0.85, knee: 0.1, arm: 0.5, elbow: 1.4, lean: 0, legBias: 0.35 }); return { d }; });
add('sneak', 'Sneak', 'Move', 2.4, true, (t) => ({ d: gait(t * 4, { leg: 0.4, knee: 0.5, arm: 0.2, elbow: 0.5, lean: 0.3, kneeBase: 0.7, legBias: 0.5 }) }));
add('zombie', 'Zombie walk', 'Move', 2.4, true, (t) => {
  const d = gait(t * 3.5, { leg: 0.3, knee: 0.25, arm: 0, elbow: 0, lean: 0.22, hipsw: 0.12 });
  bothArms(d, [0.12 + 0.04 * Math.sin(t * 2), 0.05, 1], [0.08, -0.05, 1], [-0.12 - 0.04 * Math.sin(t * 2), 0.05, 1], [-0.08, -0.05, 1]);
  d.neck = [0.25 * Math.sin(t * 1.5), 1, 0.2]; return { d, roll: 0.05 * Math.sin(t * 1.75) };
});
add('robotwalk', 'Robot walk', 'Move', 2, true, (t) => {
  const q = (x) => Math.round(x * 3) / 3, ph = t * 5;
  const d = gait(q(ph / TAU) * TAU, { leg: 0.4, knee: 0.15, arm: 0.35, elbow: 1.5, lean: 0 });
  return { d, lift: 0 };
});
add('strut', 'Catwalk', 'Move', 2, true, (t) => {
  const d = gait(t * 5, { leg: 0.5, knee: 0.3, arm: 0.1, elbow: 0.2, lean: -0.02, hipsw: 0.22 });
  d.lArm = [0.55, -0.6, -0.2]; d.lFore = [-0.25, -0.1, 0.9]; d.rArm = [-0.55, -0.6, -0.2]; d.rFore = [0.25, -0.1, 0.9];
  return { d, yaw: 0.12 * Math.sin(t * 2.5) };
});
add('moonwalk', 'Moonwalk', 'Move', 1.6, true, (t) => {
  const d = stand(), p = t * 4, a = 0.32;
  d.lUp = sw(0.3 * Math.sin(p) - 0.05, 0.05); d.lLeg = sw(0.3 * Math.sin(p) - 0.05 - 0.4 * Math.max(0, Math.cos(p)), 0.04);
  d.rUp = sw(-0.3 * Math.sin(p) - 0.05, -0.05); d.rLeg = sw(-0.3 * Math.sin(p) - 0.05 - 0.4 * Math.max(0, -Math.cos(p)), -0.04);
  torso(d, -0.04); d.lArm = [0.5, -0.8, 0.2]; d.rArm = [-0.45, 0.2, 0.7]; d.rFore = [-0.3, 0.9, 0.2]; d.lFore = [0.3, -0.7, 0.4];
  return { d, z: 0 };
});

/* ---- jump & flip ---- */
function jumpPose(u, h, o = {}) {
  const d = stand(); const crouch = tri(seg(u, 0, 0.25) * 0.5) + 0, air = seg(u, 0.25, 0.8), land = seg(u, 0.8, 1);
  const prep = u < 0.25 ? sm(u / 0.25) : 0, rec = u > 0.8 ? 1 - sm(land) * 0 : 0;
  let lift = 0, bend = 0;
  if (u < 0.25) bend = sm(u / 0.25);
  else if (u < 0.8) { lift = h * 4 * air * (1 - air); bend = 0; }
  else bend = (1 - sm(seg(u, 0.8, 1))) * 0.8;
  const tuck = u >= 0.25 && u < 0.8 ? Math.sin(air * PI) : 0;
  d.lUp = sw(0.9 * bend + 0.7 * tuck, 0.08); d.lLeg = sw(-1.0 * bend - 0.8 * tuck, 0.05);
  d.rUp = sw(0.9 * bend + 0.5 * tuck, -0.08); d.rLeg = sw(-1.0 * bend - 0.7 * tuck, -0.05);
  const f = 0.25 * bend + 0.05;
  torso(d, f);
  if (u < 0.25) bothArms(d, [0.3, -0.7, -0.5], [0.2, -0.8, -0.2], [-0.3, -0.7, -0.5], [-0.2, -0.8, -0.2]);
  else bothArms(d, [0.5, 0.9, 0.15], [0.35, 1, 0.1], [-0.5, 0.9, 0.15], [-0.35, 1, 0.1]);
  if (u >= 0.8) bothArms(d, [0.3, -0.6, 0.4], [0.15, -0.5, 0.6], [-0.3, -0.6, 0.4], [-0.15, -0.5, 0.6]);
  return { d, lift, noBob: u >= 0.25 && u < 0.8, bend };
}
add('jump', 'Jump', 'Jump & flip', 1.1, false, (t, u) => jumpPose(u, 0.55));
add('highjump', 'High jump', 'Jump & flip', 1.4, false, (t, u) => jumpPose(u, 1.0));
add('hop', 'Hop on one leg', 'Jump & flip', 1.6, true, (t) => {
  const p = (t * 3) % 1, d = stand(); const a = Math.sin(p * PI);
  d.lUp = sw(0.2 + 0.3 * a, 0.06); d.lLeg = sw(0.2 - 0.9 * a, 0.04); d.rUp = sw(1.1, -0.05); d.rLeg = sw(-0.1, -0.04);
  bothArms(d, [0.7, 0.1, 0.1], [0.8, 0.1, 0.2], [-0.7, 0.1, 0.1], [-0.8, 0.1, 0.2]);
  return { d, lift: 0.25 * a * 4 * (p * (1 - p)) / 1 * 0.5 + 0.12 * a };
});
function flip(sign) {
  return (t, u) => {
    const d = stand(); let lift = 0, pitch = 0, tuck = 0, bend = 0;
    if (u < 0.22) { bend = sm(u / 0.22); bothArms(d, [0.3, -0.5, -0.9], [0.2, -0.7, -0.6], [-0.3, -0.5, -0.9], [-0.2, -0.7, -0.6]); }
    else if (u < 0.85) {
      const a = seg(u, 0.22, 0.85); lift = 1.0 * 4 * a * (1 - a) + 0.0; pitch = sign * TAU * sm(a); tuck = Math.sin(clamp(a * 1.15, 0, 1) * PI);
      bothArms(d, [0.3, 0.3 - tuck * 1.2, 0.3 + tuck * 0.8], [0.15, -0.2 - tuck * 0.5, 0.7 + tuck * 0.3], [-0.3, 0.3 - tuck * 1.2, 0.3 + tuck * 0.8], [-0.15, -0.2 - tuck * 0.5, 0.7 + tuck * 0.3]);
      if (a < 0.2) bothArms(d, [0.5, 0.9, 0.1], [0.4, 1, 0.1], [-0.5, 0.9, 0.1], [-0.4, 1, 0.1]);
    } else { bend = (1 - sm(seg(u, 0.85, 1))) * 0.9; bothArms(d, [0.3, -0.6, 0.4], [0.15, -0.5, 0.6], [-0.3, -0.6, 0.4], [-0.15, -0.5, 0.6]); }
    const th = 0.9 * bend + 1.6 * tuck, sh = -1.0 * bend - 1.9 * tuck;
    d.lUp = sw(th, 0.07); d.lLeg = sw(sh, 0.05); d.rUp = sw(th, -0.07); d.rLeg = sw(sh, -0.05);
    torso(d, 0.2 * bend + 0.5 * tuck);
    return { d, lift, pitch, noBob: u >= 0.22 && u < 0.85 };
  };
}
add('backflip', 'Backflip', 'Jump & flip', 1.5, false, flip(1));
add('frontflip', 'Front flip', 'Jump & flip', 1.5, false, flip(-1));
add('cartwheel', 'Cartwheel', 'Jump & flip', 1.5, false, (t, u) => {
  const d = stand(), a = sm(seg(u, 0.1, 0.9)); const open = Math.sin(clamp(a, 0, 1) * PI);
  bothArms(d, [0.35, 1, 0.1], [0.3, 1, 0.1], [-0.35, 1, 0.1], [-0.3, 1, 0.1]);
  d.lUp = [0.55 + 0.2 * open, -1, 0]; d.lLeg = [0.55 + 0.2 * open, -1, 0]; d.rUp = [-0.55 - 0.2 * open, -1, 0]; d.rLeg = [-0.55 - 0.2 * open, -1, 0];
  return { d, roll: -TAU * a, lift: 0.55 * Math.sin(clamp(a, 0, 1) * PI), noBob: true };
});
add('spin', 'Spin around', 'Jump & flip', 1.3, true, (t) => {
  const d = stand(); bothArms(d, [0.5, 0.75, 0.2], [0.35, 0.95, 0.1], [-0.5, 0.75, 0.2], [-0.35, 0.95, 0.1]);
  d.lUp = [0.02, -1, 0]; d.lLeg = [0.02, -1, 0]; d.rUp = sw(0.5, -0.02); d.rLeg = sw(-0.9, -0.02);
  return { d, yaw: -t * TAU / 1.3 * 1.0, lift: 0.04 };
});
add('turn', 'Turn around', 'Move', 1.6, false, (t, u) => ({ d: gait(t * 6, { leg: 0.25, knee: 0.25, arm: 0.2, elbow: 0.3 }), yaw: PI * sm(seg(u, 0.1, 0.9)) }));

/* ---- dance ---- */
add('dance', 'Dance', 'Dance', 2.1, true, (t) => {
  const s = Math.sin(t * 6), c = Math.cos(t * 6), d2 = Math.sin(t * 3), d = stand();
  bothArms(d, [0.6, 0.55 + 0.4 * s, 0.1], [0.5, 0.9, 0.2 * c], [-0.6, 0.55 - 0.4 * s, 0.1], [-0.5, 0.9, -0.2 * c]);
  d.spine = d.spine1 = d.spine2 = [0.25 * d2, 1, 0]; d.hips = [-0.2 * d2, 1, 0];
  d.lUp = sw(0.25 * Math.max(0, s), 0.2 + 0.1 * c); d.lLeg = sw(-0.45 * Math.max(0, s), 0.1);
  d.rUp = sw(0.25 * Math.max(0, -s), -0.2 + 0.1 * c); d.rLeg = sw(-0.45 * Math.max(0, -s), -0.1);
  return { d, lift: Math.abs(s) * 0.03, yaw: 0.2 * d2 };
});
add('disco', 'Disco', 'Dance', 2.4, true, (t) => {
  const p = t * 2.6 * PI * 0.5 * 2, k = Math.floor(t * 2.6) % 2, d = stand(), b = Math.abs(Math.sin(t * 2.6 * PI));
  const up = [0.55, 0.95, 0.1], dn = [0.25, -0.95, 0.15];
  if (k === 0) { d.rArm = mir(up); d.rFore = mir([0.5, 1, 0.1]); d.lArm = dn; d.lFore = [0.3, -1, 0.2]; }
  else { d.lArm = up; d.lFore = [0.5, 1, 0.1]; d.rArm = mir(dn); d.rFore = mir([0.3, -1, 0.2]); }
  d.hips = [(k ? 1 : -1) * 0.25, 1, 0]; d.spine = d.spine1 = d.spine2 = [(k ? -1 : 1) * 0.15, 1, 0];
  d.lUp = [0.2 + (k ? 0.25 : 0), -1, 0.05]; d.rUp = [-0.2 - (k ? 0 : 0.25), -1, 0.05]; d.lLeg = sw(-0.25 * b, 0.1); d.rLeg = sw(-0.25 * b, -0.1);
  return { d, x: (k ? 1 : -1) * 0.05, yaw: (k ? -1 : 1) * 0.2 };
});
add('hiphop', 'Hip hop groove', 'Dance', 1.8, true, (t) => {
  const b = tri(t * 2.2), d = stand(), sd = Math.sin(t * 2.2 * PI);
  d.lUp = sw(0.55 * b, 0.12); d.lLeg = sw(-0.7 * b, 0.1); d.rUp = sw(0.55 * b, -0.12); d.rLeg = sw(-0.7 * b, -0.1);
  torso(d, 0.2 * b, 0.1 * sd);
  bothArms(d, [0.45, -0.4 + 0.5 * b, 0.55], [0.3, 0.2 + 0.3 * b, 0.9], [-0.45, -0.4 + 0.5 * (1 - b), 0.55], [-0.3, 0.2 + 0.3 * (1 - b), 0.9]);
  d.neck = [0.2 * sd, 1, 0.1 + 0.2 * b];
  return { d, yaw: 0.25 * sd, roll: 0.04 * sd };
});
add('robotdance', 'Robot dance', 'Dance', 3.2, true, (t) => {
  const k = Math.floor(t * 2.5) % 8, d = stand();
  const P = [
    [[0.95, 0, 0], [0.95, 0.95, 0], [-0.95, 0, 0], [-0.95, 0.95, 0]],
    [[0.95, 0, 0], [0.95, -0.95, 0], [-0.95, 0, 0], [-0.95, 0.95, 0]],
    [[0.2, 0.9, 0.3], [0.9, 0.2, 0.3], [-0.95, 0, 0], [-0.95, -0.95, 0]],
    [[0.2, -0.3, 0.95], [-0.5, 0.2, 0.95], [-0.2, -0.3, 0.95], [0.5, 0.2, 0.95]],
    [[0.7, 0.7, 0.1], [0.7, 1, 0.1], [-0.7, 0.7, 0.1], [-0.7, 1, 0.1]],
    [[0.95, 0, 0], [0.95, 0.95, 0], [-0.2, -0.3, 0.95], [0.5, 0.2, 0.95]],
    [[0.2, -0.3, 0.95], [-0.5, 0.2, 0.95], [-0.95, 0, 0], [-0.95, 0.95, 0]],
    [[0.7, 0.7, 0.1], [0.5, 1, 0.1], [-0.7, 0.7, 0.1], [-0.5, 1, 0.1]]][k];
  bothArms(d, ...P);
  d.neck = [(k % 2 ? 1 : -1) * 0.5, 1, 0]; const kn = k % 2 ? 0.35 : 0;
  d.lUp = sw(kn, 0.1); d.lLeg = sw(-kn * 1.5, 0.08); d.rUp = sw(kn, -0.1); d.rLeg = sw(-kn * 1.5, -0.08);
  return { d, yaw: (k % 4 < 2 ? 1 : -1) * 0.3 };
});
add('twist', 'Twist', 'Dance', 1.6, true, (t) => {
  const s = Math.sin(t * 7), b = 0.35, d = stand();
  d.lUp = sw(0.5, 0.1); d.lLeg = sw(-0.8, 0.08); d.rUp = sw(0.5, -0.1); d.rLeg = sw(-0.8, -0.08);
  bothArms(d, [0.5 - 0.3 * s, -0.4, 0.6], [0.2, 0.3, 0.95], [-0.5 - 0.3 * s, -0.4, 0.6], [-0.2, 0.3, 0.95]);
  torso(d, 0.1);
  return { d, yaw: 0.6 * s, lift: 0 };
});
add('headbang', 'Head bang', 'Dance', 1.6, true, (t) => {
  const s = Math.sin(t * 8), d = stand(); torso(d, 0.25 + 0.2 * s, 0, 0.5 * s);
  d.lUp = sw(0.2, 0.2); d.lLeg = sw(-0.2, 0.1); d.rUp = sw(0.2, -0.2); d.rLeg = sw(-0.2, -0.1);
  bothArms(d, [0.5, 0.1, 0.5], [0.3, 0.8, 0.6], [-0.5, 0.1, 0.5], [-0.3, 0.8, 0.6]);
  d.lFore = [0.05 * s, 0.9, 0.3]; d.rFore = [-0.05 * s, 0.9, 0.3];
  return { d };
});
add('shuffle', 'Shuffle', 'Dance', 1.2, true, (t) => {
  const p = t * 8, s = Math.sin(p), d = stand();
  d.lUp = [0.15 + 0.25 * Math.max(0, s), -1, 0]; d.lLeg = [0.15 + 0.25 * Math.max(0, s), -1, -0.1 * Math.max(0, s)];
  d.rUp = [-0.15 - 0.25 * Math.max(0, -s), -1, 0]; d.rLeg = [-0.15 - 0.25 * Math.max(0, -s), -1, -0.1 * Math.max(0, -s)];
  bothArms(d, [0.35, -0.5, 0.6], [0.1, 0.4, 0.9], [-0.35, -0.5, 0.6], [-0.1, 0.4, 0.9]);
  torso(d, 0.08, 0.1 * s);
  return { d, x: 0.18 * Math.sin(t * 2.5), lift: 0.02 };
});
add('celebrate', 'Celebrate', 'Dance', 1.2, true, (t) => {
  const b = Math.abs(Math.sin(t * 5)), d = stand(), s = Math.sin(t * 10);
  bothArms(d, [0.45, 0.85, 0.1], [0.4 + 0.1 * s, 1, 0.1], [-0.45, 0.85, 0.1], [-0.4 - 0.1 * s, 1, 0.1]);
  d.lUp = sw(0.4 * b, 0.1); d.lLeg = sw(-0.6 * b, 0.05); d.rUp = sw(0.4 * b, -0.1); d.rLeg = sw(-0.6 * b, -0.05);
  return { d, lift: b * 0.18, noBob: true };
});

/* ---- fight ---- */
function punchArm(d, side, ext) {          // side +1 = left arm of the character, -1 = right
  const s = side;
  d[s > 0 ? 'lArm' : 'rArm'] = [s * 0.12, 0.05 * ext + (1 - ext) * -0.55, 0.65 + 0.35 * ext];
  d[s > 0 ? 'lFore' : 'rFore'] = [s * 0.05, 0.05 + (1 - ext) * 0.7, 0.95 - 0.3 * (1 - ext)];
}
add('punch', 'Punch', 'Fight', 1.2, true, (t) => {
  const k = Math.floor(t * 2.4) % 2, ph = (t * 2.4) % 1, e = Math.sin(clamp(ph * 1.6, 0, 1) * PI) * (ph < 0.625 ? 1 : 0), d = stand();
  guard(d); punchArm(d, k ? 1 : -1, e);
  d.lUp = sw(0.35, 0.18); d.lLeg = sw(-0.35, 0.1); d.rUp = sw(-0.3, -0.18); d.rLeg = sw(-0.3, -0.1);
  torso(d, 0.12, (k ? 1 : -1) * 0.15 * e);
  return { d, yaw: (k ? -1 : 1) * 0.35 * e + 0.25 };
});
add('boxing', 'Boxing combo', 'Fight', 2.4, true, (t) => {
  const cyc = (t / 2.4) % 1, d = stand(); guard(d);
  const hit = (a, b) => Math.sin(seg(cyc, a, b) * PI) * (cyc >= a && cyc <= b ? 1 : 0);
  const j = hit(0.0, 0.18), c = hit(0.22, 0.42), hk = hit(0.5, 0.7), uc = hit(0.74, 0.94);
  punchArm(d, 1, j); punchArm(d, -1, c);
  if (hk > 0) { d.lArm = [0.8 * hk + 0.12, 0.1, 0.5]; d.lFore = [-0.5 * hk, 0.1, 0.9 * (1 - hk) + 0.4]; }
  if (uc > 0) { d.rArm = [-0.2, -0.4 + 0.4 * uc, 0.7]; d.rFore = [-0.05, 0.9 * uc + 0.1, 0.3]; }
  const bob = Math.sin(t * 9) * 0.5 + 0.5;
  d.lUp = sw(0.35 + 0.1 * bob, 0.18); d.lLeg = sw(-0.4 - 0.2 * bob, 0.1); d.rUp = sw(-0.3, -0.18); d.rLeg = sw(-0.3, -0.1);
  torso(d, 0.14, (j - c + hk - uc) * 0.12);
  return { d, yaw: 0.25 + 0.3 * (c + uc - j - hk) };
});
add('kick', 'Kick', 'Fight', 1.6, true, (t) => {
  const ph = (t / 1.6) % 1, k = Math.floor(t / 1.6) % 2, a = Math.sin(seg(ph, 0.15, 0.7) * PI), d = stand(); guard(d);
  const L = k ? 'l' : 'r', S = k ? 1 : -1, G = k ? 'r' : 'l';
  d[G + 'Up'] = sw(0.15, -S * 0.12); d[G + 'Leg'] = sw(0.0, -S * 0.1);
  d[L + 'Up'] = sw(0.2 + 1.2 * a, S * 0.1); d[L + 'Leg'] = sw(0.2 + 1.2 * a - 1.0 * (1 - a) - 0.25 * a, S * 0.06);
  torso(d, -0.2 * a, 0, 0);
  return { d, yaw: 0.2, noBob: false };
});
add('roundhouse', 'Roundhouse kick', 'Fight', 1.8, true, (t) => {
  const ph = (t / 1.8) % 1, a = Math.sin(seg(ph, 0.2, 0.7) * PI), d = stand(); guard(d);
  d.lUp = sw(0.1, 0.05); d.lLeg = sw(0.0, 0.05);
  d.rUp = [-0.9 * a - 0.1, -0.4 * (1 - a) - 0.05, 0.6 * a]; d.rLeg = [-0.95 * a - 0.05, -0.6 * (1 - a), 0.5 * a];
  torso(d, 0, 0.2 * a);
  return { d, yaw: -0.8 * a + 0.2, roll: 0.15 * a };
});
add('uppercut', 'Uppercut', 'Fight', 1.1, true, (t) => {
  const ph = (t / 1.1) % 1, a = Math.sin(seg(ph, 0.15, 0.7) * PI), d = stand(); guard(d);
  d.rArm = [-0.15, -0.4 + 0.5 * a, 0.7]; d.rFore = [-0.05, 0.1 + 0.9 * a, 0.35];
  d.lUp = sw(0.4, 0.18); d.lLeg = sw(-0.4, 0.1); d.rUp = sw(-0.3, -0.18); d.rLeg = sw(-0.3, -0.1);
  torso(d, 0.1, 0.1 * a);
  return { d, lift: 0.1 * a, yaw: 0.3 };
});
add('fightstance', 'Fight stance', 'Fight', 3, true, (t) => {
  const d = stand(), b = Math.sin(t * 4) * 0.5 + 0.5; guard(d);
  d.lUp = sw(0.45, 0.2); d.lLeg = sw(-0.5, 0.1); d.rUp = sw(-0.35, -0.2); d.rLeg = sw(-0.35, -0.1);
  torso(d, 0.12); d.lFore = [-0.1, 0.75 + 0.05 * b, 0.6];
  return { d, yaw: 0.45, lift: 0 };
});
add('karate', 'Karate stance', 'Fight', 3, true, (t) => {
  const d = stand();
  d.lUp = [0.7, -1, 0.2]; d.lLeg = [0.55, -1, -0.1]; d.rUp = [-0.7, -1, 0.2]; d.rLeg = [-0.55, -1, -0.1];
  bothArms(d, [0.35, -0.5, 0.2], [0.05, 0.3, 0.95], [-0.35, -0.5, 0.2], [-0.05, 0.3, 0.95]);
  d.lFore = [0.1, 0.9, 0.2]; d.rFore = [-0.1, 0.9, 0.2];
  return { d };
});
add('block', 'Block', 'Fight', 2, true, (t) => {
  const d = stand(), b = tri(t * 1); bothArms(d, [0.15, 0.3, 0.7], [-0.6, 0.8, 0.5], [-0.15, 0.3, 0.7], [0.6, 0.8, 0.5]);
  d.lUp = sw(0.4, 0.15); d.lLeg = sw(-0.5, 0.1); d.rUp = sw(-0.3, -0.15); d.rLeg = sw(-0.3, -0.1); torso(d, 0.25 + 0.1 * b);
  return { d, yaw: 0.3 };
});

/* ---- gestures ---- */
add('wave', 'Wave hello', 'Gesture', 2.4, true, (t) => { const d = stand(), w = Math.sin(t * 9); d.rArm = [-0.55, 0.65, 0.1]; d.rFore = [-0.35 + 0.5 * w, 0.85, 0.12]; return { d }; });
add('clap', 'Clap', 'Gesture', 1.6, true, (t) => { const d = stand(), p = 0.5 + 0.5 * Math.sin(t * 8); bothArms(d, [0.25 - 0.2 * p, -0.35, 0.8], [0.2 - 0.35 * p, 0.35, 1], [-0.25 + 0.2 * p, -0.35, 0.8], [-0.2 + 0.35 * p, 0.35, 1]); return { d }; });
add('bow', 'Bow', 'Gesture', 3, false, (t, u) => {
  const p = sm(seg(u, 0.1, 0.4)) * (1 - sm(seg(u, 0.65, 0.95))), d = stand();
  torso(d, 0.9 * p, 0, 0.3 * p); bothArms(d, [0.2, -0.9, 0.3], [0.1, -0.9, 0.2], [-0.2, -0.9, 0.3], [-0.1, -0.9, 0.2]);
  d.lArm = [0.15, -1, 0.5 * p]; d.rArm = [-0.15, -1, 0.5 * p]; return { d };
});
add('salute', 'Salute', 'Gesture', 3, false, (t, u) => {
  const p = sm(seg(u, 0.05, 0.2)) * (1 - sm(seg(u, 0.8, 0.95))), d = stand();
  d.rArm = [-0.6 * p - 0.22 * (1 - p), 0.1 * p - (1 - p), 0.1]; d.rFore = [0.25 * p - 0.1 * (1 - p), 0.8 * p - (1 - p), 0.55 * p + 0.25 * (1 - p)];
  d.lUp = [0.03, -1, 0]; d.rUp = [-0.03, -1, 0]; return { d };
});
add('point', 'Point forward', 'Gesture', 3, true, () => { const d = stand(); d.rArm = [-0.1, 0.1, 0.95]; d.rFore = [-0.05, 0.1, 1]; return { d }; });
add('shrug', 'Shrug', 'Gesture', 2.4, false, (t, u) => {
  const p = sm(seg(u, 0.1, 0.3)) * (1 - sm(seg(u, 0.75, 0.95))), d = stand(), q = 1 - p;
  d.lArm = [0.22 + 0.3 * p, -1 + 0.3 * p, 0.04 + 0.2 * p]; d.lFore = [0.1 + 0.6 * p, -1 + 1.2 * p, 0.25 + 0.2 * p]; d.rArm = mir(d.lArm); d.rFore = mir(d.lFore);
  d.neck = [0, 1, 0.03]; return { d, lift: 0.01 * p };
});
add('cheer', 'Cheer', 'Gesture', 1.4, true, (t) => {
  const b = Math.abs(Math.sin(t * 4.5)), d = stand(); bothArms(d, [0.4, 0.9, 0.1], [0.3, 1, 0.1], [-0.4, 0.9, 0.1], [-0.3, 1, 0.1]);
  d.lUp = sw(0.3 * b, 0.07); d.lLeg = sw(-0.4 * b, 0.05); d.rUp = sw(0.3 * b, -0.07); d.rLeg = sw(-0.4 * b, -0.05);
  return { d, lift: b * 0.1, noBob: true };
});
add('flex', 'Flex muscles', 'Gesture', 3, true, (t) => {
  const d = stand(), p = 0.5 + 0.5 * Math.sin(t * 3); bothArms(d, [0.95, 0.15, 0.1], [0.25, 0.55 + 0.4 * p, 0.15], [-0.95, 0.15, 0.1], [-0.25, 0.55 + 0.4 * p, 0.15]);
  d.lUp = [0.17, -1, 0]; d.rUp = [-0.17, -1, 0]; d.lLeg = [0.12, -1, 0]; d.rLeg = [-0.12, -1, 0]; return { d };
});
add('think', 'Think', 'Gesture', 3, true, (t) => {
  const d = stand(); d.rArm = [-0.15, -0.5, 0.75]; d.rFore = [0.05, 0.95, 0.35]; d.lArm = [0.15, -0.7, 0.55]; d.lFore = [-0.7, 0.2, 0.6];
  d.neck = [0.1 * Math.sin(t * 0.8), 1, 0.12]; return { d };
});
add('facepalm', 'Facepalm', 'Gesture', 3, false, (t, u) => {
  const p = sm(seg(u, 0.1, 0.3)) * (1 - sm(seg(u, 0.8, 0.95))), d = stand();
  d.rArm = [-0.2 * p - 0.22 * (1 - p), -1 + 0.4 * p, 0.04 + 0.6 * p]; d.rFore = [0.1 * p - 0.1 * (1 - p), -1 + 1.95 * p, 0.25 + 0.15 * p];
  d.neck = [0, 1, 0.03 + 0.35 * p]; return { d };
});
add('crossarms', 'Cross arms', 'Gesture', 3, true, () => {
  const d = stand(); d.lArm = [0.15, -0.7, 0.45]; d.lFore = [-0.95, 0.1, 0.35]; d.rArm = [-0.15, -0.7, 0.45]; d.rFore = [0.95, 0.15, 0.3]; return { d };
});
add('handsup', 'Hands up', 'Gesture', 3, true, (t) => { const d = stand(); bothArms(d, [0.35, 0.95, 0.1], [0.12, 1, 0.1], [-0.35, 0.95, 0.1], [-0.12, 1, 0.1]); return { d }; });
add('tpose', 'T-pose', 'Gesture', 3, true, () => { const d = stand(); bothArms(d, [1, 0, 0], [1, 0, 0], [-1, 0, 0], [-1, 0, 0]); return { d }; });
add('stretch', 'Stretch', 'Gesture', 4, true, (t) => {
  const s = Math.sin(t * 1.6), d = stand(); bothArms(d, [0.15, 1, 0.1], [0.05, 1, 0.1], [-0.15, 1, 0.1], [-0.05, 1, 0.1]);
  torso(d, 0, 0.4 * s); d.lUp = [0.1 + 0.1 * Math.max(0, s), -1, 0]; return { d, roll: 0.08 * s };
});
add('look', 'Look around', 'Gesture', 4, true, (t) => { const d = stand(); d.neck = [0.6 * Math.sin(t * 1.4), 1, 0.1]; d.spine2 = [0.12 * Math.sin(t * 1.4), 1, 0.02]; return { d, yaw: 0.25 * Math.sin(t * 0.7) }; });
add('nod', 'Nod yes', 'Gesture', 1.6, true, (t) => { const d = stand(); d.neck = [0, 1, 0.1 + 0.5 * Math.max(0, Math.sin(t * 6))]; return { d }; });
add('nonod', 'Shake head no', 'Gesture', 1.6, true, (t) => { const d = stand(); d.neck = [0.7 * Math.sin(t * 7), 1, 0.05]; return { d }; });
add('laugh', 'Laugh', 'Gesture', 2, true, (t) => {
  const s = Math.sin(t * 14), d = stand(); torso(d, -0.1 + 0.05 * s, 0, -0.2); d.lArm = [0.3, -0.5, 0.5]; d.lFore = [-0.3, 0.4, 0.8]; d.rArm = [-0.3, -0.5, 0.5]; d.rFore = [0.3, 0.4, 0.8];
  return { d, lift: 0.01 * Math.abs(s) };
});

/* ---- exercise / rest ---- */
add('squat', 'Squat', 'Exercise', 2.4, true, (t) => {
  const p = tri(t / 2.4), d = stand(), th = p * 1.25, sh = p * 0.65;
  d.lUp = [0.1, -Math.cos(th), Math.sin(th)]; d.rUp = [-0.1, -Math.cos(th), Math.sin(th)]; d.lLeg = [0.08, -Math.cos(sh), -Math.sin(sh)]; d.rLeg = [-0.08, -Math.cos(sh), -Math.sin(sh)];
  torso(d, 0.3 * p); bothArms(d, [0.2, -0.3 + 0.3 * p, 0.85 * p + 0.1], [0.1, -0.1, 1], [-0.2, -0.3 + 0.3 * p, 0.85 * p + 0.1], [-0.1, -0.1, 1]);
  return { d };
});
add('crouch', 'Crouch', 'Exercise', 3, true, () => {
  const d = stand(); d.lUp = [0.1, -0.5, 0.85]; d.rUp = [-0.1, -0.5, 0.85]; d.lLeg = [0.08, -0.85, -0.5]; d.rLeg = [-0.08, -0.85, -0.5];
  torso(d, 0.35); bothArms(d, [0.2, -0.4, 0.8], [0.1, -0.2, 1], [-0.2, -0.4, 0.8], [-0.1, -0.2, 1]); return { d };
});
add('lunge', 'Lunge', 'Exercise', 2.6, true, (t) => {
  const p = tri(t / 2.6), f = p * 1.1, d = stand();
  d.lUp = [0.05, -Math.cos(f), Math.sin(f)]; d.lLeg = [0.05, -Math.cos(p * 0.25), -Math.sin(p * 0.25) - 0.1];
  d.rUp = [-0.05, -Math.cos(p * 0.6), -Math.sin(p * 0.6)]; d.rLeg = [-0.05, -Math.cos(p * 1.0), -Math.sin(p * 1.0) - 0.4];
  torso(d, 0); bothArms(d, [0.3, -0.5, 0.1], [0.2, -0.8, 0.2], [-0.3, -0.5, 0.1], [-0.2, -0.8, 0.2]); return { d };
});
add('jacks', 'Jumping jacks', 'Exercise', 1.0, true, (t) => {
  const p = tri(t / 1.0), a = (12 + 160 * p) * PI / 180, d = stand(), L = (3 + 20 * p) * PI / 180;
  const arm = (s) => [s * Math.sin(a), -Math.cos(a), 0];
  bothArms(d, arm(1), arm(1), arm(-1), arm(-1));
  d.lUp = [Math.sin(L), -Math.cos(L), 0]; d.lLeg = d.lUp; d.rUp = [-Math.sin(L), -Math.cos(L), 0]; d.rLeg = d.rUp;
  return { d, lift: 0.1 * Math.sin(p * PI) };
});
add('pushup', 'Push-ups', 'Exercise', 1.8, true, (t) => {
  const p = tri(t / 1.8), d = stand(); const bend = p;
  bothArms(d, [0.28 + 0.2 * bend, -0.1 - 0.5 * bend, 1 - 0.2 * bend], [0.1, 0.8 * bend - 0.05, 0.9 - 0.5 * bend], [-0.28 - 0.2 * bend, -0.1 - 0.5 * bend, 1 - 0.2 * bend], [-0.1, 0.8 * bend - 0.05, 0.9 - 0.5 * bend]);
  d.lUp = [0.03, -1, 0]; d.lLeg = [0.03, -1, 0]; d.rUp = [-0.03, -1, 0]; d.rLeg = [-0.03, -1, 0];
  d.hips = [0, 1, 0]; d.spine = d.spine1 = d.spine2 = [0, 1, 0.02]; d.neck = [0, 1, 0.4];
  return { d, pitch: -1.42, lift: -0.62 - 0.2 * bend, noBob: true };
});
add('situp', 'Sit-ups', 'Exercise', 2.4, true, (t) => {
  const p = tri(t / 2.4), d = stand(); torso(d, 0.15 * p);
  d.lUp = [0.1, -0.25, 0.97]; d.rUp = [-0.1, -0.25, 0.97]; d.lLeg = [0.1, -0.95, 0.3]; d.rLeg = [-0.1, -0.95, 0.3];
  bothArms(d, [0.2, 0.3, 0.8], [-0.4, 0.6, 0.3], [-0.2, 0.3, 0.8], [0.4, 0.6, 0.3]);
  return { d, pitch: 1.5 - 1.2 * p, lift: -0.83 + 0.75 * p, noBob: true };
});
add('sit', 'Sit', 'Rest', 3, true, () => {
  const d = stand(); d.lUp = [0.08, -0.05, 1]; d.lLeg = [0.05, -1, 0.1]; d.rUp = [-0.08, -0.05, 1]; d.rLeg = [-0.05, -1, 0.1];
  bothArms(d, [0.3, -0.6, 0.7], [0.1, 0.1, 1], [-0.3, -0.6, 0.7], [-0.1, 0.1, 1]); return { d, bob: -0.45 };
});
add('liedown', 'Lie down', 'Rest', 3, false, (t, u) => {
  const p = sm(seg(u, 0.05, 0.5)), d = stand(); d.lArm = [0.3, -1, 0.0]; d.rArm = [-0.3, -1, 0.0];
  return { d, pitch: 1.5 * p, lift: -0.83 * p, noBob: true };
});

export const ACTIONS = A;
export const CATEGORIES = ['Move', 'Jump & flip', 'Dance', 'Fight', 'Gesture', 'Exercise', 'Rest'];

/* ---------------------------------------------------------------------------------------------------------------
   Text understanding
   --------------------------------------------------------------------------------------------------------------- */
const SYN = {
  idle: ['idle', 'stand', 'standing', 'stand still', 'relax', 'rest', 'wait', 'nothing', 'stay'],
  walk: ['walk', 'walking', 'stroll', 'strolling', 'wander', 'step', 'go for a walk', 'pace'],
  run: ['run', 'running', 'jog', 'jogging', 'dash', 'rush', 'race', 'hurry'],
  sprint: ['sprint', 'sprinting', 'run fast', 'run faster', 'zoom', 'bolt', 'flee', 'escape'],
  march: ['march', 'marching', 'parade', 'military walk', 'soldier walk'],
  sneak: ['sneak', 'sneaking', 'tiptoe', 'tip toe', 'creep', 'stealth', 'prowl'],
  zombie: ['zombie', 'zombie walk', 'undead', 'monster walk', 'frankenstein'],
  robotwalk: ['robot walk', 'walk like a robot', 'robotic walk'],
  strut: ['strut', 'catwalk', 'runway', 'model walk', 'swagger', 'cat walk', 'sashay', 'walk like a model'],
  moonwalk: ['moonwalk', 'moon walk', 'michael jackson walk', 'slide back', 'glide'],
  jump: ['jump', 'jumping', 'leap', 'leaping', 'bounce', 'hop up', 'jump up', 'springs'],
  highjump: ['high jump', 'big jump', 'super jump', 'jump high', 'high leap', 'power jump'],
  hop: ['hop', 'hopping', 'hop on one leg', 'one leg jump', 'skip'],
  backflip: ['backflip', 'back flip', 'flip back', 'back somersault', 'backward flip', 'back tuck', 'flip backward', 'flip', 'flipping'],
  frontflip: ['frontflip', 'front flip', 'forward flip', 'somersault', 'front somersault', 'flip forward', 'forward roll'],
  cartwheel: ['cartwheel', 'cart wheel', 'side flip', 'sideflip', 'handspring', 'gymnastics', 'gymnast'],
  spin: ['spin', 'spinning', 'twirl', 'twirling', 'rotate', 'pirouette', 'whirl', 'turn around fast', 'spin around'],
  turn: ['turn', 'turn around', 'turning', 'about face', 'u turn', 'look back and turn', 'face back'],
  dance: ['dance', 'dancing', 'boogie', 'groove', 'party', 'vibe', 'shake it', 'dance party', 'bhangra', 'garba', 'folk dance', 'bollywood'],
  disco: ['disco', 'saturday night', 'travolta', 'point dance', 'funky'],
  hiphop: ['hip hop', 'hiphop', 'hip-hop', 'street dance', 'bounce dance', 'rap', 'rapper', 'swag'],
  robotdance: ['robot', 'robot dance', 'robotic', 'popping', 'pop and lock', 'pop lock', 'glitch'],
  twist: ['twist', 'twisting', 'chubby checker', 'swing hips', 'hula'],
  headbang: ['headbang', 'head bang', 'head banging', 'rock out', 'metal', 'rock', 'mosh', 'headbanging'],
  shuffle: ['shuffle', 'shuffling', 'side step', 'sidestep', 'slide', 'sliding', 'melbourne shuffle', 'side shuffle'],
  celebrate: ['celebrate', 'celebration', 'celebrating', 'party time', 'rejoice', 'victory dance', 'victory', 'goal celebration'],
  punch: ['punch', 'punching', 'jab', 'hit', 'strike', 'smack', 'slap', 'attack'],
  boxing: ['box', 'boxing', 'boxer', 'fight', 'fighting', 'combo', 'brawl', 'battle', 'duel', 'spar', 'sparring', 'combat', 'fight like a boxer'],
  kick: ['kick', 'kicking', 'front kick', 'karate kick', 'taekwondo', 'football kick', 'soccer kick'],
  roundhouse: ['roundhouse', 'round house', 'roundhouse kick', 'spinning kick', 'high kick', 'martial arts kick', 'kung fu kick', 'kung fu', 'kungfu', 'martial arts', 'ninja kick'],
  uppercut: ['uppercut', 'upper cut', 'hook', 'knock out', 'knockout'],
  fightstance: ['fight stance', 'fighting stance', 'ready to fight', 'battle stance', 'combat stance', 'guard', 'guard up', 'ready stance', 'on guard'],
  karate: ['karate', 'karate stance', 'horse stance', 'dojo', 'ninja', 'samurai stance', 'warrior stance', 'warrior'],
  block: ['block', 'blocking', 'defend', 'defence', 'defense', 'shield', 'protect', 'dodge', 'cover'],
  wave: ['wave', 'waving', 'hello', 'hi', 'hey', 'greet', 'greeting', 'goodbye', 'bye', 'say hi', 'say hello', 'wave hello', 'wave hand'],
  clap: ['clap', 'clapping', 'applaud', 'applause', 'cheer clap', 'give applause'],
  bow: ['bow', 'bowing', 'bend down', 'take a bow', 'curtsy', 'namaste', 'respect', 'thank', 'thanks', 'thank you'],
  salute: ['salute', 'saluting', 'military salute', 'honour', 'honor'],
  point: ['point', 'pointing', 'point forward', 'point ahead'],
  shrug: ['shrug', 'shrugging', 'dont know', "don't know", 'whatever', 'confused', 'who knows', 'idk'],
  cheer: ['cheer', 'cheering', 'yay', 'hooray', 'hurray', 'yippee', 'woohoo', 'excited', 'excite', 'happy', 'joy'],
  flex: ['flex', 'flexing', 'muscle', 'muscles', 'show off', 'show muscles', 'strong', 'bodybuilder', 'pose'],
  think: ['think', 'thinking', 'ponder', 'wonder', 'consider', 'hmm', 'thoughtful'],
  facepalm: ['facepalm', 'face palm', 'ashamed', 'embarrassed', 'oops', 'disappointed'],
  crossarms: ['cross arms', 'crossed arms', 'fold arms', 'folded arms', 'arms crossed', 'angry', 'mad', 'impatient', 'annoyed', 'sulk'],
  handsup: ['hands up', 'hand up', 'raise hands', 'arms up', 'surrender', 'freeze', 'stick up', 'raise your hands', 'hold up'],
  tpose: ['t pose', 'tpose', 't-pose', 'arms out', 'spread arms', 'airplane', 'plane'],
  stretch: ['stretch', 'stretching', 'warm up', 'warmup', 'yoga', 'lean side', 'wake up'],
  look: ['look', 'look around', 'looking around', 'search', 'scan', 'watch', 'peek', 'curious', 'explore'],
  nod: ['nod', 'nodding', 'yes', 'agree', 'say yes', 'approve', 'accept'],
  nonod: ['shake head', 'say no', 'disagree', 'refuse', 'deny', 'no', 'reject', 'head shake'],
  laugh: ['laugh', 'laughing', 'giggle', 'chuckle', 'lol', 'haha', 'joke', 'funny'],
  squat: ['squat', 'squats', 'squatting', 'deep squat', 'knee bend', 'knee bends'],
  crouch: ['crouch', 'crouching', 'duck', 'hide', 'take cover', 'kneel', 'bend knees', 'get low', 'low'],
  lunge: ['lunge', 'lunges', 'lunging'],
  jacks: ['jumping jack', 'jumping jacks', 'jack', 'jacks', 'star jump', 'star jumps', 'exercise', 'workout', 'work out', 'aerobics', 'warm up jump'],
  pushup: ['pushup', 'push up', 'pushups', 'push ups', 'press up', 'press ups', 'plank', 'push-up', 'push-ups'],
  situp: ['situp', 'sit up', 'situps', 'sit ups', 'crunch', 'crunches', 'sit-up', 'sit-ups', 'abs'],
  sit: ['sit', 'sitting', 'sit down', 'take a seat', 'seat', 'chair'],
  liedown: ['lie down', 'lie', 'lay down', 'lying', 'sleep', 'sleeping', 'nap', 'faint', 'collapse', 'pass out', 'rest on floor', 'fall asleep', 'lay'],
};
const FILLER = new Set(['please', 'can', 'you', 'make', 'do', 'doing', 'perform', 'performing', 'the', 'a', 'an', 'to', 'it', 'him', 'her', 'them', 'they', 'should', 'must', 'will', 'would', 'let', 'lets', "let's", 'now', 'start', 'begin', 'just', 'show', 'me', 'character', 'characters', 'is', 'are', 'be', 'i', 'want', 'like', 'and', 'then', 'after', 'that', 'next', 'followed', 'by', 'also', 'finally', 'for', 'as', 'while', 'her', 'make', 'ok', 'okay', 'first', 'second', 'third', 'later', 'afterwards', 'with', 'of', 'on', 'in', 'at', 'his', 'her', 'their', 'some', 'little', 'bit', 'go', 'get', 'time', 'times']);
// number words
const NUMW = { once: 1, one: 1, twice: 2, two: 2, thrice: 3, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ALL_WORDS = new Set(['everyone', 'everybody', 'all', 'both', 'together', 'each', 'every', 'team', 'group']);
const FAST = new Set(['fast', 'faster', 'quick', 'quickly', 'rapid', 'rapidly', 'hurry', 'energetic', 'speedy', 'fastest']);
const SLOW = new Set(['slow', 'slowly', 'slower', 'lazy', 'lazily', 'calm', 'gentle', 'gently', 'relaxed', 'chill']);
const BIGW = new Set(['big', 'huge', 'wild', 'crazy', 'epic', 'powerful', 'hard', 'strong', 'giant', 'massive']);

const strip = (s) => s.toLowerCase().replace(/['’]/g, "'").replace(/[^a-z0-9' -]/g, ' ').replace(/-/g, ' ');
const PH = new Map();            // phrase (tokens joined by space) -> id
let MAXN = 1;
for (const [id, list] of Object.entries(SYN)) for (const p of list) { const k = strip(p).trim().replace(/\s+/g, ' '); if (!PH.has(k)) PH.set(k, id); MAXN = Math.max(MAXN, k.split(' ').length); }
for (const id of Object.keys(A)) { const k = strip(A[id].name).trim(); if (!PH.has(k)) PH.set(k, id); }
const SINGLE = [...PH.keys()].filter((k) => !k.includes(' '));

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; let best = i; for (let j = 1; j <= n; j++) { const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cur.push(v); best = Math.min(best, v); } if (best > max) return max + 1; prev = cur; }
  return prev[n];
}
function fuzzy(word) {
  if (word.length < 5) return null;
  const max = word.length >= 8 ? 2 : 1; let best = null, bd = max + 1;
  for (const k of SINGLE) { if (k.length < 4) continue; const d = lev(word, k, max); if (d < bd) { bd = d; best = k; } }
  return best ? PH.get(best) : null;
}
const stem = (w) => [w, w.replace(/(ing|ed|es|s)$/, ''), w.replace(/ing$/, 'e'), w.replace(/(.)\1ing$/, '$1')];
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** chars = [{name}] of the characters on stage. Returns { steps:[{id, count, secs, speed, big, targets:'all'|[idx]|null, word}], unknown:[], closest:[ids] } */
export function parseText(text, chars = []) {
  const toks = strip(text).split(/\s+/).filter(Boolean);
  const names = chars.map((c) => norm(c.name));
  const first = chars.map((c) => norm(String(c.name).split(/[\s(]/)[0]));
  const steps = [], unknown = [];
  let target = null, pendingSpeed = 0, pendingBig = false, pendingCount = 0, i = 0, lastWasAction = false, afterLike = false;
  const unknownSeen = new Set();
  while (i < toks.length) {
    const w = toks[i];
    // character address (1..3 word names)
    let hit = -1, take = 0;
    for (let n = Math.min(3, toks.length - i); n >= 1 && hit < 0; n--) {
      const j = norm(toks.slice(i, i + n).join(''));
      if (j.length < 3) continue;
      const k = names.findIndex((x, idx) => x === j || (n === 1 && first[idx].length >= 4 && first[idx] === j));
      if (k >= 0) { hit = k; take = n; }
    }
    if (hit >= 0) { target = [hit]; i += take; lastWasAction = false; continue; }
    if (ALL_WORDS.has(w)) { target = 'all'; i++; lastWasAction = false; continue; }
    // phrase match, longest first
    let id = null, used = 0;
    for (let n = Math.min(MAXN, toks.length - i); n >= 1 && !id; n--) {
      const k = toks.slice(i, i + n).join(' ');
      if (PH.has(k)) { id = PH.get(k); used = n; }
      else if (n === 1) for (const s of stem(k)) if (PH.has(s)) { id = PH.get(s); used = 1; break; }
    }
    if (id) {
      const st = { id, count: pendingCount, secs: 0, speed: pendingSpeed, big: pendingBig, targets: target, word: toks.slice(i, i + used).join(' ') };
      const lp = steps[steps.length - 1];
      if (afterLike && lp && lp.targets === target && /^(walk|run|sprint|dance|jump|march|sneak|hop|spin)$/.test(lp.id)) { lp.id = id; lp.word += ' ' + st.word; }   // "walk like a zombie" = zombie walk
      else steps.push(st);
      pendingSpeed = 0; pendingBig = false; pendingCount = 0; afterLike = false; i += used; lastWasAction = true; continue;
    }
    // modifiers
    const prev = steps[steps.length - 1];
    if (FAST.has(w)) { if (lastWasAction && prev) prev.speed = 1; else pendingSpeed = 1; i++; continue; }
    if (SLOW.has(w)) { if (lastWasAction && prev) prev.speed = -1; else pendingSpeed = -1; i++; continue; }
    if (BIGW.has(w)) { if (lastWasAction && prev) prev.big = true; else pendingBig = true; i++; continue; }
    // "3 times", "x3", "twice", "for 10 seconds", "for a minute"
    let m;
    if ((m = /^x(\d+)$/.exec(w)) && prev) { prev.count = clamp(+m[1], 1, 20); i++; continue; }
    if (/^\d+$/.test(w) || NUMW[w]) {
      const n = /^\d+$/.test(w) ? +w : NUMW[w], nx = toks[i + 1] || '';
      if (/^(sec|secs|second|seconds|s)$/.test(nx) && prev) { prev.secs = clamp(n, 1, 120); i += 2; continue; }
      if (/^(min|mins|minute|minutes)$/.test(nx) && prev) { prev.secs = clamp(n * 60, 1, 120); i += 2; continue; }
      if (/^(time|times|x)$/.test(nx) && prev) { prev.count = clamp(n, 1, 20); i += 2; continue; }
      if (w === 'once' || w === 'twice' || w === 'thrice') { if (prev) prev.count = n; i++; continue; }
      if (prev && !prev.count && !prev.secs && NUMW[w] && /^(time|times)?$/.test(nx)) { prev.count = clamp(n, 1, 20); i++; continue; }
      if (!prev || !lastWasAction || true) pendingCount = clamp(n, 1, 20);
      i++; continue;
    }
    if (w === 'for' && toks[i + 1] === 'a' && /^(minute|min)$/.test(toks[i + 2] || '') && prev) { prev.secs = 60; i += 3; continue; }
    if (w === 'like' || w === 'as') afterLike = lastWasAction;
    if (FILLER.has(w) || w.length < 2) { if (w !== 'and' && w !== 'then') { /* keep lastWasAction */ } else lastWasAction = false; i++; continue; }
    // fuzzy (typos)
    const f = fuzzy(w);
    if (f) { steps.push({ id: f, count: 0, secs: 0, speed: pendingSpeed, big: pendingBig, targets: target, word: w, typo: true }); pendingSpeed = 0; pendingBig = false; i++; lastWasAction = true; continue; }
    if (!unknownSeen.has(w)) { unknownSeen.add(w); unknown.push(w); }
    i++;
  }
  const closest = [];
  if (!steps.length && unknown.length) for (const w of unknown) { const f = fuzzy(w.replace(/(ing|ed|s)$/, '')); if (f) closest.push(f); }
  return { steps, unknown, closest };
}

/** how long a step plays (seconds) and how often it loops */
export function stepDuration(st) {
  const a = A[st.id], sp = st.speed > 0 ? 1.45 : st.speed < 0 ? 0.65 : 1;
  const cyc = a.dur / sp;
  if (st.secs) return { dur: st.secs, speed: sp };
  if (a.loop) return { dur: cyc * (st.count || Math.max(2, Math.round(4 / cyc))), speed: sp };
  return { dur: cyc * (st.count || 1), speed: sp };
}

/** pose of one step at time t (seconds into the step) */
export function poseAt(st, t) {
  const a = A[st.id], { speed } = stepDuration(st), tt = t * speed;
  let u, tl;
  if (a.loop) { tl = tt; u = (tt / a.dur) % 1; } else { tl = tt % a.dur; u = clamp(tl / a.dur, 0, 1); }
  const p = a.fn(tl, u);
  if (p.bob === undefined && !p.noBob) p.bob = legBob(p.d);
  if (st.big) { p.lift = (p.lift || 0) * 1.3; }
  return p;
}
