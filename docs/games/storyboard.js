// storyboard.js - CHARM Storyboard: story text -> shots -> 3D / 2D animation (built-in motions), panels PNG, video recording
import { THREE, fetchCharacters, loadAvatar, clamp, lerp } from './charm_games.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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
const CAMS = ['auto', 'wide', 'medium', 'close', 'extreme', 'track', 'orbit', 'low', 'high', 'top', 'over', 'push', 'pull', 'crane', 'dutch', 'hand'];
const CAM_LABEL = { auto: 'auto camera', wide: 'wide shot', medium: 'medium shot', close: 'close-up', extreme: 'extreme close-up', track: 'tracking', orbit: 'orbit', low: 'low angle', high: 'high angle', top: 'top-down', over: 'over the shoulder', push: 'push in', pull: 'pull back', crane: 'crane up', dutch: 'tilted (dutch)', hand: 'handheld' };
const TIME_LABEL = { day: 'day', sunset: 'sunset', night: 'night', dawn: 'dawn', fog: 'fog' };
const TRANS_LABEL = { blend: 'blend', cut: 'hard cut', fade: 'fade to black' };
/* camera words, most specific first */
const CAM_WORDS = [
  ['extreme', /\b(extreme close[- ]?up|macro shot|tight on (?:the )?(?:face|eyes?))\b/i],
  ['close', /\b(close[- ]?up|closeup|tight shot|face to face)\b/i],
  ['over', /\b(over[- ]the[- ]shoulder|ots shot)\b/i],
  ['top', /\b(top[- ]?down|bird'?s[- ]?eye|directly above|straight down)\b/i],
  ['high', /\b(high[- ]angle|aerial( shot)?|from above|from the sky|overhead( shot)?)\b/i],
  ['low', /\b(low[- ]angle|from below|hero shot|worm'?s[- ]?eye)\b/i],
  ['crane', /\b(crane( shot| up)?|rising shot|camera rises?|jib shot)\b/i],
  ['orbit', /\b(orbit\w*|circl\w* (?:around|them|him|her)|full 360|camera circles?)\b/i],
  ['push', /\b(push[- ]?in|dolly[- ]?in|zoom(?:s|ing)? in|slow(?:ly)? (?:push|zoom)\w* in)\b/i],
  ['pull', /\b(pull[- ]?(?:back|out)|dolly[- ]?out|zoom(?:s|ing)? out|reveal shot|to reveal)\b/i],
  ['dutch', /\b(dutch( angle| tilt)?|tilted (?:camera|angle|shot)|canted)\b/i],
  ['hand', /\b(hand[- ]?held|shaky cam\w*|documentary style)\b/i],
  ['track', /\b(tracking shot|track(?:s|ing) (?:him|her|them)|follow(?:ing)? shot|camera follows?)\b/i],
  ['wide', /\b(wide( shot| angle)?|establishing( shot)?|long shot|full shot|panoram\w+)\b/i],
  ['medium', /\b(medium shot|mid shot|waist[- ]up)\b/i],
];
const TIME_WORDS = [
  ['night', /\b(night(?:time)?|midnight|moonlit|moonlight|after dark)\b/i], ['sunset', /\b(sunset|dusk|golden hour|twilight|evening)\b/i],
  ['dawn', /\b(dawn|sunrise|daybreak|early morning)\b/i], ['fog', /\b(fog\w*|mist\w*|hazy)\b/i], ['day', /\b(daytime|midday|noon|sunny|bright day)\b/i],
];
const SPEED_RE = /\b(slow[- ]?mo(?:tion)?|in slow motion|slowly in slow)\b/i, CUT_RE = /\b(cut to|smash cut|jump cut)\b/i, FADE_RE = /\b(fade (?:in|out|to black)|fades? to black)\b/i;
function readDirectives(str) {
  const d = {}; for (const [k, re] of CAM_WORDS) if (re.test(str)) { d.cam = k; break; }
  for (const [k, re] of TIME_WORDS) if (re.test(str)) { d.time = k; break; }
  if (SPEED_RE.test(str)) d.speed = 0.5;
  if (CUT_RE.test(str)) d.trans = 'cut'; else if (FADE_RE.test(str)) d.trans = 'fade';
  const m = str.match(/\[(\d+(?:\.\d+)?)\s*s(?:ec\w*)?\]/i) || str.match(/\bfor (\d+(?:\.\d+)?) seconds?\b/i); if (m) d.dur = clamp(+m[1], 2, 10);
  return d;
}
const IMPLICIT_CAM = (s) => /close[- ]?up|face to face|stares?/i.test(s) ? 'close' : /\b(wide|establishing|skyline|world|everywhere|all the)\b/i.test(s) ? 'wide' : /\b(above|aerial|from the sky|overhead)\b/i.test(s) ? 'high' : /\b(looms?|towering|rises?|stands tall)\b/i.test(s) ? 'low' : /\b(circle|orbit|surround)\w*/i.test(s) ? 'orbit' : 'auto';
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
  let title = 'My Story'; const shots = [], notes = []; let prev = null, loc = 'meadow', time = 'day', pending = null, camCount = 0;
  const LOCW = (str) => { for (const [k, re] of LOCS) if (re.test(str)) return k; return null; };
  const apply = (sh, d) => { if (d.cam) { sh.cam = d.cam; } if (d.speed) sh.speed = d.speed; if (d.trans) sh.trans = d.trans; if (d.dur) { sh.dur = d.dur; sh.durSet = true; } };
  for (const line of lines) {
    const tm = line.match(/^title\s*[:\-]\s*(.+)$/i); if (tm) { title = tm[1].trim(); continue; }
    const hd = line.match(/^(scene|act|chapter|part|location|setting|time|lighting|light|mood)\b[^:\-\n]{0,12}[:\-]\s*(.*)$/i);
    if (hd) { const l2 = LOCW(hd[2]); if (l2) loc = l2; for (const [k, re] of TIME_WORDS) if (re.test(hd[2])) { time = k; break; } continue; }
    const sents = line.split(/(?<=[.!?])\s+(?=[A-Z"“\[])/).map((x) => x.trim()).filter((x) => x.length > 2);
    sents.forEach((s0, j) => {
      const tags = [...s0.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]).join(' ');
      const s = s0.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim(); if (!s) { if (tags && prev) apply(prev, readDirectives(tags)); return; }
      const cm = s.match(/^(camera|cam|shot|angle)\s*[:\-]\s*(.+)$/i);
      if (cm) { const d = readDirectives(cm[2] + ' ' + tags); if (d.cam) camCount++; else notes.push(`I did not recognise the camera words in "${s}".`); if (prev) apply(prev, d); else pending = Object.assign(pending || {}, d); return; }
      const found = [];
      for (const p of pats) { const m = s.match(p.re); if (m) found.push({ id: p.c.id, i: m.index }); }
      found.sort((a, b) => a.i - b.i);
      let sx = s; for (const p of pats) sx = sx.replace(new RegExp(p.re.source, 'gi'), ' X ');   // character names (Desert Trooper, Cyber Warrior...) must not set places or motions
      const dir = readDirectives(s + ' ' + tags);
      const hits = [];
      for (const [v, re] of VERBS) { re.lastIndex = 0; let m; while ((m = re.exec(sx))) hits.push({ v, i: m.index }); }
      if (!found.length && !hits.length && dir.cam && s.split(/\s+/).length <= 11) {   // a line that is only a camera note: "Close-up." / "Wide shot of the city."
        camCount++; const l3 = LOCW(sx); if (l3) loc = l3; if (dir.time) time = dir.time;
        if (j > 0 && prev) apply(prev, dir); else pending = Object.assign(pending || {}, dir); return;
      }
      let actors = found.map((f) => f.id).slice(0, 4);
      const named = actors.length > 0;
      if (!actors.length) actors = prev ? prev.actors.slice() : [chars[0].id];
      const l2 = LOCW(sx); if (l2) loc = l2;
      if (dir.time) time = dir.time;
      hits.sort((a, b) => a.i - b.i);
      const beats = []; for (const h of hits) if (!beats.length || beats[beats.length - 1] !== h.v) beats.push(h.v);
      const noVerb = !beats.length;
      if (!beats.length) beats.push('idle');
      let nb = beats.slice(0, 3);
      if (nb.length > 1 && nb.every((b) => b === 'walk' || b === 'idle')) nb = ['walk'];
      if (nb.includes('punch') && actors.length === 1) {   // a fight needs an opponent: borrow from the previous shot or the cast
        const other = (prev ? prev.actors : []).concat(chars.map((c) => c.id)).find((id) => id !== actors[0]);
        if (other) { actors = [actors[0], other]; }
      }
      if ((dir.cam || (pending && pending.cam)) && (dir.cam || pending.cam) === 'over' && actors.length < 2 && prev) { const o = prev.actors.find((id) => id !== actors[0]); if (o) actors = [actors[0], o]; }   // over-the-shoulder needs someone to look at
      const q = s.match(/["“]([^"”]+)["”]/);
      let cam = dir.cam || (pending && pending.cam) || IMPLICIT_CAM(s); if (dir.cam) camCount++; else if (pending && pending.cam) camCount++;
      const shot = { text: s, actors, named, beats: nb, loc, time, cam, speed: 1, trans: 'blend', dialogue: q ? q[1] : '', knock: /\b(knock\w*|defeat\w*|beat|beats|down|flatten\w*|fall\w*|sacrific\w*)\b/i.test(sx),
        enter: /\b(arriv\w*|appear\w*|emerg\w*|portal\w*|enter\w*|teleport\w*)\b/i.test(sx), power: /\b(blast\w*|zap\w*|beam\w*|energy|power\w*|shoot\w*|web\w*|repulsor\w*|unleash\w*|fire[sd]?|kamehameha|ray|ki)\b/i.test(sx), hover: /\b(fly|flies|flying|flew|soar\w*|swing\w*|swung|float\w*|hover\w*)\b/i.test(sx), dur: 0 };
      shot.dur = clamp(2.6 + (nb.length - 1) * 1.3 + (nb.includes('punch') ? 1.2 : 0) + Math.min(2, s.length / 90), 2.6, 7);
      if (shot.actors.length > 1 && nb.includes('punch')) { shot.dur = (shot.knock || shot.power) ? 8.6 : 6.6; shot.named = true; }
      if (pending) { apply(shot, Object.assign({}, pending, { cam: undefined })); pending = null; }
      apply(shot, Object.assign({}, dir, { cam: undefined }));
      if (noVerb) shot.noVerb = true;
      if (/\b(camera|angle|shot)\b/i.test(s) && !dir.cam && !pending) notes.push(`Shot ${shots.length + 1} mentions the camera but I did not recognise the move.`);
      shots.push(shot); prev = shot;
    });
  }
  if (pending && prev && pending.cam) apply(prev, pending);
  shots.forEach((sh, i) => { if (sh.cam === 'over' && sh.actors.length < 2 && i > 0) { const o = shots[i - 1].actors.find((id) => id !== sh.actors[0]); if (o) sh.actors = [sh.actors[0], o]; } });   // over-the-shoulder needs someone to look at
  const idle = shots.map((s, i) => (s.noVerb && !s.enter ? i + 1 : 0)).filter(Boolean);
  if (idle.length) notes.push(`Shot${idle.length > 1 ? 's' : ''} ${idle.slice(0, 5).join(', ')} had no action word, so the character just stands there. Try words like runs, jumps, fights, dances, flies.`);
  return { title, shots, notes, camCount };
}

/* =============================================================================== renderer, scene, post */
const view = $('view'), vctx = view.getContext('2d');
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(1); gl.setSize(W, H, false);
gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fd0ff);
const cam = new THREE.PerspectiveCamera(42, W / H, 0.1, 500);
const hemi = new THREE.HemisphereLight(0xffffff, 0x6a7a68, 1.15); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0); sun.position.set(6, 12, 8); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 }); sun.shadow.bias = -0.0006; scene.add(sun);
const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
const post = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postMat = new THREE.ShaderMaterial({
  uniforms: { tex: { value: rt.texture }, px: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D tex;uniform vec2 px;varying vec2 vUv;
  vec3 S(vec2 o){return pow(texture2D(tex,vUv+o*px).rgb,vec3(.4545));}
  float L(vec2 o){return dot(S(o),vec3(.299,.587,.114));}
  void main(){vec3 c=S(vec2(0.));
    float gx=-L(vec2(-1,-1))-2.*L(vec2(-1,0))-L(vec2(-1,1))+L(vec2(1,-1))+2.*L(vec2(1,0))+L(vec2(1,1));
    float gy=-L(vec2(-1,-1))-2.*L(vec2(0,-1))-L(vec2(1,-1))+L(vec2(-1,1))+2.*L(vec2(0,1))+L(vec2(1,1));
    float e=smoothstep(.30,.7,length(vec2(gx,gy)));
    c=clamp(c*1.08,0.,1.);
    float g=dot(c,vec3(.299,.587,.114)); c=mix(vec3(g),c,1.25);
    c=floor(c*7.+.5)/7.;
    c=mix(c,vec3(.10,.08,.16),e*.85);
    gl_FragColor=vec4(c,1.);}`,
});
post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
let mode2D = false;
function renderScene() {
  if (mode2D) { gl.setRenderTarget(rt); gl.render(scene, cam); gl.setRenderTarget(null); gl.render(post, postCam); } else gl.render(scene, cam);
}

/* =============================================================================== environments (procedural, textured) */
const R = (seed) => { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
function ctex(w, h, fn, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function speckle(g, w, h, base, cols, n, sz, rnd) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; g.globalAlpha = 0.25 + rnd() * 0.5; g.fillRect(rnd() * w, rnd() * h, sz * (0.5 + rnd()), sz * (0.5 + rnd() * 2.2)); }
  g.globalAlpha = 1;
}
const LM = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const TM = (map, o = {}) => new THREE.MeshLambertMaterial({ color: 0xffffff, map, ...o });
const EM = (color, o = {}) => new THREE.MeshLambertMaterial({ color, emissive: color, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const GEO = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 10), cone: new THREE.ConeGeometry(1, 1, 8), cone5: new THREE.ConeGeometry(1, 1, 5), sph: new THREE.SphereGeometry(1, 14, 10), ico: new THREE.IcosahedronGeometry(1, 0) };
const BX = (w, h, d, mat, x, y, z) => { const m = mesh(GEO.box, mat, x, y, z); m.scale.set(w, h, d); return m; };
const CY = (rt_, rb, h, mat, x, y, z, seg = 10) => { const m = mesh(rt_ === rb ? GEO.cyl : new THREE.CylinderGeometry(rt_, rb, 1, seg), mat, x, y, z); m.scale.set(rt_ === rb ? rt_ : 1, h, rt_ === rb ? rt_ : 1); return m; };
const SP = (r, mat, x, y, z, sy = 1) => { const m = mesh(GEO.sph, mat, x, y, z); m.scale.set(r, r * sy, r); return m; };
const CN = (r, h, mat, x, y, z, geo = GEO.cone) => { const m = mesh(geo, mat, x, y, z); m.scale.set(r, h, r); return m; };
const groundDisc = (tex, r = 220) => { const m = mesh(new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2), TM(tex)); return m; };
function inst(geo, mat, n, place) {
  const im = new THREE.InstancedMesh(geo, mat, n), o = new THREE.Object3D(), col = new THREE.Color();
  for (let i = 0; i < n; i++) { const c = place(o, i); o.updateMatrix(); im.setMatrixAt(i, o.matrix); if (c !== undefined) { col.set(c); im.setColorAt(i, col); } }
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; return im;
}
function cloudTex() { return ctex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.55, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }); }
function clouds(rnd, tint = 0xffffff, y0 = 38, n = 9) {
  const g = new THREE.Group(), tx = cloudTex();
  for (let i = 0; i < n; i++) {
    const cx = (rnd() - 0.5) * 380, cy = y0 + rnd() * 22, cz = -90 - rnd() * 140;
    for (let j = 0; j < 5; j++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, color: tint, transparent: true, depthWrite: false, fog: false, opacity: 0.9 })); sp.position.set(cx + (j - 2) * 13 + rnd() * 6, cy + rnd() * 4, cz); sp.scale.set(34 + rnd() * 16, 13 + rnd() * 6, 1); g.add(sp); }
  }
  g.userData.tick = (t, dt) => { for (const c of g.children) { c.position.x += dt * 0.7; if (c.position.x > 230) c.position.x -= 460; } };
  return g;
}
function pine(rnd, x, z, s, leaf, snow) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.add(CY(0.22 * s, 0.22 * s, 1.4 * s, LM(0x5b3d24), 0, 0.7 * s, 0));
  for (let i = 0; i < 4; i++) { const r = (2.0 - i * 0.42) * s, h = 2.2 * s; g.add(CN(r, h, LM(leaf), 0, (1.2 + i * 1.15) * s, 0)); if (snow) g.add(CN(r * 0.82, h * 0.55, LM(0xf4fbff), 0, (1.55 + i * 1.15) * s + h * 0.22, 0)); }
  return g;
}
function oak(rnd, x, z, s, leaf) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.add(CY(0.28 * s, 0.28 * s, 2.6 * s, LM(0x6a4a2c), 0, 1.3 * s, 0));
  const lm = LM(leaf); g.add(SP(1.9 * s, lm, 0, 3.6 * s, 0, 0.85)); g.add(SP(1.3 * s, lm, 1.1 * s, 3.1 * s, 0.4 * s, 0.9)); g.add(SP(1.3 * s, lm, -1.0 * s, 3.2 * s, -0.3 * s, 0.9)); g.add(SP(1.1 * s, LM(leaf + 0x0a1408), 0.1 * s, 4.5 * s, 0.2 * s, 0.9));
  return g;
}
function buildingTex(kind, seed) {
  const r = R(seed); return ctex(128, 256, (g, w, h) => {
    g.fillStyle = kind.wall; g.fillRect(0, 0, w, h);
    for (let y = 8; y < h - 8; y += 26) for (let x = 8; x < w - 8; x += 24) { g.fillStyle = r() < kind.litP ? kind.lit[(r() * kind.lit.length) | 0] : kind.dark; g.fillRect(x, y, 13, 16); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y, 13, 2); }
    g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < h; y += 52) g.fillRect(0, y, w, 3);
  });
}
const sky = { top: new THREE.Color(), hor: new THREE.Color(), sunCol: new THREE.Color(), sunDir: new THREE.Vector3(0.45, 0.3, -1).normalize(), sunK: { value: 1 } };
const domeMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: sky.top }, hor: { value: sky.hor }, sunDir: { value: sky.sunDir }, sunCol: { value: sky.sunCol }, sunK: sky.sunK },
  vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform vec3 top,hor,sunCol,sunDir;uniform float sunK;varying vec3 vP;
  void main(){vec3 d=normalize(vP);float h=clamp(d.y,0.,1.);vec3 c=mix(hor,top,pow(h,.5));float s=max(dot(d,sunDir),0.);c+=sunCol*(pow(s,500.)*3.+pow(s,9.)*.22)*sunK;gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`,
});
const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), domeMat); dome.renderOrder = -10; dome.frustumCulled = false; scene.add(dome);

const ENV = {
  meadow: { top: 0x3f86d8, hor: 0xcfe9ff, fog: 0xcfe6f5, fogN: 40, fogF: 190, sun: 0xfff2c8, sunK: 1, hemi: [1.25, 0xffffff, 0x7a9a6a], sunI: 2.1, sunC: 0xfff0d8 },
  city: { top: 0x4a86c8, hor: 0xe3eef8, fog: 0xcfdbe6, fogN: 45, fogF: 210, sun: 0xfff2c8, sunK: 1, hemi: [1.2, 0xffffff, 0x777a80], sunI: 2.0, sunC: 0xfff0d8 },
  frozen: { top: 0x7fb4e0, hor: 0xeaf5fd, fog: 0xe3eef6, fogN: 30, fogF: 150, sun: 0xffffff, sunK: 0.8, hemi: [1.0, 0xeaf4ff, 0x9fb6c8], sunI: 1.5, sunC: 0xf0f6ff },
  desert: { top: 0x4a8fd0, hor: 0xf6d9a8, fog: 0xf0d3a2, fogN: 40, fogF: 200, sun: 0xfff0b0, sunK: 1.3, hemi: [1.2, 0xfff4e0, 0xb89862], sunI: 2.3, sunC: 0xffe6b0 },
  forest: { top: 0x5aa0b8, hor: 0xd4ecd8, fog: 0xb4d9c3, fogN: 22, fogF: 120, sun: 0xfff4c0, sunK: 0.7, hemi: [1.15, 0xeaffe8, 0x4a6a40], sunI: 1.8, sunC: 0xfff0c8 },
  space: { top: 0x04030f, hor: 0x1a0f3a, fog: 0x0b0720, fogN: 80, fogF: 260, sun: 0x000000, sunK: 0, hemi: [1.0, 0xb8b0ff, 0x3a2a6a], sunI: 1.7, sunC: 0xbcd0ff },
  lab: { top: 0x0e1626, hor: 0x1a2a40, fog: 0x101a2a, fogN: 40, fogF: 140, sun: 0x000000, sunK: 0, hemi: [1.15, 0xdff2ff, 0x4a6a8a], sunI: 1.6, sunC: 0xbfe0ff },
  arena: { top: 0x6a4a9a, hor: 0xffa860, fog: 0xe0a070, fogN: 40, fogF: 170, sun: 0xffd090, sunK: 1.2, hemi: [1.15, 0xffe6cc, 0x7a5a48], sunI: 2.2, sunC: 0xffb878 },
};
const envCache = {};
const MOODS = {
  sunset: { top: 0x5a3d8a, hor: 0xff9a5a, fog: 0xe8a878, sunC: 0xff9a50, hemiC: 0xffd2b0, hemiG: 0x6a4a58, hemiK: 0.95, sunK: 0.9, glow: 1.4, sp: [10, 5.5, 7] },
  night: { top: 0x040818, hor: 0x1d2c5a, fog: 0x0b1330, sunC: 0x9fb8ff, hemiC: 0x8fa8ff, hemiG: 0x1a2240, hemiK: 0.55, sunK: 0.35, glow: 0, sp: [-6, 11, 6] },
  dawn: { top: 0x6b86c8, hor: 0xffc6d4, fog: 0xf0cfdc, sunC: 0xffd2b0, hemiC: 0xffe6f0, hemiG: 0x7a7a88, hemiK: 0.95, sunK: 0.75, glow: 0.9, sp: [-9, 5, 7] },
  fog: { top: 0x9aa8b4, hor: 0xcfd6dc, fog: 0xcfd6dc, fogN: 4, fogF: 46, sunC: 0xf0f4f8, hemiC: 0xffffff, hemiG: 0x8a9090, hemiK: 0.95, sunK: 0.55, glow: 0.3, sp: [6, 12, 8] },
};
function applyLight(k, time) {
  const e = ENV[k] || ENV.meadow, m = MOODS[time];
  sky.top.setHex(e.top); sky.hor.setHex(e.hor); sky.sunCol.setHex(e.sun); sky.sunK.value = e.sunK;
  scene.fog = new THREE.Fog(e.fog, e.fogN, e.fogF);
  hemi.intensity = e.hemi[0]; hemi.color.setHex(e.hemi[1]); hemi.groundColor.setHex(e.hemi[2]); sun.intensity = e.sunI; sun.color.setHex(e.sunC); sun.position.set(6, 12, 8);
  if (!m) return;
  const dark = e.sunK === 0;   // space and lab are already dark interiors: only dim the light
  if (!dark) { sky.top.setHex(m.top); sky.hor.setHex(m.hor); sky.sunCol.setHex(m.sunC); sky.sunK.value = e.sunK * m.glow; scene.fog = new THREE.Fog(m.fog, m.fogN || e.fogN * 0.8, m.fogF || e.fogF * 0.9); }
  hemi.intensity = e.hemi[0] * m.hemiK; if (!dark) { hemi.color.setHex(m.hemiC); hemi.groundColor.setHex(m.hemiG); }
  sun.intensity = e.sunI * m.sunK; sun.color.setHex(m.sunC); sun.position.set(...m.sp);
}
function buildEnv(k) {
  const g = new THREE.Group(), rnd = R(97 + k.length * 31 + k.charCodeAt(0)); const ticks = []; g.userData.ticks = ticks;
  const add = (...o) => o.forEach((x) => g.add(x));
  const cl = (tint, y0, n) => { const c = clouds(rnd, tint, y0, n); ticks.push(c.userData.tick); add(c); };
  const ring = (r0, r1) => { const a = rnd() * Math.PI * 2, r = r0 + rnd() * (r1 - r0); return [Math.cos(a) * r, Math.sin(a) * r]; };
  const clear = (x, z) => Math.abs(x) < 9 && z > -6 && z < 14;   // keep the acting area free
  if (k === 'meadow') {
    add(groundDisc(ctex(512, 512, (c, w, h) => speckle(c, w, h, '#5da34a', ['#4a8f3c', '#76bf5a', '#3f8236', '#8ccd62'], 5000, 3, rnd), 60, 60)));
    for (let i = 0; i < 16; i++) { const [x, z] = ring(70, 120); add(SP(22 + rnd() * 20, LM([0x5aa04a, 0x4f9a52, 0x6aae50][i % 3]), x, -3, z - 20, 0.3 + rnd() * 0.15)); }
    for (let i = 0; i < 26; i++) { const [x, z] = ring(13, 70); if (!clear(x, z)) add(oak(rnd, x, z, 1 + rnd() * 0.6, [0x3f8f3c, 0x4fa044, 0x358236][i % 3])); }
    add(inst(GEO.cone, LM(0xffffff), 900, (o, i) => { const [x, z] = ring(5, 60); o.position.set(x, 0.22, z); o.scale.set(0.06, 0.28 + rnd() * 0.16, 0.06); o.rotation.set(0, 0, (rnd() - 0.5) * 0.4); return [0x4f9a3c, 0x6ab84e, 0x3d8532][i % 3]; }));
    add(inst(GEO.sph, LM(0xffffff), 520, (o, i) => { const [x, z] = ring(4, 55); o.position.set(x, 0.2, z); o.scale.setScalar(0.1 + rnd() * 0.05); o.rotation.set(0, 0, 0); return [0xff5a7a, 0xffd23f, 0xffffff, 0xb28dff, 0xff9a3c][i % 5]; }));
    // fence + barn
    const wood = LM(0x9a7448); add(BX(80, 0.12, 0.12, wood, 0, 1.0, -18), BX(80, 0.12, 0.12, wood, 0, 0.55, -18));
    add(inst(GEO.box, wood, 40, (o, i) => { o.position.set(-39 + i * 2, 0.6, -18); o.scale.set(0.15, 1.2, 0.15); o.rotation.set(0, 0, 0); }));
    const barn = new THREE.Group(); barn.position.set(-26, 0, -34); barn.add(BX(12, 7, 9, LM(0xb8412f), 0, 3.5, 0)); const roof = CY(1, 1, 1, LM(0x5a4a44), 0, 9, 0, 3); roof.geometry = new THREE.CylinderGeometry(4.2, 4.2, 12.6, 3).rotateZ(Math.PI / 2); roof.scale.set(1, 1, 1); roof.rotation.set(0, 0, 0); roof.position.set(0, 7.3, 0); barn.add(roof, BX(3, 4.2, 0.15, LM(0xf2ead8), 0, 2.1, 4.55)); add(barn);
    cl(0xffffff, 40, 9);
  }
  if (k === 'forest') {
    add(groundDisc(ctex(512, 512, (c, w, h) => speckle(c, w, h, '#3f6f3a', ['#2f5a2e', '#4f8a44', '#6a5a3a', '#355f33'], 5200, 3, rnd), 60, 60)));
    const leafs = [0x2d7a3a, 0x3a8a40, 0x256a34, 0x4a9a48];
    for (let i = 0; i < 90; i++) { const [x, z] = ring(10, 85); if (clear(x, z)) continue; add(i % 3 ? pine(rnd, x, z, 1.1 + rnd() * 1.3, leafs[i % 4], false) : oak(rnd, x, z, 1.3 + rnd() * 1.1, leafs[(i + 1) % 4])); }
    for (let i = 0; i < 24; i++) { const [x, z] = ring(8, 40); if (clear(x, z)) continue; const r = mesh(GEO.ico, LM(0x7a7a72), x, 0.25, z); r.scale.set(0.5 + rnd(), 0.4 + rnd() * 0.5, 0.5 + rnd()); r.rotation.y = rnd() * 3; add(r); }
    add(inst(GEO.cone, LM(0xffffff), 800, (o, i) => { const [x, z] = ring(4, 45); o.position.set(x, 0.2, z); o.scale.set(0.09, 0.4, 0.09); o.rotation.set(0, 0, (rnd() - 0.5) * 0.5); return [0x2f6a30, 0x3d8a3e, 0x56a04a][i % 3]; }));
    const log = CY(0.5, 0.5, 5, LM(0x5a4026), -10, 0.5, -6); log.rotation.z = Math.PI / 2; log.rotation.y = 0.4; add(log);
    add(inst(GEO.sph, LM(0xffffff), 60, (o, i) => { const [x, z] = ring(6, 30); o.position.set(x, 0.12, z); o.scale.set(0.16, 0.1, 0.16); o.rotation.set(0, 0, 0); return [0xe8453c, 0xf6f0e0, 0xffa23c][i % 3]; }));
    cl(0xeaf4ee, 44, 5);
  }
  if (k === 'city') {
    const kinds = [
      { wall: '#6f7c8c', dark: '#2a3442', lit: ['#ffe9a8', '#ffd47a', '#bfe3ff'], litP: 0.4 }, { wall: '#8a7f76', dark: '#33353c', lit: ['#ffe2a0', '#fff0c4'], litP: 0.35 },
      { wall: '#4f6279', dark: '#1d2736', lit: ['#9ad8ff', '#ffe9a8', '#ffffff'], litP: 0.5 }, { wall: '#a36a52', dark: '#3a2c2a', lit: ['#ffd98a', '#ffe9b8'], litP: 0.4 },
    ];
    const bt = kinds.map((kd, i) => buildingTex(kd, 5 + i));
    add(groundDisc(ctex(256, 256, (c, w, h) => speckle(c, w, h, '#6f7378', ['#5f6368', '#7f8388', '#575a60'], 1500, 2, rnd), 80, 80)));
    const road = mesh(new THREE.PlaneGeometry(500, 18).rotateX(-Math.PI / 2), TM(ctex(256, 256, (c, w, h) => speckle(c, w, h, '#3b3e45', ['#2e3036', '#4b4e56', '#565961'], 1800, 2, rnd), 110, 3)), 0, 0.03, -1); add(road);
    const walk = TM(ctex(128, 128, (c, w, h) => { speckle(c, w, h, '#b4b2ac', ['#a09e98', '#c6c4bd'], 300, 2, rnd); c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h); }, 250, 2));
    for (const z of [-13.2, 11.2]) { const s = mesh(new THREE.PlaneGeometry(500, 5).rotateX(-Math.PI / 2), walk, 0, 0.14, z); add(s); add(BX(500, 0.16, 0.3, LM(0x9a9890), 0, 0.08, z + (z < 0 ? 2.6 : -2.6))); }
    add(inst(GEO.box, LM(0xf4f4f0), 90, (o, i) => { o.position.set(-180 + i * 4, 0.045, -1); o.scale.set(2.2, 0.02, 0.28); o.rotation.set(0, 0, 0); }));
    add(BX(500, 0.02, 0.2, LM(0xe8b830), 0, 0.045, -9.4), BX(500, 0.02, 0.2, LM(0xe8b830), 0, 0.045, 7.4));
    // buildings: two rows, tall skyline behind
    for (const side of [-1, 1]) {
      let x = -150; while (x < 150) {
        const bw = 9 + rnd() * 8, bh = (side < 0 ? 22 : 18) + rnd() * 40, bd = 12 + rnd() * 6, z = side * (24 + bd / 2 + rnd() * 5);
        const t = bt[(rnd() * 4) | 0].clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round(bw / 6.5)), Math.max(1, Math.round(bh / 15)));
        add(BX(bw, bh, bd, TM(t), x + bw / 2, bh / 2, z));
        add(BX(bw + 0.5, 0.7, bd + 0.5, LM(0x56595f), x + bw / 2, bh + 0.35, z));
        if (rnd() < 0.5) add(CY(1.3, 1.3, 2.6, LM(0x7a5a3a), x + bw / 2 + 1, bh + 2, z), BX(2, 1.4, 2, LM(0x6a6e74), x + bw / 2 - 2, bh + 1.4, z + 1));
        x += bw + 1.5 + rnd() * 2.5;
      }
    }
    for (let i = 0; i < 26; i++) { const [x, z] = ring(120, 190); const bh = 40 + rnd() * 70; add(BX(10 + rnd() * 8, bh, 10 + rnd() * 8, LM([0x8b99ab, 0x9aa7b8, 0x7d8b9d][i % 3]), x, bh / 2, z)); }
    // lamps, trees, cars
    const lampM = LM(0x3a3d44), glow = EM(0xfff2c0);
    for (let x = -96; x <= 96; x += 16) { const l = new THREE.Group(); l.position.set(x, 0, -11.2); l.add(CY(0.1, 0.12, 6.4, lampM, 0, 3.2, 0), BX(1.6, 0.1, 0.1, lampM, 0.7, 6.3, 0), BX(0.6, 0.18, 0.4, glow, 1.4, 6.2, 0)); add(l); }
    for (let x = -88; x <= 88; x += 16) add(oak(rnd, x, -13.6, 0.8, 0x4a9a48));
    const carCols = [0xc0392b, 0x2d6cdf, 0xf1c40f, 0xe8e8e8, 0x27ae60, 0x2c3e50];
    for (let i = 0; i < 9; i++) { const c = new THREE.Group(), cc = LM(carCols[i % 6]); c.add(BX(4.2, 0.9, 1.9, cc, 0, 0.75, 0), BX(2.2, 0.8, 1.7, LM(0x9bc8e8), -0.2, 1.5, 0), CY(0.38, 0.38, 0.3, LM(0x1b1b1b), 1.3, 0.38, 0.95), CY(0.38, 0.38, 0.3, LM(0x1b1b1b), -1.3, 0.38, 0.95), CY(0.38, 0.38, 0.3, LM(0x1b1b1b), 1.3, 0.38, -0.95), CY(0.38, 0.38, 0.3, LM(0x1b1b1b), -1.3, 0.38, -0.95)); c.children.slice(2).forEach((w) => { w.rotation.x = Math.PI / 2; }); c.position.set(-70 + i * 17 + rnd() * 6, 0, -8.2); add(c); }
    cl(0xffffff, 55, 8);
  }
  if (k === 'frozen') {
    add(groundDisc(ctex(512, 512, (c, w, h) => { speckle(c, w, h, '#eef6fb', ['#dcebf6', '#ffffff', '#cfe3f2'], 3500, 3, rnd); c.fillStyle = '#fff'; for (let i = 0; i < 220; i++) c.fillRect(rnd() * w, rnd() * h, 2, 2); }, 60, 60)));
    for (let i = 0; i < 14; i++) { const [x, z] = ring(90, 150), r = 22 + rnd() * 26, h = 36 + rnd() * 40; add(CN(r, h, LM(0xa9c7de), x, h / 2 - 1, z, new THREE.ConeGeometry(1, 1, 7)), CN(r * 0.36, h * 0.38, LM(0xffffff), x, h * 0.81 - 1, z, new THREE.ConeGeometry(1, 1, 7))); }
    for (let i = 0; i < 46; i++) { const [x, z] = ring(12, 70); if (clear(x, z)) continue; add(pine(rnd, x, z, 0.9 + rnd() * 1.1, 0x2d6a4a, true)); }
    const ice = new THREE.MeshLambertMaterial({ color: 0x9fdcf5, emissive: 0x2a6a90, transparent: true, opacity: 0.88 });
    for (let c = 0; c < 9; c++) { const [cx, cz] = ring(11, 45); if (clear(cx, cz)) continue; for (let j = 0; j < 5; j++) { const h = 1.5 + rnd() * 3.6; const m = CN(0.5 + rnd() * 0.5, h, ice, cx + (rnd() - 0.5) * 2.4, h / 2, cz + (rnd() - 0.5) * 2.4, GEO.cone5); m.rotation.z = (rnd() - 0.5) * 0.5; add(m); } }
    add(inst(GEO.ico, LM(0xf6fbff), 40, (o) => { const [x, z] = ring(6, 40); o.position.set(x, 0.1, z); o.scale.set(0.8 + rnd() * 1.4, 0.3 + rnd() * 0.5, 0.8 + rnd() * 1.4); o.rotation.set(0, rnd() * 3, 0); }));
    const N = 1400, pos = new Float32Array(N * 3); for (let i = 0; i < N; i++) { pos[i * 3] = (rnd() - 0.5) * 60; pos[i * 3 + 1] = rnd() * 22; pos[i * 3 + 2] = -30 + rnd() * 50; }
    const snow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 0.14, transparent: true, opacity: 0.9, depthWrite: false })); snow.frustumCulled = false; add(snow);
    ticks.push((t, dt) => { const p = snow.geometry.attributes.position.array; for (let i = 0; i < N; i++) { p[i * 3 + 1] -= dt * 1.6; p[i * 3] += Math.sin(t + i) * dt * 0.25; if (p[i * 3 + 1] < 0) p[i * 3 + 1] += 22; } snow.geometry.attributes.position.needsUpdate = true; });
    cl(0xdfe9f2, 46, 6);
  }
  if (k === 'desert') {
    add(groundDisc(ctex(512, 512, (c, w, h) => { speckle(c, w, h, '#e0b872', ['#d2a560', '#ecc98a', '#c89a56'], 4500, 3, rnd); c.strokeStyle = 'rgba(160,110,50,.18)'; c.lineWidth = 3; for (let y = 0; y < h; y += 20) { c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= w; x += 32) c.lineTo(x, y + Math.sin(x / 40 + y) * 5); c.stroke(); } }, 50, 50)));
    for (let i = 0; i < 18; i++) { const [x, z] = ring(40, 130); const d = SP(14 + rnd() * 20, LM([0xdcb070, 0xd2a262, 0xe6c07e][i % 3]), x, -2, z, 0.3 + rnd() * 0.2); add(d); }
    const bandT = ctex(64, 128, (c, w, h) => { const cols = ['#b4623a', '#c97a4a', '#a4502e', '#d68e5a', '#9a4a2a']; for (let y = 0; y < h; y += 12) { c.fillStyle = cols[(y / 12) % cols.length | 0]; c.fillRect(0, y, w, 12); } }, 4, 1);
    for (let i = 0; i < 7; i++) { const a = 3.4 + i * 0.42 + rnd() * 0.2, r = 110 + rnd() * 50, h = 28 + rnd() * 34; add(mesh(new THREE.CylinderGeometry(10 + rnd() * 8, 14 + rnd() * 10, h, 12), TM(bandT), Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r)); }
    const cactus = LM(0x4f8a46); for (let i = 0; i < 16; i++) { const [x, z] = ring(12, 60); if (clear(x, z)) continue; const c = new THREE.Group(), s = 0.8 + rnd() * 0.8; c.position.set(x, 0, z); c.add(CY(0.35 * s, 0.35 * s, 3.2 * s, cactus, 0, 1.6 * s, 0)); const a1 = CY(0.22 * s, 0.22 * s, 1.1 * s, cactus, 0.7 * s, 2.0 * s, 0); a1.rotation.z = 0.5; const a2 = CY(0.22 * s, 0.22 * s, 1.0 * s, cactus, -0.65 * s, 1.6 * s, 0); a2.rotation.z = -0.5; c.add(a1, a2, SP(0.35 * s, cactus, 0, 3.2 * s, 0)); add(c); }
    for (let i = 0; i < 34; i++) { const [x, z] = ring(8, 55); const r = mesh(GEO.ico, LM(0xa88a62), x, 0.3, z); r.scale.set(0.4 + rnd() * 1.1, 0.3 + rnd() * 0.6, 0.4 + rnd() * 1.1); r.rotation.y = rnd() * 3; add(r); }
    cl(0xfff0dc, 50, 4);
  }
  if (k === 'space') {
    const N = 1600, p = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const th = rnd() * 6.283, ph = Math.acos(2 * rnd() - 1), r = 200 + rnd() * 60; p[i * 3] = r * Math.sin(ph) * Math.cos(th); p[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.8 - 20; p[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th); }
    add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, fog: false })));
    const neb = (col, x, y, z, s) => { const t = ctex(128, 128, (c, w, h) => { const gr = c.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, col + 'aa'); gr.addColorStop(1, col + '00'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); sp.position.set(x, y, z); sp.scale.set(s, s * 0.6, 1); add(sp); };
    neb('#8a3cff', -60, 40, -150, 160); neb('#2a8cff', 70, 30, -170, 150); neb('#ff4aa0', 10, 60, -190, 120); neb('#3affd0', -130, 20, -120, 90);
    const plT = ctex(256, 128, (c, w, h) => { for (let y = 0; y < h; y += 8) { c.fillStyle = ['#d98a4a', '#e8b27a', '#b8643a', '#f0c89a'][(y / 8 + (rnd() * 2 | 0)) % 4]; c.fillRect(0, y, w, 8); } }, 1, 1);
    const planet = mesh(new THREE.SphereGeometry(26, 40, 28), TM(plT), -60, 26, -130); add(planet);
    const rg = mesh(new THREE.TorusGeometry(42, 1.6, 2, 80), LM(0xe8d2a8, { transparent: true, opacity: 0.8 }), -60, 26, -130); rg.rotation.x = 1.25; rg.scale.z = 0.12; add(rg);
    add(SP(7, LM(0x8aa0d8), 50, 22, -110), SP(4, LM(0xd8c0b0), 28, 40, -150));
    for (let i = 0; i < 22; i++) { const [x, z] = ring(16, 70); const m = mesh(GEO.ico, LM(0x5b4a86, { emissive: 0x1a1236 }), x, -2 + rnd() * 18, z - 10); m.scale.set(0.8 + rnd() * 2.4, 0.8 + rnd() * 2, 0.8 + rnd() * 2.4); m.rotation.set(rnd() * 3, rnd() * 3, 0); add(m); ticks.push((t) => { m.rotation.y += 0.002; }); }
    const platT = ctex(256, 256, (c, w, h) => { c.fillStyle = '#1b1840'; c.fillRect(0, 0, w, h); c.strokeStyle = '#5ae0ff'; c.lineWidth = 3; c.globalAlpha = 0.7; for (let i = 0; i <= 8; i++) { c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke(); } }, 7, 7);
    add(mesh(new THREE.CylinderGeometry(15, 13, 1.2, 48), TM(platT, { emissive: 0x101860 }), 0, -0.6, -2), mesh(new THREE.TorusGeometry(15, 0.16, 6, 64).rotateX(Math.PI / 2), EM(0x5ae0ff), 0, 0.02, -2));
    add(mesh(new THREE.CylinderGeometry(10, 2, 14, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x3a60ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide }), 0, -8, -2));
  }
  if (k === 'lab') {
    const floorT = ctex(256, 256, (c, w, h) => { c.fillStyle = '#26344a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3d5578'; c.lineWidth = 3; c.strokeRect(0, 0, w, h); c.strokeStyle = 'rgba(117,197,222,.35)'; c.lineWidth = 2; c.strokeRect(24, 24, w - 48, h - 48); speckle(c, w, h, 'rgba(0,0,0,0)', ['#1e2a3e', '#34455f'], 300, 2, rnd); }, 60, 60);
    const fl = groundDisc(floorT, 160); add(fl);
    const wallT = ctex(256, 256, (c, w, h) => { c.fillStyle = '#2c3d58'; c.fillRect(0, 0, w, h); c.strokeStyle = '#4a6288'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4); c.fillStyle = '#1f2c42'; c.fillRect(16, 16, w - 32, h - 32); c.fillStyle = '#75c5de'; c.globalAlpha = 0.55; c.fillRect(16, h / 2 - 2, w - 32, 4); }, 12, 2);
    add(BX(160, 22, 1, TM(wallT), 0, 11, -22), BX(1, 22, 90, TM(wallT), -45, 11, 0), BX(1, 22, 90, TM(wallT), 45, 11, 0), BX(160, 1, 90, LM(0x1a2436), 0, 22, 0));
    for (let i = 0; i < 9; i++) { const lamp = BX(7, 0.3, 1.4, EM(0xeaf6ff), -36 + i * 9, 21.5, -6 + (i % 2) * 8); add(lamp); }
    for (let i = 0; i < 9; i++) { const x = -34 + i * 8.5, h = 5 + (i % 3); const tank = new THREE.Group(); tank.position.set(x, 0, -19.5); tank.add(CY(1.6, 1.6, 0.5, LM(0x3a4a66), 0, 0.25, 0, 14), CY(1.5, 1.5, h, new THREE.MeshLambertMaterial({ color: 0x9fe6ff, emissive: 0x2a8ab0, transparent: true, opacity: 0.45 }), 0, h / 2 + 0.5, 0, 14), CY(1.6, 1.6, 0.5, LM(0x3a4a66), 0, h + 0.8, 0, 14), CY(0.9, 0.9, h * 0.8, EM(0x4af0d0, { transparent: true, opacity: 0.8 }), 0, h * 0.4 + 0.5, 0, 12)); add(tank); ticks.push((t) => { tank.children[3].scale.y = (h * 0.8) * (0.9 + 0.1 * Math.sin(t * 1.5 + i)); }); }
    const scrT = ctex(128, 64, (c, w, h) => { c.fillStyle = '#06222c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#5ae0ff'; c.beginPath(); for (let x = 0; x < w; x += 4) c.lineTo(x, 32 + Math.sin(x / 8) * 14 * rnd()); c.stroke(); c.fillStyle = '#5ae0ff'; for (let i = 0; i < 6; i++) c.fillRect(8, 6 + i * 9, 20 + rnd() * 50, 4); });
    for (let i = 0; i < 6; i++) { const x = -30 + i * 12, c = new THREE.Group(); c.position.set(x + (i % 2) * 3, 0, -13.5 - (i % 2)); c.add(BX(4, 1.2, 1.6, LM(0x3a4a66), 0, 0.6, 0), BX(3.6, 1.4, 0.2, new THREE.MeshBasicMaterial({ map: scrT }), 0, 1.9, -0.5)); c.children[1].rotation.x = -0.25; add(c); }
    for (let i = 0; i < 4; i++) { const p = CY(0.35, 0.35, 120, LM(0x5a6a88), 0, 15 + i * 1.8, -20 + i * 0.3); p.rotation.z = Math.PI / 2; add(p); }
  }
  if (k === 'arena') {
    const sandT = ctex(512, 512, (c, w, h) => speckle(c, w, h, '#d6b47e', ['#c89f68', '#e4c895', '#b88e58'], 4000, 3, rnd), 30, 30);
    add(groundDisc(sandT, 140));
    const stoneT = ctex(256, 256, (c, w, h) => { speckle(c, w, h, '#9c8a76', ['#8a7866', '#b09c86', '#7e6c5a'], 700, 3, rnd); c.strokeStyle = 'rgba(40,28,20,.5)'; c.lineWidth = 3; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(0, i * 64); c.lineTo(w, i * 64); c.stroke(); c.beginPath(); c.moveTo(i * 64 + (i % 2) * 32, 0); c.lineTo(i * 64 + (i % 2) * 32, h); c.stroke(); } }, 6, 6);
    add(mesh(new THREE.CircleGeometry(15, 64).rotateX(-Math.PI / 2), TM(stoneT), 0, 0.03, 0), mesh(new THREE.RingGeometry(14.2, 15, 64).rotateX(-Math.PI / 2), EM(0xffb347), 0, 0.06, 0), mesh(new THREE.RingGeometry(5.8, 6.1, 64).rotateX(-Math.PI / 2), EM(0xff9a3c), 0, 0.06, 0));
    const wallT = ctex(256, 256, (c, w, h) => { speckle(c, w, h, '#a8957e', ['#94816a', '#bca78e'], 900, 3, rnd); c.fillStyle = '#2a1d16'; for (let i = 0; i < 2; i++) { const x = 20 + i * 128; c.beginPath(); c.moveTo(x, h); c.lineTo(x, 130); c.arc(x + 44, 130, 44, Math.PI, 0); c.lineTo(x + 88, h); c.fill(); } c.strokeStyle = 'rgba(40,28,20,.4)'; c.lineWidth = 2; for (let y = 0; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }, 22, 1);
    add(mesh(new THREE.CylinderGeometry(34, 34, 13, 64, 1, true), TM(wallT, { side: THREE.DoubleSide }), 0, 6.5, 0));
    const crowdT = ctex(256, 64, (c, w, h) => { c.fillStyle = '#5a4636'; c.fillRect(0, 0, w, h); const cols = ['#e8453c', '#f1c40f', '#2d6cdf', '#27ae60', '#f6f0e0', '#9b59b6']; for (let i = 0; i < 260; i++) { c.fillStyle = cols[(rnd() * 6) | 0]; c.fillRect(rnd() * w, rnd() * h, 5, 7); c.fillStyle = '#f0c8a0'; } }, 30, 1);
    for (let t2 = 0; t2 < 3; t2++) add(mesh(new THREE.CylinderGeometry(35 + t2 * 3.2, 34 + t2 * 3.2, 3, 64, 1, true), TM(crowdT, { side: THREE.DoubleSide }), 0, 14.5 + t2 * 3, 0), mesh(new THREE.CylinderGeometry(35 + t2 * 3.2, 35 + t2 * 3.2, 0.5, 64), LM(0x8a7664), 0, 13 + t2 * 3, 0));
    for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283, x = Math.cos(a) * 31, z = Math.sin(a) * 31; const col = new THREE.Group(); col.position.set(x, 0, z); col.add(CY(1.1, 1.3, 10, LM(0xb8a48c), 0, 5, 0, 14), BX(3, 0.6, 3, LM(0xa08c74), 0, 10.2, 0)); add(col); const fl2 = CN(0.45, 1.5, EM(0xff8a2a), Math.cos(a) * 29, 5.6, Math.sin(a) * 29); const pole = CY(0.08, 0.08, 4.8, LM(0x3a2a20), Math.cos(a) * 29, 2.4, Math.sin(a) * 29); add(pole, fl2); ticks.push((t) => { fl2.scale.y = 1.5 * (0.85 + 0.2 * Math.sin(t * 9 + i)); }); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283 + 0.4, x = Math.cos(a) * 29.8, z = Math.sin(a) * 29.8; const b = BX(3, 7, 0.1, LM([0xb02a2a, 0x1f4aa0][i % 2]), x, 7, z); b.lookAt(0, 7, 0); add(b); }
    cl(0xffd8b0, 70, 4);
  }
  g.traverse((m) => { if (m.isMesh) m.receiveShadow = true; });
  return g;
}
let curEnv = null;
function setEnv(k) {
  if (!ENV[k]) k = 'meadow';
  if (curEnv && curEnv.k === k) return;
  if (curEnv) scene.remove(curEnv.g);
  const e = ENV[k]; curEnv = { k, g: (envCache[k] ||= buildEnv(k)) }; scene.add(curEnv.g);
  sky.top.setHex(e.top); sky.hor.setHex(e.hor); sky.sunCol.setHex(e.sun); sky.sunK.value = e.sunK;
  scene.fog = new THREE.Fog(e.fog, e.fogN, e.fogF);
  hemi.intensity = e.hemi[0]; hemi.color.setHex(e.hemi[1]); hemi.groundColor.setHex(e.hemi[2]); sun.intensity = e.sunI; sun.color.setHex(e.sunC);
}
let envT = 0;
function envTick(dt) { envT += dt; if (curEnv) for (const f of curEnv.g.userData.ticks) f(envT, dt); }

/* =============================================================================== audio (small procedural bed + hits) */
let ac = null, master = null, recDest = null, nextNote = 0;
function audioInit() {
  if (ac) { ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); recDest = ac.createMediaStreamDestination(); master.connect(recDest); } catch (e) { ac = null; }
}
function tone(f, d, type = 'sine', v = 0.05) { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.05); }
function noise(d, f0, v, type = 'lowpass') { if (!ac) return; const t = ac.currentTime, n = Math.floor(ac.sampleRate * d), b = ac.createBuffer(1, n, ac.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(); f.type = type; f.frequency.value = f0; g.gain.value = v; s.buffer = b; s.connect(f); f.connect(g); g.connect(master); s.start(t); }
function hit(v = 0.22) { noise(0.16, 900, v); tone(70, 0.2, 'sine', v * 0.7); }
function whoosh() { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.7); }
function zap(color = 0) { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(90, t + 1.1); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2); o.connect(g); g.connect(master); o.start(t); o.stop(t + 1.3); noise(1.0, 1800, 0.08, 'bandpass'); }
function jetSfx() { noise(2.2, 500, 0.16); tone(95, 1.8, 'sawtooth', 0.04); }
const SCALES = { frozen: [392, 466, 587, 698], space: [330, 392, 494, 587], arena: [196, 233, 294, 349], lab: [262, 311, 392, 466], default: [262, 330, 392, 523] };
function music(dt, locKey, intense) {
  if (!ac) return; nextNote -= dt; if (nextNote > 0) return;
  const sc = SCALES[locKey] || SCALES.default; nextNote = intense ? 0.2 : 0.5;
  tone(sc[(Math.random() * sc.length) | 0] / (intense ? 2 : 1), intense ? 0.25 : 0.9, intense ? 'sawtooth' : 'triangle', intense ? 0.03 : 0.04);
  if (intense && Math.random() < 0.5) tone(55, 0.2, 'sine', 0.08);
}

/* =============================================================================== powers (chosen from the character) */
const POWERS = [
  [/iron/i, { kind: 'jet', color: 0x9fecff, core: 0xffffff, flame: 0xffa040 }],
  [/spider/i, { kind: 'web', color: 0xffffff, core: 0xffffff }],
  [/goku|saiyan|dragon/i, { kind: 'beam', color: 0x3aa8ff, core: 0xffffff }],
  [/ben/i, { kind: 'beam', color: 0x3dff3d, core: 0xe8ffe8 }],
  [/diamond/i, { kind: 'wave', color: 0xa8fff0, core: 0xffffff }],
  [/horrid|henry/i, { kind: 'bolt', color: 0xff7ac8, core: 0xffe0f2 }],
  [/parasite/i, { kind: 'beam', color: 0xb04aff, core: 0xf0d8ff }],
  [/skeleton/i, { kind: 'bolt', color: 0x9affd8, core: 0xffffff }],
  [/blue/i, { kind: 'beam', color: 0x4ad8ff, core: 0xe0f8ff }],
  [/desert|trooper/i, { kind: 'beam', color: 0xffc83a, core: 0xfff4c8 }],
  [/cyber/i, { kind: 'beam', color: 0xff3030, core: 0xffd0d0 }],
  [/plasma/i, { kind: 'beam', color: 0xff3ad0, core: 0xffe0f8 }],
  [/clown/i, { kind: 'bolt', color: 0xff5a5a, core: 0xfff060 }],
  [/street/i, { kind: 'wave', color: 0xff9a3a, core: 0xffe8c8 }],
  [/hulk/i, { kind: 'wave', color: 0xc8ff3a, core: 0xf4ffd0 }],
  [/demon|horned|fire|flame/i, { kind: 'bolt', color: 0xff7a1a, core: 0xffe08a }],
  [/blade|mutant|toxic/i, { kind: 'wave', color: 0xff3a5a, core: 0xffd8de }],
  [/kung|master|warrior|guardian|monk/i, { kind: 'wave', color: 0xffcf4a, core: 0xfff6d0 }],
  [/bot|robot|mech/i, { kind: 'beam', color: 0x4ad8ff, core: 0xe0f8ff }],
];
const FALLBACK = [{ kind: 'beam', color: 0x4aff9a, core: 0xe0fff0 }, { kind: 'bolt', color: 0xb06aff, core: 0xf0e0ff }, { kind: 'wave', color: 0xff6aa0, core: 0xffe0ec }];
function powerOf(c) { const n = c.name || c.id; for (const [re, p] of POWERS) if (re.test(n)) return p; let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return FALLBACK[h % 3]; }

const YAX = new THREE.Vector3(0, 1, 0), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const addM = (color, o = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, ...o });
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), CONE = new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0), SPH = new THREE.SphereGeometry(1, 16, 12);
function seg(m, a, b, r) { _c.subVectors(b, a); const len = _c.length(); m.position.copy(a).addScaledVector(_c, 0.5); m.quaternion.setFromUnitVectors(YAX, _c.multiplyScalar(1 / Math.max(len, 1e-4))); m.scale.set(r, len, r); m.visible = true; }
function dirMesh(m, pos, dir, len, r) { m.position.copy(pos); m.quaternion.setFromUnitVectors(YAX, dir); m.scale.set(r, len, r); m.visible = true; }
function blob(m, pos, r, op) { m.position.copy(pos); m.scale.setScalar(Math.max(r, 0.001)); m.material.opacity = op; m.visible = r > 0.01 && op > 0.01; }
function makeFx() {
  const f = { all: [] }, mk = (geo, color, o) => { const m = new THREE.Mesh(geo, addM(color, o)); m.visible = false; m.frustumCulled = false; fxGroup.add(m); f.all.push(m); return m; };
  f.beam = mk(CYL, 0xffffff); f.core = mk(CYL, 0xffffff); f.gA = mk(SPH, 0xffffff); f.gAc = mk(SPH, 0xffffff); f.gB = mk(SPH, 0xffffff); f.gBc = mk(SPH, 0xffffff); f.proj = mk(SPH, 0xffffff); f.projc = mk(SPH, 0xffffff);
  f.ring = mk(new THREE.TorusGeometry(1, 0.07, 6, 40).rotateX(Math.PI / 2), 0xffffff); f.wave = mk(new THREE.TorusGeometry(1, 0.1, 6, 30, Math.PI * 0.8), 0xffffff, { side: THREE.DoubleSide });
  f.webs = [0, 1, 2, 3].map(() => mk(CYL, 0xffffff)); f.spark = mk(new THREE.OctahedronGeometry(1, 0), 0xffe680); f.spark2 = mk(new THREE.OctahedronGeometry(1, 0), 0xffffff); f.dust = mk(new THREE.TorusGeometry(1, 0.1, 5, 30).rotateX(Math.PI / 2), 0xe8e0d0);
  f.flames = [0, 1, 2, 3].map(() => ({ o: mk(CONE, 0xffa040, { blending: THREE.NormalBlending }), i: mk(CONE, 0xffffff, { blending: THREE.NormalBlending }) })); f.aura = mk(SPH, 0xffffff); f.webAnchor = mk(SPH, 0xffffff);
  const N = 70; f.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.025, 0.025), addM(0xffffff, { opacity: 0.55 }), N); f.streaks.visible = false; f.streaks.frustumCulled = false;
  const o = new THREE.Object3D(); for (let i = 0; i < N; i++) { o.position.set((Math.random() - 0.5) * 80, 0.5 + Math.random() * 7, -4 - Math.random() * 12 + (Math.random() < 0.3 ? 8 : 0)); o.scale.set(3 + Math.random() * 6, 1, 1); o.updateMatrix(); f.streaks.setMatrixAt(i, o.matrix); } fxGroup.add(f.streaks);
  return f;
}
function fxOff() { if (!stage || !stage.fx) return; for (const m of stage.fx.all) m.visible = false; stage.fx.streaks.visible = false; }
const tint = (m, c) => m.material.color.setHex(c);

/** one power sequence. a = source hand position, b = target chest, k = 0..1 across the whole sequence (0..0.3 charge, then fire) */
function firePower(pw, a, b, k) {
  const f = stage.fx, ch = clamp(k / 0.3, 0, 1), fi = clamp((k - 0.3) / 0.7, 0, 1), fl = 0.85 + Math.random() * 0.3;
  if (k < 0.3) { tint(f.gA, pw.color); tint(f.gAc, pw.core); blob(f.gA, a, 0.12 + ch * 0.38, 0.55); blob(f.gAc, a, 0.06 + ch * 0.2, 0.95); return; }
  if (pw.kind === 'beam' || pw.kind === 'jet') {
    const w = Math.sin(Math.min(1, fi * 1.05) * Math.PI) ** 0.5 * 0.3 * fl + 0.03;
    tint(f.beam, pw.color); tint(f.core, pw.core); f.beam.material.opacity = 0.55; f.core.material.opacity = 0.95; seg(f.beam, a, b, w); seg(f.core, a, b, w * 0.45);
    tint(f.gA, pw.color); tint(f.gAc, pw.core); blob(f.gA, a, 0.45 * fl, 0.6); blob(f.gAc, a, 0.22, 0.95);
    tint(f.gB, pw.color); tint(f.gBc, pw.core); blob(f.gB, b, (0.7 + fi * 0.5) * fl, 0.55); blob(f.gBc, b, 0.32 * fl, 0.9);
  } else if (pw.kind === 'bolt') {
    const u = clamp(fi / 0.55, 0, 1), p = _b.lerpVectors(a, b, u);
    if (u < 1) { tint(f.proj, pw.color); tint(f.projc, pw.core); blob(f.proj, p, 0.42, 0.75); blob(f.projc, p, 0.22, 1); tint(f.beam, pw.color); f.beam.material.opacity = 0.35; seg(f.beam, a, p, 0.12); }
    else { const e = (fi - 0.55) / 0.45; tint(f.gB, pw.color); tint(f.gBc, pw.core); blob(f.gB, b, 0.5 + e * 1.4, 0.85 * (1 - e)); blob(f.gBc, b, 0.35 * (1 - e), 1); }
  } else if (pw.kind === 'wave') {
    const u = clamp(fi / 0.55, 0, 1), p = _b.lerpVectors(a, b, u); tint(f.wave, pw.color); f.wave.material.opacity = u < 1 ? 0.95 : 0; f.wave.position.copy(p); f.wave.scale.set(0.6 + u * 0.7, 0.6 + u * 0.7, 0.6 + u * 0.7); f.wave.rotation.set(0, Math.PI / 2 + (b.x > a.x ? 0 : Math.PI), Math.PI / 2 - 0.4); f.wave.visible = u < 1;
    tint(f.gA, pw.color); blob(f.gA, a, 0.4, 0.5 * (1 - u));
    if (u >= 1) { const e = (fi - 0.55) / 0.45; tint(f.gB, pw.color); tint(f.gBc, pw.core); blob(f.gB, b, 0.5 + e * 1.4, 0.85 * (1 - e)); blob(f.gBc, b, 0.35 * (1 - e), 1); }
  } else if (pw.kind === 'web') {
    for (let i = 0; i < 3; i++) { _c.set(0, (i - 1) * 0.25 + Math.sin(i + fi * 9) * 0.03, (i - 1) * 0.3); const m = f.webs[i]; tint(m, 0xffffff); m.material.opacity = 0.9; seg(m, a, _a.copy(b).add(_c), 0.022); }
    tint(f.gB, 0xffffff); blob(f.gB, b, 0.6, 0.35);
  }
  if (pw.kind !== 'web' && fi > 0.5 && fi < 0.7) { /* ground impact ring */ }
}

/* =============================================================================== poses */
const sw2 = (a, l) => [l, -Math.cos(a), Math.sin(a)];
const GUARD = { lUp: sw2(0.35, 0.14), lLeg: sw2(0.05, 0.1), rUp: sw2(-0.3, -0.16), rLeg: sw2(-0.6, -0.1), lArm: [0.12, -0.35, 0.6], lFore: [0.05, 0.95, 0.35], rArm: [-0.18, -0.45, 0.55], rFore: [-0.05, 0.9, 0.4], hips: [0, 1, 0], spine: [0, 1, 0.08], spine1: [0, 1, 0.08], spine2: [0, 1, 0.06], neck: [0, 1, 0.03] };
const mixD = (A, B, w) => { const o = {}; for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) { const a = A[k] || B[k], b = B[k] || A[k]; o[k] = [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w]; } return o; };
const pk = (p) => Math.sin(clamp(p, 0, 1) * Math.PI);          // 0 -> 1 (at p = .5) -> 0
const POSE = {
  guard: () => GUARD,
  jab: (p) => mixD(GUARD, { lArm: [0.05, 0.3, 0.95], lFore: [0.03, 0.28, 1], spine: [-0.1, 1, 0.14], spine1: [-0.1, 1, 0.14], spine2: [-0.08, 1, 0.12], lUp: sw2(0.5, 0.14), rUp: sw2(-0.4, -0.16) }, pk(p)),
  cross: (p) => mixD(GUARD, { rArm: [-0.05, 0.3, 0.95], rFore: [-0.03, 0.28, 1], hips: [0.18, 1, 0], spine: [0.22, 1, 0.1], spine1: [0.2, 1, 0.1], spine2: [0.18, 1, 0.1], lUp: sw2(0.55, 0.14), lLeg: sw2(0.0, 0.1), rUp: sw2(-0.5, -0.16), rLeg: sw2(-0.6, -0.1), lArm: [0.18, -0.2, 0.55], lFore: [0.1, 1, 0.2] }, pk(p)),
  hook: (p) => mixD(GUARD, { rArm: [-0.95, 0.3, 0.3], rFore: [0.35, 0.25, 0.9], hips: [0.25, 1, 0], spine: [0.34, 1, 0.05], spine1: [0.3, 1, 0.05], spine2: [0.28, 1, 0.05], lUp: sw2(0.5, 0.14), rUp: sw2(-0.45, -0.16) }, pk(p)),
  uppercut: (p) => { const w = clamp(p * 2, 0, 1), s = clamp(p * 2 - 1, 0, 1); return mixD(GUARD, mixD({ rArm: [-0.15, -0.9, 0.25], rFore: [-0.05, -0.4, 0.9], spine: [0.1, 1, 0.2], spine1: [0.1, 1, 0.2], lUp: sw2(0.55, 0.16), lLeg: sw2(0.45, 0.12), rUp: sw2(-0.35, -0.16) }, { rArm: [-0.2, 0.55, 0.75], rFore: [-0.02, 1, 0.25], spine: [0.15, 1, -0.05], spine1: [0.12, 1, -0.05], lUp: sw2(0.35, 0.14), lLeg: sw2(0.0, 0.1), rUp: sw2(-0.15, -0.16), rLeg: sw2(-0.2, -0.1) }, s), pk(p) * 0 + Math.sin(Math.min(1, p / 0.9) * Math.PI * 0.95) ** 0.6); },
  kick: (p) => { const e = pk(p), ch = clamp(e * 2, 0, 1), ex = clamp(e * 2 - 1, 0, 1); return mixD(GUARD, { lUp: sw2(0.3 + 1.05 * ch, 0.1), lLeg: sw2(-0.2 + 1.55 * ex, 0.08), rUp: sw2(-0.1, -0.12), rLeg: sw2(-0.2, -0.1), lArm: [0.7, 0.05, 0.15], lFore: [0.4, 0.1, 0.2], rArm: [-0.55, 0.3, 0.35], rFore: [-0.3, 0.5, 0.4], spine: [0, 1, -0.2], spine1: [0, 1, -0.2], spine2: [0, 1, -0.15] }, Math.min(1, e * 1.6)); },
  block: (w) => mixD(GUARD, { lArm: [0.1, -0.15, 0.7], lFore: [-0.35, 0.9, 0.25], rArm: [-0.1, -0.15, 0.7], rFore: [0.35, 0.9, 0.25], spine: [0, 1, 0.18], spine1: [0, 1, 0.18], spine2: [0, 1, 0.15], neck: [0, 1, 0.2] }, w),
  hit: (w) => mixD(GUARD, { lArm: [0.85, 0.2, -0.25], lFore: [0.9, 0.1, -0.2], rArm: [-0.85, 0.25, -0.2], rFore: [-0.9, 0.1, -0.2], spine: [0, 1, -0.32], spine1: [0, 1, -0.3], spine2: [0, 1, -0.25], neck: [0, 1, -0.35], lUp: sw2(0.45, 0.14), rUp: sw2(-0.4, -0.16), lLeg: sw2(0.2, 0.1), rLeg: sw2(-0.2, -0.1) }, w),
  charge: (w = 1) => mixD(GUARD, { lArm: [0.35, 0.1, 0.9], lFore: [0.15, 0.15, 1], rArm: [-0.35, 0.1, 0.9], rFore: [-0.15, 0.15, 1], lUp: sw2(0.25, 0.22), lLeg: sw2(-0.2, 0.18), rUp: sw2(-0.25, -0.22), rLeg: sw2(-0.6, -0.18), spine: [0, 1, 0.12], spine1: [0, 1, 0.12] }, w),
  blast: () => ({ ...POSE.charge(1), lArm: [0.12, 0.15, 1], lFore: [0.06, 0.15, 1], rArm: [-0.12, 0.15, 1], rFore: [-0.06, 0.15, 1], spine: [0, 1, 0.2], spine1: [0, 1, 0.18] }),
  fly: () => ({ hips: [0, 1, 0], spine: [0, 1, 0.02], spine1: [0, 1, 0.02], spine2: [0, 1, 0], neck: [0, 1, 0.1], rArm: [-0.1, 0.96, 0.25], rFore: [-0.06, 1, 0.1], lArm: [0.12, -0.96, 0.1], lFore: [0.1, -1, 0], lUp: [0.05, -1, -0.06], lLeg: [0.04, -1, -0.18], rUp: [-0.05, -1, -0.08], rLeg: [-0.04, -1, -0.2] }),
  swing: () => ({ hips: [0, 1, 0.05], spine: [0.08, 1, 0.12], spine1: [0.08, 1, 0.1], spine2: [0.05, 1, 0.08], neck: [0, 1, 0.1], rArm: [-0.2, 1, 0.12], rFore: [-0.12, 1, 0.05], lArm: [0.75, -0.2, -0.45], lFore: [0.6, -0.5, -0.1], lUp: sw2(1.0, 0.1), lLeg: sw2(-0.7, 0.05), rUp: sw2(0.15, -0.1), rLeg: sw2(-0.5, -0.05) }),
  webshot: () => ({ ...GUARD, rArm: [-0.1, 0.2, 0.95], rFore: [-0.05, 0.2, 1], lArm: [0.1, 0.2, 0.95], lFore: [0.05, 0.2, 1], lUp: sw2(0.3, 0.2), rUp: sw2(-0.3, -0.2), rLeg: sw2(-0.5, -0.12), lLeg: sw2(0, 0.1) }),
};
const idleBase = (av) => av.animate.bind(av);
function poseAv(a, dt, dirs, o = {}) { a.av.animate(dt || 0.016, 'idle', { dirsOverride: dirs, smooth: o.smooth || 24 }); }
const faceX = (dir) => (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
function handOf(av, side, out) { const b = av.bones && av.bones[side === 'r' ? 'rHand' : 'lHand']; if (b) b.getWorldPosition(out); else out.set(av.root.position.x, av.root.position.y + 1.3, av.root.position.z); return out; }
function footOf(av, side, out) { const b = av.bones && av.bones[side === 'r' ? 'rFoot' : 'lFoot']; if (b) b.getWorldPosition(out); else out.set(av.root.position.x, av.root.position.y + 0.1, av.root.position.z); return out; }
function setRoot(a, x, y, z, yaw, pitch = 0, roll = 0) { const r = a.av.root; r.position.set(x, y, z); r.rotation.set(pitch, yaw, roll, 'YXZ'); a.sh.position.set(x, 0.02, z); }
const CAMDBG = { shake: 0 };

/* =============================================================================== staging */
const ease = (t) => t * t * (3 - 2 * t);
let story = null, actorsById = {}, charList = [], sel = new Set();
let stage = null;
const fxGroup = new THREE.Group(); scene.add(fxGroup);
const shadowGeo = new THREE.CircleGeometry(0.7, 20).rotateX(-Math.PI / 2);

async function buildStage(shot) {
  if (stage) { for (const a of stage.actors) scene.remove(a.av.root); fxGroup.clear(); }
  const avs = []; for (const id of shot.actors) { const c = charList.find((x) => x.id === id); if (!c) continue; const av = actorsById[id] || (actorsById[id] = await loadAvatar(c.preview_glb)); av.root.traverse((o) => { if (o.isMesh) o.castShadow = true; }); avs.push({ id, av, pw: powerOf(c), name: c.name }); }
  const actors = avs.map((a, i) => { const sh = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.0 })); fxGroup.add(sh); scene.add(a.av.root); a.av.root.rotation.order = 'YXZ'; return { ...a, i, sh }; });
  const duel = actors.length >= 2 && shot.beats.includes('punch');
  const portals = []; if (shot.enter) for (const a of actors) { const p = makePortal(0x75c5de); p.position.set(0, 0, 0); fxGroup.add(p); portals.push(p); }
  stage = { shot, actors, portals, duel, fx: makeFx(), _lk: {}, shake: 0, shakeT: 0 };
  setEnv(shot.loc); applyLight(shot.loc, shot.time);
}
function makePortal(color) { const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 8, 40), new THREE.MeshBasicMaterial({ color })); ring.position.y = 1.4; const disc = new THREE.Mesh(new THREE.CircleGeometry(1.45, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, side: THREE.DoubleSide })); disc.position.y = 1.4; g.add(ring, disc); g.userData.ring = ring; return g; }
const SLOTS_KICK = [['A', 'kick', 'block'], ['A', 'jab', 'hit'], ['B', 'hook', 'block'], ['A', 'kick', 'hit'], ['A', 'cross', 'hit'], ['B', 'kick', 'hit'], ['A', 'kick', 'block'], ['A', 'uppercut', 'hit']];
const SLOTS_HEAVY = [['A', 'hook', 'block'], ['A', 'hook', 'hit'], ['B', 'cross', 'block'], ['A', 'uppercut', 'hit'], ['A', 'hook', 'hit'], ['B', 'hook', 'hit'], ['A', 'uppercut', 'block'], ['A', 'hook', 'hit']];
const SLOTS = [['A', 'jab', 'block'], ['A', 'cross', 'hit'], ['B', 'hook', 'block'], ['A', 'kick', 'hit'], ['A', 'uppercut', 'hit'], ['B', 'cross', 'hit'], ['A', 'hook', 'block'], ['A', 'cross', 'hit']];
const addShake = (v) => { stage.shake = Math.max(stage.shake, v); };
function impactAt(pos, big) { const f = stage.fx; blob(f.spark, pos, big ? 0.5 : 0.32, 0.95); blob(f.spark2, pos, big ? 0.28 : 0.18, 1); f.spark.rotation.set(Math.random() * 3, Math.random() * 3, 0); f.spark.userData.t = stage.t; }
function poseDuel(t, dt) {
  const { shot, actors } = stage, D = shot.dur, A = actors[0], B = actors[1], g = 1.35, fx = stage.fx, finale = shot.knock || shot.power;
  const ta = Math.min(1.9, D * 0.25), tp = finale ? D - 3.2 : D + 9;
  stage.t = t;
  // bystanders
  for (let i = 2; i < actors.length; i++) { const a = actors[i], x = (i % 2 ? -1 : 1) * (2.4 + (i >> 1) * 1.2); setRoot(a, x, 0, -1.6, x > 0 ? Math.PI / 2 : -Math.PI / 2); poseAv(a, dt, POSE.block(0.4)); }
  let ax = -g / 2, bx = g / 2, ay = 0, by = 0, aYaw = faceX(1), bYaw = faceX(-1), aPitch = 0, bPitch = 0;
  let aD = GUARD, bD = GUARD, aMode = null, bMode = null, aTT = 0;
  const pwA = A.pw, hp = new THREE.Vector3(), tgt = new THREE.Vector3(), eyeB = new THREE.Vector3();
  if (t < ta) {   // approach
    const u = clamp(t / ta, 0, 1), e = 1 - Math.pow(1 - u, 1.6);
    ax = lerp(-6.5, -g / 2, e); bx = lerp(g / 2 + 1.4, g / 2, ease(u));
    if (pwA.kind === 'jet') { aD = POSE.fly(); ay = lerp(2.0, 0, Math.pow(u, 3)); aPitch = -1.25 * (1 - Math.pow(u, 3)) ; stage.flying = true; }
    else if (pwA.kind === 'web') { aD = POSE.swing(); ay = Math.sin(u * Math.PI) * 1.3 + 0.2 * (1 - u); aPitch = -0.35 * (1 - u); }
    else { aMode = 'run'; }
    if (!stage._lk.go) { stage._lk.go = 1; whoosh(); if (pwA.kind === 'jet') jetSfx(); }
    if (pwA.kind === 'web') { handOf(A.av, 'r', hp); tgt.set(bx, 1.4, 0); const f = fx.webs[0]; tint(f, 0xffffff); f.material.opacity = 0.9; seg(f, hp, tgt, 0.022); }
  } else if (t < tp) {   // close-quarters melee
    const f = t - ta, per = 0.7, k = Math.floor(f / per), p = (f - k * per) / per, tbl = /kung|street|ben|skeleton|horrid|clown/i.test(A.name) ? SLOTS_KICK : /hulk|mutant|parasite|demon|desert|diamond/i.test(A.name) ? SLOTS_HEAVY : SLOTS, s = tbl[k % tbl.length], aAtk = s[0] === 'A', move = s[1], react = s[2];
    const atkD = POSE[move](p), r = clamp((p - 0.5) / 0.5, 0, 1), w = Math.sin(clamp((p - 0.42) / 0.5, 0, 1) * Math.PI);
    const defD = react === 'hit' ? POSE.hit(w) : POSE.block(w);
    const lunge = 0.14 * pk(p), stag = (react === 'hit' ? 0.38 : 0.12) * Math.sin(r * Math.PI);
    if (aAtk) { aD = atkD; bD = defD; ax += lunge; bx += stag; bPitch = react === 'hit' ? 0.22 * w : 0; } else { bD = atkD; aD = defD; bx -= lunge; ax -= stag; aPitch = react === 'hit' ? 0.22 * w : 0; }
    if (!A.av.rigged) aPitch += aAtk ? -0.35 * pk(p) : 0; if (!B.av.rigged) bPitch += aAtk ? 0 : -0.35 * pk(p);
    if (stage._lk.k !== k) { stage._lk.k = k; stage._lk.hit = false; }
    if (p >= 0.5 && !stage._lk.hit) { stage._lk.hit = true; hit(react === 'hit' ? 0.24 : 0.12); addShake(react === 'hit' ? 0.14 : 0.06); const defX = aAtk ? bx : ax; impactAt(tgt.set(defX + (aAtk ? -0.28 : 0.28), 1.35, 0.15), react === 'hit'); }
    if (p < 0.5 && stage._lk.hit === true && p < 0.1) stage._lk.hit = false;
  } else {   // finale: heavy hook, blow-back, power
    const f = t - tp, fh = clamp(f / 0.9, 0, 1);
    const tb = 0.45, blow = ease(clamp((f - tb) / 0.5, 0, 1)), tf = tp + 1.15, fall = clamp((t - tf) / 0.9, 0, 1);
    aD = POSE.hook(fh); bx = g / 2 + 3.7 * blow; ax = -g / 2 + 0.16 * pk(fh);
    if (f < tb) bD = POSE.block(0.5); else { bD = POSE.hit(1); bPitch = 0.3 * blow; }
    if (f >= tb && !stage._lk.big) { stage._lk.big = true; hit(0.34); addShake(0.4); impactAt(tgt.set(g / 2 - 0.25, 1.4, 0.2), true); }
    if (t >= tf) { bPitch = ease(fall) * 1.45; by = 0.12 * ease(fall); bx += 0.4 * ease(fall); bD = { ...POSE.hit(1), lUp: sw2(0.1, 0.12), rUp: sw2(-0.1, -0.12) }; }
    const tc = tp + 1.0, tf2 = tp + 1.7;   // A charges, then fires
    if (t >= tc) {
      const k = clamp((t - tc) / 2.0, 0, 1); aD = k < 0.3 ? POSE.charge(clamp(k / 0.3, 0, 1)) : POSE.blast();
      if (pwA.kind === 'web') aD = POSE.webshot();
      handOf(A.av, 'r', hp); handOf(A.av, 'l', _a); hp.add(_a).multiplyScalar(0.5);
      eyeB.set(bx, 0.35, 0.1);
      if (!stage._lk.zap) { stage._lk.zap = 1; zap(); }
      firePower(pwA, hp, eyeB, k);
      if (t >= tf2) { bx += 0.9 * ease(clamp((t - tf2) / 0.6, 0, 1)); by += 0.18 * Math.sin(clamp((t - tf2) / 0.5, 0, 1) * Math.PI); if (!stage._lk.zh) { stage._lk.zh = 1; hit(0.3); addShake(0.35); } }
    }
  }
  const a0 = A.av.root, b0 = B.av.root;
  setRoot(A, ax, ay, 0, aYaw, aPitch); setRoot(B, bx, by, 0, bYaw, bPitch);
  if (aMode) A.av.animate(dt || 0.016, aMode, { rate: 12, sprint: 0.6 }); else poseAv(A, dt, aD);
  if (bMode) B.av.animate(dt || 0.016, bMode, {}); else poseAv(B, dt, bD);
  // jet flames when flying in
  if (A.pw.kind === 'jet' && t < ta && ay > 0.05) flames(A, new THREE.Vector3(-1, -0.15, 0), 1.0);
  for (const a of [A, B]) { a.sh.visible = false; }
  const mid = (ax + bx) / 2; stage.center = { x: mid, z: 0, spread: Math.abs(bx - ax) };
  stage.dMeta = { ta, tp, ax, bx };
  // spark decay
  const sp = fx.spark; if (sp.visible) { const q = (t - (sp.userData.t || 0)) / 0.18; if (q > 1) { sp.visible = false; fx.spark2.visible = false; } else { sp.material.opacity = 1 - q; sp.scale.multiplyScalar(1 + q * 0.04); fx.spark2.material.opacity = 1 - q; } }
}
function flames(a, dir, k = 1) {
  const f = stage.fx; let n = 0;
  for (const [side, part] of [['r', 'foot'], ['l', 'foot'], ['r', 'hand'], ['l', 'hand']]) {
    const fl = f.flames[n++]; (part === 'foot' ? footOf : handOf)(a.av, side, _a);
    const L = (part === 'foot' ? 2.0 : 1.2) * k * (0.85 + Math.random() * 0.3);
    tint(fl.o, a.pw.flame || 0xffa040); fl.o.material.opacity = 0.75; tint(fl.i, 0xffffff); fl.i.material.opacity = 0.95;
    dirMesh(fl.o, _a, dir, L, 0.17); dirMesh(fl.i, _a, dir, L * 0.62, 0.09);
  }
  _b.copy(a.av.root.position).addScaledVector(dir, 0.3); _b.y += 0.7;
}
function poseGeneric(t, dt) {
  const { shot, actors } = stage, D = shot.dur, nb = shot.beats.length, mb = moveBeat(shot), fx = stage.fx;
  const bi = Math.min(nb - 1, Math.floor(t / D * nb)), u = (t / D * nb) - bi, U = clamp(t / D, 0, 1);
  let cx = 0, cz = 0, maxv = 0; stage.t = t;
  for (const a of actors) {
    const L = layoutOne(shot, actors, a);
    let mode = shot.beats[bi], x = L.ex, z = L.ez, y = 0, face = null, moving = false, tt = 0, dirs = null, pitch = 0, yaw = null, post = null;
    const isTarget = L.target === 0 && actors.length > 1 && shot.named;
    if (shot.hover && !isTarget) {
      if (a.pw.kind === 'jet') {   // jet flight: horizontal, streaking across the frame with exhaust
        const u2 = U, sp = (a.i - (actors.length - 1) / 2) * 2.2;
        x = lerp(-22, 22, u2); y = 2.3 + 1.1 * Math.sin(u2 * Math.PI) + 0.25 * Math.sin(t * 2.3); z = -1.5 + sp; yaw = faceX(1); pitch = -1.42 + 0.08 * Math.sin(t * 2.3); dirs = POSE.fly(); stage.flying = true;
        post = () => flames(a, new THREE.Vector3(-1, -0.12, 0), 1.2);
        fx.streaks.visible = true; if (!stage._lk.jet) { stage._lk.jet = 1; jetSfx(); }
      } else if (a.pw.kind === 'web') {   // web swing along a pendulum arc, line attached to a building above
        const ax0 = 0, ay0 = 17, Lw = 15.5, th = lerp(-1.0, 1.0, ease(U)), sp = (a.i - (actors.length - 1) / 2) * 2.5;
        x = ax0 + Lw * Math.sin(th); y = ay0 - Lw * Math.cos(th); z = -3 + sp; yaw = faceX(1); pitch = -0.5 + th * 0.35; dirs = POSE.swing(); stage.swinging = { ax: ax0, ay: ay0, az: z };
        post = () => { handOf(a.av, 'r', _a); _b.set(ax0 + Lw * Math.sin(th) * 0.08, ay0 + 0.2, z - 1.2); const w = fx.webs[0]; tint(w, 0xffffff); w.material.opacity = 0.95; seg(w, _a, _b, 0.028); tint(fx.webAnchor, 0xffffff); blob(fx.webAnchor, _b, 0.12, 0.9); };
        if (!stage._lk.web) { stage._lk.web = 1; whoosh(); }
      } else { y = 1.5 + Math.sin(t * 3) * 0.12; dirs = POSE.charge(0.6); x = L.ex; face = Math.PI;
        tint(fx.aura, a.pw.color); a.av.root.updateMatrixWorld(true); _a.set(x, y + 0.9, z); blob(fx.aura, _a, 1.1 + Math.sin(t * 6) * 0.06, 0.22); }
    } else if (!isTarget && a.pw && actors.length === 1 && shot.power) {   // lone hero powering up and firing
      const k = (t % 2.6) / 2.6; yaw = faceX(1); x = -1.2; dirs = k < 0.3 ? POSE.charge(k / 0.3) : POSE.blast();
      post = () => { handOf(a.av, 'r', _a); handOf(a.av, 'l', _b); _a.add(_b).multiplyScalar(0.5); eyeV.set(x + 9, 1.3, 0.2); firePower(a.pw, _a, eyeV, k); };
    }
    if (dirs) { setRoot(a, x, y - (a.pw.kind === 'web' && shot.hover ? 1.05 : 0), z, yaw ?? Math.PI, pitch, a.pw.kind === 'web' && shot.hover ? -lerp(-1, 1, ease(U)) * 0.5 : 0); poseAv(a, dt, dirs); if (post) post(); a.sh.visible = false; cx += x; cz += z; maxv = Math.max(maxv, Math.abs(x)); continue; }
    // ---------- ordinary acting (walk / run / dance / sit / slide / fall / jump) ----------
    if (mb && !isTarget) { const t0 = mb.a / nb * D, t1 = (mb.b + 1) / nb * D, k = ease(clamp((t - t0) / Math.max(0.3, (t1 - t0) * 0.85), 0, 1)); x = lerp(L.sx, L.ex, k); z = lerp(L.sz, L.ez, k); moving = k < 0.995; if (moving) { mode = mb.v; face = Math.atan2(-(L.ex - L.sx), -(L.ez - L.sz + 1e-4)); } else if (shot.beats[bi] === 'walk' || shot.beats[bi] === 'run') mode = 'idle'; }
    if (isTarget) {
      const A0 = actors[0], Lm = layoutOne(shot, actors, A0); face = Math.atan2(-(Lm.ex - L.ex), -(Lm.ez - L.ez)); mode = 'idle';
      if (shot.beats.includes('fall')) { mode = 'fall'; tt = clamp((t - D * 0.3) / 1.3, 0, 1); }
    } else if (!moving) {
      const tgt = actors.length > 1 && shot.named ? actors[1] : null;
      if (tgt && mode !== 'dance') { const Lt = layoutOne(shot, actors, tgt); face = Math.atan2(-(Lt.ex - x), -(Lt.ez - z)); } else if (mode === 'idle' || mode === 'sit' || mode === 'walk' || mode === 'run' || mode === 'dance') face = Math.PI + (a.i - (actors.length - 1) / 2) * 0.14;
    }
    if (mode === 'jump') { tt = (t * 0.9 + a.i * 0.3) % 1; y = 0.85 * Math.sin(tt * Math.PI); }
    if (mode === 'slide') { tt = clamp(((t % 1.6) / 1.6), 0, 1); x += Math.sin(tt * Math.PI) * 0.8; }
    if (mode === 'fall' && !isTarget) tt = clamp((t - D * 0.2) / 1.3, 0, 1);
    let sc = 1; if (shot.enter) { sc = ease(clamp((t - 0.25) / 0.7, 0, 1)); }
    const root = a.av.root; root.position.set(x, y, z); if (face !== null) root.rotation.set(0, face, 0, 'YXZ'); else root.rotation.set(0, root.rotation.y, 0, 'YXZ'); root.visible = !shot.enter || sc > 0.02; root.scale.setScalar(Math.max(sc, 0.001));
    if (mode === 'fall') { root.rotation.x = ease(tt) * 1.45; root.position.y = 0.12 * ease(tt); }
    a.sh.position.set(x, 0.02, z); a.sh.visible = false;
    a.av.animate(dt || 0.016, mode, { t: tt, rate: mode === 'run' ? 11 : 7, amp: 1, smooth: mode === 'walk' || mode === 'run' ? 15 : 9 });
    cx += x; cz += z; maxv = Math.max(maxv, Math.abs(x));
  }
  cx /= actors.length; cz /= actors.length; stage.center = { x: cx, z: cz, spread: maxv * 2 };
  for (const p of stage.portals) { p.position.set(actors[0].av.root.position.x, 0, actors[0].av.root.position.z); p.userData.ring.rotation.z = t * 3; const k = clamp(1 - Math.abs(t - 0.5) / 1.1, 0, 1); p.scale.setScalar(0.2 + k * 0.9); p.visible = k > 0.02; }
}
const eyeV = new THREE.Vector3();
function layoutOne(shot, actors, a) {
  const n = actors.length, i = a.i, mv = shot.beats.includes('walk') || shot.beats.includes('run');
  if (n === 1) return { sx: mv ? -4.5 : 0, sz: 0, ex: 0, ez: 0 };
  if (shot.named && (mv || shot.beats.includes('slide'))) { const gap = 1.8; if (i === 0) return { sx: -5, sz: 0, ex: -gap / 2, ez: 0 }; if (i === 1) return { sx: gap / 2 + 0.6, sz: 0, ex: gap / 2, ez: 0, target: 0 }; return { sx: gap / 2 + 1.8 * (i - 1), sz: -1.2, ex: gap / 2 + 1.8 * (i - 1), ez: -1.2, target: 0 }; }
  const x = (i - (n - 1) / 2) * 1.9; return { sx: x, sz: mv ? -6 : 0, ex: x, ez: 0 };
}
const moveBeat = (shot) => { const mb = shot.beats.map((b, i) => [b, i]).filter(([b]) => b === 'walk' || b === 'run'); return mb.length ? { v: mb[mb.length - 1][0], a: mb[0][1], b: mb[mb.length - 1][1] } : null; };

function poseStage(t, dt) {
  fxOff(); stage.flying = false; stage.swinging = null;
  if (stage.duel) poseDuel(t, dt); else poseGeneric(t, dt);
  if (stage.shake > 0.001) stage.shake *= Math.exp(-dt * 9); else stage.shake = 0;
  cameraFor(t, stage.shot.dur, dt);
}
const camGoal = { p: new THREE.Vector3(), l: new THREE.Vector3() };
let freeCam = false, controls = null;
const _gp = new THREE.Vector3(), _gl = new THREE.Vector3();
function cameraFor(t, D, dt = 0.016) {
  const { shot, center: c, actors } = stage, k = ease(clamp(t / D, 0, 1)); let p, l;
  const sh = stage.shake;
  if (stage.duel && shot.cam === 'auto') {
    const m = stage.dMeta, mid = c.x, span = Math.max(2.5, c.spread);
    if (t < m.ta) { p = [mid + 0.8, 1.55, 7.4]; l = [mid + 0.3, 1.25, 0]; }
    else if (t < m.tp) { const f = t - m.ta, s = Math.floor(f / 1.55) % 3, d = (f % 1.55) / 1.55; p = s === 0 ? [mid + 1.4 - d * 0.5, 1.45, 4.5] : s === 1 ? [mid - 1.9 + d * 0.6, 1.25, 4.1] : [mid + 0.6, 0.55 + d * 0.3, 3.6]; l = [mid, s === 2 ? 1.55 : 1.25, 0]; }
    else { const w = Math.max(5.2, span * 1.1 + 3.4); p = [mid + 0.6, 1.5, w + 1.5]; l = [mid, 1.1, 0]; }
  } else if (stage.flying && shot.cam === 'auto') {
    const lead = actors[0].av.root.position; p = [lead.x - 1.6, lead.y + 0.4, lead.z + 6.0 - Math.sin(t) * 0.4]; l = [lead.x + 0.8, lead.y + 0.35, lead.z];
  } else if (stage.swinging && shot.cam === 'auto') {
    const lead = actors[0].av.root.position; p = [lead.x - 2.5, lead.y + 0.3, lead.z + 7.2]; l = [lead.x, lead.y + 0.6, lead.z];
  } else {
    let type = shot.cam; const first = shot.idx === 0;
    if (type === 'auto') type = first ? 'wide' : shot.beats.includes('run') ? 'track' : shot.beats.includes('dance') ? 'orbit' : shot.beats.includes('fall') ? 'low' : shot.enter ? 'wide' : actors.length > 2 ? 'wide' : 'medium';
    const w = Math.max(3, c.spread + 3), ly = 1.15;
    switch (type) {
      case 'wide': p = [c.x + lerp(-1.5, 1.5, k), 2.4, c.z + w * 1.15 + 5 - k * 1.5]; l = [c.x, 1.2, c.z]; break;
      case 'close': p = [c.x + 0.5, 1.6, c.z + lerp(3.4, 2.5, k)]; l = [c.x, 1.45, c.z]; break;
      case 'track': { const lx = actors[0].av.root.position.x; p = [lx + 0.8, 1.4, c.z + 5.2]; l = [lx + 1.2, 1.2, c.z]; break; }
      case 'orbit': { const a = t * 0.5 + 0.4, r = 5 + w * 0.5; p = [c.x + Math.sin(a) * r, 1.9, c.z + Math.cos(a) * r]; l = [c.x, 1.2, c.z]; break; }
      case 'low': p = [c.x + 0.8, 0.45, c.z + 4.6 + w * 0.3]; l = [c.x, 1.5, c.z]; break;
      case 'high': p = [c.x, 8 - k, c.z + 7 + w * 0.5]; l = [c.x, 0.8, c.z]; break;
      case 'extreme': p = [c.x + 0.25, 1.62, c.z + lerp(2.1, 1.55, k)]; l = [c.x, 1.62, c.z]; break;
      case 'top': p = [c.x + 0.02, 12.5 + w * 0.4, c.z + 0.6]; l = [c.x, 0, c.z]; break;
      case 'push': p = [c.x + lerp(1.6, 0.6, k), lerp(1.9, 1.5, k), c.z + lerp(8 + w * 0.5, 3.0, k)]; l = [c.x, 1.3, c.z]; break;
      case 'pull': p = [c.x + lerp(0.5, 1.8, k), lerp(1.5, 2.6, k), c.z + lerp(2.8, 9 + w * 0.6, k)]; l = [c.x, 1.3, c.z]; break;
      case 'crane': p = [c.x + lerp(3.5, 2, k), lerp(0.7, 7.5, k), c.z + lerp(6.5, 9.5 + w * 0.4, k)]; l = [c.x, lerp(1.4, 0.9, k), c.z]; break;
      case 'dutch': p = [c.x + 1.8, 1.5, c.z + 4.6 + w * 0.4]; l = [c.x, 1.3, c.z]; break;
      case 'hand': p = [c.x + 1.6 + Math.sin(t * 1.7) * 0.18, 1.55 + Math.sin(t * 2.3) * 0.07, c.z + 4.4 + w * 0.4 + Math.sin(t * 1.1) * 0.15]; l = [c.x + Math.sin(t * 2.1) * 0.12, 1.3 + Math.sin(t * 2.9) * 0.05, c.z]; break;
      case 'over': {
        if (actors.length < 2) { p = [c.x + 1.4, 1.5, c.z + 4.4 + w * 0.3]; l = [c.x, 1.3, c.z]; break; }
        const a0 = actors[0].av.root.position, a1 = actors[1].av.root.position; _a.set(a1.x - a0.x, 0, a1.z - a0.z); if (_a.lengthSq() < 0.01) _a.set(1, 0, 0); _a.normalize();
        p = [a0.x - _a.x * 1.9 - _a.z * 0.55, 1.75, a0.z - _a.z * 1.9 + _a.x * 0.55]; l = [a1.x, 1.35, a1.z]; break; }
      default: p = [c.x + lerp(2.2, 1.2, k), 1.6, c.z + 5.2 + w * 0.5 - k * 0.6]; l = [c.x, ly + 0.15, c.z];
    }
  }
  if (freeCam && controls) {   // viewer is driving the camera: keep its angle, only follow the action
    const nt = new THREE.Vector3(l[0], l[1], l[2]); _a.subVectors(nt, controls.target); cam.position.add(_a); controls.target.copy(nt); controls.update(); return;
  }
  /* ease the camera toward its goal (smooth moves); a big jump is treated as a deliberate cut and snaps */
  _gp.set(p[0], p[1], p[2]); _gl.set(l[0], l[1], l[2]);
  if (!stage.cs || stage.cs.p.distanceTo(_gp) > 3.4) stage.cs = { p: _gp.clone(), l: _gl.clone() };
  else { const k2 = 1 - Math.exp(-Math.max(dt, 0.001) * 11); stage.cs.p.lerp(_gp, k2); stage.cs.l.lerp(_gl, k2); }
  const ty = shot.cam, bre = Math.sin(t * 1.3) * 0.012, roll = ty === 'dutch' ? 0.21 : ty === 'hand' ? Math.sin(t * 1.9) * 0.018 : 0;
  cam.up.set(Math.sin(roll), Math.cos(roll), 0);
  cam.position.set(stage.cs.p.x + (Math.random() - 0.5) * sh, stage.cs.p.y + bre + (Math.random() - 0.5) * sh, stage.cs.p.z + (Math.random() - 0.5) * sh); cam.lookAt(stage.cs.l);
  if (controls) controls.target.copy(stage.cs.l);
}

/* =============================================================================== sequence + compositor */
const seqItems = () => story ? [{ type: 'title', dur: 3 }, ...story.shots.map((s, i) => ({ type: 'shot', shot: s, dur: s.dur / (s.speed || 1), i })), { type: 'end', dur: 2.6 }] : [];
let seq = [], cur = -1, tin = 0, playing = false, recording = null, curLoc = 'meadow';
let bars = false; const prevC = document.createElement('canvas'); prevC.width = W; prevC.height = H; const pfx = prevC.getContext('2d'); let prevOK = false;
const BAR = 68;   // 2.39:1 letterbox
const VIG = (() => { const g = vctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.98); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.42)'); return g; })();
function setBars(v) { bars = v; const b = $('bBars'); if (b) b.classList.toggle('on', v); }
/** The picture contains ONLY: the title card, subtitles, and the word CHARM on the end card. */
function drawFrame(item, t) {
  vctx.save();
  if (item.type === 'shot') {
    const s = item.shot, tr = s.trans || 'blend', nxt = seq[seq.indexOf(item) + 1];
    vctx.drawImage(gl.domElement, 0, 0, W, H);
    if (tr === 'blend' && prevOK && t < 0.7) { const k = 1 - ease(clamp(t / 0.7, 0, 1)); vctx.globalAlpha = k; vctx.drawImage(prevC, 0, 0, W, H); vctx.globalAlpha = 1; }   // cross-dissolve from the previous shot
    vctx.fillStyle = VIG; vctx.fillRect(0, 0, W, H);
    if (bars) { vctx.fillStyle = '#000'; vctx.fillRect(0, 0, W, BAR); vctx.fillRect(0, H - BAR, W, BAR); }
    const cap = s.dialogue ? `“${s.dialogue}”` : s.text;
    vctx.font = '600 21px Inter, "Segoe UI", sans-serif'; vctx.textAlign = 'center'; vctx.textBaseline = 'alphabetic';
    const lines = wrapLines(vctx, cap, W - 160), lh = 27, bh = lines.length * lh + 14, by = H - 28 - (bars ? BAR - 10 : 0) - bh;
    vctx.fillStyle = 'rgba(0,0,0,.55)'; const bw = Math.min(W - 80, Math.max(...lines.map((l) => vctx.measureText(l).width)) + 36); roundRect(vctx, (W - bw) / 2, by, bw, bh, 10); vctx.fill();
    vctx.fillStyle = '#fff'; lines.forEach((l, i) => vctx.fillText(l, W / 2, by + 26 + i * lh));
    const dipIn = tr === 'fade' || (tr === 'blend' && !prevOK), dipOut = !nxt || nxt.type !== 'shot' || (nxt.shot.trans === 'fade');
    const f = (dipIn ? clamp(t / 0.4, 0, 1) : 1) * (dipOut ? clamp((item.dur - t) / 0.4, 0, 1) : 1); if (f < 1) { vctx.fillStyle = `rgba(0,0,0,${1 - f})`; vctx.fillRect(0, 0, W, H); }
  } else {
    vctx.fillStyle = '#06080d'; vctx.fillRect(0, 0, W, H);
    const a = clamp(t / 0.7, 0, 1) * clamp((item.dur - t) / 0.6, 0, 1); vctx.globalAlpha = a; vctx.textAlign = 'center'; vctx.fillStyle = '#fff';
    if (item.type === 'title') { let size = 64; vctx.font = `400 ${size}px "Instrument Serif", "DM Serif Display", serif`; while (vctx.measureText(story.title).width > W - 120 && size > 28) { size -= 4; vctx.font = `400 ${size}px "Instrument Serif", "DM Serif Display", serif`; } vctx.fillText(story.title, W / 2, H / 2 + size / 3); }
    else { vctx.font = '400 92px "Instrument Serif", "DM Serif Display", serif'; vctx.fillText('CHARM', W / 2, H / 2 + 30); }
  }
  vctx.restore();
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function wrapLines(ctx, text, maxW) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { const t2 = line ? line + ' ' + w : w; if (ctx.measureText(t2).width > maxW && line) { lines.push(line); line = w; } else line = t2; }
  lines.push(line); return lines;
}
function wrap(ctx, text, x, y, maxW, lh) { wrapLines(ctx, text, maxW).forEach((l, i) => ctx.fillText(l, x, y + i * lh)); }
let busy = false;
async function enter(i) {
  const wasShot = cur >= 0 && seq[cur] && seq[cur].type === 'shot';
  if (playing && wasShot && i > cur) { pfx.clearRect(0, 0, W, H); pfx.drawImage(gl.domElement, 0, 0, W, H); prevOK = true; } else prevOK = false;   // keep the last picture for the cross-dissolve
  cur = i; tin = 0; const it = seq[i]; busy = true;
  if (it.type === 'shot') { it.shot.idx = it.i; await buildStage(it.shot); if (it.shot.enter) whoosh(); curLoc = it.shot.loc; if (freeCam && controls) { /* keep the viewer's angle */ } poseStage(0, 0.016); }
  busy = false;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (controls && !playing && freeCam) controls.update();
  if (!playing || busy || cur < 0) { if (!playing && story && cur >= 0 && seq[cur] && seq[cur].type === 'shot' && !busy) { renderScene(); drawFrame(seq[cur], 1.5); } return; }
  const it = seq[cur]; tin += dt;
  if (it.type === 'shot') { const sp = it.shot.speed || 1; envTick(dt); poseStage(tin * sp, dt * sp); renderScene(); music(dt, curLoc, it.shot.beats.includes('punch') || it.shot.beats.includes('run')); }
  else music(dt, 'default', false);
  drawFrame(it, tin);
  let tot = 0; for (let k = 0; k < cur; k++) tot += seq[k].dur; const all = seq.reduce((s, x) => s + x.dur, 0);
  $('time').textContent = fmt(tot + tin) + ' / ' + fmt(all); if (recording) $('bDl').textContent = `Recording… ${fmt(tot + tin)} / ${fmt(all)}`;
  { const pg = $('prog'); if (pg) pg.style.width = (100 * (tot + tin) / all) + '%'; }
  if (tin >= it.dur) { if (cur + 1 < seq.length) enter(cur + 1); else stopPlay(true); }
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
requestAnimationFrame(frame);
function play(from = 0) { if (!story) return; prevOK = false; audioInit(); seq = seqItems(); playing = true; $('bPlay').textContent = '❚❚ Stop'; $('hint').style.display = 'none'; enter(from); }
function stopPlay(done) {
  playing = false; $('bPlay').textContent = '▶ Preview'; if (done === true && $('prog')) $('prog').style.width = '100%';
  if (recording) { const r = recording; recording = null; r.stop(); }
}
$('bPlay').onclick = () => (playing ? stopPlay() : play(0));
const setLook = (v) => { mode2D = v; $('m2').classList.toggle('on', v); $('m3').classList.toggle('on', !v); };
$('m3').onclick = () => setLook(false); $('m2').onclick = () => setLook(true);

/* 3D view: drag to rotate, wheel / pinch to zoom, right-drag to pan */
controls = new OrbitControls(cam, view); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 1.5; controls.maxDistance = 40; controls.maxPolarAngle = Math.PI * 0.495;
view.style.touchAction = 'none'; view.style.cursor = 'grab';
controls.addEventListener('start', () => { freeCam = true; $('bCam').classList.add('on'); $('bCam').textContent = 'Auto camera'; });
$('bCam').onclick = () => { freeCam = false; $('bCam').classList.remove('on'); $('bCam').textContent = 'Drag the picture to look around'; };

/* =============================================================================== download (video with subtitles + title burned in) */
$('bDl').onclick = () => {
  if (recording) { stopPlay(); return; }
  if (!story) return;
  if (!window.MediaRecorder) { setMsg('This browser cannot record video. Use Chrome or Edge.', true); return; }
  audioInit();
  const stream = view.captureStream(30); if (recDest) for (const t of recDest.stream.getAudioTracks()) stream.addTrack(t);
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const chunks = []; const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  r.onstop = () => { const b = new Blob(chunks, { type: 'video/webm' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = (story.title || 'charm-story').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.webm'; document.body.appendChild(a); a.click(); a.remove(); $('bDl').textContent = '⬇ Download video'; $('bDl').disabled = false; setMsg('Video downloaded.'); window.__lastVideo = b; };
  recording = r; r.start(); $('bDl').textContent = 'Recording… keep this tab open'; setMsg('Recording the video in real time. Keep this tab in front until it finishes.');
  play(0);
};

/* =============================================================================== UI */
function setMsg(t, err) { const m = $('msg'); m.textContent = t; m.className = 'note' + (err ? ' err' : ''); }
function renderList() {
  const nm = (id) => (charList.find((c) => c.id === id) || {}).name || id;
  const opts = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('');
  $('list').innerHTML = story.shots.map((s, i) => `<div class="card" data-i="${i}"><div class="t"><b>${i + 1}.</b> ${s.text.replace(/</g, '&lt;')}</div>
    <div class="meta"><span class="tag">${s.actors.map(nm).join(' + ')}</span>
    <select data-k="beat" title="Action">${Object.keys(MODE_LABEL).map((m) => `<option ${s.beats[0] === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <select data-k="loc" title="Place">${['meadow', ...Object.keys(ENV).filter((k) => k !== 'meadow')].map((m) => `<option ${s.loc === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <select data-k="cam" title="Camera">${opts(CAM_LABEL, s.cam)}</select>
    <select data-k="time" title="Light">${opts(TIME_LABEL, s.time || 'day')}</select>
    <select data-k="trans" title="Transition into this shot">${opts(TRANS_LABEL, s.trans || 'blend')}</select>
    <select data-k="speed" title="Speed"><option value="1" ${(s.speed || 1) === 1 ? 'selected' : ''}>normal speed</option><option value="0.5" ${s.speed === 0.5 ? 'selected' : ''}>slow motion</option></select>
    <input data-k="dur" type="number" min="2" max="10" step="0.5" value="${s.dur.toFixed(1)}" style="width:56px" title="seconds"></div></div>`).join('');
  $('list').querySelectorAll('.card').forEach((card) => {
    const s = story.shots[+card.dataset.i];
    card.querySelectorAll('[data-k]').forEach((el) => { el.onchange = () => { const k = el.dataset.k; if (k === 'beat') s.beats = [el.value]; else if (k === 'dur') s.dur = clamp(+el.value || 3, 2, 10); else if (k === 'speed') s.speed = +el.value; else s[k] = el.value; if (k === 'beat' && el.value === 'punch') { s.named = s.actors.length > 1; if (s.actors.length > 1) s.dur = Math.max(s.dur, 6.5); } seq = seqItems(); }; });
  });
}
async function generate() {
  const chars = charList.filter((c) => sel.has(c.id)); if (!chars.length) { setMsg('Pick at least one character first.', true); return; }
  const text = $('story').value.trim(); if (!text) { setMsg('Write a story first.', true); return; }
  try { localStorage.setItem('charm.story.v1', JSON.stringify({ text, sel: [...sel] })); } catch (e) { /* ignore */ }
  const res = parseStory(text, chars); if (!res.shots.length) { setMsg('Could not find any sentences.', true); return; }
  stopPlay(); story = res; seq = seqItems(); cur = -1; renderList();
  $('bPlay').disabled = false; $('bDl').disabled = false;
  const unnamed = res.shots.filter((s) => !s.named).length;
  if (/\bcinematic\b/i.test(text)) setBars(true);
  setMsg(`${res.shots.length} shots, about ${Math.round(seq.reduce((a, x) => a + x.dur, 0))} s.` + (res.camCount ? ` ${res.camCount} camera direction${res.camCount > 1 ? 's' : ''} understood.` : ' No camera words found, so the camera is chosen automatically.') + (unnamed ? ` ${unnamed} shot(s) did not name a character, so the previous characters carry on.` : '') + (res.notes.length ? ' ' + res.notes.slice(0, 3).join(' ') : ''));
  $('hint').style.display = 'none'; await enter(1); renderScene(); drawFrame(seq[1], 1.5);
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
  try { document.fonts && document.fonts.load('64px "Instrument Serif"'); } catch (e) { /* ignore */ }
})();
if ($('bBars')) $('bBars').onclick = () => setBars(!bars);
window.__sb = { parseStory, get story() { return story; }, get stage() { return stage; }, get state() { return { cur, playing }; }, generate, play, setMode: setLook, enter, poseStage, renderScene, drawFrame, get seq() { return seq; }, THREE, cam, powerOf };
