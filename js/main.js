import * as THREE from 'three';
import { makeTextures, rnd } from './textures.js';
import { makeMaterials, MAT, uni, CATALOG, DEF, prototype, meshes } from './models.js';
import { makeWorld, PLAY, WATER_Y } from './world.js';

const $ = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const store = {
  get() { try { return JSON.parse(localStorage.getItem('tiny-glide-v1')); } catch { return null; } },
  set(v) { try { localStorage.setItem('tiny-glide-v1', JSON.stringify(v)); } catch { /* private window: play without saving */ } },
};

/* ---------- renderer ---------- */
const canvas = $('c');
const coarse = matchMedia('(pointer: coarse)').matches;
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
catch (e) { $('loadMsg').textContent = 'This game needs WebGL. Try another browser.'; throw e; }
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xcfe6ee, 70, 230);
const camera = new THREE.PerspectiveCamera(42, 1, .5, 600);
const T = makeTextures(); makeMaterials(T);
const world = makeWorld(scene, T, coarse);

const hemi = new THREE.HemisphereLight(0xdcecff, 0x6b7a45, 1.2); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d4, 2.4); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
scene.add(sun, sun.target);

/* ---------- distant forest ---------- */
{
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const kinds = [['pine', 0, 110], ['pine', 1, 90], ['oak', 0, 46], ['birch', 1, 30]];
  for (const [kind, v, n] of kinds) {
    const proto = prototype(kind, v), list = [];
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, r = 43 + Math.pow(rnd(), 1.4) * 42;
      Q.setFromAxisAngle(UP, rnd() * 6.283); S.setScalar(.9 + rnd() * .7); P.set(Math.cos(a) * r, -.05, Math.sin(a) * r);
      list.push(new THREE.Matrix4().compose(P, Q, S));
    }
    for (const { geo, mat } of proto.parts) {
      const im = new THREE.InstancedMesh(geo, mat, n); list.forEach((m, i) => im.setMatrixAt(i, m)); im.frustumCulled = false; scene.add(im);
    }
  }
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x5f8a52 });
  const hill = new THREE.SphereGeometry(1, 20, 8, 0, 6.3, 0, Math.PI / 2);
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * 6.283 + rnd() * .3, h = new THREE.Mesh(hill, hillMat);
    h.position.set(Math.cos(a) * 150, -1, Math.sin(a) * 150); h.scale.set(30 + rnd() * 26, 9 + rnd() * 16, 30 + rnd() * 26); scene.add(h);
  }
  MAT.hill = hillMat;
}

/* ---------- state ---------- */
let state = { items: [], rivers: [], next: 1 };
const undoStack = [], objects = new Map();
let lastPlaced = 0, dirtyShadow = true;
const snapshot = () => JSON.stringify(state);
function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 60) undoStack.shift(); $('undo').disabled = false; }

const glowMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xffb259, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
const poolMat = new THREE.MeshBasicMaterial({ map: T.glow, color: 0xff9d3c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
const poolGeo = new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2);
const flagGeo = new THREE.PlaneGeometry(1, .5, 8, 1).translate(.5, 0, 0);
const smokeMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xe9e6e0, transparent: true, opacity: .3, depthWrite: false });

function makeObject(it) {
  const p = prototype(it.kind, it.v, it.len), g = meshes(p.parts);
  g.position.set(it.x, p.water ? WATER_Y + .06 : 0, it.z); g.rotation.y = it.rot; g.scale.setScalar(it.s);
  g.userData = { id: it.id, proto: p, born: 0 };
  if (p.spin) { const s = meshes(p.spin.parts); s.position.set(...p.spin.pos); g.add(s); g.userData.spin = s; }
  if (p.flag) { const f = new THREE.Mesh(flagGeo.clone(), MAT.cloth); f.position.set(...p.flag); g.add(f); g.userData.flag = f; }
  if (p.light) {
    const s = new THREE.Sprite(glowMat); s.position.set(...p.light); s.scale.setScalar(2.2); s.raycast = () => {};
    const pool = new THREE.Mesh(poolGeo, poolMat); pool.position.y = .07; pool.raycast = () => {};
    g.add(s, pool);
  }
  if (p.smoke) g.userData.smoke = p.smoke.flatMap(at => [0, 1, 2, 3].map(i => {
    const s = new THREE.Sprite(smokeMat); s.raycast = () => {}; s.userData = { at, ph: i / 4 }; g.add(s); return s;
  }));
  return g;
}
const sig = it => [it.kind, it.v, it.x, it.z, it.rot, it.s, it.len].join();
let riverSig = '';
// make the scene match `state`
function sync(animate = true) {
  const rs = JSON.stringify(state.rivers);
  if (rs !== riverSig) { riverSig = rs; world.setRivers(state.rivers); }
  const alive = new Set();
  for (const it of state.items) {
    alive.add(it.id);
    let o = objects.get(it.id);
    if (o && o.userData.sig !== sig(it)) { scene.remove(o); o = null; }
    if (!o) {
      o = makeObject(it); o.userData.sig = sig(it); o.userData.born = animate ? performance.now() : 0; o.userData.base = it.s;
      scene.add(o); objects.set(it.id, o);
    }
  }
  for (const [id, o] of objects) if (!alive.has(id)) { scene.remove(o); objects.delete(id); }
  world.mow(state.items.flatMap(it => {
    if (DEF[it.kind].cat === 'build') return [{ x: it.x, z: it.z, hx: prototype(it.kind, it.v).r * it.s * .95 }];
    if (['well', 'stall', 'garden', 'hay', 'rock', 'logs'].includes(it.kind)) return [{ x: it.x, z: it.z, hx: .9 }];
    return [];
  }));
  dirtyShadow = true;
  store.set(state);
}

/* ---------- rules ---------- */
function nearestRiver(x, z) {
  let best = null;
  state.rivers.forEach((r, ri) => {
    for (let s = 0; s < r.pts.length - 1; s++) {
      const [ax, az] = r.pts[s], [bx, bz] = r.pts[s + 1], dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) { const L = Math.hypot(dx, dz) || 1; best = { d, x: px, z: pz, tx: dx / L, tz: dz / L, w: r.w, ri }; }
    }
  });
  return best;
}
const round = v => Math.round(v * 100) / 100;
function addItem(kind, x, z, rot, s = 1, v, len) {
  const it = { id: state.next++, kind, v: v ?? Math.floor(Math.random() * 6), x: round(x), z: round(z), rot: round(rot), s: round(s) };
  if (len) it.len = len;
  state.items.push(it); return it;
}
function tryPlace(kind, x, z) {
  if (Math.hypot(x, z) > PLAY) return toast('That is past the edge of the meadow');
  const def = DEF[kind];
  if (kind === 'bridge') {
    const n = nearestRiver(x, z);
    if (!n || n.d > n.w + 2.5) return toast(state.rivers.length ? 'Tap on a river to bridge it' : 'Make a river first, then add a bridge');
    pushUndo();
    const len = Math.round((n.w * 2 + 3) * 10) / 10;
    addItem('bridge', n.x, n.z, Math.atan2(-n.tx, -n.tz), 1, 0, len);
  } else {
    const v = Math.floor(Math.random() * def.variants), p = prototype(kind, v), wet = world.sdf(x, z);
    if (p.water) { if (world.heightAt(x, z) > -.5) return toast('Boats go on the water'); }
    else if (wet < (def.cat === 'build' ? p.r * .8 : .35)) return toast('Too close to the water');
    if (!p.water) for (const o of state.items) {
      const q = prototype(o.kind, o.v, o.len), gap = Math.hypot(o.x - x, o.z - z);
      const solid = def.cat === 'build' || DEF[o.kind].cat === 'build';
      const need = solid ? (p.r + q.r * o.s) * (p.thin || q.thin ? .55 : .78) : (p.thin || q.thin ? .3 : .7);
      if (gap < need && !q.water) return toast('Not enough room there');
    }
    pushUndo();
    let rot = view.yaw, s = 1;
    if (def.cat === 'nature') { rot = Math.random() * 6.283; s = .85 + Math.random() * .35; }
    if (p.water) { const [fx, fz] = world.flowAt(x, z); rot = Math.atan2(-fz, fx); }
    const it = addItem(kind, x, z, rot, s, v);
    lastPlaced = it.id;
  }
  lastPlaced = state.items[state.items.length - 1].id;
  sync(); buzz();
  $('turn').hidden = kind === 'bridge' || def.cat === 'nature';
  clearTimeout(tryPlace.t); tryPlace.t = setTimeout(() => $('turn').hidden = true, 6000);
}
$('turn').onclick = () => {
  const it = state.items.find(i => i.id === lastPlaced); if (!it) return $('turn').hidden = true;
  pushUndo(); it.rot = round(it.rot + Math.PI / 4); sync(false);
  clearTimeout(tryPlace.t); tryPlace.t = setTimeout(() => $('turn').hidden = true, 6000);
};

/* ---------- rivers ---------- */
let riverW = 1.5;
function smoothPath(raw) {
  const curve = new THREE.CatmullRomCurve3(raw.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal');
  const n = Math.max(2, Math.ceil(curve.getLength() / .9));
  return curve.getSpacedPoints(n).map(p => [round(p.x), round(p.z)]);
}
// clear whatever the new water would swallow, and re-fit bridges
function soak() {
  const before = state.items.length;
  state.items = state.items.filter(it => {
    const def = DEF[it.kind];
    if (it.kind === 'bridge' || it.kind === 'boat') return true;
    const n = nearestRiver(it.x, it.z);
    if (!n) return true;
    const reach = def.cat === 'build' ? prototype(it.kind, it.v).r * .75 : .5;
    return n.d > n.w + reach;
  });
  return before - state.items.length;
}
function addRiver(raw, w = riverW) {
  if (raw.length < 2) return;
  pushUndo();
  state.rivers.push({ pts: smoothPath(raw), w });
  const gone = soak(); sync(); buzz();
  toast(gone ? `River made. ${gone} thing${gone > 1 ? 's' : ''} moved out of the way (Undo brings back)` : 'River made. Tap the water for ripples');
}
function randomRiver() {
  let best = null, bestScore = 1e9;
  for (let t = 0; t < 24; t++) {
    const a = Math.random() * 6.283, b = a + Math.PI + (Math.random() - .5) * 1.1, R = PLAY + 8;
    const A = [Math.cos(a) * R, Math.sin(a) * R], B = [Math.cos(b) * R, Math.sin(b) * R], pts = [A];
    const nx = -(B[1] - A[1]) / (2 * R), nz = (B[0] - A[0]) / (2 * R), off = (Math.random() - .5) * 26;
    for (let i = 1; i < 7; i++) {
      const k = i / 7, m = Math.sin(k * Math.PI) * off + (Math.random() - .5) * 8;
      pts.push([lerp(A[0], B[0], k) + nx * m, lerp(A[1], B[1], k) + nz * m]);
    }
    pts.push(B);
    let score = 0;
    const line = smoothPath(pts);
    for (const it of state.items) if (DEF[it.kind].cat === 'build' && line.some(p => Math.hypot(p[0] - it.x, p[1] - it.z) < riverW + 2.5)) score += 10;
    if (!line.some(p => Math.hypot(p[0], p[1]) < 16)) score += 3;
    if (score < bestScore) { bestScore = score; best = pts; }
  }
  addRiver(best);
}
// live preview while drawing
const preview = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x35b4dc, transparent: true, opacity: .55, depthTest: false, stencilWrite: false }), 400);
preview.count = 0; preview.frustumCulled = false; preview.renderOrder = 5; scene.add(preview);
function showPreview(pts) {
  const m = new THREE.Matrix4(); let n = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / .9);
    for (let k = 0; k < steps && n < 400; k++) preview.setMatrixAt(n++, m.makeScale(.5, 1, .5).setPosition(lerp(ax, bx, k / steps), .25, lerp(az, bz, k / steps)));
  }
  preview.count = n; preview.instanceMatrix.needsUpdate = true;
}

/* ---------- starter village ---------- */
function starterVillage() {
  state = { items: [], rivers: [], next: state.next };
  state.rivers.push({ pts: smoothPath([[-44, 20], [-24, 13], [-12, 9], [-2, 10.5], [6, 7], [11, 0], [13, -9], [22, -17], [30, -34], [33, -44]]), w: 1.6 });
  const put = (k, x, z, rot = 0, v = 0, s = 1) => addItem(k, x, z, rot, s, v);
  put('cottage', -6, 1, .35, 0); put('house', 1.5, -5.5, -.1, 0); put('cottage', -11, -5.5, .9, 1); put('tower', 8, -9, -.4, 0);
  put('windmill', -15, 3, .75, 0); put('chapel', -4, -13.5, .15, 0); put('barn', 15.5, 8.5, -1.0, 0); put('cottage', 7, 15.5, 2.9, 2);
  put('well', -.8, .2); put('stall', 4.2, -.8, -.5);
  const n = nearestRiver(1, 10), len = Math.round((n.w * 2 + 3) * 10) / 10;
  addItem('bridge', n.x, n.z, Math.atan2(-n.tx, -n.tz), 1, 0, len);
  put('lamp', -2.2, 6.2); put('lamp', 2.8, 4.6); put('lamp', -3, -3.4); put('lamp', 2.6, 13.6);
  put('bench', -3.6, 5.2, .2); put('garden', -9, 4, .5); put('logs', -13.4, -2.6, 1.2); put('hay', 17.5, 4.5);
  put('fence', -9.6, 5.8, .1); put('fence', -7.2, 5.7, -.05); put('wall', 4.4, -8.6, .9); put('wall', -13.5, -9, .4, 1);
  for (const [k, x, z, v] of [['oak', -10, 2, 0], ['oak', 9, -3.5, 1], ['oak', -18, -8, 2], ['oak', 14, -16, 0], ['pine', -14, -15, 0], ['pine', -11, -18, 1], ['pine', -17.5, -13, 2], ['pine', 5, -18, 0], ['pine', 9, -21, 1], ['pine', 1, -20, 2],
    ['birch', 17, -1, 0], ['birch', 19, 1.5, 1], ['birch', 16.5, 1.8, 2], ['willow', -8, 13.8, 0], ['willow', 15, -5, 1], ['blossom', -2, -7.8, 0], ['blossom', 6, -2.5, 1], ['blossom', 2, 17, 0], ['oak', 14, 17, 1], ['pine', 21, 13, 0], ['birch', -18, 17, 1],
    ['shrub', -1, -9.5, 0], ['shrub', 5.6, 2.6, 1], ['rock', -5, 13.6, 0], ['rock', 8.4, 3.6, 1], ['rock', 15.4, -11, 2], ['shrub', 12, 12.5, 0]]) put(k, x, z, Math.random() * 6, v, .9 + Math.random() * .25);
  put('boat', ...(() => { const r = nearestRiver(-14, 9); return [r.x, r.z, Math.atan2(-r.tz, r.tx)]; })());
}
function randomVillage() {
  pushUndo(); state.items = [];
  const kinds = ['chapel', 'house', 'house', 'cottage', 'cottage', 'cottage', 'windmill', 'tower', 'barn', 'well', 'stall', 'lamp', 'lamp', 'lamp', 'garden', 'bench',
    ...Array(34).fill(0).map(() => ['oak', 'pine', 'birch', 'blossom', 'shrub', 'rock'][Math.floor(Math.random() * 6)])];
  for (const kind of kinds) for (let t = 0; t < 40; t++) {
    const nature = DEF[kind].cat === 'nature', a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * (nature ? 26 : 17);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, v = Math.floor(Math.random() * DEF[kind].variants), p = prototype(kind, v), n = nearestRiver(x, z);
    if (n && n.d < n.w + p.r + .4) continue;
    if (state.items.some(o => Math.hypot(o.x - x, o.z - z) < (p.r + prototype(o.kind, o.v, o.len).r) * .95 + .5)) continue;
    addItem(kind, x, z, Math.atan2(-x, -z) + (Math.random() - .5) * .5, nature ? .85 + Math.random() * .3 : 1, v); break;
  }
  for (const r of state.rivers) {
    const p = r.pts.reduce((a, b) => Math.hypot(...b) < Math.hypot(...a) ? b : a);
    const n = nearestRiver(...p); if (n && Math.hypot(...p) < 26) addItem('bridge', n.x, n.z, Math.atan2(-n.tx, -n.tz), 1, 0, Math.round((n.w * 2 + 3) * 10) / 10);
  }
  sync();
}

/* ---------- UI ---------- */
let tab = 'build';
const chosen = { build: 'cottage', nature: 'oak', details: 'bridge' }, thumbs = {};
const buzz = () => navigator.vibrate?.(12);
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function chip(label, pressed, onclick, cls = '') {
  const b = document.createElement('button'); b.className = 'chip ' + cls; b.textContent = label;
  if (pressed !== null) b.setAttribute('aria-pressed', pressed);
  b.onclick = onclick; return b;
}
function renderTray() {
  const tray = $('tray'); tray.textContent = ''; tray.scrollLeft = 0;
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.tab === tab));
  if (CATALOG[tab]) {
    for (const [id, name] of CATALOG[tab]) {
      const b = document.createElement('button'); b.className = 'item'; b.setAttribute('aria-pressed', chosen[tab] === id);
      const img = new Image(); img.alt = ''; img.src = thumbs[id]; b.append(img, name);
      b.onclick = () => {
        chosen[tab] = id; [...tray.children].forEach(c => c.setAttribute('aria-pressed', c === b));
        toast(id === 'bridge' ? 'Tap a river to add a bridge' : id === 'boat' ? 'Tap the water to add a boat' : `Tap the ground to place: ${name}`);
      };
      tray.append(b);
    }
    return;
  }
  const panel = document.createElement('div'); panel.className = 'panel';
  const p = document.createElement('p'), row = document.createElement('div'); row.className = 'row';
  if (tab === 'river') {
    p.textContent = 'Drag one finger to draw. Two fingers move the view.';
    for (const [label, w] of [['Stream', .9], ['River', 1.5], ['Wide', 2.5]]) row.append(chip(label, riverW === w, () => { riverW = w; renderTray(); }));
    row.append(chip('Draw for me', null, randomRiver, 'primary'));
  } else {
    p.textContent = 'Tap a building, tree or river to remove it.';
    row.append(chip('Remove all rivers', null, () => {
      if (!state.rivers.length) return toast('There are no rivers yet');
      pushUndo(); state.rivers = []; state.items = state.items.filter(i => i.kind !== 'bridge' && i.kind !== 'boat'); sync(); toast('Rivers removed. Undo brings them back');
    }));
  }
  panel.append(p, row); tray.append(panel);
}
document.querySelectorAll('.tab').forEach(t => t.onclick = () => { tab = t.dataset.tab; $('turn').hidden = true; $('sheet').hidden = true; renderTray(); });
$('undo').disabled = true;
function undo() {
  const s = undoStack.pop(); if (!s) return;
  state = JSON.parse(s); sync(false); $('turn').hidden = true; $('undo').disabled = !undoStack.length;
}
$('undo').onclick = undo;
$('menu').onclick = () => { $('sheet').hidden = !$('sheet').hidden; $('menu').setAttribute('aria-expanded', !$('sheet').hidden); };
$('home').onclick = () => Object.assign(goal, { yaw: -.5, pitch: 1.0, dist: homeDist(), x: 0, z: 0 });
$('village').onclick = () => { randomVillage(); toast('A new village. Undo brings the old one back'); };
$('clear').onclick = () => { pushUndo(); state.items = []; state.rivers = []; sync(); toast('Fresh meadow. Undo brings everything back'); };

/* ---------- time, season, weather ---------- */
const SEASONS = [
  { name: 'Spring', ground: 0x86b84a, grass: 0x74a63c, oak: 0x74ac3c, birch: 0xa6c84a, willow: 0xa0c456, pine: 0x33703f, bush: 0x5a9838, blossom: 0xffc3d6, flowers: true, drift: 0xffd3e2, hill: 0x679a55 },
  { name: 'Summer', ground: 0x769e40, grass: 0x688f37, oak: 0x5b9133, birch: 0x8fb23c, willow: 0x88aa48, pine: 0x2c6338, bush: 0x4a8231, blossom: 0xf6b0c4, flowers: true, drift: null, hill: 0x557e49 },
  { name: 'Autumn', ground: 0xa39445, grass: 0xa58c3b, oak: 0xd9782a, birch: 0xf0bc36, willow: 0xc4a23c, pine: 0x3d6238, bush: 0xb0692c, blossom: 0xd9603a, flowers: false, drift: 0xe0872f, hill: 0x8d7a3c },
  { name: 'Winter', ground: 0xc8d0c8, grass: 0xd5ded8, oak: 0xdbe6ea, birch: 0xd0dce2, willow: 0xc5d4d8, pine: 0x6f968c, bush: 0xc4d4d2, blossom: 0xf2f4fa, flowers: false, drift: 0xffffff, hill: 0xc9d6de },
];
const prefs = { season: 1, time: 10.5, quality: 'auto', ...(store.get()?.prefs || {}) };
let autoDay = false, raining = false;
function setSeason(i) {
  prefs.season = i; const S = SEASONS[i];
  world.groundMat.color.set(S.ground); world.grassMat.color.set(S.grass);
  MAT.oakLeaf.color.set(S.oak); MAT.birchLeaf.color.set(S.birch); MAT.willowLeaf.color.set(S.willow); MAT.pineLeaf.color.set(S.pine);
  MAT.bush.color.set(S.bush); MAT.blossomLeaf.color.set(S.blossom); MAT.hill.color.set(S.hill);
  uni.snow.value = i === 3 ? .85 : 0; world.flowers(S.flowers);
  world.drift.visible = S.drift !== null; if (S.drift !== null) world.driftU.uCol.value.set(S.drift);
  [...$('seasons').children].forEach((c, k) => c.setAttribute('aria-pressed', k === i));
  dirtyShadow = true;
}
SEASONS.forEach((s, i) => $('seasons').append(chip(s.name, false, () => { setSeason(i); state.prefs = prefs; store.set(state); })));
// hour, sky top, horizon, sun colour, sun power, ambient
const SKY = [
  [0, 0x0c1838, 0x273761, 0x9fb8ee, .75, .85], [5, 0x142048, 0x35416e, 0x9fb8ee, .7, .85], [6.3, 0x6d86c0, 0xf4b184, 0xffa45c, 1.3, .8],
  [8.5, 0x5b9bd8, 0xcfe6ee, 0xfff0d4, 2.4, 1.25], [15.5, 0x5b9bd8, 0xcfe6ee, 0xfff0d4, 2.4, 1.25], [18, 0x6478b4, 0xf7b176, 0xff9a4a, 1.8, .9],
  [19.6, 0x29305c, 0x8a5f7c, 0xc07a8a, .5, .65], [21, 0x0c1838, 0x273761, 0x9fb8ee, .75, .85], [24, 0x0c1838, 0x273761, 0x9fb8ee, .75, .85]];
const sunDir = new THREE.Vector3(), tmp = new THREE.Color();
let night = 0;
function setTime(t) {
  prefs.time = t = ((t % 24) + 24) % 24;
  let i = 0; while (i < SKY.length - 2 && t > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], f = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  const col = (c, k) => c.set(a[k]).lerp(tmp.set(b[k]), f);
  col(world.skyU.uTop.value, 1); col(world.skyU.uHor.value, 2); scene.fog.color.copy(world.skyU.uHor.value);
  col(sun.color, 3); sun.intensity = lerp(a[4], b[4], f) * (raining ? .45 : 1); hemi.intensity = lerp(a[5], b[5], f) * 1.25;
  const elev = Math.sin((t - 6) / 12 * Math.PI);
  night = clamp(1 - (elev + .08) * 3, 0, 1);
  // by night the same light acts as the moon
  const ang = ((t - (elev > -.04 ? 6 : 18)) / 12) * Math.PI;
  sunDir.set(Math.cos(ang) * .8, Math.max(Math.sin(ang), .22), .42).normalize();
  world.waterU.uSun.value.copy(sunDir); world.waterU.uSky.value.copy(world.skyU.uHor.value).lerp(world.skyU.uTop.value, .5);
  world.waterU.uLight.value = clamp(1 - night * .8, .2, 1); world.skyU.uNight.value = night;
  MAT.glass.emissiveIntensity = night * 1.8; MAT.lamp.emissiveIntensity = .25 + night * 2.2;
  glowMat.opacity = night * .75; poolMat.opacity = night * .5;
  smokeMat.opacity = .3 - night * .2;
  $('time').value = t; $('timeOut').textContent = String(Math.floor(t)).padStart(2, '0') + ':' + String(Math.floor(t % 1 * 60)).padStart(2, '0');
  dirtyShadow = true;
}
$('time').oninput = e => setTime(+e.target.value);
$('time').onchange = () => { state.prefs = prefs; store.set(state); };
$('autoDay').onclick = () => { autoDay = !autoDay; $('autoDay').setAttribute('aria-pressed', autoDay); };
$('rainBtn').onclick = () => { raining = !raining; world.rain.visible = raining; uni.wind.value = raining ? 1.8 : 1; $('rainBtn').setAttribute('aria-pressed', raining); setTime(prefs.time); };

/* ---------- quality ---------- */
const LEVELS = [{ dpr: 1, grass: .4, shadow: 1024 }, { dpr: 1.4, grass: .7, shadow: 1024 }, { dpr: 2, grass: 1, shadow: 2048 }];
let level = coarse ? 1 : 2;
function setLevel(l) {
  level = l; const q = LEVELS[l];
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.dpr)); world.setDensity(q.grass);
  if (sun.shadow.mapSize.x !== q.shadow) { sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  resize(); dirtyShadow = true;
}
function setQuality(q) {
  prefs.quality = q;
  setLevel(q === 'low' ? 0 : q === 'high' ? 2 : coarse ? 1 : 2);
  [...$('quality').children].forEach(c => c.setAttribute('aria-pressed', c.textContent.toLowerCase() === q));
}
for (const q of ['Auto', 'Low', 'High']) $('quality').append(chip(q, false, () => { setQuality(q.toLowerCase()); state.prefs = prefs; store.set(state); }));

/* ---------- camera + touch ---------- */
const homeDist = () => innerWidth < innerHeight ? 46 : 36;
const view = { yaw: -.5, pitch: 1.0, dist: homeDist(), x: 0, z: 0 }, goal = { ...view };
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 52 : 40; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
function placeCamera() {
  const s = Math.sin(view.pitch);
  camera.position.set(view.x + view.dist * s * Math.sin(view.yaw), view.dist * Math.cos(view.pitch) + 1, view.z + view.dist * s * Math.cos(view.yaw));
  camera.lookAt(view.x, 1, view.z);
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function cast(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); }
function groundAt(x, y) { cast(x, y); return ray.ray.intersectPlane(plane, new THREE.Vector3()); }
function pan(dx, dy) {
  const k = goal.dist * .0017, c = Math.cos(goal.yaw), s = Math.sin(goal.yaw);
  goal.x = clamp(goal.x - (dx * c + dy * s * 1.25) * k, -26, 26);
  goal.z = clamp(goal.z - (-dx * s + dy * c * 1.25) * k, -26, 26);
}
const zoom = f => goal.dist = clamp(goal.dist * f, 10, 75);
const ptrs = new Map();
let gesture = null, drawing = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); $('sheet').hidden = true;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) {
    gesture = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, multi: false, button: e.button };
    if (tab === 'river' && e.button === 0) { const p = groundAt(e.clientX, e.clientY); drawing = p ? [[p.x, p.z]] : null; }
  } else if (gesture) { gesture.multi = true; drawing = null; preview.count = 0; }
});
canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p || !gesture) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (ptrs.size === 1) {
    p.x = e.clientX; p.y = e.clientY;
    gesture.moved = Math.max(gesture.moved, Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y));
    if (gesture.button === 2) pan(dx, dy);
    else if (drawing) {
      const g = groundAt(e.clientX, e.clientY), last = drawing[drawing.length - 1];
      if (g && Math.hypot(g.x, g.z) < PLAY + 6 && Math.hypot(g.x - last[0], g.z - last[1]) > 1.3 && drawing.length < 200) { drawing.push([g.x, g.z]); showPreview(drawing); }
    } else if (!gesture.multi && gesture.moved > 8) {
      goal.yaw -= dx * .0065; goal.pitch = clamp(goal.pitch - dy * .005, .35, 1.36);
    }
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    const d0 = Math.hypot(a.x - b.x, a.y - b.y), a0 = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    p.x = e.clientX; p.y = e.clientY;
    const d1 = Math.hypot(a.x - b.x, a.y - b.y), a1 = Math.atan2(b.y - a.y, b.x - a.x);
    if (d1 > 10) zoom(d0 / d1);
    let da = a1 - a0; if (da > Math.PI) da -= 6.283; if (da < -Math.PI) da += 6.283;
    goal.yaw += da;
    pan((a.x + b.x) / 2 - mx, (a.y + b.y) / 2 - my);
  }
});
function release(e, cancelled) {
  if (!ptrs.delete(e.pointerId) || ptrs.size || !gesture) return;
  const g = gesture; gesture = null;
  const line = drawing; drawing = null; preview.count = 0;
  if (cancelled || g.multi || g.button === 2) return;
  const tap = g.moved < 10 && performance.now() - g.t < 600;
  if (line && !tap) {
    const len = line.reduce((s, p, i) => i ? s + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0, 0);
    return len > 4 ? addRiver(line) : toast('Drag a longer line to make a river');
  }
  if (tap) onTap(e.clientX, e.clientY);
}
canvas.addEventListener('pointerup', e => release(e, false));
canvas.addEventListener('pointercancel', e => release(e, true));
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, { passive: false });
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') return undo();
  if (e.target !== document.body) return;
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'arrowup') pan(0, 40); if (k === 's' || k === 'arrowdown') pan(0, -40);
  if (k === 'a' || k === 'arrowleft') pan(40, 0); if (k === 'd' || k === 'arrowright') pan(-40, 0);
});
function onTap(x, y) {
  const p = groundAt(x, y);
  const onWater = p && world.sdf(p.x, p.z) < -.1;
  if (tab === 'erase') {
    cast(x, y);
    const hit = ray.intersectObjects([...objects.values()], true)[0];
    if (hit) {
      let o = hit.object; while (o.userData.id === undefined) o = o.parent;
      pushUndo(); state.items = state.items.filter(i => i.id !== o.userData.id); sync(); buzz(); return;
    }
    const n = p && nearestRiver(p.x, p.z);
    if (n && n.d < n.w + .4) {
      pushUndo(); state.rivers.splice(n.ri, 1);
      state.items = state.items.filter(i => { if (i.kind !== 'bridge' && i.kind !== 'boat') return true; const m = nearestRiver(i.x, i.z); return m && m.d < m.w; });
      sync(); buzz(); toast('River removed. Undo brings it back');
    }
    return;
  }
  if (!p) return;
  if (onWater && !(tab === 'details' && (chosen.details === 'bridge' || chosen.details === 'boat'))) return world.ripple(p.x, p.z, 1);
  if (tab === 'river') return toast('Drag to draw, or tap "Draw for me"');
  tryPlace(chosen[tab], p.x, p.z);
}

/* ---------- ducks ---------- */
const ducks = [];
{
  const body = new THREE.MeshLambertMaterial({ color: 0xfaf6ea }), beak = new THREE.MeshLambertMaterial({ color: 0xf09a2c });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group();
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    add(new THREE.SphereGeometry(.2, 10, 8), body, 0, .07, 0).scale.set(1.35, .75, 1);
    add(new THREE.SphereGeometry(.11, 10, 8), body, .22, .27, 0);
    add(new THREE.ConeGeometry(.05, .13, 6), beak, .36, .25, 0).rotation.z = -Math.PI / 2;
    add(new THREE.ConeGeometry(.08, .2, 6), body, -.28, .15, 0).rotation.z = .9;
    g.visible = false; scene.add(g); ducks.push({ g, river: -1, at: Math.random(), off: 0 });
  }
}
function swim(dt, t) {
  ducks.forEach((d, i) => {
    const r = state.rivers[i % (state.rivers.length || 1)];
    d.g.visible = !!r; if (!r) return;
    d.at = (d.at + dt * .55 / (r.pts.length * .9)) % 1;
    const f = d.at * (r.pts.length - 1), k = Math.floor(f), [ax, az] = r.pts[k], [bx, bz] = r.pts[k + 1] || r.pts[k], u = f - k;
    const L = Math.hypot(bx - ax, bz - az) || 1, side = Math.sin(t * .4 + i * 2) * r.w * .4 + (i - 1.5) * .15;
    const x = lerp(ax, bx, u) - (bz - az) / L * side, z = lerp(az, bz, u) + (bx - ax) / L * side;
    d.g.position.set(x, WATER_Y + Math.sin(t * 3 + i) * .015, z);
    d.g.rotation.y = Math.atan2(-(bz - az), bx - ax);
  });
}

/* ---------- thumbnails ---------- */
function makeThumbs() {
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, .1, 200);
  sc.add(new THREE.HemisphereLight(0xeaf4ff, 0x7a7a52, 1.9));
  const d = new THREE.DirectionalLight(0xfff0d8, 2.2); d.position.set(4, 8, 6); sc.add(d);
  renderer.setPixelRatio(1); renderer.setSize(128, 128, false); renderer.setClearColor(0x000000, 0);
  for (const def of Object.values(DEF)) {
    const p = prototype(def.id, 0, 5), g = meshes(p.parts);
    if (p.spin) { const s = meshes(p.spin.parts); s.position.set(...p.spin.pos); s.rotation.z = .4; g.add(s); }
    if (p.flag) { const f = new THREE.Mesh(flagGeo, MAT.cloth); f.position.set(...p.flag); g.add(f); }
    g.rotation.y = def.id === 'bridge' || def.id === 'boat' ? -.5 : -.6;
    sc.add(g);
    const sphere = new THREE.Box3().setFromObject(g).getBoundingSphere(new THREE.Sphere());
    const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(15)) * .76;
    cam.position.set(0, .42, .91).multiplyScalar(dist).add(sphere.center); cam.lookAt(sphere.center);
    renderer.render(sc, cam);
    thumbs[def.id] = canvas.toDataURL('image/png');
    sc.remove(g);
  }
}

/* ---------- loop ---------- */
const clock = new THREE.Clock();
let frame = 0, fpsT = 0, fpsN = 0, warm = 0;
const sunAt = new THREE.Vector3(1e9, 0, 0);
function loop() {
  const raw = clock.getDelta(), dt = Math.min(raw, .05), t = uni.time.value += dt, now = performance.now();
  if (autoDay) setTime(prefs.time + dt * .25);
  const k = 1 - Math.exp(-dt * 14);
  for (const key in view) view[key] += (goal[key] - view[key]) * k;
  placeCamera();
  world.sky.position.copy(camera.position); world.centre.value.set(view.x, 0, view.z);
  for (const o of objects.values()) {
    const u = o.userData;
    if (u.born) {
      const age = (now - u.born) / 450;
      if (age >= 1) { o.scale.setScalar(u.base); u.born = 0; dirtyShadow = true; }
      else o.scale.setScalar(u.base * (.35 + .65 * (1 - (1 - age) ** 3) + Math.sin(age * Math.PI) * .09));
    }
    if (u.spin) u.spin.rotation.z -= dt * .55 * uni.wind.value;
    if (u.flag) {
      const p = u.flag.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 6 - t * 6) * .12 * p.getX(i));
      p.needsUpdate = true;
    }
    if (u.proto.water) { o.position.y = WATER_Y + .05 + Math.sin(t * 1.8 + u.id) * .025; o.rotation.z = Math.sin(t * 1.3 + u.id) * .025; }
    if (u.smoke) for (const s of u.smoke) {
      const a = (t * .2 + s.userData.ph) % 1, [x, y, z] = s.userData.at;
      s.position.set(x + a * a * .9, y + a * 1.8, z); s.scale.setScalar((.3 + a * 1.1) * Math.min(1, a * 6) * (1 - a * a * a));
    }
  }
  swim(dt, t);
  // shadows follow the view; redraw only when needed, to save battery
  if (Math.hypot(view.x - sunAt.x, view.z - sunAt.z) > 2) { sunAt.set(view.x, 0, view.z); dirtyShadow = true; }
  if (dirtyShadow || frame % (level === 2 ? 3 : 12) === 0) {
    sun.target.position.copy(sunAt); sun.position.copy(sunAt).addScaledVector(sunDir, 70);
    renderer.shadowMap.needsUpdate = true; dirtyShadow = false;
  }
  renderer.render(scene, camera);
  frame++;
  // step quality down on slow phones
  if (prefs.quality === 'auto' && !document.hidden && raw < .5 && ++warm > 90) {
    fpsT += raw; fpsN++;
    if (fpsT > 3) { if (fpsN / fpsT < 32 && level > 0) { setLevel(level - 1); warm = 0; } fpsT = fpsN = 0; }
  }
}

/* ---------- start ---------- */
function start() {
  makeThumbs();
  const saved = store.get();
  if (saved?.items && saved.items.every(i => DEF[i.kind])) state = saved; else starterVillage();
  setSeason(prefs.season); setTime(prefs.time); setQuality(prefs.quality);
  sync(false); renderTray();
  renderer.setAnimationLoop(loop);
  $('load').remove();
  toast('Drag to look around. Tap to build');
  window.glide = { get state() { return state; }, world, view, goal, renderer };
}
requestAnimationFrame(() => setTimeout(start, 30));
