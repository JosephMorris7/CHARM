/* CHARM procedural avatar: a stylised, fully customisable character built on a Mixamo-named skeleton, so every CHARM
   animation / tracker (Avatar class) drives it exactly like the FBX characters. Config in -> Avatar out.            */
import { THREE, Avatar } from '/CHARM/games/charm_games.js';

/* ------------------------------------------------------------------ options shown in the creator */
export const SKIN_TONES = ['#ffe0c8', '#f3cba5', '#e2ac84', '#c68a5b', '#9a6038', '#6b4126', '#44291a', '#cfe4ff', '#a6e08e', '#a58cf0', '#d3d7de'];
export const HAIR_COLORS = ['#15110f', '#3a2418', '#6b3d1f', '#a8672a', '#e3bd6a', '#d9d9d9', '#b32a2a', '#2b6be0', '#d54a9a', '#2fb36b', '#7a45d1'];
export const CLOTH_COLORS = ['#f2f4f8', '#15181f', '#2b6be0', '#75c5de', '#1f9d6a', '#d6a31f', '#d9423e', '#d54a9a', '#7a45d1', '#8b5a2b', '#5b6577'];
export const HAIR_STYLES = ['none', 'short', 'spiky', 'long', 'ponytail', 'bun', 'mohawk', 'afro'];
export const TOPS = ['tshirt', 'hoodie', 'sleeveless', 'longsleeve', 'suit', 'robe'];
export const BOTTOMS = ['jeans', 'shorts', 'skirt', 'suit'];
export const SHOES = ['sneakers', 'boots', 'bare'];
export const PATTERNS = ['none', 'stripes', 'dots', 'check', 'camo', 'hex'];
export const SKIN_TEX = ['smooth', 'freckles', 'stone', 'scales', 'metal', 'circuit'];
export const GLASSES = ['none', 'round', 'square', 'shades'];
export const HATS = ['none', 'cap', 'beanie', 'headband', 'crown', 'wizard', 'helmet'];
export const MASKS = ['none', 'hero', 'bandit'];
export const EARS = ['round', 'pointy'];

export const DEFAULT = {
  style: 'casual', skin: '#e2ac84', skinTex: 'smooth', eye: '#3a2a1a', hair: 'short', hairColor: '#3a2418',
  top: 'hoodie', topColor: '#2b6be0', topPattern: 'none', bottom: 'jeans', bottomColor: '#15181f', shoes: 'sneakers', shoeColor: '#f2f4f8',
  glasses: 'none', hat: 'none', hatColor: '#d9423e', mask: 'none', maskColor: '#15181f', cape: false, capeColor: '#d9423e', earrings: false, necklace: false, gloves: false, emblem: false, belt: false,
  ears: 'round', headScale: 1.15, faceWidth: 1.0, eyeSize: 1.0, mouthWidth: 1.0, build: 1.0, outline: false,
};
export const PRESETS = {
  casual: { ...DEFAULT },
  hero: { ...DEFAULT, style: 'hero', top: 'suit', topColor: '#2b6be0', topPattern: 'hex', bottom: 'suit', bottomColor: '#1b3f9e', shoes: 'boots', shoeColor: '#d9423e', mask: 'hero', maskColor: '#d9423e', cape: true, capeColor: '#d9423e', gloves: true, emblem: true, belt: true, hair: 'short', glasses: 'none', hat: 'none', outline: false, headScale: 1.1, build: 1.08 },
  cartoon: { ...DEFAULT, style: 'cartoon', top: 'tshirt', topColor: '#75c5de', topPattern: 'stripes', bottom: 'shorts', bottomColor: '#d6a31f', shoes: 'sneakers', shoeColor: '#d9423e', hair: 'spiky', hat: 'none', outline: true, headScale: 1.45, eyeSize: 1.25, build: 0.92 },
  fantasy: { ...DEFAULT, style: 'fantasy', skin: '#f3cba5', top: 'robe', topColor: '#7a45d1', topPattern: 'none', bottom: 'jeans', bottomColor: '#2a2140', shoes: 'boots', shoeColor: '#5a3a1f', hair: 'long', hairColor: '#e3bd6a', ears: 'pointy', hat: 'crown', hatColor: '#d6a31f', cape: true, capeColor: '#4a2a8f', necklace: true, earrings: true, eye: '#2fb36b', outline: false, headScale: 1.15 },
};

/* ------------------------------------------------------------------ textures */
const _tc = new Map();
function canvasTex(key, w, h, draw) {
  if (_tc.has(key)) return _tc.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; _tc.set(key, t); return t;
}
const shade = (hex, f) => { const c = new THREE.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); };
const rnd = (seed) => { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
function skinTexture(kind, base) {
  if (kind === 'smooth') return null;
  return canvasTex('skin' + kind + base, 256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h); const r = rnd(7);
    if (kind === 'freckles') { for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(120,70,40,${0.18 + r() * 0.3})`; g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 2.2, 0, 7); g.fill(); } }
    if (kind === 'stone') { for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,255'},${r() * 0.12})`; g.fillRect(r() * w, r() * h, 2 + r() * 10, 2 + r() * 10); } g.strokeStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 18; i++) { g.beginPath(); g.moveTo(r() * w, r() * h); for (let j = 0; j < 4; j++) g.lineTo(r() * w, r() * h); g.stroke(); } }
    if (kind === 'scales') { for (let y = 0; y < h + 16; y += 12) for (let x = ((y / 12) % 2) * 8; x < w + 16; x += 16) { g.strokeStyle = 'rgba(0,0,0,.28)'; g.fillStyle = shade(base, 0.92 + r() * 0.16); g.beginPath(); g.arc(x, y, 9, 0, Math.PI); g.fill(); g.stroke(); } }
    if (kind === 'metal') { for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.14})`; g.fillRect(0, r() * h, w, 1 + r() * 2); } for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(0,0,0,.35)'; g.strokeRect(r() * w, r() * h, 20 + r() * 40, 20 + r() * 40); } }
    if (kind === 'circuit') { g.strokeStyle = '#75c5de'; g.lineWidth = 2; g.shadowColor = '#75c5de'; g.shadowBlur = 6; for (let i = 0; i < 22; i++) { let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 4; j++) { if (r() < .5) x += (r() - .5) * 70; else y += (r() - .5) * 70; g.lineTo(x, y); } g.stroke(); g.beginPath(); g.arc(x, y, 3, 0, 7); g.fillStyle = '#75c5de'; g.fill(); } }
  });
}
function clothTexture(pattern, base) {
  if (pattern === 'none') return null;
  const dark = shade(base, 0.55), light = shade(base, 1.45);
  return canvasTex('cloth' + pattern + base, 128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h); const r = rnd(11);
    if (pattern === 'stripes') { g.fillStyle = light; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 12); }
    if (pattern === 'dots') { g.fillStyle = light; for (let y = 8; y < h; y += 24) for (let x = ((y / 24) % 2) * 12 + 8; x < w; x += 24) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); } }
    if (pattern === 'check') { g.fillStyle = dark; for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) if (((x + y) / 32) % 2 === 0) g.fillRect(x, y, 32, 32); }
    if (pattern === 'camo') { for (let i = 0; i < 28; i++) { g.fillStyle = [dark, light, shade(base, 0.8)][i % 3]; g.beginPath(); g.ellipse(r() * w, r() * h, 12 + r() * 22, 7 + r() * 14, r() * 3, 0, 7); g.fill(); } }
    if (pattern === 'hex') { g.strokeStyle = shade(base, 0.78); g.lineWidth = 1.5; for (let y = 0; y < h + 20; y += 17) for (let x = ((y / 17) % 2) * 10; x < w + 20; x += 20) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.lineTo(x + 10 * Math.cos(a), y + 10 * Math.sin(a)); } g.closePath(); g.stroke(); } }
  });
}
function emblemTexture(color) {
  return canvasTex('emb' + color, 128, 128, (g, w, h) => {
    g.fillStyle = '#f2f4f8'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(64, 64, 50, 0, 7); g.fill();
    g.fillStyle = '#f2f4f8'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 17 : 40; g.lineTo(64 + r * Math.cos(a), 64 + r * Math.sin(a)); } g.closePath(); g.fill();
  });
}

/* ------------------------------------------------------------------ the builder */
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.72, metalness: 0.02 }, o));

export function buildAvatar(cfgIn) {
  const cfg = Object.assign({}, DEFAULT, cfgIn || {});
  const hs = cfg.headScale, bd = cfg.build, root = new THREE.Group(); root.name = 'CHARM_avatar'; root.userData = { customFace: true, refHeight: 1.7, cfg };
  const bone = (name, parent, p) => { const b = new THREE.Bone(); b.name = 'mixamorig' + name; b.position.copy(p); parent.add(b); return b; };
  const hips = bone('Hips', root, V(0, 0.92, 0)); const spine = bone('Spine', hips, V(0, 0.06, 0)), spine1 = bone('Spine1', spine, V(0, 0.11, 0)), spine2 = bone('Spine2', spine1, V(0, 0.11, 0));
  const neck = bone('Neck', spine2, V(0, 0.14, 0)), head = bone('Head', neck, V(0, 0.05, 0));
  const ry = 0.155 * hs, rx = 0.14 * hs * cfg.faceWidth, rz = 0.145 * hs;
  const headTop = bone('HeadTop_End', head, V(0, 2 * ry, 0));
  const sh = 0.19 * bd;
  const lArm = bone('LeftArm', spine2, V(sh, 0.1, 0)), lFore = bone('LeftForeArm', lArm, V(0.05, -0.27, 0)), lHand = bone('LeftHand', lFore, V(0.04, -0.25, 0));
  const rArm = bone('RightArm', spine2, V(-sh, 0.1, 0)), rFore = bone('RightForeArm', rArm, V(-0.05, -0.27, 0)), rHand = bone('RightHand', rFore, V(-0.04, -0.25, 0));
  const lUp = bone('LeftUpLeg', hips, V(0.09 * bd, -0.03, 0)), lLeg = bone('LeftLeg', lUp, V(0, -0.43, 0)), lFoot = bone('LeftFoot', lLeg, V(0, -0.42, 0)), lToe = bone('LeftToeBase', lFoot, V(0, -0.06, 0.12));
  const rUp = bone('RightUpLeg', hips, V(-0.09 * bd, -0.03, 0)), rLeg = bone('RightLeg', rUp, V(0, -0.43, 0)), rFoot = bone('RightFoot', rLeg, V(0, -0.42, 0)), rToe = bone('RightToeBase', rFoot, V(0, -0.06, 0.12));
  // the head pivot carries everything on the head, so face tracking can turn it
  const pivot = new THREE.Group(); pivot.name = 'headPivot'; head.add(pivot);

  const skinMap = skinTexture(cfg.skinTex, cfg.skin);
  const metal = cfg.skinTex === 'metal', glow = cfg.skinTex === 'circuit';
  const skinM = () => mat(skinMap ? 0xffffff : cfg.skin, { map: skinMap, metalness: metal ? 0.65 : 0.02, roughness: metal ? 0.35 : 0.7, emissive: glow ? 0x0b3a52 : 0x000000 });
  const topMap = clothTexture(cfg.topPattern, cfg.topColor);
  const topM = () => mat(topMap ? 0xffffff : cfg.topColor, { map: topMap, roughness: 0.85 });
  const botM = () => mat(cfg.bottomColor, { roughness: 0.85 });
  const suitBot = cfg.bottom === 'suit' || cfg.top === 'suit';
  const meshes = [];
  const add = (geo, m, parent, pos, rot, scl, noOutline) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.copy(pos); if (rot) o.quaternion.copy(rot); if (scl) o.scale.copy(scl); parent.add(o); if (!noOutline) meshes.push(o); return o; };
  const seg = (parent, off, radius, m, extra = 0) => { // capsule from the bone origin to its child
    const len = off.length(), dir = off.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
    return add(new THREE.CapsuleGeometry(radius, Math.max(0.001, len - 2 * radius + extra), 6, 14), m, parent, off.clone().multiplyScalar(0.5), q);
  };
  const ball = (parent, pos, r, m, scl) => add(new THREE.SphereGeometry(r, 18, 14), m, parent, pos, null, scl);

  /* torso + pelvis */
  const robe = cfg.top === 'robe', sleeves = { tshirt: 'short', hoodie: 'long', sleeveless: 'none', longsleeve: 'long', suit: 'long', robe: 'long' }[cfg.top];
  add(new THREE.CapsuleGeometry(0.115, 0.2, 6, 18), topM(), spine1, V(0, 0.045, 0), null, V(1.18 * bd, 1, 0.78));
  add(new THREE.SphereGeometry(0.12, 18, 14), cfg.top === 'suit' ? topM() : botM(), hips, V(0, -0.005, 0), null, V(1.22 * bd, 0.78, 0.86));
  if (cfg.top === 'hoodie') { add(new THREE.TorusGeometry(0.075, 0.03, 8, 20), topM(), spine2, V(0, 0.15, -0.015), new THREE.Quaternion().setFromEuler(new THREE.Euler(1.2, 0, 0))); add(new THREE.BoxGeometry(0.15, 0.07, 0.02), topM(), spine, V(0, 0.02, 0.09), null, V(1, 1, 1)); }
  if (cfg.belt) add(new THREE.TorusGeometry(0.115, 0.014, 8, 24), mat('#d6a31f', { metalness: 0.6, roughness: 0.35 }), hips, V(0, 0.09, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), V(1.18 * bd, 0.85, 1));
  if (cfg.emblem) add(new THREE.CircleGeometry(0.052, 24), new THREE.MeshBasicMaterial({ map: emblemTexture(cfg.maskColor === '#15181f' ? '#2b6be0' : cfg.maskColor), transparent: true }), spine1, V(0, 0.075, 0.095 * 0.78 + 0.004), null, null, true);
  add(new THREE.CylinderGeometry(0.045, 0.05, 0.11, 12), skinM(), neck, V(0, 0.04, 0));
  if (cfg.necklace) add(new THREE.TorusGeometry(0.058, 0.008, 6, 20), mat('#d6a31f', { metalness: 0.7, roughness: 0.3 }), neck, V(0, 0.03, 0.01), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.3, 0, 0)), null, true);
  if (robe) add(new THREE.CylinderGeometry(0.14 * bd, 0.27 * bd, 0.62, 22, 1, true), mat(cfg.topColor, { side: THREE.DoubleSide, roughness: 0.85, map: topMap }), hips, V(0, -0.22, 0));

  /* arms */
  for (const [arm, fore, hand, sgn] of [[lArm, lFore, lHand, 1], [rArm, rFore, rHand, -1]]) {
    const upperCloth = sleeves !== 'none', foreCloth = sleeves === 'long';
    seg(arm, fore.position, 0.048 * bd + (upperCloth ? 0.006 : 0), upperCloth ? topM() : skinM());
    seg(fore, hand.position, 0.043 + (foreCloth ? 0.005 : 0), foreCloth ? topM() : skinM());
    ball(arm, V(0, 0, 0), 0.05 * bd, upperCloth ? topM() : skinM());
    ball(fore, V(0, 0, 0), 0.047, foreCloth ? topM() : skinM());
    ball(hand, V(0, -0.035, 0), 0.052, cfg.gloves ? mat(cfg.maskColor, { roughness: 0.6 }) : skinM(), V(0.9, 1.15, 0.85));
    if (cfg.gloves) add(new THREE.CylinderGeometry(0.05, 0.046, 0.06, 12), mat(cfg.maskColor, { roughness: 0.6 }), fore, V(sgn * 0.034, -0.22, 0), null);
  }
  /* legs */
  for (const [up, leg, foot, toe, sgn] of [[lUp, lLeg, lFoot, lToe, 1], [rUp, rLeg, rFoot, rToe, -1]]) {
    const thighCloth = cfg.bottom !== 'skirt', shinCloth = cfg.bottom === 'jeans' || cfg.bottom === 'suit';
    const lm = (cloth) => cloth ? (cfg.bottom === 'suit' ? topM() : botM()) : skinM();
    seg(up, leg.position, 0.075 * bd + (thighCloth ? 0.006 : 0), lm(thighCloth));
    seg(leg, foot.position, 0.06 + (shinCloth ? 0.005 : 0), lm(shinCloth));
    ball(leg, V(0, 0, 0), 0.066, lm(shinCloth || thighCloth && cfg.bottom !== 'shorts' ? true : false));
    ball(up, V(0, 0, 0), 0.08 * bd, lm(thighCloth));
    const shoeM = mat(cfg.shoeColor, { roughness: 0.55 });
    if (cfg.shoes === 'bare') { add(new THREE.CapsuleGeometry(0.04, 0.1, 6, 12), skinM(), foot, V(0, -0.03, 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), V(1, 1, 0.75)); }
    else {
      add(new THREE.CapsuleGeometry(0.048, 0.11, 6, 12), shoeM, foot, V(0, -0.03, 0.045), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), V(1.05, 1, 0.78));
      add(new THREE.BoxGeometry(0.1, 0.018, 0.21), mat('#15181f'), foot, V(0, -0.068, 0.05), null, null, true);
      if (cfg.shoes === 'boots') add(new THREE.CylinderGeometry(0.066, 0.07, 0.16, 14), shoeM, leg, V(0, -0.33, 0));
    }
    if (sgn) {}
  }
  if (cfg.bottom === 'skirt') add(new THREE.CylinderGeometry(0.11 * bd, 0.2 * bd, 0.26, 22, 1, true), mat(cfg.bottomColor, { side: THREE.DoubleSide }), hips, V(0, -0.14, 0));

  /* head */
  const hc = V(0, ry * 0.98, 0);
  const headM = skinM(); const headMesh = add(new THREE.SphereGeometry(1, 36, 28), headM, pivot, hc, null, V(rx, ry, rz));
  const surf = (th, ph, push = 0) => { const p = V(rx * Math.sin(th) * Math.cos(ph), ry * Math.sin(ph), rz * Math.cos(th) * Math.cos(ph)); const n = V(p.x / (rx * rx), p.y / (ry * ry), p.z / (rz * rz)).normalize(); return { p: p.add(hc).addScaledVector(n, push), n }; };
  const orient = (o, n) => o.quaternion.setFromUnitVectors(V(0, 0, 1), n);
  for (const sgn of [1, -1]) {
    const e = add(cfg.ears === 'pointy' ? new THREE.ConeGeometry(0.026 * hs, 0.11 * hs, 10) : new THREE.SphereGeometry(0.03 * hs, 12, 10), skinM(), pivot, V(sgn * (rx + 0.004), hc.y + 0.005, -0.005), null, null, true);
    if (cfg.ears === 'pointy') { e.rotation.z = -sgn * 1.15; e.position.y += 0.035 * hs; e.position.x += sgn * 0.022 * hs; } else e.scale.set(0.55, 1.1, 0.8);
    if (cfg.earrings) add(new THREE.SphereGeometry(0.011, 8, 8), mat('#d6a31f', { metalness: 0.7, roughness: 0.3 }), pivot, V(sgn * (rx + 0.008), hc.y - 0.035 * hs, -0.005), null, null, true);
  }
  // face features (driven by expression tracking)
  const F = { eyes: [], pupils: [], brows: [], mouth: null, line: null, open: null, parts: [] };
  const eyeR = 0.034 * hs * cfg.eyeSize, irisC = new THREE.Color(cfg.eye);
  for (const sgn of [1, -1]) {
    const s = surf(sgn * 0.40, 0.06, 0.0), g = new THREE.Group(); g.position.copy(s.p); orient(g, s.n); pivot.add(g);
    const w = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 20, 16), new THREE.MeshStandardMaterial({ color: '#fbfbfb', roughness: 0.3 })); w.scale.set(1, 1.08, 0.42); g.add(w);
    const pu = new THREE.Group(); g.add(pu);
    const ir = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.62, 18, 14), new THREE.MeshStandardMaterial({ color: irisC, roughness: 0.35 })); ir.scale.set(1, 1, 0.3); ir.position.z = eyeR * 0.34; pu.add(ir);
    const pp = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.3, 14, 12), new THREE.MeshBasicMaterial({ color: '#0a0a0c' })); pp.scale.set(1, 1, 0.3); pp.position.z = eyeR * 0.42; pu.add(pp);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.14, 8, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' })); hl.position.set(eyeR * 0.2, eyeR * 0.22, eyeR * 0.5); pu.add(hl);
    F.eyes.push(g); F.pupils.push(pu);
    const lid = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 1.06, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), skinM()); lid.rotation.x = 0; lid.scale.set(1, 0.001, 0.5); lid.position.y = eyeR * 0.5; lid.userData.lid = true; g.add(lid); F.parts.push(lid);
    const b = add(new THREE.BoxGeometry(0.052 * hs, 0.0105 * hs, 0.012 * hs), mat(shade(cfg.hairColor === '#d9d9d9' ? '#9a9a9a' : cfg.hairColor, 0.8), { roughness: 0.9 }), pivot, null, null, null, true);
    const bs = surf(sgn * 0.42, 0.44, 0.004); b.position.copy(bs.p); b.userData = { base: bs.p.clone(), sgn }; F.brows.push(b);
  }
  const noseS = surf(0, -0.16, 0.004); add(new THREE.SphereGeometry(0.016 * hs, 12, 10), skinM(), pivot, noseS.p, null, V(1, 0.9, 0.9), true);
  const mS = surf(0, -0.46, 0.003), mg = new THREE.Group(); mg.position.copy(mS.p); orient(mg, mS.n); pivot.add(mg); F.mouth = mg;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.03 * hs * cfg.mouthWidth, 0.0042 * hs, 6, 22, Math.PI), new THREE.MeshStandardMaterial({ color: '#7a2e2e', roughness: 0.6, side: THREE.DoubleSide }));
  lip.rotation.z = Math.PI; lip.scale.y = 0.35; lip.position.y = 0.004; mg.add(lip); F.line = lip;
  const open = new THREE.Mesh(new THREE.SphereGeometry(0.026 * hs * cfg.mouthWidth, 14, 10), new THREE.MeshBasicMaterial({ color: '#3a0f14' })); open.scale.set(1, 0.001, 0.25); open.position.set(0, 0, 0.001); mg.add(open); F.open = open;
  F.mouthBase = { w: cfg.mouthWidth };

  /* hair */
  const hairM = () => mat(cfg.hairColor, { roughness: 0.78 });
  const top = hc.y + ry * 0.2;
  const cap = (scale = 1.07, cut = 0.46) => { const g = new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI * cut); const o = add(g, hairM(), pivot, V(0, hc.y + ry * 0.02, -rz * 0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.55, 0, 0)), V(rx * scale, ry * scale, rz * scale * 1.02), true); return o; };
  const hs3 = (n) => n * hs;
  switch (cfg.hair) {
    case 'short': cap(1.07, 0.46); break;
    case 'spiky': { cap(1.05, 0.44); for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2, rr = 0.55 + 0.2 * Math.sin(i * 2.7), c = add(new THREE.ConeGeometry(hs3(0.028), hs3(0.11 + 0.03 * Math.sin(i * 3.1)), 8), hairM(), pivot, V(Math.sin(a) * rx * rr, hc.y + ry * (0.82 - 0.2 * rr), Math.cos(a) * rz * rr - 0.01), null, null, true); c.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5); } break; }
    case 'long': { cap(1.08, 0.5); add(new THREE.CapsuleGeometry(rx * 0.95, hs3(0.3), 6, 14), hairM(), pivot, V(0, hc.y - ry * 0.55, -rz * 0.5), null, V(1.0, 1, 0.55), true); for (const s of [1, -1]) add(new THREE.CapsuleGeometry(hs3(0.026), hs3(0.16), 5, 10), hairM(), pivot, V(s * rx * 0.9, hc.y - ry * 0.25, -rz * 0.2), null, null, true); break; }
    case 'ponytail': { cap(1.07, 0.47); add(new THREE.CapsuleGeometry(hs3(0.035), hs3(0.22), 5, 10), hairM(), pivot, V(0, hc.y - ry * 0.1, -rz * 1.15), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0)), null, true); add(new THREE.SphereGeometry(hs3(0.04), 10, 8), hairM(), pivot, V(0, hc.y + ry * 0.2, -rz * 1.0), null, null, true); break; }
    case 'bun': { cap(1.07, 0.46); add(new THREE.SphereGeometry(hs3(0.075), 14, 12), hairM(), pivot, V(0, hc.y + ry * 1.05, -rz * 0.2), null, null, true); break; }
    case 'mohawk': { for (let i = 0; i < 9; i++) { const t = i / 8, a = -0.9 + t * 1.9; add(new THREE.BoxGeometry(hs3(0.03), hs3(0.1 + 0.06 * Math.sin(t * Math.PI)), hs3(0.05)), hairM(), pivot, V(0, hc.y + ry * Math.cos(a) * 1.0 + hs3(0.03), rz * Math.sin(a) * 0.95), new THREE.Quaternion().setFromEuler(new THREE.Euler(a, 0, 0)), null, true); } break; }
    case 'afro': add(new THREE.SphereGeometry(1, 28, 22), hairM(), pivot, V(0, hc.y + ry * 0.3, -rz * 0.12), null, V(rx * 1.45, ry * 1.3, rz * 1.4), true); break;
  }
  /* hats / masks / glasses */
  const gold = () => mat('#d6a31f', { metalness: 0.65, roughness: 0.35 });
  switch (cfg.hat) {
    case 'cap': { const m = mat(cfg.hatColor); const c = add(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), m, pivot, V(0, hc.y + ry * 0.12, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, 0, 0)), V(rx * 1.1, ry * 0.95, rz * 1.1), true); add(new THREE.CylinderGeometry(rx * 0.95, rx * 0.95, 0.012, 24, 1, false, -Math.PI / 2, Math.PI), m, pivot, V(0, hc.y + ry * 0.35, rz * 0.95), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, 0)), V(1, 1, 1.0), true); break; }
    case 'beanie': add(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(cfg.hatColor, { roughness: 0.95 }), pivot, V(0, hc.y + ry * 0.1, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0)), V(rx * 1.12, ry * 1.1, rz * 1.12), true); break;
    case 'headband': add(new THREE.TorusGeometry(1, 0.07, 8, 32), mat(cfg.hatColor), pivot, V(0, hc.y + ry * 0.5, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.12, 0, 0)), V(rx * 1.02, rz * 1.02, ry * 0.2), true); break;
    case 'crown': { const m = gold(); add(new THREE.CylinderGeometry(rx * 0.78, rx * 0.72, 0.045, 24, 1, true), mat('#d6a31f', { metalness: 0.65, roughness: 0.35, side: THREE.DoubleSide }), pivot, V(0, hc.y + ry * 0.95, 0), null, V(1, 1, rz / rx), true); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; add(new THREE.ConeGeometry(0.016, 0.06, 6), m, pivot, V(Math.sin(a) * rx * 0.75, hc.y + ry * 0.95 + 0.05, Math.cos(a) * rz * 0.75), null, null, true); } break; }
    case 'wizard': add(new THREE.ConeGeometry(rx * 1.0, 0.34 * hs, 20), mat(cfg.hatColor, { roughness: 0.9 }), pivot, V(0, hc.y + ry * 1.45, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0, 0)), null, true); add(new THREE.CylinderGeometry(rx * 1.55, rx * 1.55, 0.012, 28), mat(cfg.hatColor, { roughness: 0.9 }), pivot, V(0, hc.y + ry * 0.75, 0), null, V(1, 1, rz / rx), true); break;
    case 'helmet': add(new THREE.SphereGeometry(1, 30, 20, 0, Math.PI * 2, 0, Math.PI * 0.62), mat('#aab4c6', { metalness: 0.8, roughness: 0.28 }), pivot, V(0, hc.y + ry * 0.05, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0, 0)), V(rx * 1.1, ry * 1.1, rz * 1.12), true); break;
  }
  if (cfg.mask === 'hero') { const m = mat(cfg.maskColor, { roughness: 0.55 }); const mk = add(new THREE.SphereGeometry(1, 26, 14, Math.PI / 2 - 1.0, 2.0, 1.28, 0.5), m, pivot, hc.clone(), null, V(rx * 1.035, ry * 1.035, rz * 1.035), true); mk.material.side = THREE.DoubleSide; }
  if (cfg.mask === 'bandit') { const m = mat(cfg.maskColor, { roughness: 0.9 }); const mk = add(new THREE.SphereGeometry(1, 26, 14, Math.PI / 2 - 1.5, 3.0, 1.95, 0.7), m, pivot, hc.clone(), null, V(rx * 1.04, ry * 1.04, rz * 1.04), true); mk.material.side = THREE.DoubleSide; }
  if (cfg.glasses !== 'none') {
    const fm = mat(cfg.glasses === 'shades' ? '#111' : '#15181f', { roughness: 0.4 }), lens = new THREE.MeshStandardMaterial({ color: cfg.glasses === 'shades' ? '#0a0e18' : '#bfe6f5', transparent: true, opacity: cfg.glasses === 'shades' ? 0.92 : 0.18, roughness: 0.1 });
    for (const sgn of [1, -1]) { const s = surf(sgn * 0.40, 0.06, 0.026 * hs);
      const geo = cfg.glasses === 'square' ? new THREE.BoxGeometry(eyeR * 2.3, eyeR * 1.8, 0.004) : new THREE.TorusGeometry(eyeR * 1.25, 0.0042, 6, 24); const fr = add(geo, fm, pivot, s.p, null, null, true); orient(fr, s.n);
      if (cfg.glasses === 'shades' || true) { const l = add(cfg.glasses === 'square' ? new THREE.BoxGeometry(eyeR * 2.2, eyeR * 1.7, 0.002) : new THREE.CircleGeometry(eyeR * 1.22, 20), lens, pivot, s.p.clone(), null, null, true); orient(l, s.n); l.material.side = THREE.DoubleSide; } }
    add(new THREE.BoxGeometry(0.03, 0.005, 0.005), fm, pivot, surf(0, 0.07, 0.027 * hs).p, null, null, true);
  }
  /* cape */
  if (cfg.cape) { const cm = mat(cfg.capeColor, { side: THREE.DoubleSide, roughness: 0.85 }); const c = add(new THREE.BoxGeometry(0.29 * bd, 0.8, 0.016), cm, spine2, V(0, -0.22, -0.125), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, 0)), null, true); add(new THREE.CylinderGeometry(0.08, 0.085, 0.05, 14, 1, true), cm, neck, V(0, 0.03, -0.02), null, V(1.4, 1, 1), true); }

  /* cartoon outline: inverted-hull */
  if (cfg.outline) {
    const om = new THREE.MeshBasicMaterial({ color: '#0a0f1a', side: THREE.BackSide });
    for (const m of meshes) { if (m.geometry.type === 'CircleGeometry' || m.userData.lid) continue; const o = new THREE.Mesh(m.geometry, om); o.position.copy(m.position); o.quaternion.copy(m.quaternion); o.scale.copy(m.scale).multiplyScalar(1.045); o.userData.outline = true; m.parent.add(o); }
  }
  root.userData.parts = { headMesh };

  const av = new Avatar(root);
  av.cfg = cfg; av.custom = true; av.faceRig = F; av.headPivot = pivot;
  /* expression API (ARKit / MediaPipe blendshape names) */
  const st = {}; const get = (n) => st[n] || 0;
  av.applyFace = (scores, mirror = false, k = 0.5) => {
    if (!scores) return 0; const flip = (n) => mirror ? n.replace(/Left/g, '\0').replace(/Right/g, 'Left').replace(/\0/g, 'Right') : n;
    for (const n of Object.keys(scores)) { const t = flip(n); st[t] = (st[t] || 0) + (scores[n] - (st[t] || 0)) * k; }
    const blinkL = get('eyeBlinkLeft'), blinkR = get('eyeBlinkRight'), squL = get('eyeSquintLeft'), squR = get('eyeSquintRight'), wideL = get('eyeWideLeft'), wideR = get('eyeWideRight');
    // avatar left = +x (index 0)
    const lids = [Math.min(1, blinkL * 1.05 + squL * 0.35), Math.min(1, blinkR * 1.05 + squR * 0.35)], wide = [wideL, wideR];
    F.eyes.forEach((e, i) => { e.scale.y = Math.max(0.08, 1 - lids[i] * 0.92 + wide[i] * 0.18); });
    const lx = ((get('eyeLookOutLeft') - get('eyeLookInLeft')) + (get('eyeLookInRight') - get('eyeLookOutRight'))) * 0.5, ly = ((get('eyeLookUpLeft') + get('eyeLookUpRight')) - (get('eyeLookDownLeft') + get('eyeLookDownRight'))) * 0.5;
    F.pupils.forEach((p) => p.position.set(lx * eyeR * 0.35, ly * eyeR * 0.3, 0));
    const smile = (get('mouthSmileLeft') + get('mouthSmileRight')) / 2, frown = (get('mouthFrownLeft') + get('mouthFrownRight')) / 2, jaw = get('jawOpen'), stretch = (get('mouthStretchLeft') + get('mouthStretchRight')) / 2, pucker = Math.max(get('mouthPucker'), get('mouthFunnel') * 0.6);
    const curv = smile * 1.1 - frown * 0.9;
    F.line.rotation.z = curv >= 0 ? Math.PI : 0; F.line.scale.y = Math.max(0.1, Math.abs(curv) * 1.0 + 0.28 * (1 - Math.abs(curv)) * 0.35); F.line.scale.x = cfg.mouthWidth ? (1 + 0.28 * smile + 0.22 * stretch - 0.45 * pucker) : 1;
    F.line.position.y = 0.004 * hs + (curv >= 0 ? 0.012 * hs * curv : -0.006 * hs * -curv) - jaw * 0.004;
    F.open.scale.set(1 + 0.15 * smile - 0.4 * pucker, Math.max(0.001, jaw * 1.1 + pucker * 0.25), 0.25); F.open.position.y = -jaw * 0.012 * hs + 0.002;
    F.mouth.scale.setScalar(1);
    const tiltIn = get('browInnerUp') * 0.55 - (get('browDownLeft') + get('browDownRight')) * 0.25, outer = (get('browOuterUpLeft') + get('browOuterUpRight')) * 0.5;
    F.brows.forEach((b, i) => { const dn = get(i === 0 ? 'browDownLeft' : 'browDownRight'); b.position.y = b.userData.base.y + (get('browInnerUp') * 0.012 + outer * 0.014 - dn * 0.012) * hs; b.rotation.z = -b.userData.sgn * (tiltIn - outer * 0.2) + 0; });
    return 1;
  };
  av.setHeadPose = (yaw, pitch, roll) => { pivot.rotation.set(pitch, yaw, roll, 'YXZ'); };
  av.setFaceVisible = (v) => { for (const o of [...F.eyes, ...F.brows, F.mouth]) o.visible = v; };
  return av;
}
/* ------------------------------------------------------------------ face -> style (colours sampled from a selfie) */
export function stylizeFromPhoto(canvas, lm) {
  const W = canvas.width, H = canvas.height, g = canvas.getContext('2d', { willReadFrequently: true });
  const P = (i) => [lm[i][0] * W, lm[i][1] * H];
  const patch = (x, y, r = 3) => { x = Math.round(Math.min(W - 1 - r, Math.max(r, x))); y = Math.round(Math.min(H - 1 - r, Math.max(r, y))); const d = g.getImageData(x - r, y - r, 2 * r + 1, 2 * r + 1).data; let R = 0, G = 0, B = 0, n = 0; for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; n++; } return [R / n, G / n, B / n]; };
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const sk = [50, 280, 205, 425, 4, 9].map((i) => patch(...P(i), Math.max(2, Math.round(W * 0.008))));
  const skin = [0, 1, 2].map((k) => med(sk.map((c) => c[k])));
  const fh = Math.hypot(P(10)[0] - P(152)[0], P(10)[1] - P(152)[1]);
  const hp = [10, 109, 338].map((i) => { const p = P(i); return patch(p[0], p[1] - fh * 0.3, Math.max(2, Math.round(W * 0.01))); });
  hp.sort((a, b) => lum(a) - lum(b)); let hair = hp[0];
  const sat = (c) => { const m = Math.max(...c), n = Math.min(...c); return m ? (m - n) / m : 0; };
  const bald = Math.abs(lum(hair) - lum(skin)) < 28 && sat(hair) < 0.35;
  let eyeC = [60, 40, 25];
  if (lm.length > 473) { const e = [468, 473].map((i) => patch(...P(i), Math.max(1, Math.round(W * 0.004)))); eyeC = [0, 1, 2].map((k) => (e[0][k] + e[1][k]) / 2); }
  if (lum(eyeC) < 45) eyeC = [58, 40, 26];
  // keep the extracted colours inside a pleasant range
  const fixSkin = skin.map((v) => v); const l = lum(fixSkin); if (l < 55) for (let k = 0; k < 3; k++) fixSkin[k] *= 55 / Math.max(1, l);
  const fw = Math.hypot(P(234)[0] - P(454)[0], P(234)[1] - P(454)[1]), ew = Math.hypot(P(33)[0] - P(133)[0], P(33)[1] - P(133)[1]), mw = Math.hypot(P(61)[0] - P(291)[0], P(61)[1] - P(291)[1]);
  const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
  return { skin: hex(fixSkin), hairColor: hex(hair.map((v) => v * 0.92)), hair: bald ? 'none' : null, eye: hex(eyeC), faceWidth: clampN((fw / fh) / 0.82, 0.88, 1.16), eyeSize: clampN((ew / fw) / 0.2, 0.85, 1.3), mouthWidth: clampN((mw / fw) / 0.38, 0.8, 1.25) };
}
/** stylised version of the photo for the 'photo face' option (smoothing + colour levels) */
export function cartoonize(canvas, strength = 0.6) {
  const w = Math.min(512, canvas.width), h = Math.round(w * canvas.height / canvas.width), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.filter = `blur(${(1 + strength * 3).toFixed(1)}px) saturate(${(1.15 + strength * 0.3).toFixed(2)}) contrast(${(1.05 + strength * 0.15).toFixed(2)})`; g.drawImage(canvas, 0, 0, w, h); g.filter = 'none';
  const id = g.getImageData(0, 0, w, h), d = id.data, lv = 8 - Math.round(strength * 4);
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) { const q = Math.round(d[i + k] / 255 * lv) / lv * 255; d[i + k] = d[i + k] * (1 - strength) + q * strength; }
  g.putImageData(id, 0, 0); return c;
}
/* ------------------------------------------------------------------ save / load */
export function saveAvatar(cfg, extra = {}) { localStorage.setItem('charm.avatar', JSON.stringify({ v: 1, cfg, ...extra })); }
export function loadSavedAvatar() { try { const r = JSON.parse(localStorage.getItem('charm.avatar') || 'null'); return r && r.cfg ? r : null; } catch (e) { return null; } }
