// mom_world.js - the neighbourhood: static geometry, shops, hazards and the living things (traffic, people, cows, dogs)
import { THREE } from './charm_games.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildTraffic } from './mom_core.js';

export const LINES = [-120, -60, 0, 60, 120];
export const ROADW = 12;
export const BC = [-90, -30, 30, 90];        // block centres
export const MAP = 136;                       // half size of the drivable map

const rnd = (() => { let s = 20241204; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const rr = (a, b) => a + rnd() * (b - a);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const WALL = [0xf4b8a6, 0xf7e0a0, 0xa8d8d0, 0xc9b6e4, 0xf2a7b8, 0xeadbb8, 0x9ec9f0, 0xf1c27d];
const ROOF = [0xb5523b, 0x8b5e3c, 0x6f7c8c, 0xa14a3a];
const APT = [0xe8d5a8, 0xd8c4b8, 0xb9d3c9, 0xe6b8a2, 0xcfd8e6];

/* shops: block indices, which road the front faces, what they sell */
export const SHOPS = {
  bakery:  { name: 'Sharma Bakery', short: 'Bakery', block: [1, 2], side: 'E', color: 0xe9a15b, emoji: '🍞', items: ['bread'], say: 'Fresh bread, just out of the oven!' },
  grocery: { name: 'Gupta Kirana Store', short: 'Grocery', block: [3, 3], side: 'S', color: 0x57b36b, emoji: '🧺', items: ['eggs', 'butter'], say: 'Eggs! Handle with care, beta.' },
  dairy:   { name: 'Amul Milk Dairy', short: 'Dairy', block: [3, 1], side: 'W', color: 0x4b8fe0, emoji: '🥛', items: ['milk', 'butter'], say: 'Fresh milk! And yes, I have butter.' },
  veg:     { name: 'Ramu Sabzi Mandi', short: 'Vegetables', block: [0, 0], side: 'S', color: 0x6cbc3e, emoji: '🥬', items: ['veg'], say: 'Fresh vegetables, straight from the farm!' },
  news:    { name: 'Raju Newspaper Stall', short: 'Newspaper', block: [2, 0], side: 'S', color: 0xd0545a, emoji: '📰', items: ['news'], say: "Today's paper, sir!" },
};
export const HOME = { block: [0, 3], side: 'E', name: 'Home' };
export const ITEMS = {
  eggs: { name: 'Eggs', emoji: '🥚' }, milk: { name: 'Milk', emoji: '🥛' }, bread: { name: 'Bread', emoji: '🍞' },
  veg: { name: 'Vegetables', emoji: '🥬' }, butter: { name: 'Butter', emoji: '🧈' }, news: { name: 'Newspaper', emoji: '📰' },
};
const SIDE = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const bcx = (b) => BC[b[0]], bcz = (b) => BC[b[1]];
for (const s of [...Object.values(SHOPS), HOME]) {
  const [dx, dz] = SIDE[s.side];
  s.cx = bcx(s.block); s.cz = bcz(s.block);
  s.pickup = { x: s.cx + dx * 27.5, z: s.cz + dz * 27.5 };         // in the road, on the shop's side
}

export function buildWorld(scene) {
  const W = { colliders: [], puddles: [], breakers: [], alley: { x: 30, z: -30, hw: 2.6, hd: 20 }, lamps: [] };
  const geos = [];
  const FLAT = 0.012;

  function addBox(x, y, z, w, h, d, color, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    const uv = g.attributes.uv, nv = uv.count;
    for (let i = 0; i < nv; i++) {
      const face = Math.floor(i / 6);
      let u = uv.getX(i), v = uv.getY(i);
      if (o.win === false || face === 2 || face === 3) { u = FLAT; v = FLAT; }
      else if (face < 2) { u *= d / 5; v *= h / 4; } else { u *= w / 5; v *= h / 4; }
      uv.setXY(i, u, v);
    }
    g.translate(x, y + h / 2, z);
    const c = new THREE.Color(color); const col = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
    if (o.solid) W.colliders.push({ x, z, hw: w / 2, hd: d / 2 });
    return g;
  }
  function addGeo(g, color, x, y, z) {       // any non-box geometry, flat-coloured
    g = g.index ? g.toNonIndexed() : g.clone(); g.translate(x, y, z);
    const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3), uv = new Float32Array(n * 2).fill(FLAT);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    geos.push(g);
  }
  const plane = (x, z, w, d, color, y = 0.02) => { const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2); addGeo(g, color, x, y, z); };
  const tree = (x, z, s = 1) => {
    addGeo(new THREE.CylinderGeometry(0.22 * s, 0.3 * s, 2.2 * s, 6), 0x6b4a2f, x, 1.1 * s, z);
    const gcol = pick([0x4f9a4a, 0x5fb04f, 0x3f8a45, 0x74b85a]);
    addGeo(new THREE.IcosahedronGeometry(1.7 * s, 0), gcol, x, 3.2 * s, z);
    addGeo(new THREE.IcosahedronGeometry(1.2 * s, 0), gcol, x + 0.6 * s, 4.3 * s, z + 0.3 * s);
    W.colliders.push({ x, z, hw: 0.45, hd: 0.45 });
  };
  const doorOn = (x, z, w, d, side, color = 0x5b3a29) => {
    const [dx, dz] = SIDE[side];
    if (dx) addBox(x + dx * (w / 2 + 0.05), 0, z, 0.15, 2.2, 1.4, color, { win: false });
    else addBox(x, 0, z + dz * (d / 2 + 0.05), 1.4, 2.2, 0.15, color, { win: false });
  };

  /* ---------- ground, roads, markings */
  plane(0, 0, 900, 900, 0x93bd62, 0);
  for (const L of LINES) {
    plane(0, L, 2 * MAP + 4, ROADW, 0x3b3e46); plane(L, 0, ROADW, 2 * MAP + 4, 0x3b3e46);
  }
  for (const L of LINES) for (let t = -MAP + 6; t < MAP - 4; t += 8) {
    if (LINES.some((q) => Math.abs(t - q) < 9)) continue;
    plane(t, L, 3.2, 0.25, 0xf0e9c8, 0.04); plane(L, t, 0.25, 3.2, 0xf0e9c8, 0.04);
  }
  for (const a of LINES) for (const b of LINES) for (const s of [-1, 1]) {      // zebra crossings
    for (let k = -2; k <= 2; k++) { plane(a + k * 2, b + s * 8, 1, 3.4, 0xffffff, 0.045); plane(a + s * 8, b + k * 2, 3.4, 1, 0xffffff, 0.045); }
  }
  for (const bx of BC) for (const bz of BC) {                    // pavement slabs
    addBox(bx, 0, bz, 48, 0.22, 48, 0xd9d3c5, { win: false });
  }
  // outer hedge walls
  for (const s of [-1, 1]) {
    addBox(0, 0, s * (MAP + 3), 2 * MAP + 14, 3.2, 4, 0x3f8a45, { win: false, solid: true });
    addBox(s * (MAP + 3), 0, 0, 4, 3.2, 2 * MAP + 14, 0x3f8a45, { win: false, solid: true });
  }

  /* ---------- building kinds */
  function house(x, z, w, d, side) {
    const h = rr(5, 7), wall = pick(WALL);
    addBox(x, 0.22, z, w, h, d, wall, { solid: true });
    addBox(x, 0.22 + h, z, w + 1.2, 0.5, d + 1.2, pick(ROOF), { win: false });
    addBox(x + w * 0.25, 0.22 + h + 0.5, z - d * 0.2, 1.4, 1.6, 1.4, 0xbfae9a, { win: false });
    addBox(x - w * 0.22, 0.22 + h + 0.5, z + d * 0.2, 1.6, 1.0, 1.6, 0x2f6fa0, { win: false });          // water tank
    doorOn(x, z, w, d, side); addBox(x, 0.22, z, w + 0.4, 0.9, d + 0.4, 0xe7dfce, { win: false });
  }
  function apartment(x, z, w, d, side) {
    const fl = Math.floor(rr(5, 8)), h = fl * 3.2, wall = pick(APT);
    addBox(x, 0.22, z, w, h, d, wall, { solid: true });
    addBox(x, 0.22 + h, z, w + 0.8, 0.6, d + 0.8, 0x8a8f98, { win: false });
    for (let f = 1; f < fl; f++) {
      const [dx, dz] = SIDE[side];
      if (dx) addBox(x + dx * (w / 2 + 0.5), 0.22 + f * 3.2, z, 1.0, 0.25, d * 0.8, 0x6d727b, { win: false });
      else addBox(x, 0.22 + f * 3.2, z + dz * (d / 2 + 0.5), w * 0.8, 0.25, 1.0, 0x6d727b, { win: false });
    }
    addGeo(new THREE.CylinderGeometry(1.2, 1.2, 1.8, 10), 0x2f6fa0, x + w * 0.2, 0.22 + h + 1.5, z - d * 0.2);
    addBox(x - w * 0.25, 0.22 + h + 0.6, z + d * 0.2, 0.15, 3.5, 0.15, 0x333333, { win: false });
    doorOn(x, z, w, d, side, 0x3a3a44);
  }
  function stripes(x, z, w, d, y, c1, c2, n = 6, alongX = true) {
    for (let i = 0; i < n; i++) addBox(alongX ? x - w / 2 + (i + 0.5) * w / n : x, y, alongX ? z : z - d / 2 + (i + 0.5) * d / n,
      alongX ? w / n : w, 0.12, alongX ? d : d / n, i % 2 ? c1 : c2, { win: false });
  }
  function shopBlock(key) {
    const s = SHOPS[key], [dx, dz] = SIDE[s.side], cx = s.cx, cz = s.cz;
    const alongX = dz !== 0;                                              // front runs along X when the road is north/south
    const bx = cx + dx * 14.5, bz = cz + dz * 14.5;                       // building centre (edge 21, depth 13)
    const w = alongX ? 40 : 13, d = alongX ? 13 : 40, h = 6.4;
    addBox(bx, 0.22, bz, w, h, d, s.color, { solid: true });
    addBox(bx, 0.22 + h, bz, w + 0.8, 0.5, d + 0.8, 0x5b5f68, { win: false });
    // striped awning along the front
    const fx = cx + dx * 20.6, fz = cz + dz * 20.6;
    stripes(fx + dx * 1.6, fz + dz * 1.6, alongX ? 38 : 3.4, alongX ? 3.4 : 38, 3.9, 0xffffff, s.color, 12, alongX);
    // crates / counters out front
    for (let i = 0; i < 5; i++) {
      const t = -14 + i * 7;
      addBox(alongX ? cx + t : fx + dx * 1.2, 0.22, alongX ? fz + dz * 1.2 : cz + t, alongX ? 3 : 1.6, 1, alongX ? 1.6 : 3, pick([0xc58a4a, 0x9a6a3a, s.color]), { win: false });
    }
    doorOn(bx, bz, w, d, s.side, 0x2f2f36);
    // houses / flats behind the shop
    const back = [-dx, -dz], ox = cx + back[0] * 6, oz = cz + back[1] * 6;
    const nx = alongX ? 2 : 1, nz = alongX ? 1 : 2;
    for (let i = 0; i < 2; i++) {
      const px = alongX ? ox + (i ? 10.5 : -10.5) : ox, pz = alongX ? oz : oz + (i ? 10.5 : -10.5);
      apartment(px, pz, alongX ? 17 : 13, alongX ? 13 : 17, s.side === 'N' ? 'S' : s.side === 'S' ? 'N' : s.side === 'E' ? 'W' : 'E');
    }
    void nx; void nz;
    for (const t of [-18, -6, 6, 18]) tree(alongX ? cx + t : cx + dx * 22.2, alongX ? cz + dz * 22.2 : cz + t, 0.7);
  }
  function newsBlock() {
    const s = SHOPS.news, cx = s.cx, cz = s.cz;
    addBox(cx, 0.22, cz + 20, 5, 3.6, 3.6, 0xd0545a, { solid: true }); addBox(cx, 3.8, cz + 20, 6.6, 0.4, 5, 0xffffff, { win: false });
    for (let i = 0; i < 4; i++) addBox(cx - 1.8 + i * 1.2, 1.4, cz + 22.1, 0.9, 1.1, 0.1, pick([0xf2c230, 0x2f7be5, 0xe5452f, 0x35a86b]), { win: false });
    for (const sx of [-12, 0, 12]) for (const sz of [-8, 8]) { if (sx === 0 && sz > 0) continue; house(cx + sx * 1.1, cz + sz - 6, 10, 10, sz > 0 ? 'S' : 'N'); }
    for (const t of [-18, 18]) tree(cx + t, cz + 21.5, 0.7);
  }
  function houseBlock(bx, bz, alley, apts) {
    const cx = BC[bx], cz = BC[bz];
    const xs = alley ? [-12, 12] : [-11, 11], gx = alley ? 15 : 17;
    plane(cx, cz, 48, 48, 0x8fba5e, 0.23);
    if (alley) plane(cx, cz, 5.2, 48, 0xb3ad9f, 0.25);
    for (const ox of xs) for (const oz of [-11, 11]) {
      const side = Math.abs(ox) >= Math.abs(oz) ? (ox < 0 ? 'W' : 'E') : (oz < 0 ? 'N' : 'S');
      const sd = alley ? (ox < 0 ? 'E' : 'W') : side;
      if (apts) apartment(cx + ox, cz + oz, gx - 1, 17, sd); else house(cx + ox, cz + oz, gx - 3, 14, sd);
    }
    for (const t of [-20, 20]) { tree(cx + t, cz - 22.6, 0.8); tree(cx + t, cz + 22.6, 0.8); }
  }
  function parkBlock(bx, bz) {
    const cx = BC[bx], cz = BC[bz];
    plane(cx, cz, 48, 48, 0x7cb450, 0.23); plane(cx, cz, 4, 48, 0xd7c8a3, 0.25); plane(cx, cz, 48, 4, 0xd7c8a3, 0.25);
    addGeo(new THREE.CylinderGeometry(4.5, 4.8, 0.7, 20), 0xbfc7cf, cx, 0.6, cz); addGeo(new THREE.CylinderGeometry(3.8, 3.8, 0.6, 20), 0x6cc5e8, cx, 0.75, cz);
    for (let i = 0; i < 16; i++) { const a = rr(0, 6.28), r = rr(10, 22); tree(cx + Math.cos(a) * r, cz + Math.sin(a) * r, rr(0.8, 1.2)); }
    for (const [x, z] of [[-12, -12], [12, 12], [-12, 12], [12, -12]]) addBox(cx + x, 0.22, cz + z, 3, 0.5, 0.8, 0x8b5e3c, { win: false });
    addBox(cx + 16, 0.22, cz - 8, 1, 3, 0.2, 0xf2c230, { win: false }); addBox(cx + 18, 0.22, cz - 8, 1, 3, 0.2, 0xf2c230, { win: false });
    addBox(cx + 17, 3.0, cz - 8, 3, 0.2, 0.2, 0xe5452f, { win: false });
  }
  function schoolBlock(bx, bz) {
    const cx = BC[bx], cz = BC[bz];
    plane(cx, cz, 48, 48, 0xcfc9b8, 0.23);
    addBox(cx, 0.22, cz - 10, 38, 9, 14, 0xf6e4a6, { solid: true }); addBox(cx, 9.22, cz - 10, 40, 0.8, 16, 0xb5523b, { win: false });
    addBox(cx, 9.8, cz - 10, 12, 3.6, 0.5, 0xffffff, { win: false });
    addBox(cx - 17, 0.22, cz + 20, 1.2, 3, 0.6, 0xd0545a, { win: false }); addBox(cx + 17, 0.22, cz + 20, 1.2, 3, 0.6, 0xd0545a, { win: false });
    for (const [x, z] of [[-10, 8], [0, 8], [10, 8]]) { addBox(cx + x, 0.22, cz + z, 2, 1.4, 2, pick([0xe5452f, 0x2f7be5, 0xf2c230]), { win: false }); }
    for (const t of [-18, 18]) tree(cx + t, cz + 2, 0.9);
  }
  function homeBlock() {
    const cx = BC[0], cz = BC[3];
    plane(cx, cz, 48, 48, 0x8fba5e, 0.23);
    addBox(cx + 4, 0.22, cz, 20, 7.5, 18, 0xf2a46b, { solid: true });                       // Mom's house
    addBox(cx + 4, 7.72, cz, 22, 0.6, 20, 0xa14a3a, { win: false });
    addBox(cx + 4, 8.3, cz, 14, 1.6, 12, 0xb5523b, { win: false });
    addBox(cx + 14.1, 0.22, cz, 0.2, 2.6, 1.6, 0x5b3a29, { win: false });                  // door facing the road
    addBox(cx + 17, 0.22, cz + 6, 0.8, 1.6, 0.8, 0xd0545a, { win: false });                  // postbox
    addBox(cx + 20.5, 0.22, cz - 5, 0.2, 8, 0.2, 0x8a8f98, { win: false }); addBox(cx + 20.5, 7, cz - 4, 0.1, 1.4, 2, 0xff9933, { win: false });
    for (const [x, z] of [[-14, -14], [-14, 14]]) house(cx + x, cz + z, 14, 14, 'S');
    for (const [x, z] of [[18, -17], [18, 17]]) tree(cx + x, cz + z, 0.9);
    tree(cx - 20, cz, 0.9);
  }

  const kind = {
    '0,3': homeBlock, '1,2': () => shopBlock('bakery'), '3,3': () => shopBlock('grocery'), '3,1': () => shopBlock('dairy'),
    '0,0': () => shopBlock('veg'), '2,0': newsBlock, '2,3': () => schoolBlock(2, 3), '1,1': () => parkBlock(1, 1),
    '2,1': () => houseBlock(2, 1, true, false), '0,2': () => houseBlock(0, 2, true, true),
  };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const f = kind[`${i},${j}`];
    if (f) f(); else if ((i + j) % 2) houseBlock(i, j, false, false); else houseBlock(i, j, false, true);
  }
  // shop houses sit on the shop block pavement
  // street furniture
  for (const L of LINES) for (let t = -MAP + 20; t < MAP - 10; t += 30) {
    if (LINES.some((q) => Math.abs(t - q) < 12)) continue;
    for (const s of [-1, 1]) {
      for (const [x, z] of [[t, L + s * 7.2], [L + s * 7.2, t + 15]]) {
        if (Math.abs(x) > MAP - 8 || Math.abs(z) > MAP - 8) continue;
        addGeo(new THREE.CylinderGeometry(0.1, 0.14, 5.6, 6), 0x555b64, x, 2.8, z);
        addGeo(new THREE.SphereGeometry(0.34, 8, 6), 0xfff0b0, x, 5.7, z);
      }
    }
  }
  // clouds (cosmetic)
  for (let i = 0; i < 12; i++) {
    const cx = rr(-300, 300), cz = rr(-300, 300), cy = rr(70, 110);
    for (let k = 0; k < 4; k++) addGeo(new THREE.IcosahedronGeometry(rr(9, 16), 0), 0xffffff, cx + k * 11, cy + rr(-2, 3), cz + rr(-5, 5));
  }

  // speed breakers + puddles (data; meshes added here)
  for (const [x, z, rot] of [[-60, 75, 0], [45, 60, 1], [60, -45, 0], [-45, 0, 1]]) {
    const w = ROADW - 1;
    for (let i = 0; i < 6; i++) {
      const g = rot ? new THREE.BoxGeometry(0.9, 0.2, w / 6 * 0.96) : new THREE.BoxGeometry(w / 6 * 0.96, 0.2, 0.9);
      addGeo(g, i % 2 ? 0xf2c230 : 0x222222, rot ? x : x - w / 2 + (i + 0.5) * w / 6, 0.1, rot ? z - w / 2 + (i + 0.5) * w / 6 : z);
    }
    W.breakers.push({ x, z, rot });
  }
  for (const [x, z] of [[-30, 58], [62, -6], [-2, -30], [-90, -62], [30, 118], [-62, 30]]) {
    const g = new THREE.CircleGeometry(3.2 + rnd() * 1.2, 20).rotateX(-Math.PI / 2);
    addGeo(g, 0x4a7fa8, x, 0.07, z); W.puddles.push({ x, z, r: 3.4 });
  }
  const merged = mergeGeometries(geos, false);
  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const a = c.getContext('2d');
    a.fillStyle = '#fff'; a.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { a.fillStyle = rnd() < 0.35 ? '#f2e3a4' : '#43506a'; a.fillRect(x * 16 + 4, y * 16 + 5, 8, 9); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  W.mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  W.mesh = new THREE.Mesh(merged, W.mat); W.mesh.castShadow = true; W.mesh.receiveShadow = true; scene.add(W.mesh);

  /* ---------- shop signboards (canvas texture) */
  function sign(text, color, emoji) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 220; const a = c.getContext('2d');
    a.fillStyle = '#' + new THREE.Color(color).getHexString(); a.fillRect(0, 0, 1024, 220);
    a.fillStyle = 'rgba(255,255,255,.18)'; a.fillRect(0, 0, 1024, 18); a.fillRect(0, 202, 1024, 18);
    a.strokeStyle = '#fff'; a.lineWidth = 10; a.strokeRect(14, 14, 996, 192);
    a.fillStyle = '#fff'; a.textAlign = 'center'; a.textBaseline = 'middle'; a.font = '700 86px Inter, Arial, sans-serif';
    a.shadowColor = 'rgba(0,0,0,.35)'; a.shadowBlur = 8; a.fillText(`${emoji} ${text}`, 512, 114);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  W.signs = [];
  const ROT = { N: Math.PI, S: 0, E: Math.PI / 2, W: -Math.PI / 2 };
  const place = (s, w, h, y, off) => {
    const [dx, dz] = SIDE[s.side];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sign(s.name, s.color, s.emoji), toneMapped: false }));
    m.position.set(s.cx + dx * off, y, s.cz + dz * off); m.rotation.y = ROT[s.side]; scene.add(m); W.signs.push(m);
  };
  for (const [k, s] of Object.entries(SHOPS)) {
    if (k === 'news') { const m = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.7), new THREE.MeshBasicMaterial({ map: sign(s.name, s.color, s.emoji), toneMapped: false }));
      m.position.set(s.cx, 5.4, s.cz + 22.6); scene.add(m); W.signs.push(m); } else place(s, 22, 4.2, 7.9, 21.3);
  }
  { // home sign / number plate
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.1), new THREE.MeshBasicMaterial({ map: sign('HOME', 0xf2a46b, '🏠'), toneMapped: false }));
    m.position.set(BC[0] + 14.3, 5.6, BC[3]); m.rotation.y = Math.PI / 2; scene.add(m);
  }
  return W;
}

/* ================================================================== living things */
export function createEntities(scene, W) {
  const E = { dyn: [], cars: [], peds: [], cows: [], dogs: [], jam: [], bus: null, chaser: null };
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const add = (p, geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };

  /* moving traffic: straight along a road, left-hand lane, loops round the map */
  const KINDS = ['hatch', 'hatch', 'van'], COLS = [0xe5452f, 0x2f7be5, 0xf2c230, 0x35a86b, 0xf1f1ec, 0x8a5bd6, 0x2a2e36];
  const lanes = [[-60, 'x'], [60, 'x'], [-60, 'z'], [60, 'z'], [0, 'x'], [0, 'z']];
  let n = 0;
  for (const [L, ax] of lanes) for (const dir of [1, -1]) {
    if (n >= 12) break; n++;
    const t = buildTraffic(KINDS[n % 3], COLS[n % COLS.length]); scene.add(t.group);
    const s = (n * 37 % 240) - 120;
    E.cars.push({ g: t.group, r: t.r, ax, L, dir, s, v: 0, vmax: 7 + (n % 4) * 1.6, hold: 0, honkT: 0, hist: 0 });
  }
  // school bus: stops outside the school for a few seconds, hazards flashing
  { const b = buildTraffic('bus', 0xf5c518); scene.add(b.group);
    E.bus = { g: b.group, r: b.r, ax: 'x', L: 60, dir: 1, s: -40, v: 0, vmax: 6, stopAt: 30, stopT: 0, wait: 0, bus: true, honkT: 0, hist: 0 }; E.cars.push(E.bus); }
  for (const c of E.cars) { c.g.rotation.order = 'YXZ'; }

  /* traffic jam: a cluster of stopped cars on the z=-60 road */
  for (const [x, z, ry] of [[-8, -57, 0.08], [-1, -62.5, -0.1], [6, -57.5, 0.12], [13, -62.5, -0.05], [-16, -62.5, 0.1], [20, -57.5, 0.05], [0, -50, 1.57], [0, -70, 1.4]]) {
    const t = buildTraffic(rnd() < 0.5 ? 'hatch' : 'van', pick(COLS)); t.group.position.set(x, 0, z); t.group.rotation.y = (z === -50 || z === -70) ? ry : (ry + (Math.PI / 2)); scene.add(t.group);
    E.dyn.push({ x, z, r: t.r * 0.8, kind: 'jam', static: true }); E.jam.push(t.group);
  }
  /* parked cars + bikes at the kerb */
  const parked = [[-45, 62.5, 1], [45, 57.5, 1], [-62.5, 15, 0], [62.5, 80, 0], [-115, 57.5, 1], [15, 117.5, 1], [-57.5, -100, 0], [57.5, 100, 0], [100, -57.5, 1], [-80, 117, 1]];
  for (const [x, z, o] of parked) {
    const t = buildTraffic(rnd() < 0.6 ? 'hatch' : 'van', pick(COLS)); t.group.position.set(x, 0, z); t.group.rotation.y = o ? Math.PI / 2 : 0; scene.add(t.group);
    E.dyn.push({ x, z, r: t.r * 0.75, kind: 'parked', static: true });
  }

  /* pedestrians on the pavements */
  const SKIN = [0xf1c8a0, 0xd9a273, 0xb57a4b, 0x8d5a36], SHIRT = [0xe5452f, 0x2f7be5, 0xf2c230, 0x35a86b, 0xffffff, 0xd16ba5, 0xff8a3d];
  for (let i = 0; i < 16; i++) {
    const g = new THREE.Group();
    add(g, new THREE.CapsuleGeometry(0.28, 0.7, 4, 8), mat(pick(SHIRT)), 0, 0.95, 0);
    add(g, new THREE.SphereGeometry(0.22, 10, 8), mat(pick(SKIN)), 0, 1.65, 0);
    add(g, new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8), mat(0x3a3f55), 0, 0.28, 0);
    scene.add(g);
    const ax = i % 2 ? 'x' : 'z', L = LINES[1 + (i % 3)] + (i % 4 < 2 ? 8 : -8);
    E.peds.push({ g, ax, L, s: rr(-100, 100), dir: i % 3 ? 1 : -1, v: rr(1.1, 1.9), r: 0.5, hit: 0, ph: rnd() * 6 });
  }

  /* cows - they stand in the road and shuffle slowly */
  const cowMat = mat(0xf4efe4), spot = mat(0x2a2522), horn = mat(0xe8dcc0), pink = mat(0xe9a0a0);
  for (const [x, z] of [[-60, -8], [60, 52]]) {
    const g = new THREE.Group();
    add(g, new THREE.BoxGeometry(1.0, 1.0, 2.2), cowMat, 0, 1.2, 0); add(g, new THREE.BoxGeometry(0.7, 0.7, 0.8), cowMat, 0, 1.55, 1.4);
    add(g, new THREE.BoxGeometry(0.72, 0.4, 0.5), pink, 0, 1.35, 1.8); add(g, new THREE.BoxGeometry(1.02, 0.5, 0.9), spot, 0, 1.3, -0.4);
    add(g, new THREE.BoxGeometry(0.1, 0.35, 0.1), horn, 0.3, 1.98, 1.3); add(g, new THREE.BoxGeometry(0.1, 0.35, 0.1), horn, -0.3, 1.98, 1.3);
    for (const [lx, lz] of [[-0.35, -0.8], [0.35, -0.8], [-0.35, 0.8], [0.35, 0.8]]) add(g, new THREE.BoxGeometry(0.2, 0.8, 0.2), cowMat, lx, 0.4, lz);
    g.position.set(x, 0, z); g.rotation.y = x < 0 ? 0 : Math.PI / 2; scene.add(g);
    E.cows.push({ g, x, z, x0: x, z0: z, r: 1.5, t: rnd() * 6, mooT: 0 });
  }

  /* dogs - two nap at corners; one is the chaser (spawned by the game) */
  function dogMesh() {
    const g = new THREE.Group(), c = mat(0xc08a52);
    add(g, new THREE.BoxGeometry(0.4, 0.4, 0.9), c, 0, 0.45, 0); add(g, new THREE.BoxGeometry(0.32, 0.32, 0.36), c, 0, 0.65, 0.58);
    add(g, new THREE.BoxGeometry(0.2, 0.18, 0.2), mat(0x3a2a20), 0, 0.6, 0.82); add(g, new THREE.BoxGeometry(0.1, 0.1, 0.4), c, 0, 0.7, -0.6);
    for (const [lx, lz] of [[-0.14, -0.3], [0.14, -0.3], [-0.14, 0.3], [0.14, 0.3]]) add(g, new THREE.BoxGeometry(0.1, 0.3, 0.1), c, lx, 0.15, lz);
    return g;
  }
  for (const [x, z] of [[-6.5, 66], [95, 6.5]]) { const g = dogMesh(); g.position.set(x, 0, z); g.rotation.y = rr(0, 6); scene.add(g); E.dogs.push({ g, nap: true }); }
  E.chaser = { g: dogMesh(), on: false, x: 0, z: 0, v: 0, t: 0, cool: 0, done: false }; E.chaser.g.visible = false; E.chaser.g.scale.setScalar(1.3); scene.add(E.chaser.g);

  /* ---------- per-frame update. P = player {x,z,vx,vz,speed,heading} */
  const wp = (a, s, L, dir) => ({ x: a === 'x' ? s : L + (dir === 1 ? 3 : -3), z: a === 'x' ? L - (dir === 1 ? 3 : -3) : s });
  E.update = (dt, P, ctx) => {
    for (const c of E.cars) {
      // look ahead for the player or another car in my lane
      const q = wp(c.ax, c.s, c.L, c.dir), fwd = c.ax === 'x' ? [c.dir, 0] : [0, c.dir];
      let block = false;
      const chk = (ox, oz, r) => { const rx = ox - q.x, rz = oz - q.z, ahead = rx * fwd[0] + rz * fwd[1], side = Math.abs(rx * fwd[1] - rz * fwd[0]); if (ahead > 0 && ahead < 8 + c.v && side < 2.2 + r * 0.5) block = true; };
      chk(P.x, P.z, P.r);
      for (const o of E.cars) if (o !== c && o.ax === c.ax && o.L === c.L && o.dir === c.dir) { const oq = wp(o.ax, o.s, o.L, o.dir); chk(oq.x, oq.z, 1); }
      for (const o of E.cows) chk(o.g.position.x, o.g.position.z, 1);
      if (c.bus) {                                              // stops at the school
        const d = (c.s - c.stopAt) * c.dir;
        if (c.wait > 0) { c.wait -= dt; block = true; c.g.visible = true; }
        else if (d > -0.5 && d < 1.5 && c.stopT <= 0) { c.wait = 11; c.stopT = 25; }
        c.stopT -= dt;
      }
      c.v += ((block ? 0 : c.vmax) - c.v) * Math.min(1, dt * (block ? 3.2 : 0.9));
      if (block && c.v < 1.5) { c.honkT -= dt; if (c.honkT <= 0 && Math.hypot(P.x - q.x, P.z - q.z) < 22 && !c.bus) { c.honkT = 4 + rnd() * 3; ctx.honk(q.x, q.z); } }
      c.s += c.dir * c.v * dt; if (c.s > MAP - 4) c.s = -MAP + 4; if (c.s < -MAP + 4) c.s = MAP - 4;
      const p = wp(c.ax, c.s, c.L, c.dir);
      c.g.position.x = p.x; c.g.position.z = p.z;
      c.g.rotation.y = c.ax === 'x' ? (c.dir === 1 ? Math.PI / 2 : -Math.PI / 2) : (c.dir === 1 ? 0 : Math.PI);
      c.g.rotation.z = Math.sin(performance.now() / 500 + c.L) * 0.003;
      c.x = p.x; c.z = p.z;
      if (c.bus && c.wait > 0) c.g.children.forEach((m, i) => { if (i === 4) m.material.emissiveIntensity = (Math.floor(performance.now() / 350) % 2) ? 1.6 : 0.1; });
    }
    for (const p of E.peds) {
      p.hit = Math.max(0, p.hit - dt);
      if (p.hit <= 0) { p.s += p.dir * p.v * dt; if (Math.abs(p.s) > MAP - 12) p.dir *= -1; }
      p.ph += dt * 7;
      const x = p.ax === 'x' ? p.s : p.L, z = p.ax === 'x' ? p.L : p.s;
      p.g.position.set(x, Math.abs(Math.sin(p.ph)) * 0.06 + (p.hit > 0 ? Math.abs(Math.sin(p.hit * 6)) * 0.4 : 0), z);
      p.g.rotation.y = (p.ax === 'x' ? Math.PI / 2 : 0) + (p.dir < 0 ? Math.PI : 0); p.x = x; p.z = z;
    }
    for (const c of E.cows) {
      c.t += dt * 0.4; c.x = c.x0 + Math.sin(c.t) * 2.4 * (c.g.rotation.y === 0 ? 0 : 1); c.z = c.z0 + Math.sin(c.t) * 2.4 * (c.g.rotation.y === 0 ? 1 : 0);
      c.g.position.set(c.x, 0, c.z); c.mooT -= dt;
      if (c.mooT <= 0 && Math.hypot(P.x - c.x, P.z - c.z) < 24) { c.mooT = 7 + rnd() * 5; ctx.moo(); }
    }
    for (const d of E.dogs) d.g.position.y = 0 + Math.sin(performance.now() / 900) * 0.01;
    const ch = E.chaser;
    if (ch.on) {
      ch.t += dt; const dx = P.x - ch.x, dz = P.z - ch.z, dist = Math.hypot(dx, dz) || 1;
      ch.v += (Math.max(9, Math.min(24, P.speed * 0.95 + 3)) - ch.v) * Math.min(1, dt * 2);
      ch.x += dx / dist * ch.v * dt; ch.z += dz / dist * ch.v * dt; ch.cool -= dt;
      ch.g.position.set(ch.x, Math.abs(Math.sin(ch.t * 14)) * 0.2, ch.z); ch.g.rotation.y = Math.atan2(dx, dz);
      if (ch.t % 1.6 < dt) ctx.bark();
      if (dist < P.r + 0.9 && ch.cool <= 0) { ch.cool = 2.5; ctx.dogBite(); }
      if (dist > 45 || ch.t > 28) { ch.on = false; ch.g.visible = false; ch.done = true; ctx.dogGaveUp(dist > 45); }
    }
    // dynamic circles the player can crash into (rebuilt every frame - cheap)
    E.circles.length = 0;
    for (const o of E.dyn) E.circles.push(o);
    for (const c of E.cars) E.circles.push({ x: c.x, z: c.z, r: c.r * 0.72, kind: c.bus ? 'bus' : 'car', moving: c.v > 0.5, ref: c });
    for (const p of E.peds) E.circles.push({ x: p.x, z: p.z, r: p.r, kind: 'ped', ref: p });
    for (const c of E.cows) E.circles.push({ x: c.x, z: c.z, r: c.r, kind: 'cow', ref: c });
  };
  E.circles = [];
  E.startChase = (x, z) => { const c = E.chaser; c.on = true; c.x = x; c.z = z; c.v = 8; c.t = 0; c.cool = 1.5; c.g.visible = true; };
  return E;
}
