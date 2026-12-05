// mom_core.js - Mom's Morning Mission: save data, sound, vehicle models + handling table
import { THREE } from './charm_games.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* ------------------------------------------------------------------ save data */
const KEY = 'charm.mom.v1';
export const SAVE = (() => {
  let d = { coins: 0, stars: {}, best: {}, unlocked: 1, vehicle: 0, color: 0, sens: 1, shadows: true, sound: true };
  try { Object.assign(d, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* private mode */ }
  d.save = () => { try { const { save, ...o } = d; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } };
  return d;
})();

/* ------------------------------------------------------------------ audio (all synthesised, no files) */
export const SFX = (() => {
  let ac = null, master = null, eng = null, rainG = null, noiseBuf = null;
  const A = {
    get on() { return SAVE.sound; },
    init() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // engine
      const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(); o2.start();
      eng = { o, o2, f, g };
      // rain
      const rs = ac.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true;
      const rf = ac.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 1800;
      rainG = ac.createGain(); rainG.gain.value = 0; rs.connect(rf); rf.connect(rainG); rainG.connect(master); rs.start();
    },
    tone(f, dur = 0.15, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
      if (!ac || !SAVE.sound) return;
      const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur = 0.2, vol = 0.3, freq = 800, type = 'lowpass') {
      if (!ac || !SAVE.sound) return;
      const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const g = ac.createGain(); g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      s.connect(f); f.connect(g); g.connect(master); s.start(); s.stop(ac.currentTime + dur + 0.05);
    },
    crash(k = 1) { this.noise(0.25, 0.35 * k, 400); this.tone(90, 0.2, 'square', 0.18 * k, 40); },
    chime() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.16, null, i * 0.07)); },
    horn(low = false) { const b = low ? 280 : 420; this.tone(b, 0.28, 'square', 0.1); this.tone(b * 1.26, 0.28, 'square', 0.1); },
    splash() { this.noise(0.35, 0.25, 2500, 'bandpass'); },
    moo() { this.tone(150, 0.7, 'sawtooth', 0.14, 95); },
    bark() { this.noise(0.08, 0.2, 1400, 'bandpass'); this.tone(420, 0.09, 'square', 0.1, 240); setTimeout(() => { this.noise(0.08, 0.2, 1400, 'bandpass'); this.tone(420, 0.09, 'square', 0.1, 240); }, 160); },
    bird() { const b = 2400 + Math.random() * 900; this.tone(b, 0.08, 'sine', 0.05, b * 1.4); this.tone(b * 1.2, 0.08, 'sine', 0.05, b * 0.9, 0.1); },
    rooster() { [500, 700, 560, 800].forEach((f, i) => this.tone(f, 0.25, 'sawtooth', 0.08, f * 0.7, i * 0.22)); },
    alarm() { for (let i = 0; i < 6; i++) this.tone(1500, 0.06, 'square', 0.07, null, i * 0.12); },
    tick() { this.tone(1000, 0.04, 'square', 0.06); },
    go() { this.tone(880, 0.35, 'square', 0.12); },
    engine(speedN, thr, boost, kind) {            // call every frame; speedN 0..1
      if (!eng || !SAVE.sound) return;
      const base = kind === 'bike' ? 70 : kind === 'truck' ? 40 : 52, t = ac.currentTime;
      const f = base * (1 + speedN * 3.4 + thr * 0.3) * (boost ? 1.25 : 1);
      eng.o.frequency.setTargetAtTime(f, t, 0.05); eng.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      eng.f.frequency.setTargetAtTime(300 + speedN * 900, t, 0.1);
      eng.g.gain.setTargetAtTime(0.025 + speedN * 0.05 + thr * 0.02, t, 0.08);
    },
    engineOff() { if (eng) eng.g.gain.setTargetAtTime(0, ac.currentTime, 0.1); },
    rain(v) { if (rainG) rainG.gain.setTargetAtTime(SAVE.sound ? v * 0.12 : 0, ac.currentTime, 0.5); },
  };
  return A;
})();

/* ------------------------------------------------------------------ vehicles */
export const COLORS = [0xe5452f, 0x2f7be5, 0xf2c230, 0x35a86b, 0xf08a24, 0xf1f1ec];
export const COLOR_NAMES = ['Red', 'Blue', 'Yellow', 'Green', 'Orange', 'White'];

// stats are 1..10 for the showroom bars; physics numbers are used by the driving model
const PROC = [
  { id: 'scooter', name: 'Scooter', kind: 'bike', tag: 'Two-wheeler · easy to control', speed: 4, accel: 5, handling: 9, storage: 4, cap: 4,
    max: 21, acc: 13, brake: 24, steer: 2.9, grip: 8.5, protect: 0.55, r: 0.85, camD: 6.2, camH: 2.7, seat: [0, 0.34, -0.12], avScale: 0.92, roll: 0.35 },
  { id: 'sport', name: 'Sports Bike', kind: 'bike', tag: 'Two-wheeler · fast, twitchy', speed: 9, accel: 9, handling: 5, storage: 2, cap: 3,
    max: 33, acc: 22, brake: 30, steer: 3.3, grip: 6.5, protect: 0.4, r: 0.85, camD: 6.8, camH: 2.7, seat: [0, 0.30, -0.15], avScale: 0.92, roll: 0.5 },
  { id: 'hatch', name: 'Hatchback', kind: 'car', tag: 'Four-wheeler · stable, roomy', speed: 6, accel: 6, handling: 7, storage: 7, cap: 6,
    max: 26, acc: 12, brake: 26, steer: 2.15, grip: 9.5, protect: 1.0, r: 1.45, camD: 8.3, camH: 3.4, seat: [-0.38, 0.55, -0.1], avScale: 0.95, roll: 0.1 },
  { id: 'pickup', name: 'Pickup Truck', kind: 'truck', tag: 'Utility · huge storage, slow to start', speed: 5, accel: 3, handling: 5, storage: 10, cap: 9,
    max: 24, acc: 8, brake: 22, steer: 1.8, grip: 9, protect: 0.8, r: 1.65, camD: 9.0, camH: 3.8, seat: [-0.4, 0.5, 0.45], avScale: 0.95, roll: 0.12 },
];


export const CATEGORIES = ['Two-wheelers', 'Sports cars', 'SUVs & off-road', 'Trucks'];
const G = (o) => ({ glb: true, roll: 0.1, avScale: 1, ...o });
export const VEHICLES = [
  { ...PROC[0], cat: 'Two-wheelers', len: 1.9, tag: 'Scooter · easy to control', seat: [0, 0.34, -0.12], avScale: 1, cargoAt: null },
  G({ id: 'cb750', name: 'Honda CB750', cat: 'Two-wheelers', kind: 'bike', tag: '1970 classic · balanced', speed: 6, accel: 6, handling: 7, storage: 3, cap: 3, max: 27, acc: 15, brake: 26, steer: 3.0, grip: 7.5, protect: 0.5, r: 0.8, camD: 6.4, camH: 2.8, len: 2.15, seat: [0, 0.36, -0.22], roll: 0.4, cargoAt: [0, 0.92, -0.92] }),
  G({ id: 'yz450f', name: 'Yamaha YZ450F', cat: 'Two-wheelers', kind: 'bike', tag: 'Dirt bike · quick and light', speed: 7, accel: 9, handling: 8, storage: 2, cap: 2, max: 29, acc: 20, brake: 27, steer: 3.3, grip: 7, protect: 0.35, r: 0.8, camD: 6.4, camH: 2.8, len: 2.15, seat: [0, 0.5, -0.1], roll: 0.5, cargoAt: [0, 1.02, -0.82] }),
  G({ id: 'terminus', name: 'Terminus Enforcer', cat: 'Two-wheelers', kind: 'bike', tag: 'Sci-fi bike · very fast', speed: 9, accel: 8, handling: 6, storage: 3, cap: 3, max: 34, acc: 21, brake: 30, steer: 3.1, grip: 6.8, protect: 0.45, r: 0.85, camD: 6.8, camH: 2.8, len: 2.5, seat: [0, 0.14, -0.1], roll: 0.45, cargoAt: [0, 0.78, -0.95] }),
  G({ id: 'db12', name: 'Aston Martin DB12', cat: 'Sports cars', kind: 'car', tag: 'Grand tourer · fast and smooth', speed: 9, accel: 8, handling: 8, storage: 3, cap: 3, max: 36, acc: 20, brake: 32, steer: 2.6, grip: 8.5, protect: 0.9, r: 1.15, camD: 8.2, camH: 3.3, len: 4.7, seat: [-0.4, -0.22, 0.1], avScale: 0.85, cargoAt: [0, 1.05, -1.5] }),
  G({ id: 'gt12', name: 'Aston Martin Vantage GT12', cat: 'Sports cars', kind: 'car', tag: 'Race car · fastest, twitchy', speed: 10, accel: 9, handling: 7, storage: 2, cap: 2, max: 38, acc: 23, brake: 34, steer: 2.5, grip: 7.5, protect: 0.5, r: 1.1, camD: 8.0, camH: 3.2, len: 4.5, seat: [-0.4, -0.22, 0.05], avScale: 0.85, cargoAt: [0, 1.0, -1.45] }),
  G({ id: 'evoque', name: 'Range Rover Evoque', cat: 'SUVs & off-road', kind: 'car', tag: 'Compact SUV · stable, roomy', speed: 6, accel: 6, handling: 7, storage: 7, cap: 6, max: 27, acc: 13, brake: 26, steer: 2.3, grip: 9.5, protect: 1.0, r: 1.2, camD: 8.4, camH: 3.5, len: 4.4, seat: [-0.4, 0.28, 0.25], cargoAt: [0, 1.62, -0.35] }),
  G({ id: 'rrelectric', name: 'Range Rover Electric', cat: 'SUVs & off-road', kind: 'car', tag: 'Luxury SUV · calm and quiet', speed: 7, accel: 7, handling: 6, storage: 8, cap: 7, max: 28, acc: 14, brake: 27, steer: 2.1, grip: 9.5, protect: 1.0, r: 1.3, camD: 8.8, camH: 3.7, len: 5.0, seat: [-0.42, 0.36, 0.35], cargoAt: [0, 1.88, -0.5] }),
  G({ id: 'uaz469', name: 'UAZ 469 Classic', cat: 'SUVs & off-road', kind: 'car', tag: '1973 off-roader · tough', speed: 4, accel: 5, handling: 5, storage: 7, cap: 6, max: 22, acc: 11, brake: 22, steer: 2.0, grip: 9, protect: 0.8, r: 1.2, camD: 8.2, camH: 3.5, len: 4.0, seat: [-0.4, 0.3, 0.3], cargoAt: [0, 1.95, -0.6] }),
  G({ id: 'ural4320', name: 'Ural-4320 Truck', cat: 'Trucks', kind: 'truck', tag: 'Army truck · huge storage, slow', speed: 4, accel: 3, handling: 3, storage: 10, cap: 9, max: 22, acc: 8, brake: 20, steer: 1.6, grip: 9.5, protect: 0.8, r: 1.5, camD: 10.0, camH: 4.4, len: 6.6, seat: [-0.45, 1.0, 1.9], roll: 0.05, cargoAt: [0, 1.5, -1.9] }),
];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const glbCache = {};
export function loadVehicleModel(def) {
  return (glbCache[def.id] ||= new Promise((res, rej) => loader.load(new URL(`./vehicles/${def.id}.glb`, import.meta.url).href, (g) => res(g.scene), undefined, rej)));
}
/** Same parts as buildVehicle, but from a real model (original paint kept). Async. */
export async function buildVehicleAsync(def, bodyColor) {
  if (!def.glb) return buildVehicle(def, bodyColor);
  const src = await loadVehicleModel(def);
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const model = src.clone(true); model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true; } }); body.add(model);
  const cargo = new THREE.Group(); body.add(cargo); const a = def.cargoAt || [0, 1, -1]; cargo.position.set(a[0], a[1], a[2]);
  const slots = [], cols = def.kind === 'bike' ? 1 : 3;
  for (let i = 0; i < def.cap; i++) {
    const m = new THREE.Mesh(box(0.28, 0.28, 0.28), M(0xffffff)); m.visible = false; m.castShadow = true;
    const row = Math.floor(i / cols), col = i % cols;
    m.position.set((col - (cols - 1) / 2) * 0.34, 0.15 + (def.kind === 'bike' ? i * 0.3 : 0), def.kind === 'bike' ? 0 : -row * 0.34);
    cargo.add(m); slots.push(m);
  }
  return { group: g, body, wheels: [], fork: null, cargo, slots, bodyMat: null, def, glb: true, setColor() {} };
}
const gcache = {};
const box = (w, h, d) => (gcache[`b${w},${h},${d}`] ||= new THREE.BoxGeometry(w, h, d));
const wheelGeo = (r, w) => (gcache[`w${r},${w}`] ||= new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2));
const mats = {};
const M = (c, o = {}) => { const k = c + JSON.stringify(o); return (mats[k] ||= new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o })); };
const glass = () => M(0x9fd4ee, { transparent: true, opacity: 0.45 });

export const ITEM_COLORS = { eggs: 0xf3e3c3, milk: 0x7ab8f5, bread: 0xd9a05b, veg: 0x58b84e, butter: 0xf7dc6a, news: 0xbfc3c9 };

/** Build a vehicle facing +Z. bodyColor: hex. Returns parts for animation. */
export function buildVehicle(def, bodyColor) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor, flatShading: true });
  const add = (parent, geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; parent.add(m); return m; };
  const dark = M(0x23262c), steel = M(0xb9bec6), tire = M(0x16181c), light = M(0xfff3b0, { emissive: 0xffe27a, emissiveIntensity: 0.6 }), red = M(0xd62b2b, { emissive: 0x801010, emissiveIntensity: 0.5 });
  const wheels = []; let fork = null, cargo = new THREE.Group();
  const wheel = (parent, r, w, x, y, z, front) => {
    const wg = new THREE.Group(); wg.position.set(x, y, z); parent.add(wg);
    const spin = new THREE.Group(); wg.add(spin);
    add(spin, wheelGeo(r, w), tire, 0, 0, 0); add(spin, wheelGeo(r * 0.55, w + 0.02), steel, 0, 0, 0);
    wheels.push({ wg, spin, front }); return wg;
  };
  if (def.kind === 'bike') {
    const sport = def.id === 'sport', r = sport ? 0.33 : 0.29, L = sport ? 0.8 : 0.72;
    add(body, box(0.5, 0.14, sport ? 1.2 : 1.0), dark, 0, 0.34, 0);                      // floor / frame
    add(body, box(sport ? 0.42 : 0.5, sport ? 0.38 : 0.45, sport ? 0.95 : 0.75), bodyMat, 0, sport ? 0.6 : 0.55, -0.42);   // rear body / tank
    add(body, box(0.4, 0.12, sport ? 0.55 : 0.65), M(0x2b2420), 0, sport ? 0.84 : 0.8, -0.36);   // seat
    if (sport) add(body, box(0.46, 0.3, 0.5), bodyMat, 0, 0.78, 0.15);                  // tank
    fork = new THREE.Group(); fork.position.set(0, 0, L); body.add(fork);
    add(fork, box(0.1, sport ? 0.8 : 0.9, 0.1), steel, 0, sport ? 0.55 : 0.58, 0, -0.18);
    add(fork, box(sport ? 0.6 : 0.78, 0.06, 0.07), dark, 0, sport ? 0.98 : 1.08, -0.05);
    add(fork, box(0.2, 0.18, 0.12), light, 0, sport ? 0.86 : 0.98, 0.1);
    add(fork, box(0.42, 0.7, 0.16), bodyMat, 0, 0.62, 0.02, -0.18);                     // front shield / fairing
    wheel(fork, r, sport ? 0.2 : 0.14, 0, r, 0.0, true); wheel(body, r, sport ? 0.24 : 0.16, 0, r, -L, false);
    add(body, box(0.3, 0.06, 0.1), red, 0, 0.7, -L - 0.12);                           // tail light
    cargo.position.set(0, sport ? 0.98 : 0.95, -0.98); add(body, box(0.5, 0.05, 0.4), dark, 0, 0.9, -0.98);
  } else if (def.kind === 'car') {
    add(body, box(1.7, 0.5, 3.6), bodyMat, 0, 0.62, 0);
    add(body, box(1.6, 0.42, 1.0), bodyMat, 0, 0.98, 1.1, 0.12);                        // bonnet
    add(body, box(1.5, 0.55, 1.9), glass(), 0, 1.15, -0.25);                            // glass cabin
    add(body, box(1.56, 0.1, 1.95), bodyMat, 0, 1.46, -0.25);                           // roof
    for (const sx of [-0.74, 0.74]) for (const sz of [0.7, -1.2]) add(body, box(0.06, 0.55, 0.08), bodyMat, sx, 1.15, sz);
    add(body, box(1.72, 0.22, 0.2), dark, 0, 0.45, 1.82); add(body, box(1.72, 0.22, 0.2), dark, 0, 0.45, -1.82);
    for (const sx of [-0.6, 0.6]) { add(body, box(0.3, 0.14, 0.06), light, sx, 0.72, 1.82); add(body, box(0.3, 0.12, 0.06), red, sx, 0.74, -1.82); }
    add(body, box(1.4, 0.04, 1.4), dark, 0, 1.52, -0.25); // rack base
    cargo.position.set(0, 1.55, -0.25);
    for (const [x, z] of [[-0.85, 1.15], [0.85, 1.15], [-0.85, -1.15], [0.85, -1.15]]) wheel(g, 0.38, 0.28, x, 0.38, z, z > 0);
  } else {
    add(body, box(1.9, 0.5, 4.2), dark, 0, 0.62, 0);
    add(body, box(1.9, 0.95, 1.5), bodyMat, 0, 1.2, 1.05); add(body, box(1.7, 0.5, 1.2), glass(), 0, 1.45, 1.05);
    add(body, box(1.9, 0.3, 1.0), bodyMat, 0, 0.95, 1.95);
    add(body, box(1.9, 0.12, 2.0), M(0x555b64), 0, 0.92, -1.15);
    for (const sx of [-0.95, 0.95]) add(body, box(0.08, 0.5, 2.0), bodyMat, sx, 1.2, -1.15);
    add(body, box(1.9, 0.5, 0.08), bodyMat, 0, 1.2, -2.15);
    for (const sx of [-0.7, 0.7]) { add(body, box(0.3, 0.14, 0.06), light, sx, 0.9, 2.45); add(body, box(0.25, 0.14, 0.06), red, sx, 0.9, -2.17); }
    cargo.position.set(0, 1.0, -1.15);
    for (const [x, z] of [[-0.98, 1.4], [0.98, 1.4], [-0.98, -1.3], [0.98, -1.3]]) wheel(g, 0.44, 0.3, x, 0.44, z, z > 0);
  }
  body.add(cargo);
  const slots = []; const sl = def.kind === 'bike' ? 3 : 9;
  for (let i = 0; i < sl; i++) {
    const m = new THREE.Mesh(box(0.28, 0.28, 0.28), M(0xffffff)); m.visible = false; m.castShadow = true;
    const cols = def.kind === 'bike' ? 1 : 3, row = Math.floor(i / cols), col = i % cols;
    m.position.set((col - (cols - 1) / 2) * 0.34, 0.16 + (def.kind === 'bike' ? i * 0.3 : 0), def.kind === 'bike' ? 0 : (row - 1) * 0.34);
    cargo.add(m); slots.push(m);
  }
  return { group: g, body, wheels, fork, cargo, slots, bodyMat, def, setColor(c) { bodyMat.color.setHex(c); } };
}

/** simple traffic vehicle (no rider), distinct from player models */
export function buildTraffic(kind, color) {
  const def = kind === 'bus' ? null : PROC[kind === 'van' ? 3 : 2];
  if (kind === 'bus') {
    const g = new THREE.Group(), add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    add(box(2.5, 2.2, 7), M(0xf5c518), 0, 1.7, 0); add(box(2.54, 0.7, 6.4), glass(), 0, 2.1, 0.1); add(box(2.52, 0.18, 7.02), M(0x222), 0, 1.0, 0);
    add(box(2.4, 0.3, 0.2), M(0x333), 0, 0.5, 3.5); add(box(0.3, 0.2, 0.08), M(0xff3b2f, { emissive: 0xaa1111 }), 1, 1.2, -3.52);
    for (const [x, z] of [[-1.2, 2.2], [1.2, 2.2], [-1.2, -2.2], [1.2, -2.2]]) { const w = new THREE.Mesh(wheelGeo(0.5, 0.3), M(0x16181c)); w.position.set(x, 0.5, z); g.add(w); }
    return { group: g, r: 2.6 };
  }
  const v = buildVehicle(def, color); return { group: v.group, r: def.r + 0.1 };
}
