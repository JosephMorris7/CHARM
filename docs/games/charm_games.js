// charm_games.js  -  shared engine for the CHARM games
// ------------------------------------------------------------------------------------------------
//  * loads any CHARM character (the preview .glb that app.py already generates in /outputs)
//  * animates it with no animation files at all: a small "direction" solver poses the Mixamo skeleton
//    (the same idea as CHARM's retargeting: every limb is told which way to point)
//  * controls: keyboard OR webcam body tracking (MediaPipe, runs in the browser - no GPU, no server)
// ------------------------------------------------------------------------------------------------
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export { THREE };

/* ============================================================================================== */
/*  small helpers                                                                                  */
/* ============================================================================================== */
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
const norm = (n) => (n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^mixamorig/, '');

export function injectStyles() {
  if (document.getElementById('charm-games-css')) return;
  const s = document.createElement('style');
  s.id = 'charm-games-css';
  s.textContent = `
  :root{--bg:#0B0B0B;--text:#F4F1E8;--accent:#75C5DE;--surface:#17181B;--line:#262A2E;--muted:#9A9590}
  *{box-sizing:border-box} html,body{margin:0;height:100%;background:var(--bg);color:var(--text);
    font-family:Inter,system-ui,Segoe UI,Roboto,sans-serif;overflow:hidden}
  canvas.game{position:fixed;inset:0;width:100%;height:100%;display:block}
  .hud{position:fixed;pointer-events:none;font-weight:600;text-shadow:0 2px 8px #000a}
  .hud.tl{left:18px;top:14px} .hud.tr{right:18px;top:14px;text-align:right} .hud.bl{left:18px;bottom:16px}
  .hud.bc{left:50%;bottom:18px;transform:translateX(-50%);text-align:center}
  .hud .big{font-size:34px;letter-spacing:.02em} .hud .sm{font-size:13px;font-weight:500;color:#dfe;opacity:.85}
  .panel{position:fixed;background:#0b0b0bd9;border:1px solid var(--line);border-radius:14px;backdrop-filter:blur(8px);padding:14px 16px}
  .btn{background:var(--text);color:#111;border:0;border-radius:999px;padding:11px 22px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer}
  .btn.ghost{background:transparent;color:var(--text);border:1px solid #444}
  .btn:hover{filter:brightness(.92)} .btn:disabled{opacity:.4;cursor:default}
  .overlay{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;
    background:linear-gradient(#000a,#000d);text-align:center;z-index:5;padding:20px}
  .overlay h1{margin:0;font-family:"DM Serif Display",Georgia,serif;font-weight:400;font-size:46px}
  .overlay p{margin:0;color:var(--muted);max-width:560px;line-height:1.5}
  .row{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap}
  .charname{font-family:"DM Serif Display",Georgia,serif;font-size:34px;min-width:260px}
  .arrow{width:44px;height:44px;border-radius:50%;border:1px solid #444;background:#111;color:#fff;font-size:20px;cursor:pointer}
  .kbd{display:inline-block;border:1px solid #555;border-radius:6px;padding:1px 7px;font:600 12px monospace;margin:0 2px;background:#111}
  #camwrap{position:fixed;right:16px;bottom:16px;width:220px;height:165px;border-radius:12px;overflow:hidden;border:1px solid var(--line);
    background:#000;display:none;z-index:4}
  #camwrap video,#camwrap canvas{position:absolute;inset:0;width:100%;height:100%;transform:scaleX(-1);object-fit:cover}
  #camstat{position:absolute;left:6px;top:6px;font:600 11px monospace;background:#000a;padding:2px 6px;border-radius:6px;z-index:2}
  .toast{position:fixed;left:50%;top:76px;transform:translateX(-50%);background:#000c;border:1px solid #333;border-radius:999px;
    padding:8px 18px;font-weight:600;z-index:6;pointer-events:none;opacity:0;transition:opacity .25s}
  .toast.on{opacity:1}
  .back{position:fixed;left:16px;top:14px;z-index:7;color:var(--text);text-decoration:none;font-size:13px;border:1px solid #333;
    border-radius:999px;padding:6px 14px;background:#000a}

  @media (max-width:700px){
    .overlay h1{font-size:34px}
    .overlay p{font-size:14px}
    .overlay .row.cprow{flex-wrap:nowrap;width:100%;max-width:420px}
    .charname{font-size:26px;min-width:0;flex:1;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .arrow{width:46px;height:46px;flex:none}
    .btn{padding:13px 26px}
    #camwrap{width:116px;height:87px;right:10px;bottom:10px;border-radius:10px}
    #camstat{font-size:9px}
    .back{left:10px;top:10px;padding:7px 14px}
    .hud.tl{left:12px}.hud.tr{right:12px}
    .toast{top:56px;max-width:90vw;text-align:center}
    .overlay:has(.cprow){justify-content:flex-start;gap:10px;padding:64px 18px calc(34px + env(safe-area-inset-bottom));background:linear-gradient(#000c 0%,#0000 34%,#0000 58%,#000c 100%)!important}
    .overlay:has(.cprow) .cprow{margin-top:auto!important}
    .overlay:has(.cprow) h1{margin-top:6px}
  }
  @media (max-width:700px),(max-height:520px),(pointer:coarse){
    body.ov-open .cg:not(.cgModal),body.ov-open .hud,body.ov-open .rh.tl{display:none!important}
  }
  @media (max-height:520px){
    .overlay h1{font-size:30px}
    .overlay:has(.cprow){gap:6px}
  }
  @media (pointer:coarse){
    html,body{overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
    canvas{touch-action:none}
    .kbd{display:none}
  }
  .tp-stick{position:fixed;left:max(18px,env(safe-area-inset-left));bottom:max(22px,env(safe-area-inset-bottom));width:128px;height:128px;border-radius:50%;
    background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.22);z-index:9;touch-action:none;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
  .tp-stick i{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(244,241,232,.82);box-shadow:0 6px 18px rgba(0,0,0,.4)}
  .tp-btns{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(22px,env(safe-area-inset-bottom));z-index:9;display:grid;grid-template-columns:repeat(4,48px);gap:6px;touch-action:none}
  .tp-btns button{width:48px;height:48px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(20,22,28,.62);color:#f4f1e8;font:700 9.5px Inter,sans-serif;letter-spacing:.02em;
    backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);touch-action:none;-webkit-tap-highlight-color:transparent;padding:0}
  .tp-btns button.on{background:rgba(117,197,222,.55)}
  .tp-btns button.hit{grid-column:1/5;width:100%;height:46px;border-radius:23px;background:rgba(240,199,94,.28);font-size:12px}
  .tp-hint{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:8;pointer-events:none;
    background:rgba(10,12,16,.62);border:1px solid rgba(255,255,255,.16);color:#f4f1e8;border-radius:999px;padding:9px 16px;font:600 12.5px Inter,sans-serif;white-space:nowrap;transition:opacity .8s}
  
/* ===== CHARM premium game UI layer ===== */
:root{--gacc:#75C5DE;--gl:rgba(12,17,26,.58);--gb:rgba(255,255,255,.13);--ice:linear-gradient(135deg,#e2f6fc,#75C5DE 58%,#4aa8cf)}
html body{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;-webkit-font-smoothing:antialiased}
/* glass primitive used everywhere */
html body .back,html body .rh .chip,html body .rh.tr button,html body .rh.bc.chip,html body .cpcard,html body .rcard,html body .toast{
  background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(255,255,255,.02)),var(--gl)!important;border:1px solid var(--gb)!important;
  -webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);
  box-shadow:0 18px 48px -14px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.14)}
/* buttons */
html body .btn{background:var(--ice);color:#06202b;border:0;font:700 15px Inter,sans-serif;letter-spacing:.01em;padding:13px 28px;border-radius:999px;
  box-shadow:0 12px 30px -8px rgba(117,197,222,.55),inset 0 1px 0 rgba(255,255,255,.6);transition:transform .18s,filter .18s,box-shadow .18s}
html body .btn:hover{transform:translateY(-2px);filter:brightness(1.06);box-shadow:0 16px 36px -8px rgba(117,197,222,.65),inset 0 1px 0 rgba(255,255,255,.6)}
html body .btn:active{transform:scale(.97)}
html body .btn.ghost{background:rgba(255,255,255,.08);color:#eef3f8;border:1px solid var(--gb);box-shadow:inset 0 1px 0 rgba(255,255,255,.1)}
html body .btn.ghost:hover{background:rgba(255,255,255,.15)}
html body .btn:disabled{opacity:.45;transform:none;filter:none}
html body :focus-visible{outline:none;box-shadow:0 0 0 3px rgba(117,197,222,.45)}
/* keycaps */
html body .kbd{background:linear-gradient(#2c3342,#171b25);border:1px solid rgba(255,255,255,.2);border-bottom-width:2px;border-radius:7px;font:600 11px Inter,sans-serif;color:#eaf3f9;padding:2px 8px;margin:0 3px}
/* back pill */
html body .back{left:18px;top:16px;padding:9px 18px;font:600 13px Inter,sans-serif;border-radius:999px;color:#eef3f8;transition:transform .18s,background .18s}
html body .back:hover{transform:translateX(-2px)}
/* character picker: glass card */
html body .overlay:has(.cpcard){align-items:flex-start;justify-content:center;padding:0 0 0 6vw;text-align:left;
  background:linear-gradient(90deg,rgba(4,7,12,.9) 0%,rgba(4,7,12,.55) 36%,rgba(4,7,12,0) 66%)!important}
html body .cpcard{width:min(470px,92vw);padding:34px 34px 30px;border-radius:32px;display:flex;flex-direction:column;gap:14px;align-items:flex-start;text-align:left}
.cpkick{display:flex;align-items:center;gap:10px;font:700 10.5px Inter,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:var(--gacc)}
.cpkick::before{content:"";width:26px;height:1px;background:var(--gacc);opacity:.8}
html body .cpcard h1{margin:0;font:400 clamp(36px,4.6vw,58px)/1.02 "DM Serif Display",Georgia,serif;background:linear-gradient(180deg,#fff 20%,#a9c6d6);-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:-.01em}
html body .cpcard p{margin:0;font:400 15px/1.55 Inter,sans-serif;color:#a9b8c9;max-width:none}
html body .cpcard #cp-hint{font-size:12.5px;color:#8c9bb0}
html body .cpcard .cpadd{display:inline-flex;align-items:center;gap:6px;margin-top:10px;font:600 12.5px Inter,system-ui,sans-serif;color:#75C5DE;text-decoration:none;padding:7px 14px;border-radius:999px;border:1px dashed rgba(117,197,222,.45)}
html body .cpcard .cpadd:hover{background:rgba(117,197,222,.12)}
html body .cpcard .cprow{width:100%;margin-top:6px;justify-content:space-between;flex-wrap:nowrap;gap:10px;padding:6px;border-radius:999px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09)}
html body .cpcard .charname{flex:1;min-width:0;text-align:center;font:400 28px "DM Serif Display",Georgia,serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:none;border:0;padding:0;box-shadow:none;backdrop-filter:none}
html body .cpcard .arrow{width:46px;height:46px;flex:none;border-radius:50%;border:1px solid var(--gb);background:rgba(255,255,255,.08)!important;color:#fff;font-size:20px;transition:background .18s,transform .18s}
html body .cpcard .arrow:hover{background:rgba(117,197,222,.25)!important;transform:scale(1.06)}
html body .cpcard #cp-play{width:100%;padding:16px 28px!important;font-size:16.5px!important;margin-top:4px}
html body .cpcard #cp-play::after{content:"  →"}
/* HUD (runner / temple / mine) */
html body .rh .lab{color:var(--gacc);opacity:1;letter-spacing:.26em;font-size:10.5px}
html body .rh .big{font:400 clamp(44px,6vw,72px)/1 "DM Serif Display",serif;background:linear-gradient(180deg,#fff 30%,#bcd3df);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none;filter:drop-shadow(0 6px 18px rgba(0,0,0,.45))}
html body .rh .chip{border-radius:999px;padding:7px 14px;font:600 13px Inter,sans-serif}
html body .rh.tr button{border-radius:999px;padding:9px 18px;font:600 13px Inter,sans-serif;transition:transform .18s,background .18s}
html body .rh.tr button:hover{transform:translateY(-1px);background:rgba(255,255,255,.16)!important}
html body .rh.bc.chip{padding:10px 20px;border-radius:999px;font:500 12.5px Inter,sans-serif;color:#cfdbe8}
/* game over / result card */
html body .rcard{padding:36px 42px;border-radius:30px;display:flex;flex-direction:column;gap:14px;align-items:center}
html body .rcard h1{font:400 clamp(36px,5vw,54px) "DM Serif Display",serif;background:linear-gradient(180deg,#fff,#a9c6d6);-webkit-background-clip:text;background-clip:text;color:transparent}
html body .rcard p{color:#a9b8c9}
html body #countNum{font-family:"DM Serif Display",serif;color:#fff;text-shadow:0 0 60px rgba(117,197,222,.85),0 8px 40px rgba(0,0,0,.5)}
html body .toast{border-radius:999px;padding:10px 20px;font:600 13px Inter,sans-serif;color:#eef3f8}
html body #camwrap{border-radius:22px;border:1px solid var(--gb);box-shadow:0 16px 50px rgba(0,0,0,.55),0 0 0 4px rgba(255,255,255,.03)}
@media (max-width:700px){
  html body .overlay:has(.cpcard){justify-content:flex-end;align-items:center;padding:0 12px calc(14px + env(safe-area-inset-bottom));
    background:linear-gradient(0deg,rgba(4,7,12,.85) 0%,rgba(4,7,12,.4) 45%,rgba(4,7,12,0) 70%)!important}
  html body .cpcard{width:100%;padding:22px 20px 20px;border-radius:26px;gap:10px}
  html body .cpcard h1{font-size:34px}
  html body .cpcard p{font-size:13.5px}
  html body .cpcard .charname{font-size:24px}
  html body .cpcard #cp-play{padding:15px 24px!important}
  html body .back{left:10px;top:10px;padding:8px 14px}
  html body .rcard{padding:26px 22px;max-width:92vw}
}
@media (max-height:520px){html body .cpcard{padding:18px 22px;gap:8px}html body .cpcard h1{font-size:30px}html body .cpcard p{display:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
/* City HUD + briefing */
html body .cgp{background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(255,255,255,.02)),rgba(12,17,26,.6);border:1px solid rgba(255,255,255,.13);border-radius:20px;-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);box-shadow:0 18px 48px -14px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.14)}
html body .cg .lab{color:#8fb7c8;letter-spacing:.2em}
html body .cg .bar{height:8px;background:rgba(255,255,255,.1)}
html body #cgMis .pg i{background:linear-gradient(90deg,#4aa8cf,#bfeaf7)}
html body .cgModal{background:radial-gradient(ellipse at center,rgba(8,14,24,.55),rgba(4,6,10,.88))}
html body .cgModal .box{border-radius:30px;padding:34px 36px}
html body .cgModal h2{background:linear-gradient(180deg,#fff 20%,#a9c6d6);-webkit-background-clip:text;background-clip:text;color:transparent}
html body .cgModal kbd{background:linear-gradient(#2c3342,#171b25);border:1px solid rgba(255,255,255,.2);border-bottom-width:2px;border-radius:7px;color:#eaf3f9}
html body .cgModal button{background:var(--ice);color:#06202b;font-weight:700;padding:14px 30px;box-shadow:0 12px 30px -8px rgba(117,197,222,.55),inset 0 1px 0 rgba(255,255,255,.6);transition:transform .18s,filter .18s}
html body .cgModal button:hover{transform:translateY(-2px);filter:brightness(1.06)}
html body .cgModal button.gh{background:rgba(255,255,255,.08);color:#eef3f8;border:1px solid rgba(255,255,255,.14);box-shadow:none}
html body .cgModal .st div{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);border-radius:16px}
html body .cgModal .st b{color:#bfeaf7}
html body #cgWp .a{color:#bfeaf7}
html body #chaser{font:600 13px Inter,sans-serif;padding:6px 10px;border-radius:999px;background:rgba(12,17,26,.55);border:1px solid rgba(255,255,255,.13);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}
@media (max-width:700px){
  html body #chaser{bottom:auto!important;top:62px}
  html body .rh.bc{display:none!important}
}
html body.ov-open .tp-hint{display:none!important}
`;
  document.head.appendChild(s);
}

export function toast(msg, ms = 1400) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms);
}

/* ============================================================================================== */
/*  Character list + loading                                                                       */
/* ============================================================================================== */
export async function fetchCharacters() {
  let list = [];
  try {
    const r = await fetch('/CHARM/api/characters.json');
    list = (await r.json()).filter((c) => c.preview_glb);
  } catch (e) {
    console.warn('Could not reach /api/characters', e);
  }
  try {                                           // characters the user uploaded in "My Characters"
    const m = await import('./charm_custom.js');
    const have = new Set(list.map((c) => String(c.name).toLowerCase())), ids = new Set(list.map((c) => String(c.id || '')));
    for (const c of await m.customCharacters()) if (!have.has(c.name.toLowerCase()) && !(c.serverId && ids.has(c.serverId))) list.push(c);
  } catch (e) { console.warn('custom characters unavailable', e); }
  return list;
}

const gltfLoader = new GLTFLoader();
const avatarCache = new Map();

export async function loadAvatar(url, onProgress) {
  if (avatarCache.has(url)) return avatarCache.get(url);
  const gltf = await new Promise((res, rej) => gltfLoader.load(url, res, onProgress, rej));
  const av = new Avatar(gltf.scene);
  avatarCache.set(url, av);
  return av;
}

/** a fresh, un-shared copy of a character (needed when two people / a coach and a player use the same model) */
export async function loadAvatarCopy(url, onProgress) {
  const gltf = await new Promise((res, rej) => gltfLoader.load(url, res, onProgress, rej));
  return new Avatar(gltf.scene);
}

/* ============================================================================================== */
/*  Avatar - posing a Mixamo skeleton by limb DIRECTIONS                                           */
/* ============================================================================================== */
// character frame:  L = character's left, U = up, F = forward.  A direction is [l, u, f].
const KEY = {
  hips: 'hips', spine: 'spine', spine1: 'spine1', spine2: 'spine2', neck: 'neck', head: 'head',
  lArm: 'leftarm', lFore: 'leftforearm', lHand: 'lefthand',
  rArm: 'rightarm', rFore: 'rightforearm', rHand: 'righthand',
  lUp: 'leftupleg', lLeg: 'leftleg', lFoot: 'leftfoot',
  rUp: 'rightupleg', rLeg: 'rightleg', rFoot: 'rightfoot',
};
// which bone each posed bone points towards
const CHILD = {
  hips: 'spine', spine: 'spine1', spine1: 'spine2', spine2: 'neck', neck: 'head',
  lArm: 'lFore', lFore: 'lHand', rArm: 'rFore', rFore: 'rHand',
  lUp: 'lLeg', lLeg: 'lFoot', rUp: 'rLeg', rLeg: 'rFoot',
};
// ---- fingers (Mixamo: LeftHandThumb1..4 etc.; segment j points to joint j+1) and head top
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
for (const [s, side] of [['l', 'left'], ['r', 'right']]) {
  for (const f of FINGERS) for (let j = 1; j <= 4; j++) {
    KEY[`${s}_${f}${j}`] = `${side}hand${f}${j}`;
    if (j < 4) CHILD[`${s}_${f}${j}`] = `${s}_${f}${j + 1}`;
  }
  CHILD[`${s}Hand`] = `${s}_middle1`;
}
KEY.headTop = 'headtopend'; CHILD.head = 'headTop';
export const FINGER_NAMES = FINGERS;
const CORE = ['hips', 'lArm', 'lFore', 'rArm', 'rFore', 'lUp', 'lLeg', 'rUp', 'rLeg'];
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();

const sw = (ang, lat = 0) => { const v = [lat, -Math.cos(ang), Math.sin(ang)]; return v; }; // limb hanging down, swung forward by ang

/* ============================================================================================== */
/*  Procedural face rig: gives ANY character ARKit-named face morph targets (jawOpen, smile, blink,   */
/*  brows ...) by deforming the vertices that are skinned to the head. Works on masks, beards, etc.   */
/* ============================================================================================== */
export function buildFaceMorphs(av) {
  const B = av.bones; av.root.updateMatrixWorld(true);
  const { L, U, F } = av.axes, q = av.inner.quaternion;
  const Lw = L.clone().applyQuaternion(q).normalize(), Uw = U.clone().applyQuaternion(q).normalize(), Fw = F.clone().applyQuaternion(q).normalize();
  const o = new THREE.Vector3(); B.head.getWorldPosition(o);
  const headSet = new Set(); B.head.traverse((b) => { if (b.isBone) headSet.add(b); });
  const meshes = [];
  av.root.traverse((m) => { if (m.isMesh && m.isSkinnedMesh && m.geometry.attributes.skinIndex && !m.morphTargetDictionary) meshes.push(m); });
  const P = new THREE.Vector3();
  const per = [];                     // per mesh: {m, hw, x, y, z}
  const allY = [], allX = [], allZ = [];
  for (const m of meshes) {
    const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = pos.count;
    const bi = m.skeleton.bones.map((b) => headSet.has(b));
    const hw = new Float32Array(n), x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
    m.updateMatrixWorld(true); let cnt = 0;
    for (let i = 0; i < n; i++) {
      let w = 0; for (let k = 0; k < 4; k++) if (bi[si.getComponent(i, k)]) w += sw.getComponent(i, k);
      hw[i] = w;
      P.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(o);
      x[i] = P.dot(Lw); y[i] = P.dot(Uw); z[i] = P.dot(Fw);
      if (w > 0.5) { allY.push(y[i]); allX.push(Math.abs(x[i])); allZ.push(z[i]); cnt++; }
    }
    if (cnt) per.push({ m, hw, x, y, z, n });
  }
  if (allY.length < 80) return false;
  const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * s.length)))]; };
  const yTop = B.headTop ? (() => { const v = new THREE.Vector3(); B.headTop.getWorldPosition(v); return v.sub(o).dot(Uw); })() : pct(allY, 0.995);
  const zMin = pct(allZ, 0.02), zMax = pct(allZ, 0.98), W = Math.max(1e-4, pct(allX, 0.97));
  // chin: lowest point of the FRONT of the head
  const frontY = []; for (const d of per) for (let i = 0; i < d.n; i++) if (d.hw[i] > 0.5 && d.z[i] > zMin + 0.55 * (zMax - zMin)) frontY.push(d.y[i]);
  // beards / long hair hang far below the jaw and are skinned to the head too: never let them define the chin
  const yChin = Math.max(pct(frontY.length > 20 ? frontY : allY, 0.01), -0.25 * yTop);
  const Hf = Math.max(1e-4, yTop - yChin);
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const gs = (v, s) => Math.exp(-0.5 * (v / s) * (v / s));
  const T = { mouth: 0.20, nose: 0.34, eye: 0.52, brow: 0.63, cheek: 0.34 };
  // each target: (x,y,z,t,fw,side) -> [dx,dy,dz] in head frame (L,U,F) metres
  const mouthCorner = (x, t, side) => gs(x - side * 0.34 * W, 0.22 * W) * gs(t - T.mouth, 0.07);
  const eyeG = (x, t, side, st = 0.07) => gs(x - side * 0.40 * W, 0.22 * W) * gs(t - T.eye, st);
  const browG = (x, t, cx, side) => gs(x - side * cx * W, 0.22 * W) * gs(t - T.brow, 0.06);
  const defs = {};
  defs.jawOpen = (x, y, z, t, fw) => { const m = fw * ss(T.mouth + 0.09, T.mouth - 0.05, t) * (0.6 + 0.4 * ss(0.0, 0.2, 0.25 - t)); return [0, -0.22 * Hf * m, -0.05 * Hf * m]; };
  for (const [nm, side] of [['Left', 1], ['Right', -1]]) {
    defs['mouthSmile' + nm] = (x, y, z, t, fw) => { const g = fw * mouthCorner(x, t, side), c = fw * gs(x - side * 0.5 * W, 0.3 * W) * gs(t - T.cheek, 0.07); return [side * 0.06 * Hf * g, 0.11 * Hf * g + 0.03 * Hf * c, 0.01 * Hf * g]; };
    defs['mouthFrown' + nm] = (x, y, z, t, fw) => { const g = fw * mouthCorner(x, t, side); return [0, -0.07 * Hf * g, 0]; };
    defs['mouthStretch' + nm] = (x, y, z, t, fw) => { const g = fw * mouthCorner(x, t, side); return [side * 0.08 * Hf * g, 0, 0]; };
    defs['mouthUpperUp' + nm] = (x, y, z, t, fw) => { const g = fw * gs(x - side * 0.15 * W, 0.2 * W) * gs(t - (T.mouth + 0.05), 0.04); return [0, 0.05 * Hf * g, 0]; };
    defs['mouthLowerDown' + nm] = (x, y, z, t, fw) => { const g = fw * gs(x - side * 0.15 * W, 0.2 * W) * gs(t - (T.mouth - 0.05), 0.04); return [0, -0.07 * Hf * g, 0]; };
    defs['eyeBlink' + nm] = (x, y, z, t, fw) => { const g = fw * eyeG(x, t, side), yl = yChin + (T.eye - 0.01) * Hf; return [0, -(y - yl) * 0.95 * g, 0]; };
    defs['eyeSquint' + nm] = (x, y, z, t, fw) => { const g = fw * eyeG(x, t, side), yl = yChin + (T.eye - 0.01) * Hf; return [0, -(y - yl) * 0.4 * g, 0]; };
    defs['eyeWide' + nm] = (x, y, z, t, fw) => { const g = fw * eyeG(x, t, side, 0.09), yl = yChin + T.eye * Hf; return [0, (y - yl) * 0.35 * g, 0]; };
    defs['browDown' + nm] = (x, y, z, t, fw) => { const g = fw * browG(x, t, 0.4, side); return [-side * 0.01 * Hf * g, -0.07 * Hf * g, 0]; };
    defs['browOuterUp' + nm] = (x, y, z, t, fw) => { const g = fw * browG(x, t, 0.62, side); return [0, 0.08 * Hf * g, 0]; };
    defs['cheekSquint' + nm] = (x, y, z, t, fw) => { const g = fw * gs(x - side * 0.5 * W, 0.3 * W) * gs(t - T.cheek, 0.07); return [0, 0.04 * Hf * g, 0.01 * Hf * g]; };
  }
  defs.browInnerUp = (x, y, z, t, fw) => { const g = fw * (browG(x, t, 0.18, 1) + browG(x, t, 0.18, -1)); return [0, 0.08 * Hf * Math.min(1, g), 0]; };
  defs.mouthPucker = (x, y, z, t, fw) => { const g = fw * gs(t - T.mouth, 0.07) * gs(x, 0.45 * W); return [-x * 0.45 * g, 0, 0.05 * Hf * g]; };
  defs.mouthFunnel = (x, y, z, t, fw) => { const g = fw * gs(t - T.mouth, 0.08) * gs(x, 0.45 * W); return [-x * 0.3 * g, 0, 0.04 * Hf * g]; };
  defs.cheekPuff = (x, y, z, t, fw) => { const g = fw * gs(t - T.cheek, 0.08) * gs(Math.abs(x) - 0.5 * W, 0.28 * W); return [Math.sign(x) * 0.05 * Hf * g, 0, 0.05 * Hf * g]; };
  const names = Object.keys(defs), tmp = new THREE.Vector3();
  const FACE_GAIN = 1.5; let movedCount = 0;
  for (const d of per) {
    const { m, hw, x, y, z, n } = d, inv = new THREE.Matrix3().setFromMatrix4(m.matrixWorld).invert();
    const arrs = names.map(() => new Float32Array(n * 3));
    let maxJ = 0, jIdx = names.indexOf('jawOpen');
    for (let i = 0; i < n; i++) {
      if (hw[i] < 0.5) continue;
      // keep strictly to the face region: nothing far from the head can ever move
      if (Math.abs(x[i]) > 1.6 * W || y[i] < yChin - 0.35 * Hf || y[i] > yTop + 0.25 * Hf) continue;
      const fw = ss(zMin + 0.40 * (zMax - zMin), zMin + 0.75 * (zMax - zMin), z[i]) * ss(0.5, 0.9, hw[i]);
      if (fw < 1e-3) continue;
      const t = (y[i] - yChin) / Hf;
      for (let k = 0; k < names.length; k++) {
        const dv = defs[names[k]](x[i], y[i], z[i], t, fw);
        if (dv[0] === 0 && dv[1] === 0 && dv[2] === 0) continue;
        dv[0] *= FACE_GAIN; dv[1] *= FACE_GAIN; dv[2] *= FACE_GAIN;
        if (k === jIdx) { maxJ = Math.max(maxJ, Math.hypot(dv[0], dv[1], dv[2])); movedCount++; }
        tmp.set(0, 0, 0).addScaledVector(Lw, dv[0]).addScaledVector(Uw, dv[1]).addScaledVector(Fw, dv[2]).applyMatrix3(inv);
        arrs[k][i * 3] = tmp.x; arrs[k][i * 3 + 1] = tmp.y; arrs[k][i * 3 + 2] = tmp.z;
      }
    }
    if (typeof window !== 'undefined' && window.__FACE_DEBUG_SCALE) for (const a of arrs) for (let i = 0; i < a.length; i++) a[i] *= window.__FACE_DEBUG_SCALE;   // test hook only
    const g = m.geometry; g.morphTargetsRelative = true;
    g.morphAttributes.position = arrs.map((a, k) => { const at = new THREE.BufferAttribute(a, 3); at.name = names[k]; return at; });
    m.updateMorphTargets();
    // self-check: measure what the renderer will REALLY do (skinning + bind matrices can rescale the offsets) and correct it
    try {
      m.skeleton.update(); const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), ji = m.morphTargetDictionary.jawOpen;
      let meas = 0, step = Math.max(1, (n / 8000) | 0);
      for (let i = 0; i < n; i += step) {
        if (hw[i] < 0.5) continue;
        m.morphTargetInfluences.fill(0); m.getVertexPosition(i, p0); m.morphTargetInfluences[ji] = 1; m.getVertexPosition(i, p1);
        p0.applyMatrix4(m.matrixWorld); p1.applyMatrix4(m.matrixWorld); meas = Math.max(meas, p0.distanceTo(p1));
      }
      m.morphTargetInfluences.fill(0);
      if (maxJ > 0 && meas > 0 && isFinite(meas)) {
        const r = maxJ / meas;
        if (Math.abs(r - 1) > 0.05) for (const at of g.morphAttributes.position) { const a = at.array; for (let i = 0; i < a.length; i++) a[i] *= r; }
        console.info('[CHARM face] mesh', m.name, 'offset correction x' + r.toFixed(3));
        // worst case: every expression at 100% at once must still stay inside the face region
        let worst = 0;
        for (let i = 0; i < n; i += step) {
          if (hw[i] < 0.5) continue;
          m.morphTargetInfluences.fill(0); m.getVertexPosition(i, p0);
          m.morphTargetInfluences.fill(1); m.getVertexPosition(i, p1);
          p0.applyMatrix4(m.matrixWorld); p1.applyMatrix4(m.matrixWorld); worst = Math.max(worst, p0.distanceTo(p1));
        }
        m.morphTargetInfluences.fill(0);
        if (!(worst < 0.9 * Hf)) throw new Error('unsafe displacement ' + worst);
      } else if (maxJ > 0) throw new Error('could not measure');
    } catch (e) {
      console.warn('[CHARM face] disabled for mesh', m.name, e);
      g.morphAttributes.position = []; m.morphTargetDictionary = undefined; m.morphTargetInfluences = undefined;
    }
  }
  av.faceInfo = { Hf, W, yChin, moved: movedCount };
  if (movedCount < 60) { console.warn('[CHARM face] too few face vertices found (' + movedCount + ') - face rig not reliable'); }
  return true;
}

export class Avatar {
  constructor(scene) {
    this.model = scene;
    this.inner = new THREE.Group();   // facing fix + scale + foot offset
    this.root = new THREE.Group();    // game position / yaw
    this.inner.add(this.model);
    this.root.add(this.inner);
    this.bones = {};
    const byName = {};
    scene.traverse((o) => { if (o.isBone) byName[norm(o.name)] = o; });
    for (const [k, n] of Object.entries(KEY)) if (byName[n]) this.bones[k] = byName[n];
    this.rigged = CORE.every((k) => this.bones[k]);
    this.cur = {};
    this.time = 0;
    this.morphMeshes = [];                      // meshes that carry face blendshapes (ARKit / VRM / Fuse style names)
    this.morphNames = new Set();
    scene.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && o.morphTargetInfluences) {
      this.morphMeshes.push(o); Object.keys(o.morphTargetDictionary).forEach((n) => this.morphNames.add(n)); } });
    this._setupRest();
    this.root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    this.procFace = false;
    if (this.rigged && this.bones.head && !this.morphNames.has('jawOpen') && !(scene.userData && scene.userData.customFace)) {
      try { this.procFace = buildFaceMorphs(this); } catch (e) { console.warn('face morph build failed', e); }
      if (this.procFace) { this.morphMeshes = []; this.morphNames = new Set();
        this.root.traverse((o) => { if (o.isMesh && o.morphTargetDictionary) { this.morphMeshes.push(o); Object.keys(o.morphTargetDictionary).forEach((n) => this.morphNames.add(n)); } }); }
    }
  }

  _setupRest() {
    this.model.updateMatrixWorld(true);
    // size & feet
    const box = new THREE.Box3().setFromObject(this.model);
    const size = box.getSize(new THREE.Vector3());
    this.scale = 1.78 / Math.max((this.model.userData && this.model.userData.refHeight) || size.y, 1e-4);
    if (!this.rigged) {
      this.inner.scale.setScalar(this.scale);
      this.inner.position.y = -box.min.y * this.scale;
      return;
    }
    const B = this.bones;
    this.order = [];
    const seen = new Set();
    const keyOf = new Map(Object.entries(B).map(([k, b]) => [b, k]));
    this.model.traverse((o) => { if (o.isBone) { this.order.push(o); } });  // traverse is parent-first
    this.rest = new Map();
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    for (const b of this.order) {
      b.getWorldPosition(wp); b.getWorldQuaternion(wq);
      this.rest.set(b, { lq: b.quaternion.clone(), wq: wq.clone(), wp: wp.clone() });
    }
    const pos = (k) => this.rest.get(B[k]).wp;
    const U = pos('head' in B ? 'head' : 'spine2').clone().sub(pos('hips')).normalize();
    const Lraw = pos('lArm').clone().sub(pos('rArm'));
    const L = Lraw.sub(U.clone().multiplyScalar(Lraw.dot(U))).normalize();
    const F = new THREE.Vector3().crossVectors(L, U).normalize();
    this.axes = { L, U, F };
    // rest direction of every posed bone
    this.restDir = {};
    for (const [k, ck] of Object.entries(CHILD)) {
      if (B[k] && B[ck]) this.restDir[k] = pos(ck).clone().sub(pos(k)).normalize();
    }
    // palm orientation at rest (index knuckle minus pinky knuckle) - used to give the live hand its roll
    this.restAcross = {};
    for (const s of ['l', 'r']) if (B[`${s}_index1`] && B[`${s}_pinky1`]) this.restAcross[`${s}Hand`] = pos(`${s}_index1`).clone().sub(pos(`${s}_pinky1`)).normalize();
    // parent world rotation of the topmost bones (non-bone parents)
    this.parentRestWQ = new Map();
    for (const b of this.order) {
      if (!b.parent || !b.parent.isBone) {
        const q = new THREE.Quaternion(); if (b.parent) b.parent.getWorldQuaternion(q);
        this.parentRestWQ.set(b, q);
      }
    }
    this.keyOf = keyOf;
    // face -Z (the game camera looks down -Z behind the character)
    const Fh = F.clone().setY(0).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(Fh, new THREE.Vector3(0, 0, -1));
    this.inner.quaternion.copy(q);
    this.inner.scale.setScalar(this.scale);
    this.inner.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(this.model);
    this.inner.position.y = -box2.min.y;       // box2 already includes scale/rotation: lift feet to y=0
    this.inner.position.x = -(box2.min.x + box2.max.x) / 2;
    this.inner.position.z = -(box2.min.z + box2.max.z) / 2;
    this._wq = new Map();
  }

  /** Pose the skeleton. dirs = { key: [l,u,f] } (character-frame directions); k = smoothing 0..1 */
  setDirs(dirs, k = 1) {
    if (!this.rigged) return;
    const { L, U, F } = this.axes;
    for (const b of this.order) {
      const rest = this.rest.get(b);
      const parentWQ = (b.parent && b.parent.isBone) ? this._wq.get(b.parent) : this.parentRestWQ.get(b);
      const key = this.keyOf.get(b);
      let target = rest.lq;
      const d = key && dirs[key];
      if (d && this.restDir[key]) {
        _v1.set(0, 0, 0).addScaledVector(L, d[0]).addScaledVector(U, d[1]).addScaledVector(F, d[2]);
        if (_v1.lengthSq() > 1e-8) {
          _v1.normalize();
          _q1.setFromUnitVectors(this.restDir[key], _v1);            // minimal rotation rest -> target
          _q2.copy(_q1).multiply(rest.wq);                           // target world rotation
          const ra = this.restAcross && this.restAcross[key], tr = dirs[key + 'Roll'];
          if (ra && tr) {                                            // twist about the hand axis so the palm faces the way the user's palm does
            const ta = new THREE.Vector3().set(0, 0, 0).addScaledVector(L, tr[0]).addScaledVector(U, tr[1]).addScaledVector(F, tr[2]);
            const ca = ra.clone().applyQuaternion(_q1);
            ta.addScaledVector(_v1, -ta.dot(_v1)); ca.addScaledVector(_v1, -ca.dot(_v1));
            if (ta.lengthSq() > 1e-6 && ca.lengthSq() > 1e-6) {
              ta.normalize(); ca.normalize();
              const ang = Math.atan2(new THREE.Vector3().crossVectors(ca, ta).dot(_v1), ca.dot(ta));
              _q2.premultiply(new THREE.Quaternion().setFromAxisAngle(_v1, clamp(ang, -2.2, 2.2)));
            }
          }
          if (key === 'head' && dirs.headYaw) {                      // turn of the head about the up axis (live tracking)
            _q1.setFromAxisAngle(U, dirs.headYaw); _q2.premultiply(_q1);
          }
          target = new THREE.Quaternion().copy(parentWQ).invert().multiply(_q2);
        }
      }
      if (k >= 1) b.quaternion.copy(target); else b.quaternion.slerp(target, k);
      let wq = this._wq.get(b); if (!wq) { wq = new THREE.Quaternion(); this._wq.set(b, wq); }
      wq.copy(parentWQ).multiply(b.quaternion);
    }
  }

  /* ---------------------------------------------------------------- procedural poses */
  // each returns {dirs, bob, lean}  (bob = vertical body offset in metres, lean = forward body tilt in radians)
  _stand(t) {
    const br = Math.sin(t * 1.8) * 0.015;
    return { dirs: {
      hips: [0, 1, 0], spine: [0, 1, 0.02], spine1: [0, 1, 0.02], spine2: [0, 1, 0.02], neck: [0, 1, 0.03],
      lArm: [0.22, -1, 0.04 + br], lFore: [0.1, -1, 0.25], rArm: [-0.22, -1, 0.04 + br], rFore: [-0.1, -1, 0.25],
      lUp: [0.06, -1, 0], lLeg: [0.05, -1, 0], rUp: [-0.06, -1, 0], rLeg: [-0.05, -1, 0] }, bob: br * 0.4, lean: 0 };
  }

  _run(phase, amp = 1, sprint = 0) {
    const s = (p) => Math.sin(phase + p), c = (p) => Math.cos(phase + p);
    const legA = (p) => 0.75 * amp * s(p) + 0.1;
    const kneeFlex = (p) => 0.12 + (0.9 + 0.35 * sprint) * amp * Math.max(0, c(p));
    const armA = (p) => -0.8 * amp * s(p);
    const lean = 0.1 + 0.12 * sprint;
    const dirs = {
      hips: [0, 1, 0.1 * lean], spine: [0, 1, lean], spine1: [0, 1, lean * 0.8], spine2: [0, 1, lean * 0.6], neck: [0, 1, 0.05],
      lUp: sw(legA(0), 0.06), lLeg: sw(legA(0) - kneeFlex(0), 0.04),
      rUp: sw(legA(Math.PI), -0.06), rLeg: sw(legA(Math.PI) - kneeFlex(Math.PI), -0.04),
      lArm: sw(armA(Math.PI), 0.2), lFore: sw(armA(Math.PI) + 1.25, 0.1),
      rArm: sw(armA(0), -0.2), rFore: sw(armA(0) + 1.25, -0.1),
    };
    return { dirs, bob: Math.abs(s(0)) * 0.06 * amp, lean };
  }

  _walk(phase, amp = 1) {
    const s = (p) => Math.sin(phase + p), c = (p) => Math.cos(phase + p);
    const dirs = {
      hips: [0, 1, 0], spine: [0, 1, 0.03], spine1: [0, 1, 0.03], spine2: [0, 1, 0.02], neck: [0, 1, 0.02],
      lUp: sw(0.45 * amp * s(0), 0.05), lLeg: sw(0.45 * amp * s(0) - 0.45 * amp * Math.max(0, c(0)), 0.04),
      rUp: sw(0.45 * amp * s(Math.PI), -0.05), rLeg: sw(0.45 * amp * s(Math.PI) - 0.45 * amp * Math.max(0, c(Math.PI)), -0.04),
      lArm: sw(-0.4 * amp * s(Math.PI), 0.2), lFore: sw(-0.4 * amp * s(Math.PI) + 0.35, 0.1),
      rArm: sw(-0.4 * amp * s(0), -0.2), rFore: sw(-0.4 * amp * s(0) + 0.35, -0.1),
    };
    return { dirs, bob: Math.abs(s(0)) * 0.025 * amp, lean: 0.03 };
  }

  _jump(t) {   // t: 0..1 over the jump arc
    const tuck = Math.sin(clamp(t, 0, 1) * Math.PI);
    return { dirs: {
      hips: [0, 1, 0.05], spine: [0, 1, 0.1], spine1: [0, 1, 0.08], spine2: [0, 1, 0.05], neck: [0, 1, 0.05],
      lUp: sw(0.5 + 0.5 * tuck, 0.1), lLeg: sw(-0.6 - 0.5 * tuck, 0.05),
      rUp: sw(0.1, -0.1), rLeg: sw(-0.5 * tuck - 0.2, -0.05),
      lArm: [0.45, 0.85, 0.2], lFore: [0.4, 1, 0.1], rArm: [-0.45, 0.85, 0.2], rFore: [-0.4, 1, 0.1] }, bob: 0, lean: 0.05 };
  }

  _slide(t) {
    return { dirs: {
      hips: [0, 1, 0.5], spine: [0, 0.8, 0.75], spine1: [0, 0.8, 0.7], spine2: [0, 0.85, 0.6], neck: [0, 1, 0.3],
      lUp: sw(1.25, 0.06), lLeg: sw(0.1, 0.04), rUp: sw(1.05, -0.06), rLeg: sw(-0.1, -0.04),
      lArm: [0.25, -0.5, 0.9], lFore: [0.2, -0.2, 1], rArm: [-0.25, -0.5, 0.9], rFore: [-0.2, -0.2, 1] }, bob: -0.42, lean: 0.35 };
  }

  _punch(t, side = 1) {      // t: 0..1, side +1 right fist, -1 left
    const ext = Math.sin(clamp(t, 0, 1) * Math.PI);
    const d = this._stand(0).dirs;
    const L = side > 0 ? 'r' : 'l', G = side > 0 ? 'l' : 'r';
    d[L + 'Arm'] = [side * -0.15, 0.2 * ext, 0.5 + 0.55 * ext]; d[L + 'Fore'] = [side * -0.1, 0.05, 1];
    d[G + 'Arm'] = [side * 0.3, -0.4, 0.5]; d[G + 'Fore'] = [side * 0.1, 0.4, 0.9];
    d.spine = [side * 0.15 * ext, 1, 0.05]; d.spine1 = d.spine; d.spine2 = d.spine;
    d.lUp = sw(0.25, 0.14); d.lLeg = sw(-0.2, 0.1); d.rUp = sw(-0.25, -0.14); d.rLeg = sw(-0.1, -0.1);
    return { dirs: d, bob: -0.05, lean: 0.1 };
  }

  _dance(t) {
    const s = Math.sin(t * 6), c = Math.cos(t * 6), d2 = Math.sin(t * 3);
    const d = this._stand(0).dirs;
    d.lArm = [0.6, 0.55 + 0.4 * s, 0.1]; d.lFore = [0.5, 0.9, 0.2 * c];
    d.rArm = [-0.6, 0.55 - 0.4 * s, 0.1]; d.rFore = [-0.5, 0.9, -0.2 * c];
    d.spine = [0.25 * d2, 1, 0]; d.spine1 = d.spine; d.spine2 = d.spine; d.hips = [-0.2 * d2, 1, 0];
    d.lUp = sw(0.25 * Math.max(0, s), 0.2 + 0.1 * c); d.lLeg = sw(-0.45 * Math.max(0, s), 0.1);
    d.rUp = sw(0.25 * Math.max(0, -s), -0.2 + 0.1 * c); d.rLeg = sw(-0.45 * Math.max(0, -s), -0.1);
    return { dirs: d, bob: -0.03 + Math.abs(s) * 0.05, lean: 0 };
  }

  _fall(t) {
    return { dirs: { hips: [0, 1, 0], spine: [0, 1, 0], lArm: [0.9, 0.1, 0.1], lFore: [1, 0, 0], rArm: [-0.9, 0.1, 0.1], rFore: [-1, 0, 0],
      lUp: [0.3, -1, 0.1], lLeg: [0.3, -1, 0], rUp: [-0.3, -1, 0.1], rLeg: [-0.3, -1, 0] }, bob: 0, lean: 0 };
  }

  _sit() {
    return { dirs: { hips: [0, 1, 0], spine: [0, 1, 0.05], spine1: [0, 1, 0.05], spine2: [0, 1, 0.05],
      lUp: [0.08, -0.05, 1], lLeg: [0.05, -1, 0.1], rUp: [-0.08, -0.05, 1], rLeg: [-0.05, -1, 0.1],
      lArm: [0.3, -0.6, 0.7], lFore: [0.1, 0.1, 1], rArm: [-0.3, -0.6, 0.7], rFore: [-0.1, 0.1, 1] }, bob: -0.45, lean: 0 };
  }

  /** Main entry: mode in idle|run|walk|jump|slide|punch|dance|fall|sit, with options. */
  animate(dt, mode, o = {}) {
    this.time += dt;
    let p;
    switch (mode) {
      case 'run': this.phase = (this.phase || 0) + dt * (o.rate || 11); p = this._run(this.phase, o.amp ?? 1, o.sprint || 0); break;
      case 'walk': this.phase = (this.phase || 0) + dt * (o.rate || 7); p = this._walk(this.phase, o.amp ?? 1); break;
      case 'jump': p = this._jump(o.t || 0); break;
      case 'slide': p = this._slide(o.t || 0); break;
      case 'punch': p = this._punch(o.t || 0, o.side || 1); break;
      case 'dance': p = this._dance(this.time); break;
      case 'fall': p = this._fall(o.t || 0); break;
      case 'sit': p = this._sit(); break;
      default: p = this._stand(this.time);
    }
    if (o.dirsOverride) Object.assign(p.dirs, o.dirsOverride);      // e.g. webcam-mirrored arms
    if (o.bobOverride !== undefined) p.bob = o.bobOverride;
    this.setDirs(p.dirs, 1 - Math.exp(-dt * (o.smooth || 20)));
    // body-level motion (also the only animation for non-Mixamo characters)
    const off = (this.bobTarget = p.bob);
    this.bobCur = damp(this.bobCur ?? 0, off, 20, dt);
    this.leanCur = damp(this.leanCur ?? 0, p.lean, 12, dt);
    this.model.position.y = this.bobCur / this.scale;
    if (!this.rigged) {
      this.model.rotation.x = -this.leanCur * 0.6 + (mode === 'slide' ? -0.5 : 0);
      this.model.position.y += Math.abs(Math.sin(this.time * 9)) * (mode === 'run' ? 0.04 : 0) / this.scale;
      if (mode === 'jump') this.model.rotation.z = Math.sin(this.time * 14) * 0.05; else this.model.rotation.z = 0;
    }
  }

  /** Drive face blendshapes. scores = { blendshapeName: 0..1 } (MediaPipe/ARKit names). Returns how many were applied. */
  applyFace(scores, mirror = false, k = 0.5) {
    if (!this.morphMeshes.length || !scores) return 0;
    const flip = (n) => mirror ? n.replace(/Left/g, '\0').replace(/Right/g, 'Left').replace(/\0/g, 'Right') : n;
    const alias = {
      jawOpen: ['viseme_aa', 'mouthOpen', 'jaw_open', 'MouthOpen', 'Mouth_Open'],
      mouthSmileLeft: ['mouthSmile_L', 'smile_L'], mouthSmileRight: ['mouthSmile_R', 'smile_R'],
      eyeBlinkLeft: ['blink_L', 'Blink_L', 'eyeBlink_L', 'eyesClosed'], eyeBlinkRight: ['blink_R', 'Blink_R', 'eyeBlink_R'],
      browInnerUp: ['browsUp', 'BrowsUp'],
    };
    const norm2 = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
    let hit = 0;
    for (const mesh of this.morphMeshes) {
      const dict = mesh.morphTargetDictionary, lower = {};
      for (const n of Object.keys(dict)) lower[norm2(n)] = dict[n];
      for (const [name, val] of Object.entries(scores)) {
        const tgt = flip(name);
        let idx = lower[norm2(tgt)];
        if (idx === undefined && alias[tgt]) for (const a of alias[tgt]) if (lower[norm2(a)] !== undefined) { idx = lower[norm2(a)]; break; }
        if (idx === undefined) continue;
        const tv = this.procFace ? Math.min(this.exprMax || 1, val * 1.25 * (this.exprGain || 1)) : val; mesh.morphTargetInfluences[idx] += (tv - mesh.morphTargetInfluences[idx]) * k; hit++;
      }
    }
    return hit;
  }

  /** Build arm directions (to pass as dirsOverride) from MediaPipe WORLD landmarks. */
  static armsFromPose(wl) {
    const v = (a, b) => { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z; return [x, -y, -z * 0.8]; };
    return {
      lArm: v(wl[11], wl[13]), lFore: v(wl[13], wl[15]),
      rArm: v(wl[12], wl[14]), rFore: v(wl[14], wl[16]),
    };
  }
  static legsFromPose(wl) {
    const v = (a, b) => { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z; return [x, -y, -z * 0.8]; };
    return { lUp: v(wl[23], wl[25]), lLeg: v(wl[25], wl[27]), rUp: v(wl[24], wl[26]), rLeg: v(wl[26], wl[28]) };
  }
}

/* ============================================================================================== */
/*  Character picker overlay (turntable preview, uses the game's own renderer/scene)               */
/* ============================================================================================== */
export class CharacterPicker {
  /**  opts: {scene, camera, title, subtitle, onStart(avatar,charInfo), pedestalPos}  */
  constructor(opts) {
    this.o = opts; this.list = []; this.idx = 0; this.avatar = null; this.active = false; this.token = 0;
    this.ui = document.createElement('div');
    this.ui.className = 'overlay';
    this.ui.innerHTML = `
      <div class="cpcard"><div class="cpkick">${opts.kicker || 'CHARM Games'}</div><h1>${opts.title}</h1><p>${opts.subtitle || ''}</p>
      <div class="row cprow">
        <button class="arrow" id="cp-prev">‹</button><div class="charname" id="cp-name">Loading…</div><button class="arrow" id="cp-next">›</button>
      </div>
      <button class="btn" id="cp-play" disabled>Play</button>
      <p id="cp-hint"></p><a class="cpadd" href="/CHARM/games/characters.html">+ Upload your own character</a></div>`;
    document.body.appendChild(this.ui);
    this.$ = (id) => this.ui.querySelector(id);
    this.$('#cp-prev').onclick = () => this.step(-1);
    this.$('#cp-next').onclick = () => this.step(1);
    this.$('#cp-play').onclick = () => { this.hide(); this.o.onStart(this.avatar, this.list[this.idx]); };
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'ArrowLeft') this.step(-1); else if (e.code === 'ArrowRight') this.step(1);
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!this.$('#cp-play').disabled) this.$('#cp-play').click(); }
    });
  }
  async init() {
    this.list = await fetchCharacters();
    const want = new URLSearchParams(location.search).get('char');
    if (want) { const i = this.list.findIndex((c) => c.id === want); if (i >= 0) this.idx = i; }
    if (!this.list.length) {
      this.$('#cp-name').textContent = 'No characters found';
      this.$('#cp-hint').textContent = 'Open this page through the CHARM server (python app.py → http://127.0.0.1:5000/games) so /api/characters is available.';
      return;
    }
    await this.select(this.idx);
  }
  show() { this.active = true; this.ui.style.display = 'flex'; if (this.avatar) this.o.scene.add(this.avatar.root); }
  hide() { this.active = false; this.ui.style.display = 'none'; }
  async step(d) { if (!this.list.length) return; this.idx = (this.idx + d + this.list.length) % this.list.length; await this.select(this.idx); }
  async select(i) {
    const my = ++this.token;
    const c = this.list[i];
    this.$('#cp-name').textContent = c.name;
    this.$('#cp-play').disabled = true;
    this.$('#cp-hint').textContent = 'Loading model…';
    if (this.avatar) this.o.scene.remove(this.avatar.root);
    try {
      const av = await loadAvatar(c.preview_glb);
      if (my !== this.token) return;
      this.avatar = av;
      av.root.position.copy(this.o.pedestalPos || new THREE.Vector3());
      av.root.rotation.y = 0;
      this.o.scene.add(av.root);
      this.$('#cp-play').disabled = false;
      this.$('#cp-hint').textContent = av.rigged ? '' : 'This character has no Mixamo skeleton, so it will move as one solid piece (no limb animation).';
    } catch (e) {
      console.error(e);
      this.$('#cp-hint').textContent = 'Could not load this character.';
    }
  }
  update(dt) {            // call every frame while active
    if (!this.active || !this.avatar) return;
    this.avatar.root.rotation.y += dt * 0.7;
    this.avatar.animate(dt, 'idle');
  }
}

/* ============================================================================================== */
/*  Input: keyboard + webcam (MediaPipe pose)                                                      */
/* ============================================================================================== */
const MP_VERSION = '0.10.14';
const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();     // edge-triggered this frame
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // webcam derived
    this.cam = { on: false, ready: false, calibrated: false, moveX: 0, jump: false, duck: false, attack: 0, speed: 0, lm: null, wl: null, visible: false };
    this._edge = { tiltArmed: true, jumpCool: 0, atkCool: 0 };
    setInterval(() => document.body.classList.toggle('ov-open', [...document.querySelectorAll('.overlay,.cgModal')].some((e) => getComputedStyle(e).display !== 'none' && e.id !== 'count')), 250);
    const tm = window.CHARM_TOUCH;
    if (tm && window.matchMedia && matchMedia('(pointer:coarse)').matches) { if (tm === 'stick') this._touchStick(); else this._touchSwipe(); }
  }
  _tap(code, ms = 90) { this.pressed.add(code); this.keys.add(code); setTimeout(() => this.keys.delete(code), ms); }
  _touchSwipe() {
    const hint = document.createElement('div'); hint.className = 'tp-hint';
    hint.textContent = 'Swipe ← → to move · ↑ jump · ↓ slide'; document.body.appendChild(hint);
    setTimeout(() => { hint.style.opacity = 0; }, 6000); setTimeout(() => hint.remove(), 7000);
    let t0 = null;
    const okTarget = (el) => el && el.tagName === 'CANVAS';
    addEventListener('touchstart', (e) => { if (!okTarget(e.target) || e.touches.length !== 1) { t0 = null; return; } const t = e.touches[0]; t0 = { x: t.clientX, y: t.clientY, done: false, at: performance.now() }; }, { passive: true });
    addEventListener('touchmove', (e) => {
      if (!t0 || t0.done) return; const t = e.touches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y;
      if (Math.abs(dx) < 26 && Math.abs(dy) < 26) return; t0.done = true;
      if (Math.abs(dx) > Math.abs(dy)) this._tap(dx < 0 ? 'ArrowLeft' : 'ArrowRight'); else this._tap(dy < 0 ? 'ArrowUp' : 'ArrowDown');
    }, { passive: true });
    addEventListener('touchend', () => { if (t0 && !t0.done && performance.now() - t0.at < 280) this._tap('ArrowUp'); t0 = null; }, { passive: true });
  }
  _touchStick() {
    const st = document.createElement('div'); st.className = 'tp-stick'; st.innerHTML = '<i></i>'; document.body.appendChild(st);
    const knob = st.firstChild, dirs = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' };
    const set = (c, on) => { if (on) { if (!this.keys.has(c)) this.pressed.add(c); this.keys.add(c); } else this.keys.delete(c); };
    let id = null;
    const upd = (e) => {
      const r = st.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = e.clientX - cx, dy = e.clientY - cy; const m = Math.hypot(dx, dy), max = r.width / 2 - 8;
      if (m > max) { dx *= max / m; dy *= max / m; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      const n = Math.hypot(dx, dy) / max;
      set(dirs.left, dx < -max * 0.3); set(dirs.right, dx > max * 0.3); set(dirs.up, dy < -max * 0.3); set(dirs.down, dy > max * 0.3);
      set('ShiftLeft', n > 0.92);
    };
    const end = () => { id = null; knob.style.transform = ''; Object.values(dirs).forEach((c) => set(c, false)); set('ShiftLeft', false); };
    st.addEventListener('pointerdown', (e) => { id = e.pointerId; st.setPointerCapture(id); upd(e); e.preventDefault(); e.stopPropagation(); });
    st.addEventListener('pointermove', (e) => { if (e.pointerId === id) upd(e); });
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
    const b = document.createElement('div'); b.className = 'tp-btns';
    b.innerHTML = '<button class="hit" data-k="KeyF" data-hold="1">PUNCH / FIRE</button><button data-k="Space">JUMP</button><button data-k="KeyE">CAR</button><button data-k="KeyQ">SWAP</button><button data-k="KeyR">RELOAD</button>';
    document.body.appendChild(b);
    const vis = () => { const blocked = [...document.querySelectorAll('.overlay,.cgModal')].some((e) => getComputedStyle(e).display !== 'none' && e.id !== 'count'); st.style.display = b.style.display = blocked ? 'none' : ''; };
    setInterval(vis, 250); vis();
    b.querySelectorAll('button').forEach((el) => {
      const k = el.dataset.k, hold = !!el.dataset.hold;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); if (hold) set(k, true); else this._tap(k, 120); });
      const up = () => { el.classList.remove('on'); if (hold) set(k, false); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
    });
  }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); this.cam.jumpEdge = false; this.cam.attackEdge = 0; }

  async enableWebcam() {
    const wrap = document.createElement('div'); wrap.id = 'camwrap'; wrap.style.display = 'block';
    wrap.innerHTML = '<video playsinline muted></video><canvas></canvas><div id="camstat">starting camera…</div>';
    document.body.appendChild(wrap);
    this.video = wrap.querySelector('video'); this.canvas = wrap.querySelector('canvas'); this.stat = wrap.querySelector('#camstat');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
      this.video.srcObject = stream; await this.video.play();
      this.stat.textContent = 'loading pose model…';
      const mp = await import(MP_BUNDLE);
      const fileset = await mp.FilesetResolver.forVisionTasks(MP_WASM);
      const mk = (delegate) => mp.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: window.CHARM_POSE_MODEL || MP_MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
      this.mp = mp; this.fileset = fileset;
      this.landmarker = await mk('CPU'); /* CPU delegate: predictable, and doesn't fight three.js for the GPU */
      this.cam.on = true; this.cam.ready = true; this.cal = []; this._lastT = -1;
      this.stat.textContent = 'step back so your whole body is visible';
      toast('Webcam on - stand back, full body in view, then stand still to calibrate (or press C)', 4000);
      return true;
    } catch (e) {
      console.error(e);
      this.stat.textContent = 'camera unavailable';
      toast('Webcam not available - using keyboard (' + (e.message || e) + ')', 4000);
      this.cam.on = false;
      return false;
    }
  }
  disableWebcam() {
    if (this.video && this.video.srcObject) this.video.srcObject.getTracks().forEach((t) => t.stop());
    const w = document.getElementById('camwrap'); if (w) w.remove();
    this.cam.on = false; this.cam.ready = false; this.cam.calibrated = false;
  }
  recalibrate() { this.cam.calibrated = false; this.cal = []; toast('Calibrating - stand still, arms relaxed'); }

  /** call every frame */
  updateCam(dt) {
    const cam = this.cam;
    this._edge.jumpCool -= dt; this._edge.atkCool -= dt;
    if (!cam.on || !this.landmarker || this.video.readyState < 2) return;
    if (this.video.currentTime === this._lastT) return;
    this._lastT = this.video.currentTime;
    const nowS = performance.now() / 1000; dt = this._lastDet ? Math.min(0.25, nowS - this._lastDet) : 0.033; this._lastDet = nowS;
    const res = this.landmarker.detectForVideo(this.video, performance.now());
    const ctx = this.canvas.getContext('2d');
    this.canvas.width = this.video.videoWidth; this.canvas.height = this.video.videoHeight;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!res.landmarks || !res.landmarks.length) { cam.visible = false; this.stat.textContent = 'no body found'; return; }
    const lm = res.landmarks[0], wl = res.worldLandmarks[0];
    cam.lm = lm; cam.wl = wl; cam.visible = true;
    // skeleton overlay
    ctx.strokeStyle = '#75C5DE'; ctx.lineWidth = 3; ctx.fillStyle = '#fff';
    const W = this.canvas.width, H = this.canvas.height;
    for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(lm[a].x * W, lm[a].y * H); ctx.lineTo(lm[b].x * W, lm[b].y * H); ctx.stroke(); }
    for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { ctx.beginPath(); ctx.arc(lm[i].x * W, lm[i].y * H, 4, 0, 7); ctx.fill(); }
    // features (image coords; y grows downward; the player's LEFT is image-right)
    const mid = (a, b) => ({ x: (lm[a].x + lm[b].x) / 2, y: (lm[a].y + lm[b].y) / 2 });
    const sh = mid(11, 12), hp = mid(23, 24);
    const swid = Math.max(0.05, Math.hypot(lm[11].x - lm[12].x, lm[11].y - lm[12].y));
    const full = [11, 12, 23, 24, 25, 26].every((i) => lm[i].visibility > 0.5);
    const f = {
      shY: sh.y, hipY: hp.y, hipX: hp.x, sw: swid,
      tilt: -((sh.x - hp.x) / swid), shift: 0,
      ankDiff: (lm[27].y - lm[28].y) / swid, knee: (lm[25].y - lm[26].y) / swid,
      wL: lm[15], wR: lm[16], nose: lm[0],
    };
    if (!cam.calibrated) {
      if (full) this.cal.push(f); else this.cal.length = 0;
      this.stat.textContent = full ? `calibrating ${Math.min(100, this.cal.length * 100 / 25 | 0)}%` : 'step back - whole body in view';
      if (this.cal.length >= 25) {
        const m = (k) => this.cal.map((c) => c[k]).sort((a, b) => a - b)[this.cal.length >> 1];
        cam.base = { shY: m('shY'), hipY: m('hipY'), hipX: m('hipX'), sw: m('sw') };
        cam.calibrated = true; toast('Calibrated - go!'); this.stat.textContent = 'tracking';
      }
      return;
    }
    const b = cam.base, S = b.sw;
    f.shift = -(f.hipX - b.hipX) / S;
    cam.moveX = clamp(f.tilt * 1.4 + f.shift * 0.9, -1.5, 1.5);
    const rise = (b.hipY - f.hipY) / S, rise2 = (b.shY - f.shY) / S;
    const armsUp = lm[15].y < lm[0].y - 0.04 && lm[16].y < lm[0].y - 0.04;
    const up = Math.max(rise, rise2);
    if ((up > 0.42 || armsUp) && this._edge.jumpCool <= 0) { cam.jumpEdge = true; this._edge.jumpCool = 0.55; }
    cam.duck = ((f.shY - b.shY) / S > 0.5) || ((f.hipY - b.hipY) / S > 0.4);
    cam.rise = rise;
    // punch / slash: a wrist moving fast, away from the body
    const prev = this._prevW;
    if (prev && dt > 0) {
      const vL = Math.hypot(lm[15].x - prev.lx, lm[15].y - prev.ly) / dt / S;
      const vR = Math.hypot(lm[16].x - prev.rx, lm[16].y - prev.ry) / dt / S;
      if (this._edge.atkCool <= 0 && (vL > 4.2 || vR > 4.2)) { cam.attackEdge = vR >= vL ? 1 : -1; this._edge.atkCool = 0.35; }
    }
    this._prevW = { lx: lm[15].x, ly: lm[15].y, rx: lm[16].x, ry: lm[16].y };
    // stepping in place -> walking speed
    const diff = f.ankDiff;
    this._stepHist = this._stepHist || { last: 0, t: 0, rate: 0, lastTime: 0 };
    const H2 = this._stepHist; H2.t += dt;
    if (Math.abs(diff) > 0.14 && Math.sign(diff) !== H2.last) {
      if (H2.last !== 0) { const dtStep = H2.t - H2.lastTime; if (dtStep > 0.12 && dtStep < 1.2) H2.rate = lerp(H2.rate, 1 / dtStep, 0.6); H2.lastTime = H2.t; }
      H2.last = Math.sign(diff);
    }
    if (H2.t - H2.lastTime > 0.9) H2.rate = 0;
    cam.speed = clamp(H2.rate / 3.2, 0, 1.3);
    cam.moveXraw = f.tilt; cam.feat = f;
  }
}
