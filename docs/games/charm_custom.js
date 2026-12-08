/* CHARM custom characters: import GLB / GLTF / VRM / FBX / DAE / OBJ, fix the bone names to the Mixamo standard, store as GLB.
   Stored in this browser (IndexedDB); if the CHARM server is running it is also saved there so Studio can render it. */
import * as THREE from 'three';

/* ---------- humanoid bone name mapping (Mixamo, VRM/VRoid, Unreal, Unity, Blender Rigify, 3ds Max Biped, ...) ---------- */
const PREFIX = new Set(['mixamorig', 'mixamo', 'bip01', 'bip', 'j', 'armature', 'rig', 'def', 'org', 'mch', 'c', 'cc', 'base', 'skeleton', 'root', 'sk', 'ctrl', 'f']);
const FINGER = { thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring', pinky: 'Pinky', little: 'Pinky' };
const VRM_SEG = { proximal: 1, intermediate: 2, distal: 3 };
export function parseBoneName(raw) {
  const spaced = String(raw || '').replace(/bip0*1/ig, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2');
  let t = spaced.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let side = null;
  t = t.filter((x, i) => {
    if (x === 'left' || (x === 'l' && PREFIX_OK(t, i))) { side = side || 'Left'; return false; }
    if (x === 'right' || (x === 'r' && PREFIX_OK(t, i))) { side = side || 'Right'; return false; }
    return !PREFIX.has(x);
  });
  return { side, core: t.join(''), tokens: t };
}
function PREFIX_OK() { return true; }
// returns { key:'Hips'|'Spine*'|..., side } or null.  Spine chain is resolved by depth afterwards.
export function roleOf(raw) {
  const { side, core, tokens } = parseBoneName(raw);
  if (!core) return null;
  if (/twist|roll|helper|ik|pole|jiggle|corrective|ankle|wrist|elbow|knee/.test(core) && !/^(hand|foot)/.test(core)) return null;
  if (!side) {
    if (/^(hips?|pelvis)$/.test(core)) return { role: 'Hips' };
    if (/^(spine\d*|chest|upperchest|torso)$/.test(core)) return { role: 'spine', core };
    if (/^(neck\d*)$/.test(core)) return { role: 'Neck' };
    if (/^(head)$/.test(core)) return { role: 'Head' };
    if (/^(headtopend|headend|headtop)$/.test(core)) return { role: 'HeadTop_End' };
    return null;
  }
  const S = side;
  if (/^(upperarm|arm|uparm)$/.test(core)) return { role: S + 'Arm' };
  if (/^(forearm|lowerarm|fore)$/.test(core)) return { role: S + 'ForeArm' };
  if (/^hand$/.test(core)) return { role: S + 'Hand' };
  if (/^(shoulder|clavicle|collar)$/.test(core)) return { role: S + 'Shoulder' };
  if (/^(upleg|upperleg|thigh|uleg)$/.test(core)) return { role: S + 'UpLeg' };
  if (/^(leg|lowerleg|calf|shin|lleg)$/.test(core)) return { role: S + 'Leg' };
  if (/^foot$/.test(core)) return { role: S + 'Foot' };
  if (/^(toebase|toe\d*|toes|ball)$/.test(core)) return { role: S + 'ToeBase' };
  const bf = core.match(/^finger(\d)(\d*)$/);          // 3ds Max Biped: Finger0 = thumb ... Finger4 = pinky, extra digits = next segments
  if (bf && +bf[1] <= 4 && bf[2].length <= 3) return { role: `${S}Hand${['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'][+bf[1]]}${1 + bf[2].length}` };
  const m = core.match(/^(?:hand)?(thumb|index|middle|ring|pinky|little)(\d*)(proximal|intermediate|distal)?$/);
  if (m) {
    let n = m[3] ? VRM_SEG[m[3]] : (m[2] ? parseInt(m[2], 10) : 1);
    if (n >= 1 && n <= 4) return { role: `${S}Hand${FINGER[m[1]]}${n}` };
  }
  return null;
}
/* rename the bones of `root` to mixamorig:* ; returns a report */
export function normalizeSkeleton(root) {
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); });
  const depth = (b) => { let d = 0; for (let p = b; p; p = p.parent) d++; return d; };
  const used = new Set(), map = new Map(), spines = [];
  for (const b of bones) {
    const r = roleOf(b.name); if (!r) continue;
    if (r.role === 'spine') { spines.push(b); continue; }
    if (used.has(r.role)) continue; used.add(r.role); map.set(b, r.role);
  }
  spines.sort((a, b) => depth(a) - depth(b));
  const sp = ['Spine', 'Spine1', 'Spine2'];
  spines.slice(0, 3).forEach((b, i) => { if (!used.has(sp[i])) { used.add(sp[i]); map.set(b, sp[i]); } });
  const already = bones.filter((b) => /^mixamorig/i.test(b.name)).length;
  for (const [b, role] of map) b.name = 'mixamorig:' + role;
  const core = ['Hips', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'];
  const hasCore = core.every((k) => used.has(k));
  const fingers = [...used].filter((k) => /Hand(Thumb|Index|Middle|Ring|Pinky)1$/.test(k)).length;
  return { bones: bones.length, mapped: map.size, rigged: hasCore && (used.has('Head') || used.has('Spine2')), missing: core.filter((k) => !used.has(k)), fingers, renamed: map.size - already };
}

/* ---------- storage ---------- */
const DB = 'charm-custom', ST = 'chars';
function db() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function tx(mode, fn) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(ST, mode), s = t.objectStore(ST), q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); }
export const listRecords = () => tx('readonly', (s) => s.getAll()).then((x) => x || []).catch(() => []);
export const saveRecord = (rec) => tx('readwrite', (s) => s.put(rec));
export async function removeCustom(id) { await tx('readwrite', (s) => s.delete(id)); urls.delete(id); }
const urls = new Map();
function toCharacter(rec) {
  if (!urls.has(rec.id)) urls.set(rec.id, URL.createObjectURL(rec.glb));
  return { id: rec.id, name: rec.name, file: rec.serverFile || null, serverId: rec.serverId || null, preview_glb: urls.get(rec.id), custom: true, rigged: rec.rigged, thumb: rec.thumb, fingers: rec.fingers, source: rec.source };
}
export async function customCharacters() { return (await listRecords()).sort((a, b) => a.created - b.created).map(toCharacter); }
export async function renameCustom(id, name) { const r = (await listRecords()).find((x) => x.id === id); if (r) { r.name = name; await saveRecord(r); } }

/* ---------- importing ---------- */
export const ACCEPT = '.glb,.gltf,.vrm,.fbx,.dae,.obj';
async function loadAny(file, step) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  step('Reading ' + file.name);
  if (ext === 'glb' || ext === 'vrm' || ext === 'gltf') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const buf = await file.arrayBuffer();
    return new Promise((res, rej) => new GLTFLoader().parse(buf, '', (g) => res(g.scene), (e) => rej(new Error(ext === 'gltf' ? 'This .gltf needs separate files. Export it as .glb (one file) and upload that.' : 'Could not read this file: ' + (e.message || e)))));
  }
  if (ext === 'fbx') { const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js'); return new FBXLoader().parse(await file.arrayBuffer(), ''); }
  if (ext === 'dae') { const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js'); return new ColladaLoader().parse(await file.text(), '').scene; }
  if (ext === 'obj') { const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js'); return new OBJLoader().parse(await file.text()); }
  throw new Error('Unsupported format .' + ext + '. Use GLB, GLTF, VRM, FBX, DAE or OBJ.');
}
function frameAndThumb(root, w = 300, h = 380) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(w, h); r.outputColorSpace = THREE.SRGBColorSpace;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.4)); const k = new THREE.DirectionalLight(0xffffff, 2.2); k.position.set(2, 4, 5); sc.add(k);
  const rim = new THREE.DirectionalLight(0x75C5DE, 1.6); rim.position.set(-3, 2, -3); sc.add(rim);
  sc.add(root); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.01, 100), dist = Math.max(size.y * 1.15, size.x * 0.9) / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
  cam.position.set(c.x, c.y + size.y * 0.05, c.z + dist * 1.1); cam.lookAt(c); r.render(sc, cam);
  const url = r.domElement.toDataURL('image/png'); sc.remove(root); r.dispose(); return url;
}
export async function importFile(file, onStep = () => {}) {
  const root = await loadAny(file, onStep);
  onStep('Checking the skeleton');
  root.updateMatrixWorld(true);
  const hasMesh = (() => { let m = false; root.traverse((o) => { if (o.isMesh) m = true; }); return m; })();
  if (!hasMesh) throw new Error('No 3D mesh found in this file.');
  const rep = normalizeSkeleton(root);
  // normalise size: ~1.8 m tall, feet on the floor
  const wrap = new THREE.Group(); wrap.name = 'CharmCharacter'; wrap.add(root); wrap.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(wrap); const s = 1.8 / Math.max(box.getSize(new THREE.Vector3()).y, 1e-6);
  if (s < 0.5 || s > 2) { wrap.scale.setScalar(s); wrap.updateMatrixWorld(true); }   // only fix clearly wrong units (cm, mm ...)
  box = new THREE.Box3().setFromObject(wrap); wrap.position.y -= box.min.y; wrap.updateMatrixWorld(true);
  // FBX files often point at texture files that were not uploaded: drop those maps so the export does not fail
  const okImg = (t) => { const i = t && t.image; return !!i && (i.width > 0 || i.videoWidth > 0 || i.naturalWidth > 0 || (i.data && i.data.length)); };
  root.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!m) continue;
    for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture && !okImg(v)) { m[k] = null; m.needsUpdate = true; } } } });
  onStep('Making a preview picture');
  const thumb = frameAndThumb(wrap);
  onStep('Converting to GLB');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const glbBuf = await new Promise((res, rej) => new GLTFExporter().parse(wrap, res, rej, { binary: true, onlyVisible: false, maxTextureSize: 2048 }));
  const glb = new Blob([glbBuf], { type: 'model/gltf-binary' });
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'My character';
  const rec = { id: 'custom-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: base.slice(0, 40), glb, thumb, rigged: rep.rigged, fingers: rep.fingers, mapped: rep.mapped, missing: rep.missing, source: file.name, size: glb.size, created: Date.now() };
  onStep('Saving');
  await saveRecord(rec);
  rec.report = rep;
  return rec;
}
/* send the GLB to the CHARM server (if running) so Studio can render with it. Returns the server character or null. */
export async function pushToServer(rec) {
  try {
    const fd = new FormData(); fd.append('name', rec.name); fd.append('file', rec.glb, rec.name.replace(/[^A-Za-z0-9 _-]/g, '') + '.glb');
    const r = await fetch('/api/upload_character', { method: 'POST', body: fd }); if (!r.ok) return null;
    const j = await r.json(); rec.serverFile = j.file; rec.serverId = j.id; await saveRecord(rec); return j;
  } catch (e) { return null; }
}
export async function serverAvailable() { try { const r = await fetch('/CHARM/api/characters.json', { method: 'GET' }); return r.ok && (r.headers.get('content-type') || '').includes('json'); } catch (e) { return false; } }
