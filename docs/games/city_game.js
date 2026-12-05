/* CHARM City - game layer: weapons, gangs, police + wanted system, boss compound, missions, HUD.
   Plugged into city.html through initGame(ctx). */
export function initGame(C) {
  const { THREE, scene, camera, S, buildings, npcs, input, roads, HALF, ROAD, BLOCK, beep, makeCar, traffic, parked, collideCircle, toast, clamp, damp, lerp, exitCar, $ } = C;
  const rand = (a, b) => a + Math.random() * (b - a);
  const hyp = Math.hypot;
  const P = { hp: 100, cash: 0, kills: 0, copKills: 0, civKills: 0, dead: false, deadT: 0, lastHurt: -9, fireCd: 0, reload: 0, combo: 0, lastPunch: -9, t0: 0, played: 0 };
  const W = { level: 0, esc: 0, max: 0, flag: 0 };
  const agents = [], copCars = [], pickups = [], pops = [];
  const COMP = { x: 160, z: -160, half: 22 };
  const GARAGE = { x: 128, z: 64 };
  let guardKills = 0, bossRef = null, gameOn = false, clock = 0, spawnT = 0;

  /* ================================================================= weapons */
  const WP = {
    fists: { name: 'Fists' },
    pistol: { name: 'Pistol', dmg: 28, rate: 0.30, mag: 12, spread: 0.010, pellets: 1, auto: false, reload: 1.1, snd: 0.10 },
    smg: { name: 'SMG', dmg: 12, rate: 0.085, mag: 30, spread: 0.030, pellets: 1, auto: true, reload: 1.5, snd: 0.08 },
    shotgun: { name: 'Shotgun', dmg: 11, rate: 0.85, mag: 6, spread: 0.075, pellets: 8, auto: false, reload: 1.9, snd: 0.2 },
  };
  S.weapons = { fists: true }; S.ammo = {}; S.wp = 'fists'; S.aim = false; S.aimT = 0;
  function giveWeapon(k, res = 0) {
    S.weapons[k] = true; const w = WP[k]; if (!w.mag) return;
    const a = S.ammo[k] || (S.ammo[k] = { mag: w.mag, res: 0 }); a.res += res; if (S.wp === 'fists') S.wp = k;
  }
  function equip(k) { if (!S.weapons[k] || S.car) return; S.wp = k; P.reload = 0; refreshWeapon(); beep(500, 0.05, 'triangle', 0.04, 100); }
  function cycleWeapon() { const order = ['fists', 'pistol', 'smg', 'shotgun'].filter((k) => S.weapons[k]); equip(order[(order.indexOf(S.wp) + 1) % order.length]); }
  function startReload() { const a = S.ammo[S.wp], w = WP[S.wp]; if (!a || P.reload > 0 || a.mag >= w.mag || a.res <= 0) return; P.reload = w.reload; beep(300, 0.08, 'square', 0.04, -80); }

  /* ================================================================= helpers */
  const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
  function slab(o, d, lo, hi, t) { // returns false when the ray misses; narrows t = [t0,t1]
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / d, b = (hi - o) / d; if (a > b) { const x = a; a = b; b = x; }
    t[0] = Math.max(t[0], a); t[1] = Math.min(t[1], b); return t[0] <= t[1];
  }
  function segBlocked(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    for (const b of buildings) {
      if (b.h !== undefined && b.h < 2.5) continue;
      const t = [0, 1];
      if (slab(ax, dx, b.x - b.hw, b.x + b.hw, t) && slab(az, dz, b.z - b.hd, b.z + b.hd, t)) return true;
    }
    return false;
  }
  const insideAny = (x, z, r) => buildings.some((b) => Math.abs(x - b.x) < b.hw + r && Math.abs(z - b.z) < b.hd + r);
  function roadSpot(minD, maxD) {
    for (let k = 0; k < 14; k++) {
      const ang = rand(0, Math.PI * 2), d = rand(minD, maxD);
      let x = S.x + Math.cos(ang) * d, z = S.z + Math.sin(ang) * d;
      if (Math.random() < 0.5) x = Math.round(x / BLOCK) * BLOCK + rand(-3, 3); else z = Math.round(z / BLOCK) * BLOCK + rand(-3, 3);
      x = clamp(x, -HALF + 6, HALF - 6); z = clamp(z, -HALF + 6, HALF - 6);
      if (hyp(x - S.x, z - S.z) < minD * 0.7 || insideAny(x, z, 1.6)) continue;
      return { x, z };
    }
    return null;
  }
  const px = () => (S.car ? S.car.x : S.x), pz = () => (S.car ? S.car.z : S.z);

  /* ================================================================= audio */
  let ac, nbuf;
  function shotSnd(vol = 0.1, pitch = 1) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (!nbuf) { const n = (ac.sampleRate * 0.14) | 0; nbuf = ac.createBuffer(1, n, ac.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
      const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(); s.buffer = nbuf; s.playbackRate.value = pitch; f.type = 'lowpass'; f.frequency.value = 3200 * pitch; g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start();
    } catch (e) {}
  }

  /* ================================================================= effects */
  const tracers = [];
  for (let i = 0; i < 14; i++) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffe3a0, transparent: true })); l.frustumCulled = false; l.visible = false; scene.add(l); tracers.push({ l, t: 0 }); }
  function tracer(a, b, col = 0xffe3a0) {
    const tr = tracers.find((t) => t.t <= 0) || tracers[0], p = tr.l.geometry.attributes.position;
    p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true; tr.l.material.color.set(col); tr.t = 0.07; tr.l.visible = true;
  }
  const sparks = [];
  const sparkGeo = new THREE.SphereGeometry(0.09, 6, 5);
  for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffc766, transparent: true })); m.visible = false; scene.add(m); sparks.push({ m, t: 0 }); }
  function spark(p, col = 0xffc766, s = 1) { const k = sparks.find((q) => q.t <= 0) || sparks[0]; k.m.position.copy(p); k.m.material.color.set(col); k.t = 0.28; k.s = s; k.m.visible = true; }
  const booms = [];
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.9 })); m.visible = false; scene.add(m); booms.push({ m, t: 0 }); }
  function boom(x, z, r = 3.2) { const b = booms.find((q) => q.t <= 0) || booms[0]; b.m.position.set(x, 1.1, z); b.r = r; b.t = 0.7; b.m.visible = true; shotSnd(0.3, 0.45); }
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0a0 })); flash.visible = false; scene.add(flash); let flashT = 0;

  /* ================================================================= HUD */
  const css = document.createElement('style');
  css.textContent = `
  .cg{position:fixed;z-index:5;font-family:Inter,system-ui,sans-serif;color:#f4f1e8;pointer-events:none}
  .cgp{background:rgba(14,16,20,.62);-webkit-backdrop-filter:blur(14px) saturate(1.3);backdrop-filter:blur(14px) saturate(1.3);border:1px solid rgba(255,255,255,.09);border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.35)}
  .cg .lab{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#9a9590;font-weight:600}
  .cg .bar{height:7px;border-radius:9px;background:rgba(255,255,255,.1);overflow:hidden}.cg .bar i{display:block;height:100%;border-radius:9px;transition:width .15s}
  #cgStats{left:24px;top:64px;width:236px;padding:12px 14px}
  #cgStats .row{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px}
  #cgHp{background:linear-gradient(90deg,#ff6b5e,#ffb347)} #cgCash{font:600 20px/1 'DM Serif Display',serif;color:#f0c75e}
  #cgStars{font-size:21px;letter-spacing:3px;margin-top:9px;display:flex;align-items:center;gap:8px}
  #cgStars b{font-weight:400;color:rgba(255,255,255,.18)} #cgStars b.on{color:#ffd24a;text-shadow:0 0 12px #ffb300}
  #cgStars.blink b.on{animation:cgbl .5s infinite alternate} @keyframes cgbl{to{opacity:.25}}
  #cgEsc{font-size:11px;color:#bcd;margin-top:6px;display:none}
  #cgMis{left:50%;top:14px;transform:translateX(-50%);width:min(470px,90vw);padding:12px 16px;display:flex;gap:14px;align-items:center}
  #cgMis .t{font:400 21px/1.1 'DM Serif Display',serif;margin:2px 0 3px} #cgMis .o{font-size:13px;color:#d8d4cb;line-height:1.35}
  #cgMis .pg{height:4px;margin-top:8px} #cgMis .pg i{background:#75C5DE}
  #cgArr{width:50px;flex:none;text-align:center} #cgArr div{font-size:26px;color:#f0c75e;transition:transform .08s;line-height:1.1} #cgArr span{font-size:11px;color:#bcd}
  #cgBoss{left:50%;top:104px;transform:translateX(-50%);width:min(420px,80vw);padding:8px 14px;display:none;text-align:center}
  #cgBoss .bar{height:9px;margin-top:5px}#cgBoss i{background:linear-gradient(90deg,#b3242c,#ff6b5e)}
  #cgWp{right:24px;bottom:22px;padding:12px 16px;min-width:170px;text-align:right}
  #cgWp .n{font:400 22px/1 'DM Serif Display',serif} #cgWp .a{font:600 26px/1.1 Inter;letter-spacing:.02em;color:#75C5DE} #cgWp .a small{font-size:13px;color:#9a9590;font-weight:500}
  #cgWp .s{font-size:11px;color:#9a9590;margin-top:4px}#cgWp .s b{color:#f4f1e8}
  #cgCross{left:50%;top:50%;width:0;height:0;display:none}
  #cgCross i{position:absolute;background:#fff;box-shadow:0 0 4px #000a;opacity:.9} #cgCross .h{width:9px;height:2px;top:-1px} #cgCross .v{width:2px;height:9px;left:-1px}
  #cgCross .d{width:3px;height:3px;left:-1.5px;top:-1.5px;border-radius:50%;background:#ff5a4f}
  #cgCross.hit .d{background:#fff;transform:scale(2.4)}
  #cgHit{inset:0;background:radial-gradient(ellipse at center,transparent 45%,rgba(220,20,20,.65));opacity:0;transition:opacity .25s;z-index:4}
  #cgSiren{inset:0;z-index:4;opacity:0;box-shadow:inset 0 0 120px 20px rgba(255,40,40,.55)} #cgSiren.on{opacity:1;animation:cgsr .55s infinite alternate}
  @keyframes cgsr{from{box-shadow:inset 0 0 110px 14px rgba(255,40,40,.5)}to{box-shadow:inset 0 0 110px 14px rgba(60,110,255,.55)}}
  #cgRadio{left:50%;bottom:92px;transform:translateX(-50%);width:min(560px,92vw);padding:10px 16px;display:none}
  #cgRadio .w{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#75C5DE;font-weight:700} #cgRadio .x{font-size:14px;line-height:1.4;margin-top:2px}
  #cgBanner{left:0;right:0;top:34%;text-align:center;display:none;z-index:6}
  #cgBanner h1{font:400 clamp(40px,7vw,84px)/1 'DM Serif Display',serif;margin:0;text-shadow:0 6px 40px #000c;letter-spacing:.01em} #cgBanner p{margin:8px 0 0;font-size:16px;color:#e9e4d8;text-shadow:0 2px 10px #000}
  .cgPop{position:fixed;z-index:5;font:700 17px Inter;pointer-events:none;text-shadow:0 2px 6px #000;animation:cgup 1.1s ease-out forwards}@keyframes cgup{to{transform:translateY(-46px);opacity:0}}
  .cgModal{inset:0;z-index:20;display:none;align-items:center;justify-content:center;background:rgba(5,6,9,.66);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);pointer-events:auto}
  .cgModal .box{width:min(640px,92vw);max-height:92vh;overflow:auto;padding:28px 30px}
  .cgModal h2{font:400 38px/1.05 'DM Serif Display',serif;margin:2px 0 10px} .cgModal p{color:#d8d4cb;line-height:1.55;font-size:14.5px;margin:0 0 12px}
  .cgModal .g{display:grid;grid-template-columns:1fr 1fr;gap:6px 22px;margin:14px 0 18px;font-size:13px;color:#cfcac0}
  .cgModal kbd{font:600 11px Inter;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.16);padding:2px 7px;border-radius:6px;color:#fff;margin-right:6px}
  .cgModal button{background:#f4f1e8;color:#111;border:0;border-radius:999px;padding:12px 26px;font:600 15px Inter;cursor:pointer;margin-right:8px}.cgModal button.gh{background:transparent;color:#f4f1e8;border:1px solid #555}
  .cgModal .st{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0 20px}.cgModal .st div{background:rgba(255,255,255,.06);border-radius:12px;padding:10px 12px}.cgModal .st b{display:block;font:400 26px 'DM Serif Display',serif;color:#f0c75e}
  .hud.tl{left:auto!important;right:24px;top:auto!important;bottom:112px;text-align:right}.hud.bc{display:none}
  #mini{border-radius:14px!important;border:1px solid rgba(255,255,255,.12)!important;box-shadow:0 10px 30px rgba(0,0,0,.4)}
  @media(max-width:760px){#cgStats{top:58px;width:200px}#cgMis{top:auto;bottom:150px}}`;
  document.head.appendChild(css);
  const hud = document.createElement('div');
  hud.innerHTML = `
  <div class="cg cgp" id="cgStats"><div class="row"><span class="lab">Health</span><span id="cgCash">$0</span></div>
    <div class="bar"><i id="cgHp" style="width:100%"></i></div>
    <div id="cgStars"><b>★</b><b>★</b><b>★</b><b>★</b><b>★</b></div><div id="cgEsc"></div></div>
  <div class="cg cgp" id="cgMis"><div style="flex:1;min-width:0"><div class="lab" id="cgMn">Mission</div><div class="t" id="cgMt"></div><div class="o" id="cgMo"></div><div class="bar pg"><i id="cgMp" style="width:0"></i></div></div>
    <div id="cgArr"><div id="cgArrI">▲</div><span id="cgDist"></span></div></div>
  <div class="cg cgp" id="cgBoss"><div class="lab">Don Vittorio Ferraro</div><div class="bar"><i id="cgBossHp" style="width:100%"></i></div></div>
  <div class="cg cgp" id="cgWp"><div class="n" id="cgWn">Fists</div><div class="a" id="cgWa"></div><div class="s" id="cgWs"></div></div>
  <div class="cg" id="cgCross"><i class="h" style="left:-17px"></i><i class="h" style="left:8px"></i><i class="v" style="top:-17px"></i><i class="v" style="top:8px"></i><i class="d"></i></div>
  <div class="cg" id="cgHit"></div><div class="cg" id="cgSiren"></div>
  <div class="cg cgp" id="cgRadio"><div class="w" id="cgRw"></div><div class="x" id="cgRx"></div></div>
  <div class="cg" id="cgBanner"><h1 id="cgBh"></h1><p id="cgBp"></p></div>
  <div class="cg cgModal" id="cgBrief"><div class="box cgp"><div class="lab">CHARM City · Underworld</div><h2>The Don owns this city.</h2>
    <p>Don Vittorio Ferraro runs every street, every cop on the take and every gun. You're the new face with nothing to lose. Your contact <b>Mira</b> will guide you over the radio: get armed, break the Vipers, steal wheels, learn to shake the police, then storm the Ferraro estate and end him.</p>
    <div class="g"><span><kbd>WASD</kbd>move · <kbd>Shift</kbd>sprint</span><span><kbd>Space</kbd>jump</span><span><kbd>F</kbd>/<kbd>Click</kbd>punch or shoot</span><span><kbd>Right-click</kbd>aim down sights</span><span><kbd>1-4</kbd>/<kbd>Q</kbd>switch weapon</span><span><kbd>R</kbd>reload</span><span><kbd>E</kbd>enter / hijack any vehicle</span><span><kbd>G</kbd>dance · <kbd>N</kbd>night</span><span><kbd>Esc</kbd>release mouse</span><span><kbd>H</kbd>show this again</span></div>
    <p style="font-size:13px;color:#9a9590">Hurt civilians, kill cops or steal cars and the police come for you. Break line of sight and stay hidden to lose them. Run people over with any vehicle. Click the game to capture the mouse for proper aiming.</p>
    <button id="cgGo">Start the mission</button></div></div>
  <div class="cg cgModal" id="cgWin"><div class="box cgp"><div class="lab">Mission complete</div><h2>The Don is finished.</h2><p>The syndicate crumbles and the city breathes again. Nicely done.</p>
    <div class="st"><div><b id="wsT">0</b>time</div><div><b id="wsK">0</b>kills</div><div><b id="wsC">$0</b>cash</div><div><b id="wsW">0★</b>peak wanted</div><div><b id="wsP">0</b>cops downed</div><div><b id="wsD">0</b>civilians hurt</div></div>
    <button id="cgFree">Keep roaming</button><button class="gh" id="cgAgain">Play again</button></div></div>`;
  document.body.appendChild(hud);
  const $$ = (i) => document.getElementById(i);
  $$('cgGo').onclick = () => { $$('cgBrief').style.display = 'none'; if (!gameOn) { gameOn = true; startMission(0); } P.t0 = P.t0 || performance.now(); };
  $$('cgFree').onclick = () => { $$('cgWin').style.display = 'none'; };
  $$('cgAgain').onclick = () => location.reload();
  let radioT = 0, bannerT = 0;
  function say(who, text, ms = 6500) { $$('cgRw').textContent = who; $$('cgRx').textContent = text; $$('cgRadio').style.display = 'block'; radioT = ms / 1000; }
  function banner(h, p, col = '#f4f1e8', ms = 3200) { const b = $$('cgBanner'); $$('cgBh').textContent = h; $$('cgBh').style.color = col; $$('cgBp').textContent = p || ''; b.style.display = 'block'; bannerT = ms / 1000; }
  function pop(text, x, y, z, col = '#f0c75e') {
    V.set(x, y, z).project(camera); if (V.z > 1) return;
    const e = document.createElement('div'); e.className = 'cgPop'; e.textContent = text; e.style.color = col;
    e.style.left = ((V.x * 0.5 + 0.5) * innerWidth) + 'px'; e.style.top = ((-V.y * 0.5 + 0.5) * innerHeight) + 'px'; document.body.appendChild(e); setTimeout(() => e.remove(), 1100);
  }
  const hitFlash = () => { $$('cgHit').style.opacity = 1; setTimeout(() => ($$('cgHit').style.opacity = 0), 160); };
  function refreshWeapon() {
    const w = WP[S.wp], a = S.ammo[S.wp];
    $$('cgWn').textContent = w.name; $$('cgWa').innerHTML = a ? `${a.mag} <small>/ ${a.res}</small>` : '<small>hand-to-hand</small>';
    const slots = ['fists', 'pistol', 'smg', 'shotgun'].map((k, i) => S.weapons[k] ? (k === S.wp ? `<b>${i + 1}</b>` : `${i + 1}`) : '·').join(' ');
    $$('cgWs').innerHTML = slots + ' &nbsp; Q cycle · R reload';
  }
  refreshWeapon();

  /* ================================================================= wanted / crime */
  function crime(base, extra = 0) {
    if (P.dead) return; const was = W.level;
    if (W.level < base) W.level = base; else if (extra && Math.random() < extra) W.level = Math.min(5, W.level + 1);
    W.esc = 0; if (W.level > was) { W.max = Math.max(W.max, W.level); if (was === 0) say('Police dispatch', 'All units - disturbance reported. Suspect on foot!', 4000); beep(900, 0.2, 'sawtooth', 0.05, -400); }
  }
  function clearWanted(msg) { if (W.level > 0 && msg) { banner('WANTED LEVEL CLEARED', 'You lost the cops.', '#9be28b', 2600); } W.level = 0; W.esc = 0; }

  /* ================================================================= people */
  const TYPES = {
    thug: { hp: 60, speed: 3.9, melee: true, dmg: 7, aggro: 26, cash: [20, 60], look: { shirt: 0xb3242c, pants: 0x2b2f3a, hood: true } },
    guard: { hp: 85, speed: 3.3, gun: true, dmg: 5, rate: 0.8, range: 44, acc: 0.42, aggro: 36, pref: 15, cash: [40, 120], look: { shirt: 0x15171c, pants: 0x15171c, gun: true, tie: true } },
    boss: { hp: 420, speed: 2.4, gun: true, dmg: 8, rate: 0.5, range: 56, acc: 0.55, aggro: 64, pref: 20, scale: 1.16, cash: [800, 800], look: { shirt: 0xf1ece0, pants: 0xe5dfd0, gold: true, gun: true, shades: true } },
    cop: { hp: 75, speed: 5.0, gun: true, dmg: 4, rate: 0.9, range: 34, acc: 0.42, aggro: 999, pref: 12, cop: true, cash: [30, 80], look: { shirt: 0x2159b3, pants: 0x14233f, cap: true, gun: true } },
    swat: { hp: 160, speed: 4.8, gun: true, dmg: 6, rate: 0.34, range: 42, acc: 0.46, aggro: 999, pref: 14, cop: true, scale: 1.05, cash: [60, 140], look: { shirt: 0x1d2128, pants: 0x1d2128, cap: true, gun: true, vest: true } },
  };
  const skins = [0xf1c27d, 0xc68642, 0x8d5524, 0xe0ac69];
  function human(o, k) {
    const g = new THREE.Group(), mats = [];
    const M = (c) => { const m = new THREE.MeshLambertMaterial({ color: c }); m.emissive = new THREE.Color(0); mats.push(m); return m; };
    const add = (geo, m, x, y, z, par = g) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); par.add(q); return q; };
    const skin = M(skins[k % 4]);
    add(new THREE.BoxGeometry(0.46, 0.62, 0.27), M(o.shirt), 0, 1.12, 0);
    if (o.vest) add(new THREE.BoxGeometry(0.5, 0.42, 0.31), M(0x2a2f38), 0, 1.16, 0);
    if (o.tie) add(new THREE.BoxGeometry(0.06, 0.32, 0.02), M(0xb3242c), 0, 1.16, -0.145);
    if (o.gold) { add(new THREE.BoxGeometry(0.16, 0.05, 0.2), M(0xe0b84c), -0.28, 1.4, 0); add(new THREE.BoxGeometry(0.16, 0.05, 0.2), M(0xe0b84c), 0.28, 1.4, 0); }
    add(new THREE.SphereGeometry(0.15, 10, 8), skin, 0, 1.58, 0);
    if (o.hood) add(new THREE.SphereGeometry(0.185, 10, 8), M(o.shirt), 0, 1.6, 0.03);
    if (o.cap) { add(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 10), M(0x10161f), 0, 1.72, 0); add(new THREE.BoxGeometry(0.22, 0.02, 0.1), M(0x10161f), 0, 1.69, -0.17); }
    if (o.shades) add(new THREE.BoxGeometry(0.26, 0.05, 0.04), M(0x050505), 0, 1.6, -0.14);
    const legs = [-1, 1].map((s) => { const geo = new THREE.BoxGeometry(0.17, 0.8, 0.2); geo.translate(0, -0.4, 0); return add(geo, M(o.pants), s * 0.12, 0.8, 0); });
    const arms = [-1, 1].map((s) => { const p = new THREE.Group(); p.position.set(s * 0.31, 1.38, 0); g.add(p); const geo = new THREE.BoxGeometry(0.11, 0.58, 0.11); geo.translate(0, -0.29, 0); add(geo, M(o.shirt), 0, 0, 0, p); add(new THREE.SphereGeometry(0.06, 6, 5), skin, 0, -0.6, 0, p); return p; });
    if (o.gun) { const gm = M(0x1b1b1f); add(new THREE.BoxGeometry(0.06, 0.26, 0.08), gm, 0, -0.7, 0, arms[1]); add(new THREE.BoxGeometry(0.05, 0.05, 0.12), gm, 0, -0.62, 0.06, arms[1]); }
    g.scale.setScalar(o.scale || 1); return { g, legs, armL: arms[0], armR: arms[1], mats };
  }
  function spawnAgent(type, x, z, opt = {}) {
    const T = TYPES[type], h = human({ ...T.look, scale: T.scale }, agents.length);
    scene.add(h.g);
    const a = { type, T, ...h, hp: T.hp, maxhp: T.hp, x, z, yaw: rand(0, 6.28), home: { x, z }, state: 'idle', cd: rand(0.4, 1.2), flash: 0, dead: false, deadT: 0, alert: false, stun: 0, wob: rand(0, 6), tgt: { x, z }, tgtT: 0, losT: 0, vis: false, mv: 0, stuck: 0, lx: x, lz: z, leave: false, sc: T.scale || 1, recoil: 0, ...opt };
    h.g.position.set(x, 0, z); agents.push(a); if (type === 'boss') bossRef = a; return a;
  }
  function removeAgent(a) { scene.remove(a.g); a.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); const i = agents.indexOf(a); if (i >= 0) agents.splice(i, 1); }
  function alertNear(x, z, r) { for (const a of agents) if (!a.dead && !a.T.cop && hyp(a.x - x, a.z - z) < r) a.alert = true; }
  function panicAround(x, z, r) { for (const n of npcs) if (hyp(n.x - x, n.z - z) < r) n.panic = Math.max(n.panic || 0, 7); }

  function damageAgent(a, dmg, head = false, how = 'gun') {
    if (a.dead) return; dmg *= head ? 2 : 1; a.alert = true; a.flash = 1; alertNear(a.x, a.z, 26);
    if (a.boss === undefined) a.boss = a.type === 'boss';
    if (a.boss && a.immune) { a.hp = Math.max(a.hp - dmg, 6); if (!a.warned) { a.warned = 1; say('Mira', "He's shrugging that off - bodyguards first! Finish my missions, then go for the Don.", 5500); } return; }
    a.hp -= dmg; if (head) pop('HEADSHOT', a.x, 2 * a.sc, a.z, '#ff7a6b');
    if (a.T.cop) crime(2, 0.2);
    if (a.hp <= 0) killAgent(a, how); else if (how === 'melee') a.stun = 0.35;
  }
  function killAgent(a, how) {
    a.dead = true; a.deadT = 0; P.kills++; S.kd++;
    const c = Math.round(rand(a.T.cash[0], a.T.cash[1])); P.cash += c; pop('+$' + c, a.x, 2.1, a.z);
    if (a.type === 'guard') guardKills++; if (a.type === 'thug') M.thugs++;
    if (a.T.cop) { P.copKills++; crime(3, 0.5); }
    if (Math.random() < 0.28) addPickup('health', a.x + rand(-0.6, 0.6), a.z + rand(-0.6, 0.6));
    else if (a.T.gun && Math.random() < 0.5) addPickup('ammo', a.x + rand(-0.6, 0.6), a.z + rand(-0.6, 0.6));
    beep(160, 0.2, 'sawtooth', 0.06, -70);
    if (a.boss) bossDown();
  }

  /* ---- civilians (the existing npc objects) */
  function hurtCiv(n, dmg, how = 'punch') {
    if (n.dead) return false; if (n.hp === undefined) { n.hp = n.maxhp = 40; n.speed0 = n.speed; }
    n.hp -= dmg; n.panic = 9; panicAround(n.x, n.z, 20);
    if (how !== 'traffic') crime(1, 0.08);
    if (n.hp <= 0) {
      n.dead = true; n.down = 24; S.kd++; P.kills++;
      if (how !== 'traffic') { P.civKills++; crime(1, 0.3); }
      const c = n.courier ? 0 : Math.round(rand(8, 40)); if (c && how !== 'traffic') { P.cash += c; pop('+$' + c, n.x, 1.8, n.z); }
      if (n.courier && how === 'car') { M.couriers++; pop('Courier down!', n.x, 2, n.z, '#9be28b'); }
      beep(170, 0.18, 'square', 0.06, -80);
    } else { n.down = Math.max(n.down, 0.9); beep(240, 0.08, 'square', 0.05, -90); }
    return true;
  }
  function npcTick(n, dt) {
    if (n.hp === undefined) { n.hp = n.maxhp = 40; n.speed0 = n.speed; }
    if (n.dead && n.down <= 0) { n.dead = false; n.hp = n.maxhp; }
    if (n.courier && !n.dead) n.panic = hyp(n.x - S.x, n.z - S.z) < 48 ? 1 : 0;
    if (n.panic > 0) { n.panic -= dt; n.speed = n.courier ? 4.7 : 3.7; const ax = n.alongX ? px() : pz(); n.dir = n.t >= ax ? 1 : -1; if (Math.abs(n.t) > HALF - 16) n.dir = n.t > 0 ? -1 : 1; }
    else n.speed = n.courier ? 1.5 : n.speed0;
  }
  function carHit(n, c) { if (n.dead) return; if (hurtCiv(n, 999, 'car')) { c.speed *= 0.97; } }

  /* ================================================================= pickups */
  function addPickup(type, x, z, opt = {}) {
    const g = new THREE.Group();
    if (type === 'health') { const m = new THREE.MeshLambertMaterial({ color: 0x23c15a, emissive: 0x0b5a25 }); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.2), m), new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.2), m)); }
    else if (type === 'ammo') { g.add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.42), new THREE.MeshLambertMaterial({ color: 0xd9822b, emissive: 0x4a2606 }))); }
    else { g.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 0.9), new THREE.MeshLambertMaterial({ color: 0x6b4a2f, emissive: 0x2a1a0c })), new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.96), new THREE.MeshLambertMaterial({ color: 0xe0b84c, emissive: 0x4a3a10 }))); }
    g.position.set(x, 1.0, z); scene.add(g); const p = { type, g, x, z, ...opt, base: type === 'crate' ? 0.9 : 1.0 }; pickups.push(p); return p;
  }
  function collect(p) {
    if (p.type === 'health') { if (P.hp >= 100) return false; P.hp = Math.min(100, P.hp + 40); pop('+HEALTH', p.x, 1.8, p.z, '#6be28b'); }
    else if (p.type === 'ammo') { const k = S.weapons[S.wp] && S.ammo[S.wp] ? S.wp : (S.weapons.pistol ? 'pistol' : null); if (!k) return false; S.ammo[k].res += WP[k].mag * 2; pop('+AMMO', p.x, 1.8, p.z, '#ffb347'); }
    else if (p.type === 'crate') { giveWeapon('pistol', 36); equip('pistol'); banner('PISTOL ACQUIRED', 'Click or F to fire · right-click to aim · R to reload', '#f0c75e', 2800); }
    scene.remove(p.g); pickups.splice(pickups.indexOf(p), 1); beep(880, 0.1, 'triangle', 0.05, 400); refreshWeapon(); return true;
  }
  for (const [x, z] of [[-100, 8], [100, -8], [-8, 100], [8, -100], [64, 64], [-64, -64], [128, -64], [-128, 64]]) addPickup('health', x, z + 4);
  for (const [x, z] of [[-60, 6], [60, -6], [4, 60], [-4, -60], [-128, -64], [64, 128]]) addPickup('ammo', x, z - 4);

  /* ================================================================= the Ferraro estate */
  (function estate() {
    const { x: CX, z: CZ, half: H } = COMP;
    const stone = new THREE.MeshLambertMaterial({ color: 0x3a3631 }), gold = new THREE.MeshBasicMaterial({ color: 0xe0b84c });
    const add = (m, x, y, z, w, h, d, hit = true, mat = stone) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); q.position.set(x, y + h / 2, z); scene.add(q); if (hit) buildings.push({ x, z, hw: w / 2, hd: d / 2, h }); return q; };
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), new THREE.MeshLambertMaterial({ color: 0x4a443c })); floor.rotation.x = -Math.PI / 2; floor.position.set(CX, 0.05, CZ); scene.add(floor);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(6, H * 2 - 4), new THREE.MeshLambertMaterial({ color: 0x6a5a3c })); path.rotation.x = -Math.PI / 2; path.position.set(CX, 0.07, CZ + 1); scene.add(path);
    const gate = 4.8, t = 1.2, wh = 3.4;
    add(0, CX, 0, CZ - H, H * 2 + t, wh, t); add(0, CX - H, 0, CZ, t, wh, H * 2); add(0, CX + H, 0, CZ, t, wh, H * 2);
    const seg = (H - gate); add(0, CX - gate - seg / 2, 0, CZ + H, seg, wh, t); add(0, CX + gate + seg / 2, 0, CZ + H, seg, wh, t);
    for (const s of [-1, 1]) { add(0, CX + s * (gate + 0.6), 0, CZ + H, 1.6, 5.6, 1.6, true, stone); add(0, CX + s * (gate + 0.6), 5.6, CZ + H, 1.2, 0.5, 1.2, false, gold); }
    const man = add(0, CX, 0, CZ - 13, 22, 12, 10, true, new THREE.MeshLambertMaterial({ color: 0xcfc6b2 }));
    add(0, CX, 12, CZ - 13, 23, 0.8, 11, false, new THREE.MeshLambertMaterial({ color: 0x5a1f1f }));
    add(0, CX, 12.8, CZ - 13, 4, 0.6, 4, false, gold);
    for (let i = -3; i <= 3; i++) add(0, CX + i * 3, 0, CZ - 7.6, 0.8, 8, 0.8, false, new THREE.MeshLambertMaterial({ color: 0xece5d4 }));
    add(0, CX, 8, CZ - 7.4, 22, 0.6, 2, false, new THREE.MeshLambertMaterial({ color: 0xece5d4 }));
    const winM = new THREE.MeshBasicMaterial({ color: 0xffd98a }); for (let i = -4; i <= 4; i++) { if (i === 0) continue; add(0, CX + i * 2.4, 4, CZ - 7.96, 1.1, 1.7, 0.1, false, winM); add(0, CX + i * 2.4, 9, CZ - 7.96, 1.1, 1.7, 0.1, false, winM); }
    // neon sign over the gate
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, 512, 128); g.strokeStyle = '#e0b84c'; g.lineWidth = 6; g.strokeRect(6, 6, 500, 116);
    g.fillStyle = '#e0b84c'; g.font = '56px "DM Serif Display",serif'; g.textAlign = 'center'; g.fillText('FERRARO ESTATE', 256, 82); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 2.6), new THREE.MeshBasicMaterial({ map: tx })); sign.position.set(CX, 8.1, CZ + H + 0.1); scene.add(sign);
    const sign2 = sign.clone(); sign2.rotation.y = Math.PI; sign2.position.z = CZ + H - 0.1; scene.add(sign2);
    // fountain, limos, crates, lamps
    const fo = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.3, 1, 18), new THREE.MeshLambertMaterial({ color: 0x8fb7d6 })); fo.position.set(CX, 0.5, CZ - 1); scene.add(fo); buildings.push({ x: CX, z: CZ - 1, hw: 3, hd: 3, h: 1.2 });
    for (const [lx, lz] of [[-12, 4], [12, 4]]) { const L = makeCar(0x0b0b0e, true); L.scale.z = 1.35; L.position.set(CX + lx, 0, CZ + lz); L.rotation.y = Math.PI / 2 * 0; scene.add(L); buildings.push({ x: CX + lx, z: CZ + lz, hw: 1.1, hd: 3, h: 1.5 }); }
    for (const [lx, lz] of [[-16, -2], [16, -2], [-17, 14], [17, 14], [-6, 8], [6, 8]]) { add(0, CX + lx, 0, CZ + lz, 1.8, 1.6, 1.8, true, new THREE.MeshLambertMaterial({ color: 0x7a5a36 })); }
    for (const [lx, lz] of [[-9, 10], [9, 10], [-9, -4], [9, -4]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5, 6), stone); p.position.set(CX + lx, 2.5, CZ + lz); scene.add(p); const b = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), gold); b.position.set(CX + lx, 5.1, CZ + lz); scene.add(b); }
    const beaconM = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 })); beaconM.position.set(CX, 14.2, CZ - 13); scene.add(beaconM);
    // people
    const gp = [[-13, -2], [13, -2], [-8, -8], [8, -8], [0, 12], [-14, 12], [14, 12], [-4, 3], [4, 3]];
    for (const [lx, lz] of gp) spawnAgent('guard', CX + lx, CZ + lz);
    for (const lx of [-9, 9]) spawnAgent('guard', CX + lx, CZ + H + 7);
    const boss = spawnAgent('boss', CX, CZ - 5.2); boss.immune = true; boss.boss = true;
  })();

  /* ================================================================= police */
  function copCarMesh() {
    const m = makeCar(0x14171d, true);
    for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 2.8), new THREE.MeshLambertMaterial({ color: 0xf2f2f2 })); st.position.set(s * 0.96, 0.78, 0); m.add(st); }
    const r = new THREE.MeshBasicMaterial({ color: 0xff2a2a }), b = new THREE.MeshBasicMaterial({ color: 0x2a6bff });
    const lr = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.2, 0.3), r); lr.position.set(-0.4, 1.9, 0.2); const lb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.2, 0.3), b); lb.position.set(0.4, 1.9, 0.2); m.add(lr, lb);
    m.userData.bar = [lr, lb]; return m;
  }
  function spawnCopCar() {
    const s = roadSpot(55, 85); if (!s) return; const mesh = copCarMesh(); scene.add(mesh);
    const car = { mesh, x: s.x, z: s.z, yaw: Math.atan2(-(px() - s.x), -(pz() - s.z)), speed: 0, hp: 100, rev: 0, hitCd: 0, leave: false, dead: false };
    mesh.position.set(car.x, 0, car.z); mesh.rotation.y = car.yaw; copCars.push(car);
  }
  function wantCounts() { const L = W.level; return { foot: [0, 2, 3, 4, 4, 5][L], car: [0, 0, 1, 2, 2, 3][L], swat: [0, 0, 0, 0, 2, 4][L] }; }
  function updatePolice(dt, now) {
    const want = wantCounts(); spawnT -= dt;
    const have = { foot: 0, swat: 0 }; for (const a of agents) if (a.T.cop && !a.dead && !a.leave) have[a.type === 'swat' ? 'swat' : 'foot']++;
    if (W.level > 0 && spawnT <= 0 && !P.dead) {
      spawnT = 1.6;
      if (have.foot < want.foot) { const s = roadSpot(38, 58); if (s) spawnAgent('cop', s.x, s.z); }
      else if (have.swat < want.swat) { const s = roadSpot(38, 58); if (s) spawnAgent('swat', s.x, s.z); }
      else if (copCars.filter((c) => !c.leave && !c.dead).length < want.car) spawnCopCar();
    }
    // escape logic
    if (W.level > 0 && !P.dead) {
      let seen = false;
      for (const a of agents) if (a.T.cop && !a.dead && !a.leave) { const d = hyp(a.x - px(), a.z - pz()); if (d < 28 || (d < 48 && !segBlocked(a.x, a.z, px(), pz()))) { seen = true; break; } }
      if (!seen) for (const c of copCars) if (!c.dead && !c.leave && hyp(c.x - px(), c.z - pz()) < 55) { seen = true; break; }
      if (seen) W.esc = 0; else W.esc += dt;
      const need = 8 + W.level * 1.5;
      if (W.esc > need) { W.esc = 0; W.level--; if (W.level === 0) { clearWanted(true); for (const a of agents) if (a.T.cop) a.leave = true; for (const c of copCars) c.leave = true; } else toast('Wanted level dropped - keep hidden!', 2000); }
    }
    // police cars
    for (let i = copCars.length - 1; i >= 0; i--) {
      const c = copCars[i];
      if (c.dead) { c.t = (c.t || 0) + dt; if (c.t > 8) { scene.remove(c.mesh); copCars.splice(i, 1); } continue; }
      const dx = px() - c.x, dz = pz() - c.z, d = hyp(dx, dz); c.hitCd -= dt;
      if (c.leave || W.level === 0 || d > 170) { c.leave = true; c.speed = damp(c.speed, 9, 1, dt); if (d > 90) { scene.remove(c.mesh); copCars.splice(i, 1); continue; } }
      let want = Math.atan2(-dx, -dz); if (c.leave) want = c.yaw;
      let dy = want - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (c.rev > 0) { c.rev -= dt; c.speed = damp(c.speed, -7, 3, dt); c.yaw -= Math.sign(dy || 1) * dt * 1.6; }
      else { c.yaw += clamp(dy, -1, 1) * dt * 2.0 * clamp(Math.abs(c.speed) / 7, 0.2, 1); const target = d > 14 || S.car ? 17 + W.level * 2.2 : 5; c.speed = damp(c.speed, target, 1.6, dt); }
      c.x += -Math.sin(c.yaw) * c.speed * dt; c.z += -Math.cos(c.yaw) * c.speed * dt;
      const p = { x: c.x, z: c.z }; collideCircle(p, 2.1); if (p.hit) { c.speed *= -0.25; c.rev = 0.9; } c.x = p.x; c.z = p.z;
      c.mesh.position.set(c.x, 0, c.z); c.mesh.rotation.y = c.yaw;
      const on = Math.floor(now / 220) % 2; const [lr, lb] = c.mesh.userData.bar; lr.material.color.set(on ? 0xff2a2a : 0x330808); lb.material.color.set(on ? 0x0a1a44 : 0x2a6bff);
      if (c.hitCd <= 0 && d < 3.4 && !P.dead) {
        c.hitCd = 1.4;
        if (S.car) { S.car.hp -= 14; S.car.speed *= 0.7; c.speed *= 0.6; hurtPlayer(3, null); shotSnd(0.14, 0.6); } else if (S.y < 1) { hurtPlayer(18, null); S.down = Math.max(S.down, 1.1); S.inv = 0.5; }
      }
      for (const n of npcs) if (!n.dead && Math.abs(c.speed) > 6 && Math.abs(n.x - c.x) < 2.3 && Math.abs(n.z - c.z) < 2.3) hurtCiv(n, 999, 'traffic');
      if (S.car && S.car.speed && hyp(S.car.x - c.x, S.car.z - c.z) < 3.8) { const sp = Math.abs(S.car.speed); if (sp > 6) { c.hp -= sp * 2.5; if (c.hp <= 0) { c.dead = true; boom(c.x, c.z); c.mesh.traverse((o) => { if (o.material && o.material.color) o.material.color.multiplyScalar(0.25); }); crime(2, 0.3); P.cash += 120; pop('+$120', c.x, 2.4, c.z); } } }
    }
  }
  setInterval(() => { if (W.level > 0 && !P.dead) { const L = W.level; $$('cgSiren').className = 'cg on'; void L; } else $$('cgSiren').className = 'cg'; }, 400);

  /* ================================================================= agent AI */
  function enemyShoot(a, tx, tz, tyc) {
    const T = a.T, dd = hyp(tx - a.x, tz - a.z), moving = Math.abs(S.speed) > 1.5 || !!S.car;
    const p = T.acc * clamp(1.2 - dd / (T.range * 1.1), 0.12, 1) * (moving ? 0.72 : 1) * (S.aim ? 0.85 : 1);
    V.set(a.x - Math.sin(a.yaw) * 0.5, 1.35 * a.sc, a.z - Math.cos(a.yaw) * 0.5); const hit = Math.random() < p;
    V2.set(tx + (hit ? 0 : rand(-1.6, 1.6)), tyc + (hit ? 0 : rand(-0.4, 0.6)), tz + (hit ? 0 : rand(-1.6, 1.6)));
    tracer(V, V2, 0xff9a7a); a.recoil = 0.25; shotSnd(0.05 + 0.03 * Math.max(0, 1 - dd / 40), 0.8 + Math.random() * 0.3);
    if (hit) hurtPlayer(T.dmg, a);
  }
  function updateAgent(a, dt, now) {
    const T = a.T;
    if (a.dead) {
      a.deadT += dt; a.g.rotation.x = damp(a.g.rotation.x, -Math.PI / 2, 10, dt); a.g.position.y = 0.2;
      if (a.deadT > 18 && !a.boss) removeAgent(a); return;
    }
    a.flash = Math.max(0, a.flash - dt * 5); for (const m of a.mats) m.emissive.setRGB(a.flash * 0.7, 0, 0);
    if (a.stun > 0) { a.stun -= dt; return; }
    const tx = px(), tz = pz(), dx = tx - a.x, dz = tz - a.z, d = hyp(dx, dz);
    a.losT -= dt; if (a.losT <= 0) { a.losT = 0.25 + Math.random() * 0.1; a.vis = d < T.range * 1.25 && !segBlocked(a.x, a.z, tx, tz); }
    let engage;
    if (T.cop) { engage = W.level > 0 && !a.leave && !P.dead; }
    else { if (a.alert && d > T.aggro * 2) a.alert = false; engage = !P.dead && (a.alert || (d < T.aggro && a.vis)); if (engage && !a.alert) { a.alert = true; alertNear(a.x, a.z, 14); } }
    let spd = 0, want = a.yaw;
    if (engage) {
      want = Math.atan2(-dx, -dz);
      if (T.melee) { if (d > 1.5) spd = T.speed; else { a.cd -= dt; a.armR.rotation.x = -1.3 * Math.sin(Math.min(1, (0.9 - a.cd) / 0.4) * Math.PI); if (a.cd <= 0) { a.cd = 0.9; hurtPlayer(T.dmg, a); beep(190, 0.06, 'square', 0.05, -60); } } }
      else {
        const pref = T.pref || 14; let mvx = 0, mvz = 0;
        if (d > pref + 3 || !a.vis) { mvx = dx / d; mvz = dz / d; spd = T.speed; }
        else if (d < pref - 5) { mvx = -dx / d; mvz = -dz / d; spd = T.speed * 0.7; }
        else { const s = Math.sin(now / 1300 + a.wob); mvx = -dz / d * s; mvz = dx / d * s; spd = T.speed * 0.5; }
        a.mvx = mvx; a.mvz = mvz;
        if (a.vis && d < T.range) { a.cd -= dt; if (a.cd <= 0) { a.cd = T.rate * rand(0.8, 1.3) * (a.boss && a.hp < a.maxhp * 0.5 ? 0.6 : 1); enemyShoot(a, tx, tz, S.car ? 1 : S.y + 1.1); } }
      }
    } else {
      a.tgtT -= dt;
      if (T.cop && a.leave) { want = Math.atan2(-(a.x - tx), -(a.z - tz)) + Math.PI; a.mvx = a.x - tx; a.mvz = a.z - tz; const l = hyp(a.mvx, a.mvz) || 1; a.mvx /= l; a.mvz /= l; spd = T.speed * 0.8; a.leaveT = (a.leaveT || 0) + dt; if (d > 70 || a.leaveT > 14) { removeAgent(a); return; } }
      else if (a.boss) { /* stays on the terrace */ }
      else if (a.tgtT <= 0) { a.tgtT = rand(2, 5); a.tgt = { x: a.home.x + rand(-4, 4), z: a.home.z + rand(-3, 3) }; }
      if (!a.leave && !a.boss) { const ddx = a.tgt.x - a.x, ddz = a.tgt.z - a.z, dd = hyp(ddx, ddz); if (dd > 0.6) { spd = T.speed * 0.28; a.mvx = ddx / dd; a.mvz = ddz / dd; want = Math.atan2(-ddx, -ddz); } }
    }
    let dy = want - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * (1 - Math.exp(-10 * dt));
    if (spd > 0) {
      const mx = engage && T.melee ? dx / d : (a.mvx ?? 0), mz = engage && T.melee ? dz / d : (a.mvz ?? 0);
      const p = { x: a.x + mx * spd * dt, z: a.z + mz * spd * dt }; collideCircle(p, 0.45); a.x = p.x; a.z = p.z;
    }
    for (const o of agents) if (o !== a && !o.dead) { const ox = a.x - o.x, oz = a.z - o.z, od = hyp(ox, oz); if (od < 0.8 && od > 1e-3) { a.x += ox / od * 0.04; a.z += oz / od * 0.04; } }
    // stuck handling for chasing cops
    a.stuck += dt; if (a.stuck > 2) { a.stuck = 0; if (T.cop && engage && d > 26 && hyp(a.x - a.lx, a.z - a.lz) < 0.8) { const s = roadSpot(34, 50); if (s) { a.x = s.x; a.z = s.z; } } a.lx = a.x; a.lz = a.z; }
    if (T.cop && d > 120) { const s = roadSpot(40, 55); if (s) { a.x = s.x; a.z = s.z; } }
    a.mv = damp(a.mv, spd, 8, dt); const sw = Math.sin(now / 1000 * (4 + a.mv * 1.4)) * 0.7 * Math.min(1, a.mv / 3);
    a.legs[0].rotation.x = sw; a.legs[1].rotation.x = -sw;
    a.recoil = Math.max(0, a.recoil - dt * 3);
    const armed = T.gun && engage;
    if (armed) { a.armR.rotation.x = Math.PI / 2 * 0.97 + a.recoil * 0.35; a.armL.rotation.x = Math.PI / 2 * 0.9; a.armL.rotation.z = -0.28; }
    else if (!(T.melee && engage && d <= 1.5)) { a.armR.rotation.x = -sw * 0.8 + (T.gun ? 0.45 : 0); a.armL.rotation.x = sw * 0.8; a.armL.rotation.z = 0; }
    a.g.rotation.y = a.yaw; a.g.position.set(a.x, 0, a.z); a.g.rotation.x = 0;
  }

  /* ================================================================= player: damage / death */
  function hurtPlayer(d, src) {
    if (P.dead) return; P.lastHurt = clock;
    if (S.car) { S.car.hp -= d * 1.4; P.hp -= d * 0.18; if (S.car.hp <= 0) wreck(S.car); } else P.hp -= d;
    hitFlash(); if (P.hp <= 0) die();
  }
  function wreck(c) { boom(c.x, c.z); P.hp -= 30; c.mesh.traverse((o) => { if (o.material && o.material.color) o.material.color.multiplyScalar(0.2); }); c.wrecked = true; c.driver = false; exitCar(true); c.speed = 0; S.down = 1.2; if (P.hp <= 0) die(); else toast('Your car is destroyed!', 2000); }
  function die() {
    if (P.dead) return; P.dead = true; P.deadT = 0; S.down = 4.5; if (S.car) exitCar(true);
    const lost = Math.round(P.cash * 0.15); P.cash -= lost; banner('WASTED', lost ? `Hospital bill: -$${lost}` : '', '#ff5a4f', 3600); beep(120, 0.8, 'sawtooth', 0.08, -60);
  }
  function respawn() {
    P.dead = false; P.hp = 100; S.x = 6; S.z = 8; S.y = 0; S.vy = 0; S.speed = 0; S.down = 0; S.camYaw = 0; clearWanted(false);
    for (const a of agents) if (a.T.cop) a.leave = true; for (const c of copCars) c.leave = true;
    for (const a of agents) if (!a.T.cop && !a.dead) a.alert = false;
    if (M.i === 4) { W.flag = 0; M.stage = 0; } refreshWeapon();
  }

  /* ================================================================= player: shooting / melee */
  function cast(o, d, maxT) {
    let best = { t: maxT, kind: null };
    for (const b of buildings) { const t = [0, best.t]; if (slab(o.x, d.x, b.x - b.hw, b.x + b.hw, t) && slab(o.y, d.y, 0, b.h ?? 30, t) && slab(o.z, d.z, b.z - b.hd, b.z + b.hd, t) && t[0] > 0.01 && t[0] < best.t) best = { t: t[0], kind: 'wall' }; }
    if (d.y < -1e-4) { const t = -o.y / d.y; if (t > 0 && t < best.t) best = { t, kind: 'ground' }; }
    const sph = (cx, cy, cz, r) => { const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz, b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r, ds = b * b - c; if (ds < 0) return -1; const t = -b - Math.sqrt(ds); return t > 0.2 ? t : -1; };
    for (const a of agents) if (!a.dead) {
      const th = sph(a.x, 1.62 * a.sc, a.z, 0.2 * a.sc); if (th > 0 && th < best.t) best = { t: th, kind: 'agent', a, head: true };
      const tb = sph(a.x, 0.95 * a.sc, a.z, 0.5 * a.sc); if (tb > 0 && tb < best.t) best = { t: tb, kind: 'agent', a, head: false };
    }
    for (const n of npcs) if (!n.dead && n.down <= 0.4) { const t = Math.min(...[sph(n.x, 1.0, n.z, 0.45), sph(n.x, 1.58, n.z, 0.2)].filter((v) => v > 0), 1e9); if (t < best.t) best = { t, kind: 'civ', n }; }
    for (const c of copCars) if (!c.dead) { const t = sph(c.x, 1.0, c.z, 2.0); if (t > 0 && t < best.t) best = { t, kind: 'cop car', c }; }
    return best;
  }
  function muzzlePos(out) {
    const av = S.avatar; if (av && av.bones && av.bones.rHand) { av.bones.rHand.getWorldPosition(out); } else out.set(S.x - Math.cos(S.yaw) * 0.3, S.y + 1.3, S.z + Math.sin(S.yaw) * 0.3);
    const pitch = aimPitch(); out.x += -Math.sin(S.yaw) * Math.cos(pitch) * 0.5; out.z += -Math.cos(S.yaw) * Math.cos(pitch) * 0.5; out.y += Math.sin(pitch) * 0.5; return out;
  }
  const aimPitch = () => (S.aim || S.aimT > 0 ? -S.camPitch * 0.9 : -0.55);
  function playerFire() {
    const w = WP[S.wp], a = S.ammo[S.wp]; if (!a || S.car || P.dead || S.down > 0) return false;
    if (P.reload > 0 || P.fireCd > 0) return true;
    if (a.mag <= 0) { if (a.res > 0) startReload(); else { toast('Out of ammo - find an ammo crate', 1400); P.fireCd = 0.4; } return true; }
    a.mag--; P.fireCd = w.rate; S.aimT = 2.2; refreshWeapon();
    camera.getWorldDirection(V3); const org = camera.position.clone(), base = V3.clone(), mz = muzzlePos(new THREE.Vector3());
    let hitAny = false;
    for (let i = 0; i < w.pellets; i++) {
      const d = base.clone(); d.x += rand(-w.spread, w.spread); d.y += rand(-w.spread, w.spread); d.z += rand(-w.spread, w.spread); d.normalize();
      const r = cast(org, d, 95), end = org.clone().addScaledVector(d, r.t);
      if (i < 3 || w.pellets === 1) tracer(mz, end);
      if (r.kind === 'agent') { damageAgent(r.a, w.dmg, r.head, 'gun'); hitAny = true; spark(end, 0xff4a3a, 1.3); }
      else if (r.kind === 'civ') { hurtCiv(r.n, w.dmg * (r.n.hp > 0 ? 1.5 : 1), 'gun'); hitAny = true; spark(end, 0xff4a3a); }
      else if (r.kind === 'cop car') { r.c.hp -= w.dmg * 0.6; spark(end); if (r.c.hp <= 0 && !r.c.dead) { r.c.dead = true; boom(r.c.x, r.c.z); crime(2, 0.4); P.cash += 120; pop('+$120', r.c.x, 2.4, r.c.z); } crime(2, 0.1); }
      else if (r.kind === 'wall' || r.kind === 'ground') spark(end, 0xdddddd, 0.8);
    }
    flash.position.copy(mz); flash.visible = true; flashT = 0.05; shotSnd(w.snd, 1);
    $$('cgCross').classList.toggle('hit', hitAny); if (hitAny) setTimeout(() => $$('cgCross').classList.remove('hit'), 110);
    alertNear(S.x, S.z, 34); panicAround(S.x, S.z, 30);
    if (W.level === 0 && npcs.some((n) => !n.dead && hyp(n.x - S.x, n.z - S.z) < 22)) crime(1, 0);
    P.recoil = 1; return true;
  }
  function melee() {
    if (S.action || S.down > 0 || S.car || P.dead) return;
    S.action = 'punch'; S.actT = 0; S.punchSide *= -1; beep(260, 0.07, 'square', 0.05, -120);
    const now = performance.now() / 1000; P.combo = now - P.lastPunch < 1.0 ? (P.combo + 1) % 3 : 0; P.lastPunch = now;
    const heavy = P.combo === 2, dmg = heavy ? 44 : 18, fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw);
    let any = false;
    for (const a of agents) if (!a.dead) { const dx = a.x - S.x, dz = a.z - S.z; if (hyp(dx, dz) < 2.3 && dx * fx + dz * fz > 0.2) { damageAgent(a, dmg, false, 'melee'); a.x += fx * (heavy ? 1.4 : 0.4); a.z += fz * (heavy ? 1.4 : 0.4); a.stun = heavy ? 0.8 : 0.35; any = true; spark(V.set(a.x, 1.3, a.z), 0xffffff); } }
    for (const n of npcs) if (!n.dead) { const dx = n.x - S.x, dz = n.z - S.z; if (hyp(dx, dz) < 2.2 && dx * fx + dz * fz > 0.2) { hurtCiv(n, dmg, 'punch'); any = true; } }
    if (any) { beep(heavy ? 120 : 170, 0.1, 'square', 0.07, -60); if (heavy) pop('KNOCKOUT!', S.x + fx * 1.5, 2, S.z + fz * 1.5, '#fff'); }
  }
  function primary() { if (S.wp !== 'fists' && !S.car) playerFire(); else melee(); }
  function gunArms() {
    const aiming = S.aim || S.aimT > 0, p = aiming ? -S.camPitch * 0.9 : -0.55, s = Math.sin(p), c = Math.cos(p), k = P.recoil || 0;
    return { rArm: [-0.12, s + k * 0.05, c], rFore: [-0.04, s + k * 0.05, c], lArm: [0.34, s * 0.9 - 0.04, c * 0.9], lFore: [0.1, s, c] };
  }
  function weaponMesh() {
    const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: 0x1b1d22 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.42), m); b.position.set(0, 0, -0.12); g.add(b);
    const gr = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.07), m); gr.position.set(0, -0.12, 0.02); gr.rotation.x = 0.25; g.add(gr);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.3), new THREE.MeshLambertMaterial({ color: 0x555a63 })); bar.position.set(0, 0.02, -0.4); g.add(bar);
    g.userData = { b, bar, gr }; g.visible = false; scene.add(g); return g;
  }
  const gunMesh = weaponMesh(); let lastWp = '';
  function updateGunMesh() {
    const on = S.wp !== 'fists' && !S.car && S.avatar && S.avatar.root.visible && S.state === 'play';
    gunMesh.visible = !!on; if (!on) return;
    if (lastWp !== S.wp) { lastWp = S.wp; const u = gunMesh.userData; u.b.scale.set(1, S.wp === 'shotgun' ? 1.3 : 1, S.wp === 'pistol' ? 0.55 : S.wp === 'shotgun' ? 1.25 : 1); u.bar.visible = S.wp !== 'pistol'; u.bar.position.z = S.wp === 'shotgun' ? -0.55 : -0.4; }
    const av = S.avatar; if (av.bones && av.bones.rHand) av.bones.rHand.getWorldPosition(gunMesh.position); else gunMesh.position.set(S.x, S.y + 1.3, S.z);
    const pitch = aimPitch(); gunMesh.rotation.set(pitch, S.yaw, 0, 'YXZ'); gunMesh.translateZ(-0.08);
  }

  /* ================================================================= missions */
  const M = { i: -1, state: 'idle', n: 0, thugs: 0, couriers: 0, stage: 0, passT: 0 };
  const beacon = new THREE.Group();
  { const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.16, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf0c75e })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.4; beacon.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 120, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xf0c75e, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })); beam.position.y = 60; beacon.add(beam);
    beacon.userData = { ring, beam }; beacon.visible = false; scene.add(beacon); }
  let target = null;
  const aliveThugs = () => agents.filter((a) => a.type === 'thug' && !a.dead);
  const couriers = () => npcs.filter((n) => n.courier && !n.dead);
  function spawnCourier() {
    const road = roads[1 + ((Math.random() * (roads.length - 2)) | 0)], alongX = Math.random() < 0.5, t = rand(-HALF + 40, HALF - 40);
    const g = new THREE.Group(), legs = [];
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.7, 8), new THREE.MeshLambertMaterial({ color: 0xb3242c })); torso.position.y = 1.05; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshLambertMaterial({ color: 0xc68642 })); head.position.y = 1.58; g.add(head);
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.2), new THREE.MeshLambertMaterial({ color: 0xe0b84c })); bag.position.set(0, 1.1, 0.24); g.add(bag);
    for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.7, 0.18), new THREE.MeshLambertMaterial({ color: 0x2a3140 })); l.geometry.translate(0, -0.35, 0); l.position.set(s * 0.11, 0.72, 0); g.add(l); legs.push(l); }
    const side = Math.random() < 0.5 ? 1 : -1, n = { g, legs, road, alongX, off: side * (ROAD / 2 + 1.6), t, dir: Math.random() < 0.5 ? 1 : -1, speed: 1.5, down: 0, x: 0, z: 0, courier: true, hp: 30, maxhp: 30, speed0: 1.5, panic: 0 };
    scene.add(g); npcs.push(n); return n;
  }
  const MIS = [
    { t: 'Armed & Ready', o: 'Grab the weapons stash in the plaza.', pos: () => ({ x: 22, z: -22 }),
      intro: ['Mira', "Listen up, rookie. Vittorio Ferraro's men run this city and the cops are on his payroll. First you need a gun - I stashed one in the plaza crate. Follow the gold beam."],
      start() { M.crate = addPickup('crate', 22, -22); }, check: () => !!S.weapons.pistol, prog: () => 0, reward: { cash: 150 } },
    { t: 'Rough Welcome', o: 'Take down 4 Viper thugs in the east plaza - fists or gun.', pos: () => { const a = aliveThugs()[0]; return a ? { x: a.x, z: a.z } : { x: -32, z: 32 }; },
      intro: ['Mira', 'The Vipers are Vittorio\'s street muscle. Four of them hang around the plaza to the south-west. Punch in combos - the third hit knocks them flat. Or use the pistol.'],
      start() { M.thugs = 0; for (const [x, z] of [[-34, 30], [-28, 36], [-38, 38], [-30, 26]]) spawnAgent('thug', x, z); }, check: () => M.thugs >= 4, prog: () => M.thugs / 4, text: () => `Viper thugs down: ${M.thugs}/4`, reward: { cash: 250, weapon: 'smg' } },
    { t: 'Borrow a Ride', o: 'Take any vehicle (E near it) and drive it to the garage.', pos: () => GARAGE,
      intro: ['Mira', "Nice. You'll need wheels. Press E next to any car - parked or in traffic - to take it. Hijacking is a crime though, so the cops may notice. Bring one to the garage."],
      start() {}, check: () => !!S.car && hyp(S.car.x - GARAGE.x, S.car.z - GARAGE.z) < 9, prog: () => (S.car ? 0.5 : 0), text: () => (S.car ? 'Drive to the garage (gold beam)' : 'Get into any vehicle - press E near one'), reward: { cash: 300 } },
    { t: 'Road Kill', o: 'Run down 3 Viper couriers with a vehicle.', pos: () => { const c = couriers()[0]; return c ? { x: c.x, z: c.z } : null; },
      intro: ['Mira', 'Three Viper couriers are carrying cash for the Don. They bolt when you get close - hit them with a car. Get in a vehicle and floor it.'],
      start() { M.couriers = 0; for (let i = 0; i < 3; i++) spawnCourier(); }, check: () => { while (couriers().length + M.couriers < 3) spawnCourier(); return M.couriers >= 3; }, prog: () => M.couriers / 3, text: () => `Couriers run down: ${M.couriers}/3` + (S.car ? '' : ' - you need a vehicle'), reward: { cash: 500 } },
    { t: 'Heat', o: 'Cause trouble to reach 2 stars, then lose the cops.', pos: () => null,
      intro: ['Mira', "You'll face the cops sooner or later. Hurt a few people, carjack, whatever - get two stars, then break line of sight and hide until they give up. Learn to vanish."],
      start() { M.stage = 0; }, check: () => { if (M.stage === 0 && W.level >= 2) { M.stage = 1; say('Mira', "That's the heat. Now ditch them - get out of sight, use side streets, keep moving!", 6000); } return M.stage === 1 && W.level === 0 && !P.dead; },
      prog: () => (M.stage === 0 ? W.level / 4 : 0.5 + (1 - Math.min(1, W.level / 3)) * 0.5), text: () => (M.stage === 0 ? `Reach 2 stars (${Math.min(2, W.level)}/2)` : 'Lose the police - break line of sight'), reward: { cash: 600, weapon: 'shotgun' } },
    { t: 'Storm the Estate', o: 'Reach the Ferraro estate and eliminate 8 guards.', pos: () => { const d = hyp(px() - COMP.x, pz() - COMP.z); if (d < 60) { let b = null, bd = 1e9; for (const a of agents) if (a.type === 'guard' && !a.dead) { const q = hyp(a.x - px(), a.z - pz()); if (q < bd) { bd = q; b = a; } } if (b) return { x: b.x, z: b.z }; } return { x: COMP.x, z: COMP.z + COMP.half + 6 }; },
      intro: ['Mira', "Time to hit the Don's estate in the north-east. Guards everywhere, armed. Take cover behind walls, aim down sights, and watch your health - pick up the green crosses."],
      start() {}, check: () => guardKills >= 8, prog: () => Math.min(1, guardKills / 8), text: () => `Guards eliminated: ${Math.min(8, guardKills)}/8`, reward: { cash: 800 } },
    { t: 'The Don', o: 'Kill Don Vittorio Ferraro.', pos: () => (bossRef && !bossRef.dead ? { x: bossRef.x, z: bossRef.z } : null),
      intro: ['Mira', "That's his bodyguard thinned out. Vittorio is on the front terrace of the mansion - end this, now!"],
      start() { if (bossRef) { bossRef.immune = false; bossRef.alert = true; } for (const [x, z] of [[-6, 8], [6, 8], [0, 2]]) spawnAgent('guard', COMP.x + x, COMP.z + z, { alert: true }); },
      check: () => !!(bossRef && bossRef.dead), prog: () => (bossRef ? 1 - bossRef.hp / bossRef.maxhp : 0), text: () => 'Eliminate the Don', reward: { cash: 2000 } },
  ];
  function startMission(i) {
    M.i = i; M.state = 'active'; M.n = 0; const m = MIS[i]; if (!m) return; m.start();
    $$('cgMn').textContent = `Mission ${i + 1} of ${MIS.length}`; $$('cgMt').textContent = m.t; $$('cgMo').textContent = m.o; $$('cgMis').style.display = 'flex';
    say(m.intro[0], m.intro[1], 9000); banner('MISSION ' + (i + 1), m.t, '#f4f1e8', 2200);
  }
  function passMission() {
    const m = MIS[M.i]; M.state = 'passed'; M.passT = 3.2;
    const r = m.reward || {}; if (r.cash) { P.cash += r.cash; } if (r.weapon) { giveWeapon(r.weapon, WP[r.weapon].mag * 3); }
    banner('MISSION PASSED', `${m.t}  ·  +$${r.cash || 0}` + (r.weapon ? `  ·  ${WP[r.weapon].name} unlocked (key ${['fists', 'pistol', 'smg', 'shotgun'].indexOf(r.weapon) + 1})` : ''), '#f0c75e', 3000);
    beep(660, 0.15, 'triangle', 0.06, 400); setTimeout(() => beep(990, 0.25, 'triangle', 0.06, 300), 150); refreshWeapon();
    P.hp = Math.min(100, P.hp + 30);
  }
  function bossDown() {
    M.state = 'won'; banner('DON VITTORIO IS DOWN', '', '#f0c75e', 3600);
    setTimeout(() => {
      const s = Math.round((performance.now() - P.t0) / 1000); $$('wsT').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); $$('wsK').textContent = P.kills; $$('wsC').textContent = '$' + P.cash; $$('wsW').textContent = W.max + '★'; $$('wsP').textContent = P.copKills; $$('wsD').textContent = P.civKills;
      $$('cgWin').style.display = 'flex'; if (document.pointerLockElement) document.exitPointerLock();
    }, 3000);
  }

  /* ================================================================= per-frame */
  function updateHud(dt) {
    $$('cgHp').style.width = clamp(P.hp, 0, 100) + '%'; $$('cgCash').textContent = '$' + P.cash;
    const st = $$('cgStars').children; for (let i = 0; i < 5; i++) st[i].className = i < W.level ? 'on' : '';
    $$('cgStars').classList.toggle('blink', W.level > 0 && W.esc > 0.5);
    const es = $$('cgEsc'); if (W.level > 0) { es.style.display = 'block'; es.textContent = W.esc > 0.5 ? `Hiding… ${Math.max(0, Math.ceil(8 + W.level * 1.5 - W.esc))}s to shake them` : 'Police in pursuit - break line of sight!'; } else es.style.display = 'none';
    const m = MIS[M.i];
    if (m && M.state !== 'idle') {
      if (m.text) $$('cgMo').textContent = m.text(); const pr = m.prog ? m.prog() : 0; $$('cgMp').style.width = clamp(pr, 0, 1) * 100 + '%';
      const tg = M.state === 'active' ? m.pos() : null; target = tg;
      if (tg) { const dx = tg.x - px(), dz = tg.z - pz(), dist = hyp(dx, dz), fx = -Math.sin(S.camYaw), fz = -Math.cos(S.camYaw), ang = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
        $$('cgArrI').style.transform = `rotate(${ang}rad)`; $$('cgDist').textContent = Math.round(dist) + ' m'; $$('cgArr').style.visibility = 'visible'; }
      else $$('cgArr').style.visibility = 'hidden';
    }
    const gun = S.wp !== 'fists' && !S.car && !P.dead; $$('cgCross').style.display = gun ? 'block' : 'none';
    const bs = bossRef && !bossRef.dead && hyp(bossRef.x - px(), bossRef.z - pz()) < 70; $$('cgBoss').style.display = bs ? 'block' : 'none'; if (bs) $$('cgBossHp').style.width = (bossRef.hp / bossRef.maxhp * 100) + '%';
    if (radioT > 0) { radioT -= dt; if (radioT <= 0) $$('cgRadio').style.display = 'none'; }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $$('cgBanner').style.display = 'none'; }
  }
  function update(dt, now) {
    clock += dt; if (S.state !== 'play') { gunMesh.visible = false; return; }
    P.fireCd = Math.max(0, P.fireCd - dt); P.recoil = Math.max(0, (P.recoil || 0) - dt * 6); S.aimT = Math.max(0, S.aimT - dt);
    if (P.reload > 0) { P.reload -= dt; if (P.reload <= 0) { const a = S.ammo[S.wp], w = WP[S.wp]; if (a) { const n = Math.min(w.mag - a.mag, a.res); a.mag += n; a.res -= n; refreshWeapon(); } } }
    if (input.hit('Digit1')) equip('fists'); if (input.hit('Digit2')) equip('pistol'); if (input.hit('Digit3')) equip('smg'); if (input.hit('Digit4')) equip('shotgun');
    if (input.hit('KeyQ')) cycleWeapon(); if (input.hit('KeyR')) startReload();
    if (input.hit('KeyH')) $$('cgBrief').style.display = 'flex';
    if (S.fireHeld && WP[S.wp].auto && !S.car) playerFire();
    if (S.fireHeld && S.wp !== 'fists' && !WP[S.wp].auto) { /* semi-auto: one shot per click, handled on mousedown */ }
    for (const a of agents.slice()) updateAgent(a, dt, now);
    updatePolice(dt, now);
    // run over agents with the player's car
    if (S.car && Math.abs(S.car.speed) > 6) for (const a of agents) if (!a.dead && hyp(a.x - S.car.x, a.z - S.car.z) < 2.3) { damageAgent(a, Math.abs(S.car.speed) * 7, false, 'car'); S.car.speed *= 0.85; }
    // pickups
    for (const p of pickups.slice()) { p.g.rotation.y += dt * 2; p.g.position.y = p.base + Math.sin(now / 350 + p.x) * 0.12; if (!S.car && hyp(p.x - S.x, p.z - S.z) < 1.7) collect(p); }
    // health regen when quiet
    if (!P.dead && clock - P.lastHurt > 7 && W.level === 0 && P.hp < 100) P.hp = Math.min(100, P.hp + dt * 2.5);
    if (P.dead) { P.deadT += dt; if (P.deadT > 3.6) respawn(); }
    // missions
    if (gameOn && M.state === 'active') { const m = MIS[M.i]; if (m && !P.dead && m.check()) { if (M.i === MIS.length - 1) { M.state = 'won'; } else passMission(); } }
    else if (M.state === 'passed') { M.passT -= dt; if (M.passT <= 0) startMission(M.i + 1); }
    // beacon + fx
    const tg = target; beacon.visible = !!tg && M.state === 'active';
    if (tg) { beacon.position.set(tg.x, 0, tg.z); beacon.userData.ring.rotation.z += dt * 1.5; const s = 1 + Math.sin(now / 250) * 0.06; beacon.userData.ring.scale.set(s, s, s); const red = MIS[M.i] && (MIS[M.i].t === 'The Don' || MIS[M.i].t === 'Rough Welcome' || MIS[M.i].t === 'Road Kill' || MIS[M.i].t === 'Storm the Estate'); const col = red ? 0xff5a4f : 0xf0c75e; beacon.userData.ring.material.color.set(col); beacon.userData.beam.material.color.set(col); }
    for (const t of tracers) if (t.t > 0) { t.t -= dt; if (t.t <= 0) t.l.visible = false; else t.l.material.opacity = t.t / 0.07; }
    for (const s of sparks) if (s.t > 0) { s.t -= dt; s.m.scale.setScalar((s.s || 1) * (0.5 + s.t * 3)); s.m.material.opacity = s.t / 0.28; if (s.t <= 0) s.m.visible = false; }
    for (const b of booms) if (b.t > 0) { b.t -= dt; const k = 1 - b.t / 0.7; b.m.scale.setScalar(b.r * (0.3 + k)); b.m.material.opacity = 0.9 * (1 - k); if (b.t <= 0) b.m.visible = false; }
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) flash.visible = false; }
    updateGunMesh(); updateHud(dt);
  }

  /* ================================================================= minimap overlay */
  function drawMini(ctx, MS) {
    const X = (x) => (x + HALF) * MS, Z = (z) => (z + HALF) * MS;
    ctx.fillStyle = '#7a1f1f'; ctx.fillRect(X(COMP.x - COMP.half), Z(COMP.z - COMP.half), COMP.half * 2 * MS, COMP.half * 2 * MS);
    ctx.fillStyle = '#fff'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('☠', X(COMP.x), Z(COMP.z) + 3);
    for (const p of pickups) { ctx.fillStyle = p.type === 'health' ? '#3be07a' : p.type === 'ammo' ? '#ffb347' : '#f0c75e'; ctx.fillRect(X(p.x) - 1.5, Z(p.z) - 1.5, 3, 3); }
    for (const a of agents) if (!a.dead) { ctx.fillStyle = a.T.cop ? ((Math.floor(performance.now() / 250) % 2) ? '#4aa0ff' : '#ff4a4a') : (a.boss ? '#ff00ff' : '#ff5a4f'); ctx.beginPath(); ctx.arc(X(a.x), Z(a.z), a.boss ? 3 : 2, 0, 7); ctx.fill(); }
    for (const c of copCars) if (!c.dead) { ctx.fillStyle = (Math.floor(performance.now() / 250) % 2) ? '#4aa0ff' : '#ff4a4a'; ctx.fillRect(X(c.x) - 2.5, Z(c.z) - 2.5, 5, 5); }
    for (const n of npcs) if (n.courier && !n.dead) { ctx.fillStyle = '#ff5a4f'; ctx.fillRect(X(n.x) - 2, Z(n.z) - 2, 4, 4); }
    if (target && M.state === 'active') { const t = performance.now() / 300; ctx.strokeStyle = '#f0c75e'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(X(target.x), Z(target.z), 4 + Math.sin(t) * 1.5, 0, 7); ctx.stroke(); }
  }

  return {
    P, W, M, agents, copCars, MIS, pickups, COMP, GARAGE, S,
    update, drawMini, primary, melee, npcTick, hurtCiv, carHit, gunArms, crime, giveWeapon, equip, startMission, say,
    brief() { if (!gameOn) $$('cgBrief').style.display = 'flex'; },
    mouse(btn, down) { if (btn === 0) { S.mouseDown = down; if (down) primary(); } else if (btn === 2) { S.aim = down; if (down) S.aimT = 2; } },
    get on() { return gameOn; }, jump(i) { gameOn = true; $$('cgBrief').style.display = 'none'; P.t0 = performance.now(); startMission(i); },
    spawnAgent, spawnCopCar, hurtPlayer, damageAgent, killAgent, segBlocked, die, cast, boom, refreshWeapon, passMission,
  };
}
