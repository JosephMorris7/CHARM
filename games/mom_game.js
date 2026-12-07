// mom_game.js - Mom's Morning Mission: flow, driving, shopping, hazards, HUD
import { THREE, injectStyles, toast, CharacterPicker, Input, damp, clamp, lerp } from './charm_games.js';
import { SAVE, SFX, VEHICLES, CATEGORIES, COLORS, COLOR_NAMES, buildVehicleAsync, ITEM_COLORS } from './mom_core.js';
import { buildWorld, createEntities, SHOPS, HOME, ITEMS, LINES, MAP } from './mom_world.js';
injectStyles();

const $ = (id) => document.getElementById(id);
const ITEM_ORDER = ['eggs', 'milk', 'bread', 'veg', 'butter', 'news'];
const MISSIONS = [
  { n: 1, name: 'Mom’s Morning Shopping', blurb: 'Eggs, milk, bread, vegetables, butter and the newspaper. Back home before breakfast.', play: true },
  { n: 2, name: 'Emergency Medicine', blurb: 'Mom needs an important medicine from the pharmacy. Weave through traffic and reach home safely.' },
  { n: 3, name: 'Pick Up Your Little Brother', blurb: 'He is waiting near school. Get there before it closes and bring him home.' },
  { n: 4, name: 'Birthday Surprise', blurb: 'Balloons, cake, decorations and gifts before the party begins.' },
  { n: 5, name: 'Unexpected Dinner', blurb: 'Guests are coming. Collect the missing ingredients from different shops.' },
  { n: 6, name: 'Rainy Day Shopping', blurb: 'Heavy rain, slippery roads and reduced visibility.' },
  { n: 7, name: 'The Ultimate Family Errand', blurb: 'Many errands across the whole neighbourhood against a tough clock.' },
];

/* =============================================================================== renderer / scenes */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.domElement.className = 'game'; document.body.prepend(renderer.domElement);
renderer.shadowMap.enabled = SAVE.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 700);
const portrait = () => innerWidth / innerHeight < 0.9;
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const wScene = new THREE.Scene();
wScene.background = new THREE.Color(0x9fd0ff); wScene.fog = new THREE.Fog(0xdfeaf2, 110, 400);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a9a7a, 1.05); wScene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe9c4, 2.3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 220 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.5;
wScene.add(sun, sun.target);
const world = buildWorld(wScene);
const ents = createEntities(wScene, world);

const gScene = new THREE.Scene();
gScene.background = new THREE.Color(0x121827); gScene.fog = new THREE.Fog(0x121827, 18, 40);
gScene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a2f40, 1.15));
{ const k = new THREE.DirectionalLight(0xfff0d8, 2.2); k.position.set(5, 8, 6); gScene.add(k);
  const r = new THREE.DirectionalLight(0x75c5de, 1.6); r.position.set(-6, 4, -6); gScene.add(r);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1a2133 })); floor.position.y = -0.02; gScene.add(floor);
  const tt = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.5, 0.18, 40), new THREE.MeshLambertMaterial({ color: 0x2b3550, emissive: 0x0e2a33 })); tt.position.set(2.4, 0.09, 0); gScene.add(tt);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.04, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x75c5de })); ring.position.set(2.4, 0.19, 0); gScene.add(ring);
  for (let i = 0; i < 14; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6 + (i % 4) * 2, 0.2), new THREE.MeshBasicMaterial({ color: 0x1d2a44 })); const a = i / 14 * Math.PI * 2; p.position.set(Math.cos(a) * 16, 3, Math.sin(a) * 16 - 6); gScene.add(p); } }

/* =============================================================================== particles + rain */
const PN = 500, pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pLife0 = new Float32Array(PN), pBase = new Float32Array(PN * 3);
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.42, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
pPts.frustumCulled = false; wScene.add(pPts);
let pHead = 0;
function emit(x, y, z, n, color, spd = 4, up = 3, life = 0.8) {
  const c = new THREE.Color(color);
  for (let k = 0; k < n; k++) {
    const i = pHead; pHead = (pHead + 1) % PN;
    pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
    const a = Math.random() * 6.283, s = Math.random() * spd;
    pVel[i * 3] = Math.cos(a) * s; pVel[i * 3 + 1] = Math.random() * up + 1; pVel[i * 3 + 2] = Math.sin(a) * s;
    pBase[i * 3] = c.r; pBase[i * 3 + 1] = c.g; pBase[i * 3 + 2] = c.b; pLife[i] = pLife0[i] = life * (0.6 + Math.random() * 0.6);
  }
}
function updParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) { pPos[i * 3 + 1] = -50; continue; }
    pLife[i] -= dt; pVel[i * 3 + 1] -= 11 * dt;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    if (pPos[i * 3 + 1] < 0.05) { pPos[i * 3 + 1] = 0.05; pVel[i * 3 + 1] *= -0.3; }
    const f = Math.max(0, pLife[i] / pLife0[i]);
    pCol[i * 3] = pBase[i * 3] * f; pCol[i * 3 + 1] = pBase[i * 3 + 1] * f; pCol[i * 3 + 2] = pBase[i * 3 + 2] * f;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
const RN = 450, rPos = new Float32Array(RN * 6), rOff = new Float32Array(RN * 3);
for (let i = 0; i < RN; i++) { rOff[i * 3] = (Math.random() - 0.5) * 60; rOff[i * 3 + 1] = Math.random() * 26; rOff[i * 3 + 2] = (Math.random() - 0.5) * 60; }
const rGeo = new THREE.BufferGeometry(); rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
const rain = new THREE.LineSegments(rGeo, new THREE.LineBasicMaterial({ color: 0xbfd6ee, transparent: true, opacity: 0.0 })); rain.frustumCulled = false; wScene.add(rain);

/* =============================================================================== markers (rings, nav arrow) */
function emojiSprite(e) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const a = c.getContext('2d'); a.font = '92px serif'; a.textAlign = 'center'; a.textBaseline = 'middle'; a.fillText(e, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(4, 4, 1); return s;
}
const rings = {};
for (const [k, s] of [...Object.entries(SHOPS), ['home', { ...HOME, pickup: null, color: 0xffb347, emoji: '🏠' }]]) {
  const sh = k === 'home' ? { pickup: { x: HOME.cx, z: HOME.cz } } : s;
  if (k === 'home') sh.pickup = HOME.pickup;
  const g = new THREE.Group(); const col = new THREE.Color(s.color);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.22, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 })); ring.position.y = 0.2;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.0, 16, 28, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = 8;
  const em = emojiSprite(s.emoji); em.position.y = 5.2;
  g.add(ring, beam, em); g.position.set(sh.pickup.x, 0, sh.pickup.z); wScene.add(g); rings[k] = { g, ring, beam, em };
}
const arrow3 = new THREE.Group(); arrow3.scale.setScalar(0.45);
{ const m = new THREE.MeshBasicMaterial({ color: 0xffcf4a }); const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 10).rotateX(Math.PI / 2), m); cone.position.z = 0.7;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 1.0), m); stem.position.z = -0.4; arrow3.add(cone, stem); wScene.add(arrow3); arrow3.visible = false; }

/* =============================================================================== input */
const input = new Input();
let autoGas = true; try { autoGas = localStorage.getItem('charm.mom.auto') !== '0'; } catch (e) { /* ignore */ }
/* on-screen controls for phones and tablets */
if (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window) {
  document.body.classList.add('touch');
  const ab = $('btnAuto'), paint = () => { ab.textContent = autoGas ? 'Auto-gas: ON' : 'Auto-gas: OFF'; ab.style.outline = autoGas ? '2px solid #75C5DE' : 'none'; };
  ab.onclick = () => { autoGas = !autoGas; try { localStorage.setItem('charm.mom.auto', autoGas ? '1' : '0'); } catch (e) { /* ignore */ } paint(); toast(autoGas ? 'Auto-gas on: the ride moves by itself, use BRAKE to stop' : 'Auto-gas off: hold GAS to go'); }; paint();
  $('tc').addEventListener('contextmenu', (e) => e.preventDefault());
  document.querySelectorAll('#tc button[data-k]').forEach((el) => {
    const k = el.dataset.k;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('on'); input.keys.add(k); try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => { el.classList.remove('on'); input.keys.delete(k); });
  });
}
let webcamOn = false;
async function toggleCam() {
  if (webcamOn) { input.disableWebcam(); webcamOn = false; } else { webcamOn = await input.enableWebcam(); }
  $('setCam').textContent = webcamOn ? 'Turn off webcam' : 'Use webcam';
}
function readControls() {
  let steer = 0, thr = 0, brk = 0, hb = false, boost = false;
  if (input.down('ArrowLeft', 'KeyA')) steer -= 1; if (input.down('ArrowRight', 'KeyD')) steer += 1;
  if (input.down('ArrowUp', 'KeyW')) thr = 1; if (input.down('ArrowDown', 'KeyS')) brk = 1;
  if (autoGas && document.body.classList.contains('touch') && !brk) thr = 1;
  hb = input.down('Space'); boost = input.down('ShiftLeft', 'ShiftRight');
  const cam = input.cam;
  if (cam.on && cam.calibrated && cam.visible && cam.feat && cam.base) {
    const dz = 0.14; let m = cam.moveX; m = Math.abs(m) < dz ? 0 : (m - Math.sign(m) * dz) / (1 - dz);
    if (!steer) steer = clamp(m * SAVE.sens * 1.25, -1, 1);
    const ratio = cam.feat.sw / cam.base.sw;                       // leaning toward the camera makes the shoulders look wider
    if (!thr && !brk) { if (ratio > 1.09) thr = 1; else if (ratio < 0.92) brk = 1; else thr = 0.55; }
    const lm = cam.lm; if (lm && lm[15].y < lm[0].y && lm[16].y < lm[0].y) boost = true;
  }
  return { steer, thr, brk, hb, boost };
}

/* =============================================================================== state */
let state = 'intro';
let V = null, def = VEHICLES[SAVE.vehicle] || VEHICLES[0], avatar = null, charInfo = null;
const P = { x: 0, z: 0, h: Math.PI, vx: 0, vz: 0, vf: 0, vl: 0, speed: 0, r: 1, y: 0, vy: 0, steer: 0, nitro: 0.5, wet: 0, bounce: 0, pitch: 0, roll: 0, spin: 0 };
let M = null;       // mission state
const cam = { h: Math.PI, shake: 0, fov: 62, bump: 0 };

function show(id) { for (const s of ['intro', 'hub', 'garage', 'pause', 'result']) $(s).classList.toggle('on', s === id); }
const say = (() => { let tm; return (who, av, text, ms = 3800) => { $('sayWho').textContent = who; $('sayAv').textContent = av; $('sayTxt').textContent = text; $('say').classList.add('on'); clearTimeout(tm); tm = setTimeout(() => $('say').classList.remove('on'), ms); }; })();

/* =============================================================================== intro cutscene */
let introTimers = [];
function later(fn, ms) { introTimers.push(setTimeout(fn, ms)); }
function typeInto(el, text, speed = 28) { el.textContent = ''; let i = 0; const iv = setInterval(() => { el.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(iv); }, speed); introTimers.push(iv); }
function startIntro() {
  state = 'intro'; show('intro');
  $('clock').textContent = '6:58'; $('clock').classList.remove('calm'); $('mom').classList.remove('in'); $('momBub').classList.remove('on'); $('paper').classList.remove('on');
  $('paperList').innerHTML = ITEM_ORDER.map((k) => `<li>${ITEMS[k].name}</li>`).join('');
  $('introBtns').innerHTML = '<button class="pillbtn alt sm" id="introSkip">Skip intro</button>'; $('introSkip').onclick = endIntro;
  const st = document.createElement('button'); st.className = 'pillbtn'; st.id = 'introStart'; st.textContent = '▶  Start'; st.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3';
  $('intro').appendChild(st);
  st.onclick = () => { st.remove(); SFX.init(); runIntro(); };
}
function runIntro() {
  SFX.alarm(); later(() => SFX.alarm(), 900);
  later(() => { $('clock').textContent = '7:00'; }, 1400);
  later(() => { $('mom').classList.add('in'); $('clock').classList.add('calm'); SFX.rooster(); }, 2300);
  later(() => { $('momBub').classList.add('on'); typeInto($('momTxt'), 'Wake up! It is already 7 AM!'); }, 3200);
  later(() => { typeInto($('momTxt'), 'Listen! I need a few things from the market.'); }, 6000);
  later(() => { $('paper').classList.add('on'); [...$('paperList').children].forEach((li, i) => setTimeout(() => li.classList.add('on'), 700 + i * 420)); }, 8800);
  later(() => { typeInto($('momTxt'), 'Get everything on this list. Don’t forget the eggs. And come back quickly, breakfast is getting late!', 24); }, 12600);
  later(() => { $('introBtns').innerHTML = '<button class="pillbtn" id="introGo">Let’s go! →</button>'; $('introGo').onclick = endIntro; }, 17200);
}
function endIntro() { introTimers.forEach((t) => { clearTimeout(t); clearInterval(t); }); introTimers = []; document.getElementById('introStart')?.remove(); SFX.init(); showHub(); }

/* =============================================================================== hub */
function stars(n) { return '★'.repeat(n) + '☆'.repeat(3 - n); }
function showHub() {
  state = 'hub'; show('hub'); $('hubCoins').textContent = SAVE.coins;
  $('mgrid').innerHTML = MISSIONS.map((m) => {
    const best = SAVE.best['m' + m.n], st = SAVE.stars['m' + m.n] || 0;
    return `<div class="mc ${m.play ? 'on' : 'lock'}"><div class="n">MISSION ${m.n}</div>${m.play ? '' : '<div class="lk">🔒</div>'}<h3>${m.name}</h3><p>${m.blurb}</p>${m.play
      ? `<div class="stars">${stars(st)}</div>${best ? `<div style="font-size:12px;color:#9aa5bb;margin:4px 0">Best: ${best.ending} · ${best.time}s left</div>` : ''}<button class="pillbtn sm" data-play="${m.n}">Play</button>`
      : '<div style="font-size:12px;color:#8892a8">Coming soon</div>'}</div>`;
  }).join('');
  $('mgrid').querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => { SFX.init(); openGarage(); }; });
  gHideVehicle();
}
$('replayIntro').onclick = startIntro;

/* =============================================================================== garage */
let gV = null, vi = VEHICLES[SAVE.vehicle] ? SAVE.vehicle : 0, ci = SAVE.color || 0, picker = null, pickerReady = false, gTok = 0, gCat = VEHICLES[vi].cat;
function gHideVehicle() { gTok++; if (gV) { gScene.remove(gV.group); gV = null; } }
const inCat = () => VEHICLES.map((v, i) => i).filter((i) => VEHICLES[i].cat === gCat);
async function gBuild() {
  const tok = ++gTok; def = VEHICLES[vi];
  $('vCats').innerHTML = CATEGORIES.map((c) => `<button class="${c === gCat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('');
  $('vCats').querySelectorAll('button').forEach((b) => { b.onclick = () => { gCat = b.dataset.cat; if (VEHICLES[vi].cat !== gCat) vi = inCat()[0]; gBuild(); }; });
  $('vName').textContent = def.name; $('vTag').textContent = def.tag; const lst = inCat(); $('vCount').textContent = `${lst.indexOf(vi) + 1} / ${lst.length}`;
  for (const [id, key] of [['Speed', 'speed'], ['Acc', 'accel'], ['Han', 'handling'], ['Sto', 'storage']]) { $('s' + id).style.width = def[key] * 10 + '%'; $('n' + id).textContent = def[key]; }
  $('vNote').textContent = (def.cap < 6
    ? `Carries ${def.cap} items per trip. The list has 6, so you will need pit-stops at home to unload.`
    : `Carries ${def.cap} items per trip: enough for the whole list in one go.`)
    + (def.protect >= 1 ? ' Steadiest ride, eggs survive bumps best.' : def.protect < 0.6 ? ' Eggs break easily on this one.' : '');
  if (def.glb) { $('sw').innerHTML = '<span style="font-size:12px;color:#9aa5bb">Original paint</span>'; }
  else { $('sw').innerHTML = COLORS.map((c, i) => `<button class="${i === ci ? 'on' : ''}" title="${COLOR_NAMES[i]}" style="background:#${c.toString(16).padStart(6, '0')}" data-c="${i}"></button>`).join('');
    $('sw').querySelectorAll('button').forEach((b) => { b.onclick = () => { ci = +b.dataset.c; gBuild(); }; }); }
  const nv = await buildVehicleAsync(def, COLORS[ci]); if (tok !== gTok) return;
  if (gV) gScene.remove(gV.group);
  gV = nv; gV.group.position.set(portrait() ? (state === 'char' ? 1.0 : 0) : 2.4, 0.18, state === 'char' && portrait() ? -0.6 : 0); gScene.add(gV.group); gCamD = 6 + (def.len || 3) * 1.6;
}
let gCamD = 12.5;
function openGarage() { state = 'garage'; show('garage'); gBuild(); }
const step = (d) => { const l = inCat(); vi = l[(l.indexOf(vi) + d + l.length) % l.length]; gBuild(); };
$('vPrev').onclick = () => step(-1);
$('vNext').onclick = () => step(1);
$('vBack').onclick = showHub;
$('vGo').onclick = async () => {
  SAVE.vehicle = vi; SAVE.color = ci; SAVE.save();
  state = 'char'; $('garage').classList.remove('on');
  if (!picker) {
    picker = new CharacterPicker({ scene: gScene, camera, kicker: 'Mom’s Morning Mission', title: 'Choose your driver', subtitle: document.body.classList.contains('touch') ? 'Any CHARM character can ride. Tap the arrows to browse, then Play.' : 'Any CHARM character can ride. Arrow keys to browse, Enter to play.', pedestalPos: portrait() ? new THREE.Vector3(-1.1, 0.0, 0.6) : new THREE.Vector3(-2.6, 0.0, 1.2),
      onStart: (av, info) => { avatar = av; charInfo = info; startMission(); } });
    await picker.init();
  }
  picker.show();
};
addEventListener('keydown', (e) => { if (e.code === 'Escape' && state === 'char' && picker) { picker.hide(); openGarage(); } });

/* =============================================================================== mission */
function newMission() {
  const need = {}; for (const k of ITEM_ORDER) need[k] = 'todo';             // todo | carried | home
  return { t: 200, T0: 200, clock: 0, need, carried: [], butterKnown: false, eggs: 6, eggsBroken: 0, eggStress: 0, crashes: 0, shortcuts: 0, bites: 0, collected: 0,
    hold: 0, holdAt: null, rainT: 0, rained: false, shortcutDone: false, lateWarn: false, moved: false, still: 0, crashCd: 0, done: false, shopSeen: {}, nitroUsed: 0 };
}
async function startMission() {
  picker && picker.hide(); $('garage').classList.remove('on');
  def = VEHICLES[vi]; M = newMission();
  if (V) wScene.remove(V.group);
  V = await buildVehicleAsync(def, COLORS[ci]); wScene.add(V.group);
  V.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  gScene.remove(avatar.root);
  V.body.add(avatar.root); avatar.root.position.set(def.seat[0], def.seat[1], def.seat[2]); avatar.root.rotation.set(0, Math.PI, 0); avatar.root.scale.setScalar(def.avScale || 1);
  Object.assign(P, { x: -57, z: 96, h: Math.PI, vx: 0, vz: 0, vf: 0, vl: 0, speed: 0, r: def.r, y: 0, vy: 0, steer: 0, nitro: 0.5, wet: 0, bounce: 0, pitch: 0, roll: 0 });
  ents.chaser.on = false; ents.chaser.done = false; ents.chaser.g.visible = false;
  cam.h = P.h; rain.material.opacity = 0; wScene.fog.color.set(0xdfeaf2); wScene.background.set(0x9fd0ff); hemi.intensity = 1.05; sun.intensity = 2.3;
  buildChecklist(); updateHud(0); $('hud').classList.add('on'); $('rainv').style.opacity = 0;
  show('none'); runCountdown();
}
function runCountdown() {
  state = 'countdown'; const c = $('count'); c.classList.add('on'); SFX.rooster();
  const seq = ['3', '2', '1', 'GO!']; let i = 0;
  const step = () => {
    $('countN').textContent = seq[i]; $('countN').style.animation = 'none'; void $('countN').offsetWidth; $('countN').style.animation = '';
    if (seq[i] === 'GO!') { SFX.go(); state = 'play'; say('Mom', '👩🏽', 'Hurry up! Breakfast is waiting!', 3000); setTimeout(() => c.classList.remove('on'), 800); return; }
    SFX.tick(); i++; setTimeout(step, 850);
  };
  step();
}
function buildChecklist() {
  $('items').innerHTML = ITEM_ORDER.map((k) => `<li id="it-${k}"><span>${ITEMS[k].emoji}</span><span class="nm">${ITEMS[k].name}</span><span class="st"></span></li>`).join('');
}
function shopFor(item) {
  if (item === 'butter') return M.butterKnown ? 'dairy' : 'grocery';
  return Object.keys(SHOPS).find((k) => SHOPS[k].items[0] === item || (SHOPS[k].items.includes(item) && item !== 'butter'));
}
function refreshChecklist() {
  for (const k of ITEM_ORDER) {
    const li = $('it-' + k), st = li.querySelector('.st'), s = M.need[k];
    li.className = s === 'home' ? 'got' : s === 'carried' ? 'got home' : (k === 'butter' && M.butterKnown ? 'na' : '');
    st.textContent = s === 'home' ? '✓ home' : s === 'carried' ? 'in bag' : (k === 'butter' && M.butterKnown ? 'try Dairy' : '→ ' + SHOPS[shopFor(k)].short);
  }
  $('bag').textContent = `🛍 Bag: ${M.carried.length}/${def.cap}   ·   Home: ${ITEM_ORDER.filter((k) => M.need[k] === 'home').length}/6`;
  // cargo meshes on the vehicle
  V.slots.forEach((m, i) => { const it = M.carried[i]; m.visible = !!it; if (it) m.material = new THREE.MeshLambertMaterial({ color: ITEM_COLORS[it] }); });
}
function target() {
  const todo = ITEM_ORDER.filter((k) => M.need[k] === 'todo');
  if (!todo.length || M.carried.length >= def.cap) return { key: 'home', s: HOME, why: todo.length ? 'Bag full! Unload at home' : 'Take it all home' };
  let best = null, bd = 1e9;
  for (const k of new Set(todo.map(shopFor))) { const s = SHOPS[k], d = Math.hypot(s.pickup.x - P.x, s.pickup.z - P.z); if (d < bd) { bd = d; best = k; } }
  return { key: best, s: SHOPS[best], why: 'Go to ' + SHOPS[best].short };
}

/* =============================================================================== driving model */
function impact(vn, kind) {
  if (M.crashCd > 0 || vn < 2.5) return;
  M.crashCd = 0.45; M.crashes++; cam.shake = Math.min(1, vn / 14); SFX.crash(Math.min(1, vn / 14));
  emit(P.x, 0.8, P.z, 14, 0xffd27a, 6, 4, 0.5);
  $('flash').style.opacity = Math.min(0.35, vn / 40); setTimeout(() => { $('flash').style.opacity = 0; }, 120);
  if (kind === 'cow') say('Cow', '🐄', 'MOOOO!', 1600);
  eggsStress((vn - 2.5) / (10 * def.protect));
}
function eggsStress(a) {
  if (M.need.eggs !== 'carried' || a <= 0) return;
  M.eggStress += a;
  while (M.eggStress >= 1 && M.eggs > 0) { M.eggStress -= 1; M.eggs--; M.eggsBroken++; toast('🥚 Crack! An egg broke', 1400); emit(P.x, 1.4, P.z, 10, 0xffe9a0, 3, 3, 0.7); }
}
function resolveWorld() {
  const r = P.r;
  for (const b of world.colliders) {
    if (Math.abs(b.x - P.x) > b.hw + r + 0.1 || Math.abs(b.z - P.z) > b.hd + r + 0.1) continue;
    const cx = clamp(P.x, b.x - b.hw, b.x + b.hw), cz = clamp(P.z, b.z - b.hd, b.z + b.hd);
    let dx = P.x - cx, dz = P.z - cz, d = Math.hypot(dx, dz);
    if (d >= r) continue;
    if (d < 1e-4) { dx = P.x - b.x; dz = P.z - b.z; d = Math.hypot(dx, dz) || 1; }
    const nx = dx / d, nz = dz / d; P.x += nx * (r - d); P.z += nz * (r - d);
    const vn = -(P.vx * nx + P.vz * nz);
    if (vn > 0) { P.vx += nx * vn * 1.3; P.vz += nz * vn * 1.3; impact(vn, 'wall'); }
  }
  for (const c of ents.circles) {
    const dx = P.x - c.x, dz = P.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d;
    if (c.kind === 'ped') { if (c.ref.hit <= 0) { c.ref.hit = 1.3; if (P.speed > 3) { toast('Careful! Pedestrian!', 1200); M.crashes++; P.vx *= 0.6; P.vz *= 0.6; SFX.horn(); } } P.x += nx * (rr - d) * 0.5; P.z += nz * (rr - d) * 0.5; continue; }
    P.x += nx * (rr - d); P.z += nz * (rr - d);
    const vn = -(P.vx * nx + P.vz * nz); if (vn > 0) { P.vx += nx * vn * 1.2; P.vz += nz * vn * 1.2; impact(vn, c.kind); }
  }
  P.x = clamp(P.x, -MAP, MAP); P.z = clamp(P.z, -MAP, MAP);
}
function drive(dt, ctl) {
  const fx = Math.sin(P.h), fz = Math.cos(P.h), lx = Math.cos(P.h), lz = -Math.sin(P.h);
  let vf = P.vx * fx + P.vz * fz, vl = P.vx * lx + P.vz * lz;
  const boosting = ctl.boost && P.nitro > 0.02;
  if (boosting) { P.nitro = Math.max(0, P.nitro - dt * 0.28); M.nitroUsed += dt; } else P.nitro = Math.min(1, P.nitro + dt * 0.035);
  const wetK = (P.wet > 0 ? 0.4 : 1) * (M.rainK ? 1 - 0.28 * M.rainK : 1);
  const maxS = def.max * (boosting ? 1.38 : 1), a = def.acc * (boosting ? 2.1 : 1);
  if (ctl.thr > 0) vf += a * ctl.thr * (1 - Math.pow(clamp(vf / maxS, 0, 1), 2.2)) * dt * (P.wet > 0 ? 0.8 : 1);
  if (ctl.brk > 0) { if (vf > 0.6) vf = Math.max(0, vf - def.brake * dt * (M.rainK ? 0.8 : 1)); else vf = Math.max(-def.max * 0.3, vf - def.acc * 0.55 * dt); }
  if (!ctl.thr && !ctl.brk) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (0.6 + Math.abs(vf) * 0.22) * dt);
  if (vf > maxS) vf -= (vf - maxS) * Math.min(1, 1.6 * dt);
  let grip = def.grip * wetK; if (ctl.hb && Math.abs(vf) > 5) { grip *= 0.16; vf *= 1 - 0.35 * dt; }
  vl *= Math.exp(-grip * dt);
  P.steer = damp(P.steer, ctl.steer, 9, dt);
  const sp = clamp(vf / 5, -1, 1), hand = def.steer * (1 - 0.42 * clamp(Math.abs(vf) / def.max, 0, 1)) * (ctl.hb ? 1.5 : 1);
  P.h -= P.steer * hand * sp * dt;
  const fx2 = Math.sin(P.h), fz2 = Math.cos(P.h), lx2 = Math.cos(P.h), lz2 = -Math.sin(P.h);
  P.vx = fx2 * vf + lx2 * vl; P.vz = fz2 * vf + lz2 * vl; P.vf = vf; P.vl = vl; P.speed = Math.abs(vf);
  P.x += P.vx * dt; P.z += P.vz * dt;
  if (Math.abs(vl) > 3.2 && P.speed > 5) { M.drift = (M.drift || 0) + dt; P.nitro = Math.min(1, P.nitro + dt * 0.1); emit(P.x - fx2 * 1.2, 0.2, P.z - fz2 * 1.2, 2, 0xdddddd, 1.5, 1, 0.5); }
  P.pitch = damp(P.pitch, ctl.brk && vf > 2 ? 0.05 : ctl.thr ? -0.03 : 0, 6, dt);
}

/* =============================================================================== hazards + shopping */
function hazards(dt) {
  M.crashCd -= dt; P.wet -= dt;
  for (const p of world.puddles) {
    if (Math.hypot(P.x - p.x, P.z - p.z) < p.r && P.speed > 3 && P.wet < 0.6) {
      P.wet = 1.6; SFX.splash(); emit(P.x, 0.3, P.z, 26, 0x9fd2f5, 5, 5, 0.9); P.vx *= 0.9; P.vz *= 0.9; toast('💦 Splash! Slippery for a moment', 1300);
    }
  }
  for (const b of world.breakers) {
    const sx = b.rot ? P.x - b.x : P.z - b.z, along = b.rot ? P.z - b.z : P.x - b.x;
    const prev = b.prev ?? sx; b.prev = sx;
    if (Math.abs(along) < 6.4 && Math.sign(prev) !== Math.sign(sx) && Math.abs(sx) < 3 && P.speed > 2) {
      P.vy = clamp(P.speed * 0.2, 2, 6.5); cam.bump = 0.4; SFX.crash(0.25);
      if (P.speed > 12) { eggsStress((P.speed - 12) / (22 * def.protect)); if (P.speed > 17) toast('Ouch! Speed breaker!', 1100); }
    }
  }
  // shortcut alley
  const al = world.alley;
  if (!M.shortcutDone && Math.abs(P.x - al.x) < al.hw && Math.abs(P.z - al.z) < al.hd - 6) {
    M.shortcutDone = true; M.shortcuts++; M.t += 6; SFX.chime(); say('Shortcut!', '⭐', 'Hidden alley discovered! +6 seconds', 3000); emit(P.x, 1.5, P.z, 30, 0xffe27a, 6, 6, 1.1);
  }
  // events
  if (!ents.chaser.on && !ents.chaser.done && M.clock > 14 && Math.hypot(P.x + 60, P.z - 46) < 20) { ents.startChase(-58, 62); say('Uh-oh', '🐕', 'A street dog is chasing you! Keep moving!', 3400); SFX.bark(); }
  if (!M.rained && M.clock > 95) { M.rained = true; M.rainT = 60; say('Weather', '🌧', 'Unexpected rain! The roads are slippery.', 3400); toast('🌧 Rain has started — less grip, less visibility', 2400); }
  if (M.rainT > 0) { M.rainT -= dt; M.rainK = Math.min(1, (M.rainK || 0) + dt * 0.4); if (M.rainT <= 0) { M.rainT = 0; } } else M.rainK = Math.max(0, (M.rainK || 0) - dt * 0.3);
  // idle nag
  if (!M.moved) { if (P.speed > 1.5) M.moved = true; else { M.still += dt; if (M.still > 7 && !M.lateWarn) { M.lateWarn = true; say('Mom', '👩🏽', 'Still sleeping? I told you to leave early!', 3600); } } }
}
const hooks = {
  honk: (x, z) => { const d = Math.hypot(P.x - x, P.z - z); if (d < 30) SFX.horn(true); },
  moo: () => SFX.moo(), bark: () => SFX.bark(),
  dogBite: () => { M.bites++; M.t -= 3; P.vx *= 0.5; P.vz *= 0.5; cam.shake = 0.6; SFX.bark(); say('Dog', '🐕', 'Woof! It caught up with you! -3 seconds', 2600); },
  dogGaveUp: (lost) => { if (lost) say('Dog', '🐕', 'The dog gave up. Phew!', 2200); },
};
function shopping(dt) {
  const t = target();
  let near = null;
  const cands = [...new Set(ITEM_ORDER.filter((k) => M.need[k] === 'todo').map(shopFor))];
  for (const k of cands) { const s = SHOPS[k]; if (Math.hypot(P.x - s.pickup.x, P.z - s.pickup.z) < 5.6) near = k; }
  if (M.carried.length && Math.hypot(P.x - HOME.pickup.x, P.z - HOME.pickup.z) < 5.6) near = 'home';
  const hold = $('hold');
  if (!near) { M.hold = 0; hold.classList.remove('on'); return; }
  if (near !== 'home' && M.carried.length >= def.cap) { if (!M.fullWarn) { M.fullWarn = true; say('Bag', '🛍', 'Your bag is full! Take it home first.', 2800); } hold.classList.remove('on'); return; }
  hold.classList.add('on');
  if (P.speed > 9) { $('holdT').textContent = 'Slow down to ' + (near === 'home' ? 'unload' : 'collect'); M.hold = Math.max(0, M.hold - dt * 2); }
  else { $('holdT').textContent = near === 'home' ? 'Unloading…' : 'Collecting…'; M.hold += dt; }
  $('holdB').style.width = clamp(M.hold / 0.6, 0, 1) * 100 + '%';
  if (M.hold < 0.6) return;
  M.hold = 0; hold.classList.remove('on'); M.fullWarn = false;
  if (near === 'home') return unload();
  collectAt(near);
}
function collectAt(k) {
  const s = SHOPS[k], got = [];
  for (const it of s.items) {
    if (M.need[it] !== 'todo') continue;
    if (it === 'butter' && k === 'grocery') { M.butterKnown = true; say('Shopkeeper', '🧔🏽', 'Butter finished today, beta. Try the dairy shop!', 4200); continue; }
    if (M.carried.length >= def.cap) break;
    M.need[it] = 'carried'; M.carried.push(it); got.push(it);
    if (it === 'eggs') { M.eggs = 6; M.eggStress = 0; }
  }
  if (got.length) {
    SFX.chime(); got.forEach((it, i) => setTimeout(() => flyItem(ITEMS[it].emoji, it), i * 220));
    emit(s.pickup.x, 2, s.pickup.z, 36, s.color, 6, 7, 1.2);
    if (!(k === 'grocery' && M.butterKnown && got.length === 1 && got[0] === 'eggs' && false)) say(s.short, '🧔🏽', s.say, 3000);
    if (k === 'grocery' && M.butterKnown) setTimeout(() => say('Shopkeeper', '🧔🏽', 'Butter finished today, beta. Try the dairy shop!', 4200), 2000);
    M.collected += got.length;
  }
  refreshChecklist();
}
function unload() {
  const n = M.carried.length; if (!n) return;
  for (const it of M.carried) M.need[it] = 'home';
  M.carried = []; SFX.chime(); emit(HOME.pickup.x, 2, HOME.pickup.z, 30, 0xffb347, 6, 6, 1.2);
  const all = ITEM_ORDER.every((k) => M.need[k] === 'home');
  refreshChecklist();
  if (all) return finish();
  const broke = M.eggsBroken > 0 && M.need.eggs === 'home';
  say('Mom', '👩🏽', broke ? 'How did you manage to break the eggs?!' : 'Good! Now go get the rest.', 3400);
}
function flyItem(emoji, it) {
  const d = document.createElement('div'); d.className = 'fly'; d.textContent = emoji; d.style.left = innerWidth / 2 - 22 + 'px'; d.style.top = innerHeight * 0.62 + 'px'; document.body.appendChild(d);
  const to = $('it-' + it).getBoundingClientRect();
  requestAnimationFrame(() => requestAnimationFrame(() => { d.style.transform = `translate(${to.left - innerWidth / 2 + 10}px,${to.top - innerHeight * 0.62}px) scale(.5)`; d.style.opacity = 0.2; }));
  setTimeout(() => d.remove(), 900);
}

/* =============================================================================== finishing */
function finish(timeout = false) {
  if (M.done) return; M.done = true; state = 'result'; SFX.engineOff(); SFX.rain(0);
  const home = ITEM_ORDER.filter((k) => M.need[k] === 'home').length, all = home === 6;
  let ending, line, st = 0;
  if (all) { ending = M.eggsBroken === 0 ? 'Perfect Shopping' : 'Mission Completed'; line = M.eggsBroken === 0 ? 'Good job! Now come and have breakfast.' : 'You got everything... but how did you manage to break the eggs?!'; st = 1 + (M.t > M.T0 * 0.22 ? 1 : 0) + (M.eggsBroken === 0 && M.crashes <= 4 ? 1 : 0); }
  else { const miss = ITEM_ORDER.find((k) => M.need[k] !== 'home'); if (home >= 4) { ending = 'Almost There'; line = `Where is the ${ITEMS[miss].name.toLowerCase()}? I specifically told you to get it!`; } else { ending = 'Breakfast Disaster'; line = 'Breakfast is cold and the fridge is empty. What took you so long?!'; } }
  const coins = home * 20 + (all ? 50 : 0) + (all ? Math.floor(Math.max(0, M.t) / 2) : 0) + M.shortcuts * 25 + (ending === 'Perfect Shopping' ? 50 : 0);
  SAVE.coins += coins; SAVE.stars.m1 = Math.max(SAVE.stars.m1 || 0, st);
  const b = SAVE.best.m1; const left = Math.max(0, Math.round(M.t));
  if (all && (!b || left > b.time)) SAVE.best.m1 = { time: left, ending }; SAVE.save();
  $('rEnd').textContent = ending; $('rStars').textContent = stars(st); $('rSay').textContent = '👩🏽 “' + line + '”';
  $('rStats').innerHTML = [['Items home', `${home} / 6`], ['Time left', left + ' s'], ['Eggs broken', M.eggsBroken], ['Crashes', M.crashes], ['Shortcuts', M.shortcuts], ['Coins earned', '+' + coins]].map(([a, v]) => `<div><span>${a}</span><b>${v}</b></div>`).join('');
  // the character hops off and celebrates (or slumps)
  const win = all; resultWin = win;
  V.body.remove(avatar.root); wScene.add(avatar.root);
  avatar.root.scale.setScalar(1); avatar.root.rotation.set(0, P.h + 0.4 + Math.PI, 0);
  avatar.root.position.set(P.x + Math.cos(P.h) * 2.6, 0, P.z - Math.sin(P.h) * 2.6);
  setTimeout(() => { $('hud').classList.remove('on'); show('result'); }, 1600);
  if (win) SFX.chime(); else SFX.tone(220, 0.6, 'sawtooth', 0.12, 110);
}
let resultWin = true;

/* =============================================================================== HUD */
const mmBase = document.createElement('canvas'); mmBase.width = mmBase.height = 340;
(function paintMini() {
  const g = mmBase.getContext('2d'), s = 340 / 292, X = (v) => (v + 146) * s;
  g.fillStyle = '#6f9a4e'; g.fillRect(0, 0, 340, 340); g.fillStyle = '#d9d3c5';
  for (let i = -150; i <= 150; i += 60) for (let j = -150; j <= 150; j += 60) g.fillRect(X(i - 24 + 30), X(j - 24 + 30), 48 * s, 48 * s);
  g.fillStyle = '#4c515c'; for (const L of LINES) { g.fillRect(0, X(L) - 6 * s, 340, 12 * s); g.fillRect(X(L) - 6 * s, 0, 12 * s, 340); }
  g.fillStyle = '#d9d3c5';
})();
const mm = $('mm').getContext('2d');
function drawMini() {
  const s = 340 / 292, X = (v) => (v + 146) * s, t = target();
  mm.clearRect(0, 0, 340, 340); mm.drawImage(mmBase, 0, 0);
  mm.font = '700 22px Inter'; mm.textAlign = 'center'; mm.textBaseline = 'middle';
  for (const [k, sh] of [...Object.entries(SHOPS), ['home', { pickup: HOME.pickup, color: 0xffb347, short: 'H' }]]) {
    const x = X(sh.pickup.x), y = X(sh.pickup.z), act = t.key === k, pulse = act ? 1 + Math.sin(performance.now() / 180) * 0.2 : 1;
    mm.fillStyle = act ? '#ffcf4a' : '#' + new THREE.Color(sh.color).getHexString(); mm.beginPath(); mm.arc(x, y, 13 * pulse, 0, 7); mm.fill(); mm.strokeStyle = '#fff'; mm.lineWidth = 3; mm.stroke();
    mm.fillStyle = '#111'; mm.fillText(k === 'home' ? 'H' : sh.short[0], x, y + 1);
  }
  mm.save(); mm.translate(X(P.x), X(P.z)); mm.rotate(-P.h + Math.PI); mm.fillStyle = '#ff4d4d'; mm.strokeStyle = '#fff'; mm.lineWidth = 3;
  mm.beginPath(); mm.moveTo(0, -14); mm.lineTo(10, 11); mm.lineTo(0, 6); mm.lineTo(-10, 11); mm.closePath(); mm.fill(); mm.stroke(); mm.restore();
}
let lastTv = '', lastObj = '';
function updateHud(dt) {
  if (!M) return;
  const tleft = Math.max(0, M.t), mn = Math.floor(tleft / 60), sc = Math.floor(tleft % 60), tv = `${mn}:${String(sc).padStart(2, '0')}`;
  if (tv !== lastTv) { $('tv').textContent = tv; lastTv = tv; } $('timer').classList.toggle('low', tleft < 30);
  $('kmh').textContent = Math.round(P.speed * 3.4); $('nitro').style.width = P.nitro * 100 + '%';
  const t = target(), d = Math.hypot(t.s.pickup.x - P.x, t.s.pickup.z - P.z);
  const ang = Math.atan2(t.s.pickup.x - P.x, t.s.pickup.z - P.z) - P.h;            // + = target to the player's left
  $('navarrow').style.transform = `rotate(${-(ang * 180 / Math.PI) - 90 + 90}deg)`;
  const o = t.why + '|' + Math.round(d / 5); if (o !== lastObj) { lastObj = o; $('objT').textContent = t.why; $('objD').textContent = Math.round(d) + ' m'; refreshChecklistBag(); }
  $('stEggs').textContent = M.need.eggs === 'todo' ? '—' : `${M.eggs}/6`; $('stCrash').textContent = M.crashes; $('stDmg').textContent = M.eggsBroken; $('stSc').textContent = M.shortcuts;
  drawMini();
}
function refreshChecklistBag() { $('bag').textContent = `🛍 Bag: ${M.carried.length}/${def.cap}   ·   Home: ${ITEM_ORDER.filter((k) => M.need[k] === 'home').length}/6`; }

/* =============================================================================== pause / settings */
function pauseGame() { if (state !== 'play') return; state = 'pause'; SFX.engineOff(); $('setSens').value = SAVE.sens; $('setSnd').textContent = SAVE.sound ? 'On' : 'Off'; $('setShd').textContent = SAVE.shadows ? 'On' : 'Off'; show('pause'); }
function resume() { if (state !== 'pause') return; state = 'play'; show('none'); }
addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pauseGame(); else if (state === 'pause') resume(); } if (e.code === 'KeyM') { SAVE.sound = !SAVE.sound; SAVE.save(); toast(SAVE.sound ? 'Sound on' : 'Sound off'); } if (e.code === 'KeyC') input.recalibrate && webcamOn && input.recalibrate(); if (e.code === 'KeyH' && state === 'play') SFX.horn(); });
$('btnHorn').onclick = () => { if (state === 'play') SFX.horn(); }; $('btnPause').onclick = pauseGame; $('pResume').onclick = resume;
$('pRestart').onclick = () => { startMission(); };
$('pHub').onclick = () => { $('hud').classList.remove('on'); SFX.engineOff(); showHub(); };
$('rAgain').onclick = () => { $('result').classList.remove('on'); picker && picker.show(); picker && (state = 'char', picker.show()); if (picker) { gScene.add(avatar.root); avatar.root.position.copy(picker.o.pedestalPos); avatar.root.scale.setScalar(1); avatar.root.rotation.set(0, 0, 0); } openGarage(); };
$('rHub').onclick = () => { $('result').classList.remove('on'); showHub(); };
$('setCam').onclick = toggleCam; $('setCal').onclick = () => webcamOn && input.recalibrate();
$('setSens').oninput = (e) => { SAVE.sens = +e.target.value; SAVE.save(); };
$('setSnd').onclick = () => { SAVE.sound = !SAVE.sound; SAVE.save(); $('setSnd').textContent = SAVE.sound ? 'On' : 'Off'; };
$('setShd').onclick = () => { SAVE.shadows = !SAVE.shadows; SAVE.save(); renderer.shadowMap.enabled = SAVE.shadows; sun.castShadow = SAVE.shadows; wScene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); $('setShd').textContent = SAVE.shadows ? 'On' : 'Off'; };
$('pause').addEventListener('click', (e) => { if (e.target === $('pause')) resume(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

/* =============================================================================== frame loop */
let last = performance.now(), slow = 0, t0 = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (SAVE.shadows && dt > 0.045 && state === 'play') { slow += dt; if (slow > 4) { slow = -999; SAVE.shadows = false; renderer.shadowMap.enabled = false; sun.castShadow = false; wScene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); toast('Shadows turned off for smoother play'); } }
  const tsec = (now - t0) / 1000;
  if (state === 'garage' || state === 'char') {
    if (gV) { gV.group.rotation.y += dt * 0.5; gV.wheels.forEach((w) => { w.spin.rotation.x += dt * 2; }); }
    if (picker && state === 'char') picker.update(dt);
    camera.fov = 45; camera.updateProjectionMatrix();
    if (portrait()) { const D = state === 'char' ? Math.max(gCamD * 1.5, 13) : gCamD * 1.45; camera.position.set(0, 2.8 + D * 0.08, D); camera.lookAt(0, state === 'char' ? 0.9 : 1.1 - D * 0.2, 0); }
    else { camera.position.set(0.2, 2.6 + gCamD * 0.07, gCamD); camera.lookAt(0.2, 1.1, 0); }
    renderer.render(gScene, camera); return;
  }
  if (!M || !V) { camera.position.set(0, 30, 60); camera.lookAt(0, 0, 0); renderer.render(wScene, camera); return; }
  const live = state === 'play' || state === 'countdown' || state === 'result';
  if (state === 'play') {
    M.t -= dt; M.clock += dt;
    const ctl = readControls();
    if (input.cam.on) input.updateCam(dt);
    drive(dt, ctl); resolveWorld(); hazards(dt); ents.update(dt, P, hooks); shopping(dt);
    SFX.engine(clamp(P.speed / def.max, 0, 1.3), ctl.thr, ctl.boost && P.nitro > 0.02, def.kind); SFX.rain(M.rainK || 0);
    if (M.t <= 0) finish(true);
    cam.fovT = 62 + clamp(P.speed / def.max, 0, 1.4) * 14 + (ctl.boost && P.nitro > 0.02 ? 9 : 0);
    if (ctl.boost && P.nitro > 0.02) emit(P.x - Math.sin(P.h) * 1.6, 0.6, P.z - Math.cos(P.h) * 1.6, 2, 0xffa24a, 2, 2, 0.4);
    if (Math.random() < dt * 0.25) SFX.bird();
    P.ctl = ctl;
  } else if (state === 'countdown') { ents.update(dt, P, { ...hooks, honk() {} }); M.clock += 0; }
  else if (state === 'result') { P.vx *= 0.9; P.vz *= 0.9; avatar.animate(dt, resultWin ? 'dance' : 'idle'); }
  if (state === 'pause') { renderer.render(wScene, camera); return; }
  const ctl = P.ctl || { steer: 0 };
  // vertical hop
  P.vy -= 24 * dt; P.y = Math.max(0, P.y + P.vy * dt); if (P.y === 0 && P.vy < 0) P.vy = 0; if (P.y > 0 || P.vy > 0) { /* in air */ }
  // vehicle visuals
  const g = V.group; g.position.set(P.x, P.y, P.z); g.rotation.y = P.h;
  const lean = def.kind === 'bike' ? def.roll : -def.roll * 0.4;
  P.roll = damp(P.roll, P.steer * clamp(P.speed / def.max, 0, 1) * lean + (def.kind === 'bike' ? clamp(P.vl * 0.04, -0.3, 0.3) : 0), 8, dt);
  V.body.rotation.z = P.roll; V.body.rotation.x = P.pitch; V.body.position.y = Math.sin(tsec * 18) * 0.012 * clamp(P.speed / 10, 0, 1);
  for (const w of V.wheels) { w.spin.rotation.x += P.vf * dt / (def.kind === 'bike' ? 0.3 : 0.4); if (w.front && def.kind !== 'bike') w.wg.rotation.y = -P.steer * 0.5; }
  if (V.fork) V.fork.rotation.y = -P.steer * 0.4;
  if (state !== 'result') avatar.animate(dt, 'sit');
  // arrow + rings
  if (state === 'play') {
    const t = target(), dx = t.s.pickup.x - P.x, dz = t.s.pickup.z - P.z, dd = Math.hypot(dx, dz);
    arrow3.visible = dd > 14; arrow3.position.set(P.x, 3.8 + Math.sin(tsec * 4) * 0.15, P.z); arrow3.rotation.y = Math.atan2(dx, dz);
    for (const [k, r] of Object.entries(rings)) { const act = t.key === k, vis = act || (k !== 'home' && ITEM_ORDER.some((it) => M.need[it] === 'todo' && shopFor(it) === k)) || (k === 'home' && M.carried.length > 0); r.g.visible = vis; r.beam.material.opacity = act ? 0.26 + Math.sin(tsec * 5) * 0.06 : 0.08; r.ring.scale.setScalar(act ? 1 + Math.sin(tsec * 5) * 0.05 : 0.9); r.em.position.y = 5.2 + Math.sin(tsec * 2.4) * 0.3; }
  } else arrow3.visible = false;
  // camera
  if (state === 'result') { const a = tsec * 0.35; camera.position.set(P.x + Math.cos(a) * 9, 3.2, P.z + Math.sin(a) * 9); camera.lookAt(P.x, 1.3, P.z); camera.fov = 50; }
  else {
    const dh = Math.atan2(Math.sin(P.h - cam.h), Math.cos(P.h - cam.h)); cam.h += dh * Math.min(1, dt * (3.2 + P.speed * 0.05));
    cam.shake = Math.max(0, cam.shake - dt * 2.2); cam.bump = Math.max(0, cam.bump - dt * 2);
    const D = def.camD + clamp(P.speed / def.max, 0, 1.2) * 1.8, Hh = def.camH + cam.bump * 0.5;
    const sx = (Math.random() - 0.5) * cam.shake * 0.8, sy = (Math.random() - 0.5) * cam.shake * 0.8;
    camera.position.set(P.x - Math.sin(cam.h) * D + sx, Hh + P.y * 0.5 + sy, P.z - Math.cos(cam.h) * D);
    camera.lookAt(P.x + Math.sin(P.h) * 4, 1.3 + P.y * 0.5, P.z + Math.cos(P.h) * 4);
    cam.fov = damp(cam.fov, cam.fovT || 62, 4, dt); camera.fov = cam.fov;
  }
  if (window.__camDbg) { const c = window.__camDbg, h = P.h; const lx = Math.cos(h), lz = -Math.sin(h), fx = Math.sin(h), fz = Math.cos(h); camera.position.set(P.x + lx * c[0] + fx * c[2], c[1], P.z + lz * c[0] + fz * c[2]); camera.lookAt(P.x, c[3] ?? 1, P.z); camera.fov = 40; }
  camera.updateProjectionMatrix();
  // sun / weather
  const rk = (M && M.rainK) || 0;
  sun.position.set(P.x - 55, 75, P.z - 35); sun.target.position.set(P.x, 0, P.z); sun.intensity = 2.3 - rk * 1.35; hemi.intensity = 1.05 - rk * 0.3;
  wScene.background.setHex(0x9fd0ff).lerp(new THREE.Color(0x6c7a8c), rk); wScene.fog.color.setHex(0xdfeaf2).lerp(new THREE.Color(0x8793a3), rk); wScene.fog.far = 400 - rk * 230; wScene.fog.near = 110 - rk * 70;
  rain.material.opacity = rk * 0.55; $('rainv').style.opacity = rk;
  if (rk > 0.01) { for (let i = 0; i < RN; i++) { const y = ((rOff[i * 3 + 1] - tsec * 30) % 26 + 26) % 26; const x = camera.position.x + rOff[i * 3], z = camera.position.z + rOff[i * 3 + 2];
    rPos.set([x, y, z, x - 0.05, y - 0.9, z - 0.05], i * 6); } rGeo.attributes.position.needsUpdate = true; }
  updParticles(dt);
  if (state === 'play' || state === 'countdown') updateHud(dt);
  input.endFrame();
  renderer.render(wScene, camera);
}
requestAnimationFrame(frame);

/* =============================================================================== boot */
$('hubCoins').textContent = SAVE.coins;
startIntro();
window.__mom = { SHOPS, P, get M() { return M; }, get state() { return state; }, set state(s) { state = s; }, world, ents, SAVE, hooks, finish, startMission, get V() { return V; }, pickChar: (av) => { avatar = av; }, setVehicle: (i) => { vi = i; }, pickVehicle: (i) => { vi = i; gCat = VEHICLES[i].cat; gBuild(); }, resolveWorld, target, collectAt, unload, shopFor, refreshChecklist };
