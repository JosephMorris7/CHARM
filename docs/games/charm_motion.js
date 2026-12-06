/* CHARM motion helpers: pose -> limb directions, scoring, exercise counters, reference motions from video, actions.
   Directions use the same [L,U,F] frame as the Avatar class. User poses are MIRRORED (the avatar acts like a mirror image of you). */
import { THREE } from '/CHARM/games/charm_games.js';

export const LIMBS = ['lArm', 'lFore', 'rArm', 'rFore', 'lUp', 'lLeg', 'rUp', 'rLeg'];
export const LIMB_NAME = { lArm: 'upper arm', lFore: 'forearm', rArm: 'upper arm', rFore: 'forearm', lUp: 'thigh', lLeg: 'shin', rUp: 'thigh', rLeg: 'shin' };
// the avatar's LEFT is the user's RIGHT (mirror)
export const USER_SIDE = { l: 'right', r: 'left' };
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const vis = (wl, i) => (wl[i].visibility === undefined ? 1 : wl[i].visibility);
/** MediaPipe world landmarks -> mirrored limb directions. Missing / hidden limbs are left out. */
export function dirsFromWL(wl, minVis = 0.45) {
  if (!wl) return null;
  const v = (a, b) => (vis(wl, a) > minVis && vis(wl, b) > minVis) ? [-(wl[b].x - wl[a].x), -(wl[b].y - wl[a].y), -(wl[b].z - wl[a].z) * 0.8] : null;
  const d = { lArm: v(12, 14), lFore: v(14, 16), rArm: v(11, 13), rFore: v(13, 15), lUp: v(24, 26), lLeg: v(26, 28), rUp: v(23, 25), rLeg: v(25, 27) };
  for (const k of Object.keys(d)) if (!d[k]) delete d[k];
  return d;
}
const nrm = (v, fw = 0.7) => { const x = v[0], y = v[1], z = v[2] * fw, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
export function limbError(u, r) {
  const a = nrm(u), b = nrm(r), c = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
  const th = Math.acos(c) * 57.2958;
  return { th, s: clamp(1.15 - th / 45, 0, 1) };
}
/** compare a user pose with a reference pose. weights: {limb: w}. -> {score 0..1, limbs:{k:{th,s}}} or null when nothing is visible */
export function scoreDirs(user, ref, weights) {
  let sum = 0, wsum = 0; const limbs = {};
  for (const k of LIMBS) {
    if (!user[k] || !ref[k]) continue;
    const w = weights && weights[k] !== undefined ? weights[k] : 1; if (w <= 0) continue;
    const e = limbError(user[k], ref[k]); limbs[k] = e; sum += e.s * w; wsum += w;
  }
  return wsum > 0 ? { score: sum / wsum, limbs } : null;
}
/** which limb is worst -> a short coaching tip in the USER's words */
export function tipFor(user, ref, limbs) {
  let worst = null, wt = 0;
  for (const k of Object.keys(limbs)) if (limbs[k].th > wt) { wt = limbs[k].th; worst = k; }
  if (!worst || wt < 28) return '';
  const side = USER_SIDE[worst[0]], part = LIMB_NAME[worst], u = nrm(user[worst]), r = nrm(ref[worst]);
  const dy = r[1] - u[1], dx = r[0] - u[0], dz = r[2] - u[2];
  const main = Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) >= Math.abs(dz) ? 'y' : Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';
  const w = `your ${side} ${part}`;
  if (main === 'y') return dy > 0 ? `Raise ${w} higher` : `Lower ${w}`;
  if (main === 'x') { // x is the avatar-left axis: + means towards the avatar's left side (= the user's right side of the body) in the mirror
    return dx > 0 ? `Swing ${w} out wider` : `Bring ${w} in closer`;
  }
  return dz > 0 ? `Reach ${w} forward` : `Pull ${w} back`;
}
/** vertical body offset so the feet stay on the floor when the legs bend (metres, <= 0) */
export function legBob(d) {
  const ext = (up, lo) => (up && lo) ? 0.45 * Math.max(0, -nrm(up, 1)[1]) + 0.43 * Math.max(0, -nrm(lo, 1)[1]) : 0.88;
  const e = Math.max(ext(d.lUp, d.lLeg), ext(d.rUp, d.rLeg));
  return -clamp(0.88 - e, 0, 0.55);
}

/* ---------- pose-angle exercise counters (3D world landmarks) ---------- */
const ang = (wl, a, b, c) => {
  const ux = wl[a].x - wl[b].x, uy = wl[a].y - wl[b].y, uz = wl[a].z - wl[b].z, vx = wl[c].x - wl[b].x, vy = wl[c].y - wl[b].y, vz = wl[c].z - wl[b].z;
  const d = (ux * vx + uy * vy + uz * vz) / ((Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz)) || 1);
  return Math.acos(clamp(d, -1, 1)) * 57.2958;
};
const okv = (wl, ...ids) => ids.every((i) => vis(wl, i) > 0.4);
export const EXERCISES = {
  squat: { name: 'Squats', icon: 'S', hint: 'Face the camera, feet shoulder-width. Bend your knees until your thighs are near parallel.', demo: true },
  pushup: { name: 'Push-ups', icon: 'P', hint: 'Put the phone on the floor beside you so the camera sees your side. Whole body in view.', demo: false },
  lunge: { name: 'Lunges', icon: 'L', hint: 'Step forward and lower until the front knee is about 90 degrees, then push back up.', demo: true },
  jack: { name: 'Jumping jacks', icon: 'J', hint: 'Jump arms overhead and feet apart, then back to standing.', demo: true },
  press: { name: 'Overhead press', icon: 'O', hint: 'Start with hands at shoulders, press straight up until the arms are straight.', demo: true },
};
export class Counter {
  constructor(kind) { this.kind = kind; this.reps = 0; this.phase = 'up'; this.min = 999; this.max = 0; this.scores = []; this.msg = ''; this.level = 0; }
  /** returns { reps, phase, msg, level 0..1 (how deep/complete the current rep is), repDone: score|null } */
  update(wl) {
    let done = null, lvl = this.level;
    const k = this.kind;
    if (k === 'squat' || k === 'lunge') {
      const ks = [];
      if (okv(wl, 23, 25, 27)) ks.push(ang(wl, 23, 25, 27)); if (okv(wl, 24, 26, 28)) ks.push(ang(wl, 24, 26, 28));
      if (!ks.length) return this._out(null);
      const a = k === 'squat' ? ks.reduce((p, c) => p + c, 0) / ks.length : Math.min(...ks);
      lvl = clamp((165 - a) / 70, 0, 1); this.min = Math.min(this.min, a);
      if (this.phase === 'up' && a < 125) { this.phase = 'down'; this.min = a; }
      else if (this.phase === 'down' && a > 158) {
        this.phase = 'up'; this.reps++; const q = clamp(Math.round(100 - Math.max(0, this.min - 95) * 1.6), 35, 100); done = q; this.scores.push(q);
        this.msg = q > 88 ? 'Great depth' : this.min > 115 ? 'Go lower next rep' : 'Good - a little lower for full marks';
        this.min = 999;
      }
      if (this.phase === 'down' && a < 100) this.msg = 'Hold it, now push up';
    } else if (k === 'pushup') {
      const es = []; if (okv(wl, 11, 13, 15)) es.push(ang(wl, 11, 13, 15)); if (okv(wl, 12, 14, 16)) es.push(ang(wl, 12, 14, 16));
      if (!es.length) return this._out(null);
      const a = es.reduce((p, c) => p + c, 0) / es.length; lvl = clamp((165 - a) / 85, 0, 1); this.min = Math.min(this.min, a);
      const line = okv(wl, 11, 23, 27) ? ang(wl, 11, 23, 27) : 180;
      if (this.phase === 'up' && a < 105) { this.phase = 'down'; this.min = a; }
      else if (this.phase === 'down' && a > 150) {
        this.phase = 'up'; this.reps++;
        const q = clamp(Math.round(100 - Math.max(0, this.min - 80) * 1.4 - Math.max(0, 165 - line) * 0.8), 30, 100); done = q; this.scores.push(q);
        this.msg = line < 150 ? 'Keep your hips in line with your shoulders' : this.min > 100 ? 'Lower your chest more' : 'Strong rep'; this.min = 999;
      }
    } else if (k === 'jack') {
      if (!okv(wl, 15, 16, 0, 27, 28)) return this._out(null);
      const hip = Math.abs(wl[23].x - wl[24].x) || 0.2, spread = Math.abs(wl[27].x - wl[28].x) / hip;
      const armsUp = wl[15].y < wl[0].y && wl[16].y < wl[0].y, armsDown = wl[15].y > wl[11].y && wl[16].y > wl[12].y;
      lvl = (armsUp ? 0.5 : 0) + clamp((spread - 1.2) / 1.6, 0, 0.5);
      if (this.phase === 'up' && armsUp && spread > 1.8) this.phase = 'open';
      else if (this.phase === 'open' && armsDown && spread < 1.5) { this.phase = 'up'; this.reps++; done = 90; this.scores.push(90); this.msg = ''; }
      if (this.phase === 'open' && !armsUp) this.msg = 'Arms all the way up';
    } else if (k === 'press') {
      const es = []; if (okv(wl, 11, 13, 15)) es.push(ang(wl, 11, 13, 15)); if (okv(wl, 12, 14, 16)) es.push(ang(wl, 12, 14, 16));
      if (!es.length) return this._out(null);
      const a = es.reduce((p, c) => p + c, 0) / es.length, up = (wl[15].y < wl[11].y - 0.15 && wl[16].y < wl[12].y - 0.15) ? 1 : 0;
      lvl = clamp((a - 70) / 100, 0, 1) * (up ? 1 : 0.5);
      if (this.phase === 'up' && up && a > 155) this.phase = 'top';
      else if (this.phase === 'top' && a < 105) { this.phase = 'up'; this.reps++; done = 90; this.scores.push(90); }
    }
    this.level = lvl;
    return this._out(done);
  }
  _out(done) { return { reps: this.reps, phase: this.phase, msg: this.msg, level: this.level, repDone: done }; }
}

/* ---------- reference demos for the exercise avatar ---------- */
const sw = (ang, lat = 0) => [lat, -Math.cos(ang), Math.sin(ang)];
const arm = (side, deg) => { const a = deg / 57.2958; return [side * Math.sin(a), -Math.cos(a), 0]; };
const tri = (t) => 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
export const DEMO = {
  squat: (t) => { const p = tri(t), th = p * 1.25, sh = p * 0.65; return { lUp: [0.1, -Math.cos(th), Math.sin(th)], rUp: [-0.1, -Math.cos(th), Math.sin(th)], lLeg: [0.08, -Math.cos(sh), -Math.sin(sh)], rLeg: [-0.08, -Math.cos(sh), -Math.sin(sh)], lArm: [0.1, -Math.cos(0.2 + p * 1.2), Math.sin(0.2 + p * 1.2)], rArm: [-0.1, -Math.cos(0.2 + p * 1.2), Math.sin(0.2 + p * 1.2)], lFore: [0.05, -Math.cos(0.2 + p * 1.3), Math.sin(0.2 + p * 1.3)], rFore: [-0.05, -Math.cos(0.2 + p * 1.3), Math.sin(0.2 + p * 1.3)] }; },
  lunge: (t) => { const p = tri(t), f = p * 1.15; return { lUp: [0.05, -Math.cos(f), Math.sin(f)], lLeg: [0.05, -Math.cos(p * 0.2), -Math.sin(p * 0.2)], rUp: [-0.05, -Math.cos(p * 0.55), -Math.sin(p * 0.55)], rLeg: [-0.05, -Math.cos(p * 0.9), -Math.sin(p * 0.9) - 0.2 * p], lArm: [0.3, -1, 0.05], rArm: [-0.3, -1, 0.05], lFore: [0.2, -1, 0.25], rFore: [-0.2, -1, 0.25] }; },
  jack: (t) => { const p = tri(t), a = (12 + 160 * p); return { lArm: arm(1, a), rArm: arm(-1, a), lFore: arm(1, a), rFore: arm(-1, a), lUp: arm(1, 3 + 20 * p), rUp: arm(-1, 3 + 20 * p), lLeg: arm(1, 3 + 20 * p), rLeg: arm(-1, 3 + 20 * p) }; },
  press: (t) => { const p = tri(t); const up = (p) => [0.35 - 0.3 * p, 0.25 + 0.75 * p, 0.05]; return { lArm: [0.75 - 0.4 * p, -0.2 + 1.0 * p, 0], rArm: [-0.75 + 0.4 * p, -0.2 + 1.0 * p, 0], lFore: up(p), rFore: [-up(p)[0], up(p)[1], 0.05], lUp: [0.06, -1, 0], rUp: [-0.06, -1, 0], lLeg: [0.05, -1, 0], rLeg: [-0.05, -1, 0] }; },
};

/* ---------- more avatar actions (used by AR and the avatar creator) ---------- */
const stand = () => ({ lArm: [0.22, -1, 0.04], lFore: [0.1, -1, 0.25], rArm: [-0.22, -1, 0.04], rFore: [-0.1, -1, 0.25], lUp: [0.06, -1, 0], lLeg: [0.05, -1, 0], rUp: [-0.06, -1, 0], rLeg: [-0.05, -1, 0] });
export const ACTIONS = {
  wave: (t) => { const d = stand(); const w = Math.sin(t * 9); d.rArm = [-0.55, 0.65, 0.1]; d.rFore = [-0.35 + 0.5 * w, 0.85, 0.12]; d.spine = [0, 1, 0.02]; return { dirs: d, bob: 0 }; },
  flex: (t) => { const d = stand(), p = 0.5 + 0.5 * Math.sin(t * 3); d.lArm = [0.95, 0.15, 0.1]; d.rArm = [-0.95, 0.15, 0.1]; d.lFore = [0.25, 0.55 + 0.4 * p, 0.15]; d.rFore = [-0.25, 0.55 + 0.4 * p, 0.15]; d.lUp = [0.17, -1, 0]; d.rUp = [-0.17, -1, 0]; return { dirs: d, bob: -0.02 }; },
  victory: (t) => { const d = stand(), b = Math.abs(Math.sin(t * 4)); d.lArm = [0.45, 0.85, 0.1]; d.rArm = [-0.45, 0.85, 0.1]; d.lFore = [0.4, 1, 0.1]; d.rFore = [-0.4, 1, 0.1]; return { dirs: d, bob: b * 0.06 }; },
  clap: (t) => { const d = stand(), p = 0.5 + 0.5 * Math.sin(t * 8); d.lArm = [0.25 - 0.2 * p, -0.35, 0.8]; d.rArm = [-0.25 + 0.2 * p, -0.35, 0.8]; d.lFore = [0.2 - 0.35 * p, 0.35, 1]; d.rFore = [-0.2 + 0.35 * p, 0.35, 1]; return { dirs: d, bob: 0 }; },
  bow: (t) => { const d = stand(), p = 0.5 - 0.5 * Math.cos(Math.min(1, (t % 3) / 1.2) * Math.PI); d.spine = [0, 1 - 0.3 * p, 0.7 * p]; d.spine1 = d.spine; d.spine2 = d.spine; d.neck = [0, 1, 0.3 * p]; d.lArm = [0.2, -0.9, 0.3]; d.rArm = [-0.2, -0.9, 0.3]; return { dirs: d, bob: -0.04 * p }; },
  buddy: (t) => { const d = stand(); d.lArm = [0.9, 0.2, -0.15]; d.lFore = [0.95, 0.15, -0.1]; d.rArm = [-0.2, -1, 0.05]; d.lUp = [0.08, -1, 0]; d.rUp = [-0.12, -1, 0]; return { dirs: d, bob: Math.sin(t * 1.6) * 0.004 }; },
  point: (t) => { const d = stand(); d.rArm = [-0.1, 0.1, 0.95]; d.rFore = [-0.05, 0.1, 1]; return { dirs: d, bob: 0 }; },
};
/** play an action on an avatar. name may be one of ACTIONS or an Avatar mode ('walk','run','dance','idle','jump','punch','sit') */
export function playAction(av, name, dt, t, extra = {}) {
  if (ACTIONS[name]) { const a = ACTIONS[name](t); av.animate(dt, 'idle', { dirsOverride: a.dirs, bobOverride: a.bob, smooth: 14 }); return; }
  if (name === 'punch') av.animate(dt, 'punch', { t: (t * 1.6) % 1, side: Math.floor(t * 1.6) % 2 ? -1 : 1 });
  else if (name === 'jump') av.animate(dt, 'jump', { t: (t * 0.9) % 1 });
  else av.animate(dt, name || 'idle', Object.assign({ amp: 0.85 }, extra));
}

/* ---------- reference motion from any video ---------- */
const MP_VERSION = '0.10.14';
const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
let _mp = null;
export async function loadMediaPipe() { return _mp || (_mp = await import(MP_BUNDLE)); }
/** Extract limb directions + 2D skeleton from a video element. onProgress(0..1). Returns {fps, frames:[{t,d,p}], dur} */
export async function extractMotion(video, onProgress, opts = {}) {
  const mp = await loadMediaPipe(), fs = await mp.FilesetResolver.forVisionTasks(MP_WASM);
  const lm = await mp.PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: window.CHARM_POSE_MODEL || MP_MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1 });
  const fps = opts.fps || 12, dur = Math.min(video.duration, opts.maxSeconds || 90), N = Math.floor(dur * fps), frames = new Array(N).fill(null);
  video.pause(); video.muted = true;
  let prev = null, missing = 0;
  const grab = (i) => {
    const r = lm.detectForVideo(video, performance.now());
    if (r.worldLandmarks && r.worldLandmarks.length) {
      const d = dirsFromWL(r.worldLandmarks[0], 0.35) || {};
      if (prev) for (const k of LIMBS) { if (d[k] && prev[k]) for (let j = 0; j < 3; j++) d[k][j] = prev[k][j] * 0.35 + d[k][j] * 0.65; else if (!d[k] && prev[k]) d[k] = prev[k]; }
      prev = d; frames[i] = { t: i / fps, d, p: r.landmarks[0].map((q) => [+q.x.toFixed(3), +q.y.toFixed(3)]) };
    } else { missing++; frames[i] = { t: i / fps, d: prev || {}, p: null, miss: 1 }; }
  };
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    // play through once (decoding in order is far faster than seeking to every frame)
    await new Promise((res) => {
      let next = 0, done = false; video.currentTime = 0; video.playbackRate = dur > 40 ? 2 : 1;
      const fin = () => { if (done) return; done = true; video.pause(); res(); };
      const cb = (now, meta) => {
        const t = meta.mediaTime, i = Math.round(t * fps);
        if (i >= next && i < N) { grab(i); for (let k = next; k < i; k++) frames[k] = frames[k] || Object.assign({}, frames[i], { t: k / fps }); next = i + 1; if (onProgress) onProgress(i / N); }
        if (t >= dur - 0.08 || next >= N || video.ended) fin(); else video.requestVideoFrameCallback(cb);
      };
      video.addEventListener('ended', fin, { once: true }); video.requestVideoFrameCallback(cb);
      video.play().catch(fin); setTimeout(fin, (dur / video.playbackRate + 8) * 1000);
    });
    for (let i = 0; i < N; i++) if (!frames[i]) frames[i] = Object.assign({}, frames[i - 1] || { d: {}, p: null, miss: 1 }, { t: i / fps });
  } else {
    for (let i = 0; i < N; i++) { await seek(video, i / fps); grab(i); if (onProgress && i % 2 === 0) onProgress(i / N); }
  }
  lm.close && lm.close();
  return { fps, dur, frames, missing, name: opts.name || 'video' };
}
function seek(v, t) {
  return new Promise((res) => { let done = false; const f = () => { if (done) return; done = true; v.removeEventListener('seeked', f); res(); }; v.addEventListener('seeked', f); v.currentTime = t; setTimeout(f, 1500); });
}
/** pose at time t (seconds) of an extracted motion, interpolated */
export function motionAt(m, t) {
  const fr = m.frames, x = clamp(t * m.fps, 0, fr.length - 1), i = Math.floor(x), j = Math.min(fr.length - 1, i + 1), f = x - i, a = fr[i].d, b = fr[j].d, o = {};
  for (const k of LIMBS) { if (a[k] && b[k]) o[k] = [a[k][0] + (b[k][0] - a[k][0]) * f, a[k][1] + (b[k][1] - a[k][1]) * f, a[k][2] + (b[k][2] - a[k][2]) * f]; else if (a[k] || b[k]) o[k] = a[k] || b[k]; }
  return o;
}

/* ---------- 2D stick figure from directions (front view) - for the replay ---------- */
export function skeletonPts(d, cx, cy, s) {
  const P = (x, y) => [cx + x * s, cy - y * s], sx = (k, base, len, sign) => { const v = d[k] ? nrm(d[k], 1) : [sign * 0.2, -1, 0]; return [base[0] + v[0] * len, base[1] + v[1] * len]; };
  // avatar-left (+L) is drawn on the screen's right, because the avatar faces the viewer (mirror)
  const hipC = [0, 0], shC = [0, 0.52], hl = [0.1, 0], hr = [-0.1, 0], sl = [0.17, 0.5], sr = [-0.17, 0.5];
  const el = sx('lArm', sl, 0.3, 1), wl = sx('lFore', el, 0.27, 1), er = sx('rArm', sr, 0.3, -1), wr = sx('rFore', er, 0.27, -1);
  const kl = sx('lUp', hl, 0.45, 1), al = sx('lLeg', kl, 0.43, 1), kr = sx('rUp', hr, 0.45, -1), ar = sx('rLeg', kr, 0.43, -1);
  return { head: P(0, 0.74), neck: P(0, 0.56), sh: [P(...sl), P(...sr)], el: [P(...el), P(...er)], wr: [P(...wl), P(...wr)], hip: [P(...hl), P(...hr)], kn: [P(...kl), P(...kr)], an: [P(...al), P(...ar)], hipC: P(...hipC), shC: P(...shC) };
}
export function drawSkeleton(ctx, d, cx, cy, s, color, width = 5) {
  const k = skeletonPts(d, cx, cy, s); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const L = (...pts) => { ctx.beginPath(); ctx.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]); ctx.stroke(); };
  L(k.sh[0], k.sh[1]); L(k.shC, k.hipC); L(k.hip[0], k.hip[1]);
  L(k.sh[0], k.el[0], k.wr[0]); L(k.sh[1], k.el[1], k.wr[1]); L(k.hip[0], k.kn[0], k.an[0]); L(k.hip[1], k.kn[1], k.an[1]);
  ctx.beginPath(); ctx.arc(k.head[0], k.head[1], s * 0.07, 0, 7); ctx.stroke();
  for (const p of [...k.el, ...k.wr, ...k.kn, ...k.an]) { ctx.beginPath(); ctx.arc(p[0], p[1], width * 0.7, 0, 7); ctx.fill(); }
}
