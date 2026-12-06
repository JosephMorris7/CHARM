/* CHARM face helper: photo -> 468 face landmarks -> a textured face mask that is attached to a character's head bone.
   Used by Selfie Avatar (build) and AR (re-apply a saved face).  */
import { THREE } from '/CHARM/games/charm_games.js';

const MP_VERSION = '0.10.14';
const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let _lm = null, _mp = null;
export async function getLandmarker() {
  if (_lm) return _lm;
  _mp = await import(MP_BUNDLE);
  const fs = await _mp.FilesetResolver.forVisionTasks(MP_WASM);
  _lm = await _mp.FaceLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: window.CHARM_FACE_MODEL || FACE_MODEL, delegate: 'CPU' },
    runningMode: 'IMAGE', numFaces: 1, outputFaceBlendshapes: false });
  return _lm;
}
/** returns { lm:[[x,y,z]*468], w, h } in normalised image coordinates, or null when no face was found */
export async function detectFace(canvas) {
  const lm = await getLandmarker();
  const r = lm.detect(canvas);
  if (!r.faceLandmarks || !r.faceLandmarks.length) return null;
  return { lm: r.faceLandmarks[0].slice(0, 478).map((p) => [p.x, p.y, p.z]), w: canvas.width, h: canvas.height };
}

/* ---------- mesh topology (triangles from the tessellation edge graph, border hops for the soft edge) ---------- */
let TOPO = null;
function topo() {
  if (TOPO) return TOPO;
  const F = _mp.FaceLandmarker, N = 468, adj = Array.from({ length: N }, () => new Set());
  for (const c of F.FACE_LANDMARKS_TESSELATION) if (c.start < N && c.end < N) { adj[c.start].add(c.end); adj[c.end].add(c.start); }
  const tris = [];
  for (let a = 0; a < N; a++) for (const b of adj[a]) if (b > a) for (const c of adj[b]) if (c > b && adj[a].has(c)) tris.push(a, b, c);
  const border = new Set(); for (const c of F.FACE_LANDMARKS_FACE_OVAL) { border.add(c.start); border.add(c.end); }
  const hop = new Array(N).fill(99), q = []; for (const v of border) { hop[v] = 0; q.push(v); }
  while (q.length) { const v = q.shift(); for (const n of adj[v]) if (hop[n] > hop[v] + 1) { hop[n] = hop[v] + 1; q.push(n); } }
  TOPO = { tris, hop };
  return TOPO;
}

const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
function headFrame(av) {
  const B = av.bones, head = B.head; if (!head) return null;
  const rest = av.rest.get(head), ax = av.axes, inv = rest.wq.clone().invert();
  const loc = (w) => w.clone().applyQuaternion(inv).normalize();       // rest direction -> head-bone local direction
  let Hm = 0.23;
  if (B.headTop && av.rest.get(B.headTop)) Hm = av.rest.get(B.headTop).wp.distanceTo(rest.wp) * av.scale;
  if (!(Hm > 0.08 && Hm < 0.6)) Hm = 0.23;
  return { head, Fl: loc(ax.F), Ul: loc(ax.U), Ll: loc(ax.L), Hm };
}

/** build (or rebuild) the face mask on an avatar. data = { img: canvas|image, lm }.  opts: size, up, depth, feather, bright */
export function buildMask(av, data, opts = {}) {
  const o = Object.assign({ size: 1, up: 0, depth: 1, feather: 4, bright: 1 }, opts);
  removeMask(av);
  const fr = headFrame(av); if (!fr) return null;
  const T = topo(), lm = data.lm, W = data.img.width || data.w, H = data.img.height || data.h;
  av.root.updateMatrixWorld(true);
  const hs = fr.head.getWorldScale(new THREE.Vector3()).x || 1;            // world metres per head-local unit
  // face scale: forehead(10) -> chin(152)
  const P = (i) => [lm[i][0] * W, lm[i][1] * H, lm[i][2] * W];
  const fh = Math.hypot(P(10)[0] - P(152)[0], P(10)[1] - P(152)[1]) || 1;
  const k = (fr.Hm * 0.85 * o.size) / fh;                                  // metres per photo pixel
  // roll: make the eye line horizontal
  const e1 = P(33), e2 = P(263), roll = Math.atan2(e2[1] - e1[1], e2[0] - e1[0]), cr = Math.cos(-roll), sr = Math.sin(-roll);
  const nose = P(1);
  // how far the head surface is in front of the bone, at nose height (measured by a ray through the real model)
  const headW = fr.head.getWorldPosition(new THREE.Vector3());
  const fW = fr.Fl.clone().transformDirection(fr.head.matrixWorld), uW = fr.Ul.clone().transformDirection(fr.head.matrixWorld);
  const noseUp = fr.Hm * (0.38 + o.up);
  const origin = headW.clone().addScaledVector(uW, noseUp).addScaledVector(fW, fr.Hm * 1.6), ray = new THREE.Raycaster(origin, fW.clone().negate(), 0, fr.Hm * 3);
  const meshes = []; av.root.traverse((m) => { if (m.isMesh && !m.userData.charmMask) meshes.push(m); });
  let front = fr.Hm * 0.42;
  const hits = ray.intersectObjects(meshes, false);
  if (hits.length) front = Math.max(fr.Hm * 0.2, Math.min(fr.Hm * 0.75, fr.Hm * 1.6 - hits[0].distance));
  const pos = new Float32Array(468 * 3), uv = new Float32Array(468 * 2), col = new Float32Array(468 * 4);
  const fe = Math.max(1, o.feather);
  for (let i = 0; i < 468; i++) {
    const p = P(i); let u = p[0] - nose[0], v = -(p[1] - nose[1]);
    const ru = u * cr - v * sr, rv = u * sr + v * cr, w = -(p[2] - nose[2]);
    const dm = front + 0.012 + w * k * 0.55 * o.depth;                       // forward (m), the face is slightly shallower than a real one
    const lw = ru * k, uw = rv * k + noseUp;
    _v.set(0, 0, 0).addScaledVector(fr.Fl, dm / hs).addScaledVector(fr.Ul, uw / hs).addScaledVector(fr.Ll, lw / hs);
    pos.set([_v.x, _v.y, _v.z], i * 3);
    uv.set([lm[i][0], 1 - lm[i][1]], i * 2);
    const a = Math.min(1, T.hop[i] / fe), b = o.bright; col.set([b, b, b, a * a * (3 - 2 * a)], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(T.tris);
  const cv = document.createElement('canvas'); const sc = Math.min(1, 1024 / Math.max(W, H)); cv.width = Math.round(W * sc); cv.height = Math.round(H * sc);
  cv.getContext('2d').drawImage(data.img, 0, 0, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(g, mat); mesh.userData.charmMask = true; mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = 'CHARM_face';
  // drawn over the head (so any mask / hair under it is covered), fading out when seen from the side or the back
  const fwd = fr.Fl.clone(), pw = new THREE.Vector3(), cw = new THREE.Vector3();
  mesh.onBeforeRender = (r, sc, cam) => {
    mesh.getWorldPosition(pw); cam.getWorldPosition(cw); cw.sub(pw).normalize();
    const d = cw.dot(_v.copy(fwd).transformDirection(mesh.matrixWorld)), t = Math.min(1, Math.max(0, (d - 0.12) / 0.35));
    mat.opacity = t * t * (3 - 2 * t);
  };
  fr.head.add(mesh); av._mask = mesh; av._maskData = data;
  return mesh;
}
export function removeMask(av) { if (av._mask) { av._mask.parent && av._mask.parent.remove(av._mask); av._mask.geometry.dispose(); av._mask.material.map && av._mask.material.map.dispose(); av._mask.material.dispose(); av._mask = null; } }

/* ---------- save / load (this browser only) ---------- */
export function saveFace(data, opts) {
  const cv = document.createElement('canvas'), sc = Math.min(1, 768 / Math.max(data.img.width, data.img.height));
  cv.width = Math.round(data.img.width * sc); cv.height = Math.round(data.img.height * sc); cv.getContext('2d').drawImage(data.img, 0, 0, cv.width, cv.height);
  const rec = { v: 1, img: cv.toDataURL('image/jpeg', 0.86), w: cv.width, h: cv.height, lm: data.lm.map((p) => p.map((x) => +x.toFixed(5))), opts };
  localStorage.setItem('charm.selfie', JSON.stringify(rec)); return rec;
}
export async function loadSavedFace() {
  let rec; try { rec = JSON.parse(localStorage.getItem('charm.selfie') || 'null'); } catch (e) { return null; }
  if (!rec || !rec.img) return null;
  const img = new Image(); img.src = rec.img; await img.decode();
  return { img, lm: rec.lm, w: rec.w, h: rec.h, opts: rec.opts || {} };
}
/** AR / other pages: put the saved face on an avatar (needs the mediapipe bundle only for the mesh topology) */
export async function applySavedFace(av) {
  const d = await loadSavedFace(); if (!d) return false;
  if (!_mp) _mp = await import(MP_BUNDLE);
  return !!buildMask(av, d, d.opts);
}

/** live expression tracker: blendshape scores + head rotation from a <video> */
export async function createFaceTracker() {
  if (!_mp) _mp = await import(MP_BUNDLE);
  const fs = await _mp.FilesetResolver.forVisionTasks(MP_WASM);
  const lm = await _mp.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: window.CHARM_FACE_MODEL || FACE_MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  let lastT = -1;
  return { detect(video) {
    if (video.readyState < 2 || video.currentTime === lastT) return null; lastT = video.currentTime;
    const r = lm.detectForVideo(video, performance.now());
    if (!r.faceBlendshapes || !r.faceBlendshapes.length) return { lost: true };
    const scores = {}; for (const c of r.faceBlendshapes[0].categories) scores[c.categoryName] = c.score;
    let yaw = 0, pitch = 0, roll = 0;
    if (r.facialTransformationMatrixes && r.facialTransformationMatrixes.length) { const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().fromArray(r.facialTransformationMatrixes[0].data), 'YXZ'); yaw = e.y; pitch = e.x; roll = e.z; }
    return { scores, yaw, pitch, roll };
  }, close() { lm.close && lm.close(); } };
}
