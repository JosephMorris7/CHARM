// storyboard.js - CHARM Storyboard: story text -> shots -> 3D / 2D animation (built-in motions), panels PNG, video recording
import { THREE, fetchCharacters, loadAvatar, clamp, lerp } from './charm_games.js';

const $ = (id) => document.getElementById(id);
const W = 960, H = 540;

/* =============================================================================== story parser (rules, no AI) */
const VERBS = [
  ['punch', /\b(punch\w*|fight\w*|fought|attack\w*|strike\w*|struck|battle\w*|kick\w*|hit|hits|smash\w*|slam\w*|clash\w*|duel\w*|beat|beats|defeat\w*|knock\w*|blast\w*|zap\w*)\b/gi],
  ['run', /\b(run|runs|running|ran|rush\w*|sprint\w*|race\w*|chase\w*|charge\w*|dash\w*|flee\w*|fled|escap\w*|hurr\w*)\b/gi],
  ['jump', /\b(jump\w*|leap\w*|leaps|hop\w*|bounc\w*|vault\w*|fly|flies|flying|flew|soar\w*|swing\w*|swung|float\w*|hover\w*)\b/gi],
  ['dance', /\b(danc\w*|celebrat\w*|cheer\w*|party|rejoic\w*|victory)\b/gi],
  ['fall', /\b(fall\w*|fell|collaps\w*|faint\w*|stun\w*|sacrific\w*|defeated)\b/gi],
  ['slide', /\b(slid\w*|slide\w*|dodg\w*|duck\w*|roll\w*)\b/gi],
  ['sit', /\b(sit|sits|sitting|sat|rest\w*|wait\w*|sleep\w*|nap\w*|relax\w*)\b/gi],
  ['walk', /\b(walk\w*|arriv\w*|enter\w*|approach\w*|appear\w*|emerg\w*|step\w*|stroll\w*|come|comes|came|goes|went|head\w*|join\w*|meet\w*|stand\w*|stare\w*|look\w*|watch\w*|talk\w*|say\w*|says|said|shout\w*|whisper\w*)\b/gi],
];
const MODE_LABEL = { idle: 'idle', walk: 'walk', run: 'run', jump: 'jump', punch: 'punch', dance: 'dance', fall: 'fall', slide: 'slide', sit: 'sit' };
const LOCS = [
  ['frozen', /\b(frozen|freez\w*|ice|icy|snow\w*|winter|arctic|glacier)\b/i], ['space', /\b(space|portal\w*|dimension\w*|universe|multiverse|galaxy|cosmic|void)\b/i],
  ['desert', /\b(desert|sand\w*|dune\w*|canyon)\b/i], ['forest', /\b(forest|jungle|woods|park|garden|trees?)\b/i],
  ['lab', /\b(lab|laborator\w*|facility|base|tech|robot\w*|ship|cyber)\b/i], ['arena', /\b(arena|battlefield|final battle|ultimate battle|temple|ruins|fortress|castle)\b/i],
  ['city', /\b(city|street\w*|town|village|road|rooftop\w*|skyline|school)\b/i],
];
const CAMS = ['auto', 'wide', 'medium', 'close', 'track', 'orbit', 'low', 'high'];
const STOP_ALIAS = new Set('blue white horned kung iron spider street cyber desert plasma blade warrior guardian mutant trooper master clown demon man boy bot fu the'.split(' '));

function charPatterns(list) {
  return list.map((c) => {
    const words = c.name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/);
    const full = words.join('[\\s_-]*');
    const alias = words.filter((w) => w.length >= 3 && !STOP_ALIAS.has(w) && !/^\d+$/.test(w));
    const parts = [full, ...alias.map((a) => a + '\\b')];
    return { c, re: new RegExp('\\b(' + parts.join('|') + ')', 'i') };
  });
}

export function parseStory(text, chars) {
  const pats = charPatterns(chars);
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  let title = 'My Story'; const sentences = [];
  for (const l of lines) {
    const m = l.match(/^title\s*[:\-]\s*(.+)$/i); if (m) { title = m[1].trim(); continue; }
    for (const s of l.split(/(?<=[.!?])\s+(?=[A-Z"“])/)) if (s.trim().length > 2) sentences.push(s.trim());
  }
  const shots = []; let prev = null, loc = 'meadow';
  for (const s of sentences) {
    const found = [];
    for (const p of pats) { const m = s.match(p.re); if (m) found.push({ id: p.c.id, i: m.index }); }
    found.sort((a, b) => a.i - b.i);
    let actors = found.map((f) => f.id).slice(0, 4);
    const named = actors.length > 0;
    if (!actors.length) actors = prev ? prev.actors.slice() : [chars[0].id];
    for (const [k, re] of LOCS) if (re.test(s)) { loc = k; break; }
    const hits = [];
    for (const [v, re] of VERBS) { re.lastIndex = 0; let m; while ((m = re.exec(s))) hits.push({ v, i: m.index }); }
    hits.sort((a, b) => a.i - b.i);
    const beats = []; for (const h of hits) if (!beats.length || beats[beats.length - 1] !== h.v) beats.push(h.v);
    if (!beats.length) beats.push('idle');
    let nb = beats.slice(0, 3);
    if (nb.length > 1 && nb.every((b) => b === 'walk' || b === 'idle')) nb = ['walk'];
    const q = s.match(/["“]([^"”]+)["”]/);
    let cam = 'auto';
    if (/close[- ]?up|face to face|stares?/i.test(s)) cam = 'close'; else if (/\b(wide|establishing|skyline|world|everywhere|all the)\b/i.test(s)) cam = 'wide';
    else if (/\b(above|aerial|from the sky|overhead)\b/i.test(s)) cam = 'high'; else if (/\b(looms?|towering|rises?|stands tall)\b/i.test(s)) cam = 'low';
    else if (/\b(circle|orbit|surround)\w*/i.test(s)) cam = 'orbit';
    const shot = { text: s, actors, named, beats: nb, loc, cam, dialogue: q ? q[1] : '', knock: /\b(knock\w*|defeat\w*|beat|beats|down|flatten\w*|fall\w*|sacrific\w*)\b/i.test(s),
      enter: /\b(arriv\w*|appear\w*|emerg\w*|portal\w*|enter\w*|teleport\w*)\b/i.test(s), hover: /\b(fly|flies|flying|flew|soar\w*|swing\w*|swung|float\w*|hover\w*)\b/i.test(s), dur: 0 };
    shot.dur = clamp(2.6 + (nb.length - 1) * 1.3 + (nb.includes('punch') ? 1.2 : 0) + Math.min(2, s.length / 90), 2.6, 7);
    shots.push(shot); prev = shot;
  }
  return { title, shots };
}

/* =============================================================================== renderer, scene, post */
const view = $('view'), vctx = view.getContext('2d');
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(1); gl.setSize(W, H, false);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fd0ff);
const cam = new THREE.PerspectiveCamera(42, W / H, 0.1, 400);
const hemi = new THREE.HemisphereLight(0xffffff, 0x6a7a68, 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0); sun.position.set(6, 12, 8); scene.add(sun);
const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
const post = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postMat = new THREE.ShaderMaterial({
  uniforms: { tex: { value: rt.texture }, px: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D tex;uniform vec2 px;varying vec2 vUv;
  float L(vec2 o){vec3 c=pow(texture2D(tex,vUv+o*px).rgb,vec3(.4545));return dot(c,vec3(.299,.587,.114));}
  void main(){vec3 c=pow(texture2D(tex,vUv).rgb,vec3(.4545));
    float gx=-L(vec2(-1,-1))-2.*L(vec2(-1,0))-L(vec2(-1,1))+L(vec2(1,-1))+2.*L(vec2(1,0))+L(vec2(1,1));
    float gy=-L(vec2(-1,-1))-2.*L(vec2(0,-1))-L(vec2(1,-1))+L(vec2(-1,1))+2.*L(vec2(0,1))+L(vec2(1,1));
    float e=smoothstep(.16,.42,length(vec2(gx,gy)));
    c=floor(c*5.+.5)/5.; c=mix(c,vec3(dot(c,vec3(.33))),-.25);
    c=mix(c,vec3(.07,.06,.1),e);
    gl_FragColor=vec4(c,1.);}`,
});
post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
let mode2D = false;
function renderScene() {
  if (mode2D) { gl.setRenderTarget(rt); gl.render(scene, cam); gl.setRenderTarget(null); gl.render(post, postCam); } else gl.render(scene, cam);
}

/* =============================================================================== environments */
const ENV = {
  meadow: { sky: 0x9fd0ff, ground: 0x6fae5a, fog: 0xcfe6f5, fogN: 30, fogF: 120 },
  city: { sky: 0xa9c4de, ground: 0x4b4f58, fog: 0xc7d3de, fogN: 25, fogF: 100 },
  frozen: { sky: 0xdcecf7, ground: 0xe6f2fa, fog: 0xe3eef6, fogN: 18, fogF: 70 },
  desert: { sky: 0xf2c98c, ground: 0xdcb57a, fog: 0xf0d3a2, fogN: 25, fogF: 110 },
  forest: { sky: 0x9ed0b5, ground: 0x4f8f4a, fog: 0xb9dccb, fogN: 18, fogF: 80 },
  space: { sky: 0x0b0720, ground: 0x1a1236, fog: 0x0b0720, fogN: 25, fogF: 90 },
  lab: { sky: 0x101a2a, ground: 0x24324a, fog: 0x101a2a, fogN: 20, fogF: 80 },
  arena: { sky: 0xc9762c, ground: 0x6b5a4e, fog: 0xd49a6a, fogN: 20, fogF: 90 },
};
const envCache = {};
function mk(geo, color, x, y, z, o = {}) { const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, ...o })); m.position.set(x, y, z); return m; }
function buildEnv(k) {
  const e = ENV[k], g = new THREE.Group();
  g.add(mk(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), e.ground, 0, 0, 0));
  const rnd = (() => { let s = 7 + k.length * 13; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  if (k === 'city') for (let i = 0; i < 26; i++) { const a = (3.2 + i / 26 * 2.75), r = 24 + rnd() * 16, h = 8 + rnd() * 26; g.add(mk(new THREE.BoxGeometry(5 + rnd() * 4, h, 5 + rnd() * 4), [0x7e8a9a, 0x9a8f86, 0x6c7a88][i % 3], Math.cos(a) * r, h / 2, Math.sin(a) * r - 8)); }
  if (k === 'forest' || k === 'meadow') for (let i = 0; i < (k === 'forest' ? 46 : 16); i++) { const a = (3.2 + rnd() * 2.75), r = 12 + rnd() * 40, x = Math.cos(a) * r, z = Math.sin(a) * r - 8, h = 3 + rnd() * 3; g.add(mk(new THREE.CylinderGeometry(0.25, 0.35, h * 0.4, 6), 0x6b4a2b, x, h * 0.2, z)); g.add(mk(new THREE.ConeGeometry(1.5 + rnd(), h, 7), k === 'forest' ? 0x2f7d3a : 0x4a9a48, x, h * 0.4 + h / 2, z)); }
  if (k === 'frozen') for (let i = 0; i < 34; i++) { const a = (3.2 + rnd() * 2.75), r = 10 + rnd() * 36, h = 2 + rnd() * 6; g.add(mk(new THREE.ConeGeometry(0.9 + rnd() * 0.8, h, 5), 0xa8d8f0, Math.cos(a) * r, h / 2, Math.sin(a) * r - 8, { transparent: true, opacity: 0.85 })); }
  if (k === 'desert') for (let i = 0; i < 12; i++) { const a = (3.2 + rnd() * 2.75), r = 20 + rnd() * 40; const d = mk(new THREE.SphereGeometry(8 + rnd() * 10, 18, 10), 0xd2a666, Math.cos(a) * r, -3, Math.sin(a) * r - 10); d.scale.y = 0.35; g.add(d); }
  if (k === 'space') { const pts = new Float32Array(900); for (let i = 0; i < 900; i++) pts[i] = (rnd() - 0.5) * 160; const st = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pts, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.5 })); g.add(st);
    for (let i = 0; i < 7; i++) g.add(mk(new THREE.IcosahedronGeometry(1.5 + rnd() * 2, 0), 0x5b3d9a, (rnd() - 0.5) * 40, 1 + rnd() * 8, -10 - rnd() * 20, { emissive: 0x24104a })); }
  if (k === 'lab') { for (let i = 0; i < 14; i++) { const a = (3.2 + i / 14 * 2.75); g.add(mk(new THREE.BoxGeometry(1.2, 7 + (i % 3) * 2, 1.2), 0x33496b, Math.cos(a) * 16, 3.5, Math.sin(a) * 16 - 6, { emissive: 0x0c2a44 })); g.add(mk(new THREE.BoxGeometry(1.3, 0.2, 1.3), 0x75c5de, Math.cos(a) * 16, 6 + (i % 3) * 2, Math.sin(a) * 16 - 6, { emissive: 0x75c5de })); } }
  if (k === 'arena') { for (let i = 0; i < 16; i++) { const a = (3.2 + i / 16 * 2.75), h = 6 + (i % 4) * 2; g.add(mk(new THREE.CylinderGeometry(0.9, 1.1, h, 8), 0x9c8068, Math.cos(a) * 20, h / 2, Math.sin(a) * 20 - 4)); }
    const ring = mk(new THREE.TorusGeometry(7, 0.12, 6, 48).rotateX(Math.PI / 2), 0xffb347, 0, 0.05, 0, { emissive: 0xffb347 }); g.add(ring); }
  return g;
}
let curEnv = null;
function setEnv(k) {
  if (!ENV[k]) k = 'meadow';
  if (curEnv && curEnv.k === k) return;
  if (curEnv) scene.remove(curEnv.g);
  const e = ENV[k]; curEnv = { k, g: (envCache[k] ||= buildEnv(k)) }; scene.add(curEnv.g);
  scene.background.setHex(e.sky); scene.fog = new THREE.Fog(e.fog, e.fogN, e.fogF);
  const dark = k === 'space' || k === 'lab'; hemi.intensity = dark ? 0.9 : 1.15; sun.intensity = dark ? 1.4 : 2.0; sun.color.setHex(k === 'arena' ? 0xffb070 : dark ? 0x9ab8ff : 0xfff0d8);
}

/* =============================================================================== audio (small procedural bed + hits) */
let ac = null, master = null, recDest = null, musicOn = true, nextNote = 0;
function audioInit() {
  if (ac) { ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); recDest = ac.createMediaStreamDestination(); master.connect(recDest); } catch (e) { ac = null; }
}
function tone(f, d, type = 'sine', v = 0.05) { if (!ac || !musicOn) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.05); }
function hit(v = 0.2) { if (!ac || !musicOn) return; const t = ac.currentTime, n = Math.floor(ac.sampleRate * 0.15), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = v; s.buffer = b; s.connect(f); f.connect(g); g.connect(master); s.start(t); tone(70, 0.18, 'sine', v * 0.6); }
function whoosh() { if (!ac || !musicOn) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.7); }
const SCALES = { frozen: [392, 466, 587, 698], space: [330, 392, 494, 587], arena: [196, 233, 294, 349], lab: [262, 311, 392, 466], default: [262, 330, 392, 523] };
function music(dt, locKey, intense) {
  if (!ac || !musicOn) return; nextNote -= dt; if (nextNote > 0) return;
  const sc = SCALES[locKey] || SCALES.default; nextNote = intense ? 0.2 : 0.5;
  tone(sc[(Math.random() * sc.length) | 0] / (intense ? 2 : 1), intense ? 0.25 : 0.9, intense ? 'sawtooth' : 'triangle', intense ? 0.03 : 0.04);
  if (intense && Math.random() < 0.5) tone(55, 0.2, 'sine', 0.08);
}

/* =============================================================================== staging */
const ease = (t) => t * t * (3 - 2 * t);
let story = null, actorsById = {}, charList = [], sel = new Set();
let stage = null;   // {group, actors:[{id,av,...}], portals:[], shot}
const fxGroup = new THREE.Group(); scene.add(fxGroup);
const shadowGeo = new THREE.CircleGeometry(0.7, 20).rotateX(-Math.PI / 2);

function layout(shot, avs) {
  const n = avs.length, L = [];
  const mv = shot.beats.includes('walk') || shot.beats.includes('run');
  if (n === 1) { L.push({ sx: mv ? -4.5 : 0, sz: 0, ex: 0, ez: 0 }); }
  else if (n >= 2 && shot.named && (shot.beats.includes('punch') || mv || shot.beats.includes('slide'))) {
    const gap = shot.beats.includes('punch') ? 1.9 : 2.4; L.push({ sx: mv ? -5 : -gap / 2 - 0.2, sz: 0, ex: -gap / 2, ez: 0 }); L.push({ sx: gap / 2 + 0.6, sz: 0, ex: gap / 2, ez: 0, target: 0 });
    for (let i = 2; i < n; i++) L.push({ sx: gap / 2 + 1.8 * (i - 1), sz: -1.2, ex: gap / 2 + 1.8 * (i - 1), ez: -1.2, target: 0 });
  } else for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 1.9; L.push({ sx: x, sz: mv ? -6 : 0, ex: x, ez: 0 }); }
  return L;
}
function makePortal(color) { const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 8, 40), new THREE.MeshBasicMaterial({ color })); ring.position.y = 1.4; const disc = new THREE.Mesh(new THREE.CircleGeometry(1.45, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, side: THREE.DoubleSide })); disc.position.y = 1.4; g.add(ring, disc); g.userData.ring = ring; return g; }

async function buildStage(shot) {
  if (stage) { for (const a of stage.actors) { scene.remove(a.av.root); } fxGroup.clear(); }
  const avs = []; for (const id of shot.actors) { const c = charList.find((x) => x.id === id); if (!c) continue; avs.push({ id, av: actorsById[id] || (actorsById[id] = await loadAvatar(c.preview_glb)) }); }
  const L = layout(shot, avs);
  const actors = avs.map((a, i) => { const sh = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.3 })); fxGroup.add(sh); scene.add(a.av.root); return { ...a, ...L[i], i, sh }; });
  const portals = []; if (shot.enter) for (const a of actors) { const p = makePortal(0x75c5de); p.position.set(a.sx, 0, a.sz); fxGroup.add(p); portals.push(p); }
  stage = { shot, actors, portals };
  setEnv(shot.loc);
}
const moveBeat = (shot) => { const mb = shot.beats.map((b, i) => [b, i]).filter(([b]) => b === 'walk' || b === 'run'); return mb.length ? { v: mb[mb.length - 1][0], a: mb[0][1], b: mb[mb.length - 1][1] } : null; };

/** pose everything for time t (seconds into the shot); dt = frame step for phase-based animation */
function poseStage(t, dt) {
  const { shot, actors } = stage, D = shot.dur, nb = shot.beats.length, mb = moveBeat(shot);
  const bi = Math.min(nb - 1, Math.floor(t / D * nb)), u = (t / D * nb) - bi;
  let cx = 0, cz = 0, maxv = 0;
  for (const a of actors) {
    let mode = shot.beats[bi], x = a.ex, z = a.ez, y = 0, face = null, moving = false, tt = 0;
    const primary = a.i === 0 || !shot.named || actors.length === 1 || !a.target && a.target !== 0;
    const isTarget = a.target === 0 && actors.length > 1 && shot.named;
    if (mb && !isTarget) { const t0 = mb.a / nb * D, t1 = (mb.b + 1) / nb * D, k = ease(clamp((t - t0) / Math.max(0.3, (t1 - t0) * 0.85), 0, 1)); x = lerp(a.sx, a.ex, k); z = lerp(a.sz, a.ez, k); moving = k < 0.995; if (moving) { mode = mb.v; face = Math.atan2(-(a.ex - a.sx), -(a.ez - a.sz + 1e-4)); } else if (shot.beats[bi] === 'walk' || shot.beats[bi] === 'run') mode = 'idle'; }
    else if (!mb && !isTarget) { x = a.ex; z = a.ez; }
    if (isTarget) {
      const A = actors[0]; face = Math.atan2(-(A.ex - a.ex), -(A.ez - a.ez)); mode = 'idle';
      if (shot.beats.includes('punch')) { const pb = shot.beats.indexOf('punch'); const tp = (pb + 0.6) / nb * D; if (t > tp) { const k = ease(clamp((t - tp) / 0.35, 0, 1)); x = a.ex + 0.9 * k; mode = shot.knock ? 'fall' : 'idle'; tt = clamp((t - tp) / 1.3, 0, 1); if (!shot.knock) { x = a.ex + 0.35 * Math.sin(Math.min(1, (t - tp) * 3) * Math.PI); } } }
      else if (shot.beats.includes('fall')) { mode = 'fall'; tt = clamp((t - D * 0.3) / 1.3, 0, 1); }
    } else if (!moving) {
      const tgt = actors.length > 1 && shot.named ? actors[1] : null;
      if (tgt && mode !== 'dance') face = Math.atan2(-(tgt.ex - x), -(tgt.ez - z)); else if (mode === 'idle' || mode === 'sit' || mode === 'walk' || mode === 'run' || mode === 'dance') face = Math.PI + (a.i - (actors.length - 1) / 2) * 0.14;
    }
    if (mode === 'punch') { const per = 0.62; tt = (t % per) / per; if (!stage._lastP) stage._lastP = {}; const k = Math.floor(t / per); if (stage._lastP[a.id] !== k && t > 0.15) { stage._lastP[a.id] = k; if (dt) setTimeout(() => hit(0.2), 120); } }
    if (mode === 'jump') { tt = (t * 0.9 + a.i * 0.3) % 1; y = shot.hover ? 1.4 + Math.sin(t * 3) * 0.12 : 0.85 * Math.sin(tt * Math.PI); if (shot.hover) tt = 0.45; }
    if (mode === 'slide') { tt = clamp(((t % 1.6) / 1.6), 0, 1); x += Math.sin(tt * Math.PI) * 0.8; }
    if (mode === 'fall' && !isTarget) tt = clamp((t - D * 0.2) / 1.3, 0, 1);
    const av = a.av, root = av.root;
    root.position.set(x, y, z); if (face !== null) root.rotation.y = face;
    // entrance: scale up out of the portal
    let sc = 1; if (shot.enter) { sc = ease(clamp((t - 0.25) / 0.7, 0, 1)); root.visible = sc > 0.02; } else root.visible = true;
    root.scale.setScalar(Math.max(sc, 0.001));
    a.sh.position.set(x, 0.02, z); a.sh.scale.setScalar(sc * (1 - Math.min(0.6, y * 0.3))); a.sh.visible = root.visible;
    av.animate(dt || 0.016, mode === 'idle' && actors.length > 1 && !moving && shot.beats[0] === 'idle' ? 'idle' : mode, { t: tt, rate: mode === 'run' ? 11 : 7, amp: 1, side: (Math.floor(t / 0.62) % 2) ? -1 : 1 });
    cx += x; cz += z; maxv = Math.max(maxv, Math.abs(x));
  }
  cx /= actors.length; cz /= actors.length;
  stage.center = { x: cx, z: cz, spread: maxv * 2 };
  for (const p of stage.portals) { p.userData.ring.rotation.z = t * 3; const k = clamp(1 - Math.abs(t - 0.5) / 1.1, 0, 1); p.scale.setScalar(0.2 + k * 0.9); p.visible = k > 0.02; }
  const lead = actors[0]; if (lead) stage.lead = lead;
  cameraFor(t, D);
}
function cameraFor(t, D) {
  const { shot, center: c, actors } = stage, k = ease(clamp(t / D, 0, 1));
  let type = shot.cam; const first = shot.idx === 0;
  if (type === 'auto') type = first ? 'wide' : shot.beats.includes('run') ? 'track' : shot.beats.includes('dance') ? 'orbit' : shot.beats.includes('punch') ? 'medium' : shot.beats.includes('fall') ? 'low' : shot.enter ? 'wide' : actors.length > 2 ? 'wide' : 'medium';
  const w = Math.max(3, c.spread + 3); let p, l; const ly = 1.15;
  switch (type) {
    case 'wide': p = [c.x + lerp(-1.5, 1.5, k), 2.4, c.z + w * 1.15 + 5 - k * 1.5]; l = [c.x, 1.2, c.z]; break;
    case 'close': p = [c.x + 0.5, 1.6, c.z + lerp(3.4, 2.5, k)]; l = [c.x, 1.45, c.z]; break;
    case 'track': { const lx = stage.lead ? stage.lead.av.root.position.x : c.x; p = [lx + 0.8, 1.4, c.z + 5.2]; l = [lx + 1.2, 1.2, c.z]; break; }
    case 'orbit': { const a = t * 0.5 + 0.4, r = 5 + w * 0.5; p = [c.x + Math.sin(a) * r, 1.9, c.z + Math.cos(a) * r]; l = [c.x, 1.2, c.z]; break; }
    case 'low': p = [c.x + 0.8, 0.45, c.z + 4.6 + w * 0.3]; l = [c.x, 1.5, c.z]; break;
    case 'high': p = [c.x, 8 - k, c.z + 7 + w * 0.5]; l = [c.x, 0.8, c.z]; break;
    default: p = [c.x + lerp(2.2, 1.2, k), 1.6, c.z + 5.2 + w * 0.5 - k * 0.6]; l = [c.x, ly + 0.15, c.z];
  }
  cam.position.set(...p); cam.lookAt(...l);
}

/* =============================================================================== sequence + compositor */
const seqItems = () => story ? [{ type: 'title', dur: 3 }, ...story.shots.map((s, i) => ({ type: 'shot', shot: s, dur: s.dur, i })), { type: 'end', dur: 3.5 }] : [];
let seq = [], cur = -1, tin = 0, playing = false, recording = null, curLoc = 'meadow';
function drawFrame(item, t) {
  vctx.save();
  if (item.type === 'shot') {
    vctx.drawImage(gl.domElement, 0, 0, W, H);
    const s = item.shot, cap = s.dialogue ? `“${s.dialogue}”` : s.text;
    vctx.fillStyle = 'rgba(0,0,0,.55)'; vctx.fillRect(0, 0, W, 38); vctx.fillRect(0, H - 38, W, 38);
    vctx.font = '600 17px Inter, sans-serif'; vctx.fillStyle = '#fff'; vctx.textAlign = 'center';
    wrap(vctx, cap, W / 2, H - 70, W - 120, 22, true);
    vctx.font = '600 11px Inter, sans-serif'; vctx.textAlign = 'left'; vctx.fillStyle = '#75c5de';
    vctx.fillText(`SHOT ${item.i + 1}/${story.shots.length}  ·  CHARM motion: ${s.beats.map((b) => MODE_LABEL[b]).join(' → ')}${s.hover ? ' (flight approximated)' : ''}`, 14, H - 14);
    vctx.textAlign = 'right'; vctx.fillStyle = 'rgba(255,255,255,.7)'; vctx.fillText(mode2D ? '2D CARTOON' : '3D', W - 14, H - 14);
    const f = clamp(t / 0.4, 0, 1) * clamp((item.dur - t) / 0.4, 0, 1); vctx.fillStyle = `rgba(0,0,0,${1 - f})`; vctx.fillRect(0, 0, W, H);
  } else {
    vctx.fillStyle = '#06080d'; vctx.fillRect(0, 0, W, H);
    const a = clamp(t / 0.8, 0, 1) * clamp((item.dur - t) / 0.6, 0, 1); vctx.globalAlpha = a; vctx.textAlign = 'center'; vctx.fillStyle = '#fff';
    if (item.type === 'title') { vctx.font = '400 62px "DM Serif Display", serif'; vctx.fillText(story.title, W / 2, H / 2 + 12); vctx.font = '500 14px Inter, sans-serif'; vctx.fillStyle = '#75c5de'; vctx.fillText('ANIMATED FROM TEXT WITH CHARM', W / 2, H / 2 + 52); }
    else { vctx.font = '400 84px "DM Serif Display", serif'; vctx.fillText('CHARM', W / 2, H / 2 + 8); vctx.font = '500 14px Inter, sans-serif'; vctx.fillStyle = '#ffcf4a'; vctx.fillText('Character Animation through Retargeted Motion', W / 2, H / 2 + 46); vctx.fillStyle = '#9aa5bb'; vctx.fillText('josephmorris7.github.io/CHARM', W / 2, H / 2 + 74); }
  }
  vctx.restore();
}
function wrap(ctx, text, x, y, maxW, lh, up) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { const t2 = line ? line + ' ' + w : w; if (ctx.measureText(t2).width > maxW && line) { lines.push(line); line = w; } else line = t2; }
  lines.push(line); const y0 = up ? y - (lines.length - 1) * lh : y;
  lines.forEach((l, i) => { ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(l, x, y0 + i * lh); ctx.fillText(l, x, y0 + i * lh); });
}
let busy = false;
async function enter(i) {
  cur = i; tin = 0; const it = seq[i]; busy = true;
  if (it.type === 'shot') { it.shot.idx = it.i; stage && (stage._lastP = {}); await buildStage(it.shot); stage._lastP = {}; if (it.shot.enter) whoosh(); curLoc = it.shot.loc; }
  busy = false; updateShotButtons();
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!playing || busy || cur < 0) return;
  const it = seq[cur]; tin += dt;
  if (it.type === 'shot') { poseStage(tin, dt); renderScene(); music(dt, curLoc, it.shot.beats.includes('punch') || it.shot.beats.includes('run')); }
  else music(dt, 'default', false);
  drawFrame(it, tin);
  let tot = 0; for (let k = 0; k < cur; k++) tot += seq[k].dur; $('time').textContent = fmt(tot + tin) + ' / ' + fmt(seq.reduce((s, x) => s + x.dur, 0));
  if (tin >= it.dur) { if (cur + 1 < seq.length) enter(cur + 1); else stopPlay(true); }
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
requestAnimationFrame(frame);
function play(from = 0) { if (!story) return; audioInit(); seq = seqItems(); playing = true; $('bPlay').textContent = '❚❚ Stop'; $('hint').style.display = 'none'; enter(from); }
function stopPlay(done) {
  playing = false; $('bPlay').textContent = '▶ Play';
  if (recording) { const r = recording; recording = null; r.stop(); $('bRec').textContent = 'Record video'; }
}
$('bPlay').onclick = () => (playing ? stopPlay() : play(0));
$('m3').onclick = () => { mode2D = false; $('m3').classList.add('on'); $('m2').classList.remove('on'); };
$('m2').onclick = () => { mode2D = true; $('m2').classList.add('on'); $('m3').classList.remove('on'); };
$('snd').onchange = (e) => { musicOn = e.target.checked; };

/* =============================================================================== panels + recording */
async function makePanels() {
  seq = seqItems(); const shots = story.shots, cols = 3, pw = 480, ph = 270, gap = 14, rows = Math.ceil(shots.length / cols);
  const sheet = document.createElement('canvas'); sheet.width = cols * pw + (cols + 1) * gap; sheet.height = rows * (ph + 56) + gap * 2 + 64; const c = sheet.getContext('2d');
  c.fillStyle = '#10131a'; c.fillRect(0, 0, sheet.width, sheet.height); c.fillStyle = '#fff'; c.font = '400 32px "DM Serif Display", serif'; c.fillText(story.title + '  ·  storyboard', gap + 4, 44);
  const was = playing; playing = false;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]; s.idx = i; await buildStage(s); stage._lastP = {};
    for (let k = 0; k < 12; k++) poseStage(s.dur * 0.55 * (k + 1) / 12, 0.03);   // let phase-based motions settle
    poseStage(s.dur * 0.55, 0.016); renderScene();
    const x = gap + (i % cols) * (pw + gap), y = 64 + gap + Math.floor(i / cols) * (ph + 56 + gap);
    c.drawImage(gl.domElement, x, y, pw, ph); c.strokeStyle = '#ffffff44'; c.strokeRect(x, y, pw, ph);
    c.fillStyle = '#ffcf4a'; c.font = '700 13px Inter, sans-serif'; c.fillText(`SHOT ${i + 1}  ·  ${s.beats.map((b) => MODE_LABEL[b]).join(' → ')}  ·  ${s.cam === 'auto' ? 'auto camera' : s.cam}  ·  ${s.loc}`, x, y + ph + 16);
    c.fillStyle = '#dfe5f1'; c.font = '13px Inter, sans-serif'; wrap(c, s.text, x + 0, y + ph + 34, pw, 16, false);
  }
  sheet.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'charm-storyboard-panels.png'; a.click(); });
}
$('bPanels').onclick = async () => { $('bPanels').disabled = true; $('bPanels').textContent = 'Rendering panels…'; try { await makePanels(); } finally { $('bPanels').disabled = false; $('bPanels').textContent = 'Storyboard panels (PNG)'; } };
$('bRec').onclick = () => {
  if (recording) { stopPlay(); return; }
  if (!window.MediaRecorder) { setMsg('This browser cannot record video. Try Chrome or Edge.', true); return; }
  audioInit();
  const stream = view.captureStream(30); if (recDest) for (const t of recDest.stream.getAudioTracks()) stream.addTrack(t);
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const chunks = []; const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4e6 });
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  r.onstop = () => { const b = new Blob(chunks, { type: 'video/webm' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'charm-storyboard.webm'; a.click(); setMsg('Video saved (WebM).'); };
  recording = r; r.start(); $('bRec').textContent = '■ Stop recording'; play(0);
};

/* =============================================================================== UI */
function setMsg(t, err) { const m = $('msg'); m.textContent = t; m.className = 'note' + (err ? ' err' : ''); }
function updateShotButtons() {
  $('shots').innerHTML = story ? seq.map((it, i) => `<button class="${i === cur ? 'on' : ''}" data-i="${i}">${it.type === 'shot' ? 'Shot ' + (it.i + 1) : it.type === 'title' ? 'Title' : 'End card'}</button>`).join('') : '';
  $('shots').querySelectorAll('button').forEach((b) => { b.onclick = () => { if (!playing) { audioInit(); seq = seqItems(); playing = true; $('bPlay').textContent = '❚❚ Stop'; $('hint').style.display = 'none'; } enter(+b.dataset.i); }; });
}
function renderList() {
  const nm = (id) => (charList.find((c) => c.id === id) || {}).name || id;
  $('list').innerHTML = story.shots.map((s, i) => `<div class="card" data-i="${i}"><div class="t"><b>${i + 1}.</b> ${s.text.replace(/</g, '&lt;')}</div>
    <div class="meta"><span class="tag">${s.actors.map(nm).join(' + ')}</span>
    <select data-k="beat">${Object.keys(MODE_LABEL).map((m) => `<option ${s.beats[0] === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <select data-k="loc">${['meadow', ...Object.keys(ENV).filter((k) => k !== 'meadow')].map((m) => `<option ${s.loc === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <select data-k="cam">${CAMS.map((m) => `<option ${s.cam === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <input data-k="dur" type="number" min="2" max="10" step="0.5" value="${s.dur.toFixed(1)}" style="width:56px" title="seconds"></div></div>`).join('');
  $('list').querySelectorAll('.card').forEach((card) => {
    const s = story.shots[+card.dataset.i];
    card.querySelectorAll('[data-k]').forEach((el) => { el.onchange = () => { const k = el.dataset.k; if (k === 'beat') s.beats = [el.value]; else if (k === 'dur') s.dur = clamp(+el.value || 3, 2, 10); else s[k] = el.value; if (k === 'beat' && el.value === 'punch') s.named = s.actors.length > 1; seq = seqItems(); }; });
  });
}
async function generate() {
  const chars = charList.filter((c) => sel.has(c.id)); if (!chars.length) { setMsg('Pick at least one character first.', true); return; }
  const text = $('story').value.trim(); if (!text) { setMsg('Write a story first.', true); return; }
  try { localStorage.setItem('charm.story.v1', JSON.stringify({ text, sel: [...sel] })); } catch (e) { /* ignore */ }
  const res = parseStory(text, chars); if (!res.shots.length) { setMsg('Could not find any sentences.', true); return; }
  stopPlay(); story = res; seq = seqItems(); cur = -1; renderList(); updateShotButtons();
  $('bPlay').disabled = false; $('bPanels').disabled = false; $('bRec').disabled = false;
  const unnamed = res.shots.filter((s) => !s.named).length;
  setMsg(`${res.shots.length} shots, about ${Math.round(seq.reduce((a, x) => a + x.dur, 0))} s.` + (unnamed ? ` ${unnamed} shot(s) did not name a character, so the previous characters carry on.` : ''));
  $('credit').textContent = 'Every shot is animated by CHARM\'s own motion system (Mixamo-rig direction posing). Live webcam clips are not mixed in yet. Flying/swinging is approximated with a jump pose.';
  $('hint').textContent = 'Press Play.'; $('hint').style.display = 'flex'; await enter(0); seq[0].type; drawFrame(seq[0], 1.5);
}
$('bGen').onclick = generate;
$('bSample').onclick = () => {
  const names = charList.filter((c) => sel.has(c.id)).map((c) => c.name); if (names.length < 1) { setMsg('Pick one or two characters first, then use the sample.', true); return; }
  const a = names[0], b = names[1] || names[0];
  $('story').value = `Title: The Last Motion\nThe city world freezes and everything stops moving.\n${a} arrives through a glowing portal into the frozen city.\n${b} runs across the snow towards ${a}.\n"We have to get the Motion Core back," says ${a}.\n${a} and ${b} fight in the arena and ${a} knocks ${b} down.\n${b} stands up and jumps with joy.\nIn the end ${a} and ${b} dance in the forest as the world moves again.`;
};
(async function init() {
  let saved = null; try { saved = JSON.parse(localStorage.getItem('charm.story.v1') || 'null'); } catch (e) { /* ignore */ }
  charList = await fetchCharacters();
  const box = $('chars');
  if (!charList.length) { box.innerHTML = '<span class="note err">No characters found. Open this page through the CHARM site or server so the character list loads.</span>'; return; }
  if (saved && saved.text) { $('story').value = saved.text; (saved.sel || []).forEach((id) => sel.add(id)); }
  if (!sel.size) charList.slice(0, 2).forEach((c) => sel.add(c.id));
  box.innerHTML = charList.map((c) => `<button data-id="${c.id}" class="${sel.has(c.id) ? 'on' : ''}">${c.name}</button>`).join('');
  box.querySelectorAll('button').forEach((b) => { b.onclick = () => { const id = b.dataset.id; if (sel.has(id)) sel.delete(id); else sel.add(id); b.classList.toggle('on', sel.has(id)); }; });
  vctx.fillStyle = '#06080d'; vctx.fillRect(0, 0, W, H);
})();
window.__sb = { parseStory, get story() { return story; }, get stage() { return stage; }, get state() { return { cur, playing }; }, generate, play, setMode: (v) => { mode2D = v; } };
