// Procedural models. Each prototype is built once, merged by material, then shared by every copy.
import * as THREE from 'three';
import { rnd } from './textures.js';

const rr = (a, b) => a + rnd() * (b - a);
export const uni = { time: { value: 0 }, wind: { value: 1 }, snow: { value: 0 } };
export const MAT = {};

// snow settles on anything facing up
function snowy(mat, amount = 1) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uSnow = uni.snow;
    sh.vertexShader = 'varying float vUp;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvUp=normalize(mat3(modelMatrix)*normal).y;');
    sh.fragmentShader = 'uniform float uSnow;varying float vUp;\n' + sh.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.92,.95,1.),uSnow*${amount.toFixed(2)}*smoothstep(.3,.8,vUp));`);
  };
  mat.customProgramCacheKey = () => 'snow' + amount;
  return mat;
}

function foliage(map, color) {
  const m = new THREE.MeshLambertMaterial({ map, color, alphaTest: .42, side: THREE.DoubleSide, vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uni.time; sh.uniforms.uWind = uni.wind;
    sh.vertexShader = 'uniform float uTime;uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       vec3 wp=(modelMatrix*vec4(position,1.)).xyz;
       #ifdef USE_INSTANCING
         wp=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
       #endif
       float sw=uWind*smoothstep(.6,4.,position.y);
       transformed.x+=sin(uTime*1.6+wp.x*.8+wp.y*1.7)*.07*sw;
       transformed.z+=cos(uTime*1.25+wp.z*.9+wp.y*1.3)*.06*sw;`);
    // cards keep their rounded "crown" normal on both faces
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  return m;
}

export function makeMaterials(T) {
  const std = (o, snow = .8) => snowy(new THREE.MeshStandardMaterial({ roughness: .92, ...o }), snow);
  Object.assign(MAT, {
    stone: std({ map: T.stone, bumpMap: T.stone, bumpScale: 2 }, .7),
    stoneDark: std({ map: T.stone, color: 0x9a9690, bumpMap: T.stone, bumpScale: 2 }),
    plaster: std({ map: T.plaster }), cream: std({ map: T.plaster, color: 0xf2d9a6 }), rose: std({ map: T.plaster, color: 0xeab8a2 }),
    timber: std({ map: T.wood, color: 0x6d4a31 }), wood: std({ map: T.wood, color: 0xc69a6d }), red: std({ map: T.wood, color: 0xb4503c }),
    door: std({ map: T.wood, color: 0x54806f }, .2),
    roof: std({ map: T.tiles, color: 0xc4603f, bumpMap: T.tiles, bumpScale: 3 }),
    slate: std({ map: T.tiles, color: 0x7b8794, bumpMap: T.tiles, bumpScale: 3, roughness: .75 }),
    thatch: std({ map: T.thatch, color: 0xf0d8a0, bumpMap: T.thatch, bumpScale: 3 }),
    trim: std({ color: 0xf4eee2 }, .5), metal: std({ color: 0x35332f, roughness: .5, metalness: .6 }),
    brass: std({ color: 0xe0b45a, roughness: .35, metalness: .7 }),
    rock: std({ map: T.stone, color: 0xb9bab4, flatShading: true }),
    hay: std({ map: T.thatch, color: 0xffe08a }), sail: std({ color: 0xf1e8d2, side: THREE.DoubleSide }, .3),
    cloth: std({ color: 0xd1493f, side: THREE.DoubleSide }, .2), cloth2: std({ color: 0xf3ead6, side: THREE.DoubleSide }, .2),
    moss: std({ color: 0x6d9a45 }), bloomA: std({ color: 0xe8607c }, .3), bloomB: std({ color: 0xffd05a }, .3),
    pond: std({ color: 0x2d6c80, roughness: .15 }, 0),
    glass: new THREE.MeshStandardMaterial({ color: 0x55718a, roughness: .15, metalness: .3, emissive: 0xffb650, emissiveIntensity: 0 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffa93d, emissiveIntensity: .3 }),
    bark: std({ map: T.bark, color: 0xc9b29c }, .3), birchBark: std({ map: T.birchBark }, .2),
    oakLeaf: foliage(T.leaves, 0x5f9a35), birchLeaf: foliage(T.leaves, 0x93b83e), pineLeaf: foliage(T.needles, 0x2f6b3c),
    willowLeaf: foliage(T.willow, 0x8cb04a), blossomLeaf: foliage(T.leaves, 0xffc3d6), bush: foliage(T.leaves, 0x4e8a34),
  });
  return MAT;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _n = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

class Builder {
  constructor() { this.buckets = new Map(); }
  bucket(k) { let b = this.buckets.get(k); if (!b) this.buckets.set(k, b = { p: [], n: [], u: [], c: [] }); return b; }
  // uvScale: project texture in the part's local space (metres); 'keep': use the geometry's own uvs
  add(key, geo, pos = [0, 0, 0], rot = [0, 0, 0], uvScale = .5, quat) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, b = this.bucket(key);
    _q.copy(quat || _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])));
    _m.compose(_v.set(...pos), _q, _n.set(1, 1, 1));
    const q = _q.clone(), m = _m.clone();
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i); _n.fromBufferAttribute(N, i);
      let u, v;
      if (Array.isArray(uvScale)) { u = U.getX(i) * uvScale[0]; v = U.getY(i) * uvScale[1]; }
      else {
        const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
        if (ay >= ax && ay >= az) { u = _v.x; v = _v.z; } else if (ax >= az) { u = _v.z; v = _v.y; } else { u = _v.x; v = _v.y; }
        u *= uvScale; v *= uvScale;
      }
      _v.applyMatrix4(m); _n.applyQuaternion(q);
      b.p.push(_v.x, _v.y, _v.z); b.n.push(_n.x, _n.y, _n.z); b.u.push(u, v); b.c.push(1, 1, 1);
    }
  }
  box(k, w, h, d, x, y, z, rot, uv) { this.add(k, new THREE.BoxGeometry(w, h, d), [x, y, z], rot, uv); }
  cyl(k, r1, r2, h, x, y, z, seg = 12, rot, open = false) {
    const g = new THREE.CylinderGeometry(r1, r2, h, seg, 1, open);
    this.add(k, g, [x, y, z], rot, [Math.max(1, Math.round((r1 + r2) * Math.PI * .5)), h * .5]);
  }
  cone(k, r, h, x, y, z, seg = 16) { this.add(k, new THREE.ConeGeometry(r, h, seg, 1), [x, y, z], [0, 0, 0], [Math.max(3, Math.round(r * 3.4)), h * .65]); }
  beam(k, a, b, th = .12, depth = th) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    this.add(k, new THREE.BoxGeometry(th, len, depth), A.add(B).multiplyScalar(.5).toArray(), [0, 0, 0], .8,
      new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
  }
  limb(k, A, B, r1, r2, seg = 6) {
    const d = B.clone().sub(A), len = d.length();
    this.add(k, new THREE.CylinderGeometry(r2, r1, len, seg, 1, true), A.clone().add(B).multiplyScalar(.5).toArray(), [0, 0, 0],
      [1, len * .7], new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
  }
  // triangular prism used to close gable ends
  gable(k, x, y, depth, rise, thick) {
    const s = new THREE.Shape(); s.moveTo(-depth / 2, 0); s.lineTo(depth / 2, 0); s.lineTo(0, rise); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
    g.translate(0, 0, -thick / 2);
    this.add(k, g, [x, y, 0], [0, Math.PI / 2, 0], .5);
  }
  // foliage card with normals pointing away from the crown centre
  card(k, pos, w, h, quat, centre, shade = 1) {
    const b = this.bucket(k), c = new THREE.Vector3(...pos);
    const nrm = c.clone().sub(centre).normalize(); nrm.y += .45; nrm.normalize();
    const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, -.5], [.5, .5], [-.5, .5]];
    for (const [cx, cy] of corners) {
      _v.set(cx * w, cy * h, 0).applyQuaternion(quat).add(c);
      const s = shade * (.8 + .2 * THREE.MathUtils.clamp((_v.y - centre.y) * .5 + .5, 0, 1));
      b.p.push(_v.x, _v.y, _v.z); b.n.push(nrm.x, nrm.y, nrm.z); b.u.push(cx + .5, cy + .5); b.c.push(s, s, s);
    }
  }
  build() {
    const parts = [];
    for (const [key, b] of this.buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      g.computeBoundingSphere();
      parts.push({ geo: g, mat: MAT[key], key });
    }
    return parts;
  }
}

/* ---------- building pieces ---------- */
// window on a wall facing +z after `ry` rotation
function windowAt(b, x, y, z, ry, { w = .56, h = .66, shutters = false, flowers = false } = {}) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (k, gw, gh, gd, dx, dy, dz) => b.box(k, gw, gh, gd, x + dx * c + dz * s, y + dy, z - dx * s + dz * c, [0, ry, 0]);
  at('glass', w, h, .05, 0, 0, .01);
  at('trim', w + .12, .08, .12, 0, h / 2 + .03, .03); at('trim', w + .2, .1, .2, 0, -h / 2 - .04, .06);
  at('trim', .07, h, .1, -w / 2, 0, .03); at('trim', .07, h, .1, w / 2, 0, .03);
  at('trim', .035, h, .07, 0, 0, .04); at('trim', w, .035, .07, 0, .06, .04);
  if (shutters) for (const d of [-1, 1]) {
    at('door', w * .48, h + .04, .06, d * (w * .76 + .06), 0, .05);
    at('timber', w * .42, .05, .08, d * (w * .76 + .06), h * .28, .06); at('timber', w * .42, .05, .08, d * (w * .76 + .06), -h * .28, .06);
  }
  if (flowers) {
    at('timber', w + .1, .16, .2, 0, -h / 2 - .16, .14);
    for (let i = 0; i < 9; i++) {
      const dx = -w / 2 + i * w / 8, p = [x + dx * c + .17 * s, y - h / 2 - .05 + rr(-.02, .05), z - dx * s + .17 * c];
      b.add(i % 3 === 0 ? 'bloomB' : i % 2 ? 'moss' : 'bloomA', new THREE.IcosahedronGeometry(.07, 0), p);
    }
  }
}
function doorAt(b, x, z, { w = .74, h = 1.3 } = {}) {
  b.box('door', w, h, .08, x, h / 2 + .06, z + .02, [0, 0, 0], .9);
  const arch = new THREE.CircleGeometry(w / 2, 12, 0, Math.PI);
  b.add('door', arch, [x, h + .06, z + .062]);
  for (let i = 0; i <= 8; i++) {
    const a = i / 8 * Math.PI;
    b.box('stoneDark', .2, .15, .18, x + Math.cos(a) * (w / 2 + .08), h + .06 + Math.sin(a) * (w / 2 + .08), z + .03, [0, 0, a]);
  }
  for (const d of [-1, 1]) b.box('stoneDark', .14, h, .16, x + d * (w / 2 + .08), h / 2 + .06, z + .02);
  b.box('metal', w * .7, .05, .03, x - .08, h * .75, z + .08); b.box('metal', w * .7, .05, .03, x - .08, h * .3, z + .08);
  b.add('brass', new THREE.SphereGeometry(.055, 8, 6), [x + w * .3, h * .55, z + .11]);
  b.box('stone', w + .5, .12, .46, x, .06, z + .26);
  for (let i = 0; i < 4; i++) b.cyl('stoneDark', rr(.2, .3), rr(.22, .32), .05, x + rr(-.25, .25), .02, z + .75 + i * .48, 7);
}
function lanternAt(b, x, y, z) {
  b.box('metal', .04, .04, .2, x, y + .16, z); b.box('lamp', .13, .19, .13, x, y, z + .1); b.cone('metal', .12, .1, x, y + .15, z + .1, 6);
}
function chimney(b, x, y, z, h = 1.2) {
  b.box('stone', .46, h, .46, x, y, z); b.box('stoneDark', .58, .12, .58, x, y + h / 2, z);
  b.cyl('roof', .1, .12, .28, x, y + h / 2 + .2, z, 8);
}
// gable roof, ridge along x
function gableRoof(b, key, w, d, y, rise, over = .32) {
  const run = d / 2 + over, ang = Math.atan2(rise, d / 2), len = run / Math.cos(ang), eaveY = y - over * Math.tan(ang);
  for (const s of [-1, 1]) {
    b.box(key, w + over * 1.6, .14, len, 0, (eaveY + y + rise) / 2 + .06, s * run / 2, [s * ang, 0, 0], .55);
    for (const e of [-1, 1]) b.beam('timber', [e * (w / 2 + over * .8), eaveY + .02, s * run], [e * (w / 2 + over * .8), y + rise + .08, 0], .1, .14);
  }
  b.cyl(key === 'thatch' ? 'thatch' : 'stoneDark', .1, .1, w + over * 1.7, 0, y + rise + .12, 0, 8, [0, 0, Math.PI / 2]);
}
function ivy(b, x, z, ry, n = 60, h = 2) {
  const c = Math.cos(ry), s = Math.sin(ry), centre = new THREE.Vector3(x - s * 2, 1, z - c * 2);
  for (let i = 0; i < n; i++) {
    const t = rnd(), dx = (rnd() - .5) * 1.1 * (1 - t * .6), y = t * h + .12;
    b.card('bush', [x + dx * c + .07 * s, y, z - dx * s + .07 * c], .34, .34, new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(-.3, .3), ry + rr(-.3, .3), rnd() * 6)), centre);
  }
}
function bushAt(b, x, z, r = .45, n = 46) {
  const centre = new THREE.Vector3(x, r * .7, z);
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(rr(-1, 1), rr(-.7, 1), rr(-1, 1)).normalize().multiplyScalar(r * rr(.6, 1));
    b.card('bush', [x + d.x, Math.max(.1, r * .7 + d.y * .8), z + d.z], r * .9, r * .9, new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(-1, 1), rnd() * 6, rnd() * 6)), centre);
  }
}

/* ---------- buildings ---------- */
function cottage(b, v) {
  const wall = ['plaster', 'cream', 'rose'][v % 3], roof = v % 3 === 1 ? 'thatch' : 'roof';
  const w = 3.6, d = 2.7, h = 2, z = d / 2;
  b.box('stone', w + .16, .5, d + .16, 0, .25, 0);
  b.box(wall, w, h - .4, d, 0, .4 + (h - .4) / 2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('timber', .17, h, .17, sx * w / 2, h / 2, sz * d / 2);
  for (const sz of [-1, 1]) {
    b.box('timber', w, .13, .08, 0, h - .06, sz * (d / 2 + .02)); b.box('timber', w, .1, .07, 0, .55, sz * (d / 2 + .02));
    for (const sx of [-1, 1]) b.beam('timber', [sx * .55, .55, sz * (z + .02)], [sx * .55, h, sz * (z + .02)], .1, .07);
  }
  for (const s of [-1, 1]) {
    b.gable(wall, s * (w / 2 - .07), h, d, 1.35, .14);
    b.beam('timber', [s * (w / 2 + .02), h, 0], [s * (w / 2 + .02), h + 1.25, 0], .07, .1);
    b.box('timber', .08, .12, d, s * (w / 2 + .02), h, 0);
    windowAt(b, s * (w / 2 + .02), 1.3, 0, s * Math.PI / 2, { shutters: true });
  }
  gableRoof(b, roof, w, d, h, 1.35);
  doorAt(b, 0, z, { h: 1.15 });
  windowAt(b, -1.15, 1.25, z + .02, 0, { flowers: true }); windowAt(b, 1.15, 1.25, z + .02, 0, { flowers: true });
  windowAt(b, -.9, 1.25, -z - .02, Math.PI); windowAt(b, .9, 1.25, -z - .02, Math.PI);
  lanternAt(b, .6, 1.4, z);
  chimney(b, 1.1, h + 1.1, -.55, 1.3);
  bushAt(b, -1.95, z - .1); bushAt(b, 1.95, z - .2, .36, 30);
  return { r: 2.4, smoke: [[1.1, h + 2.1, -.55]] };
}
function house(b, v) {
  const roof = v % 2 ? 'roof' : 'slate', wall = v % 3 === 2 ? 'cream' : 'plaster';
  const w = 3.3, d = 2.8;
  b.box('stone', w, 1.8, d, 0, .9, 0);
  b.box(wall, w + .3, 1.45, d + .3, 0, 2.55, 0);
  const W = (w + .3) / 2, D = (d + .3) / 2;
  b.box('timber', w + .42, .17, d + .42, 0, 1.85, 0); b.box('timber', w + .4, .13, d + .4, 0, 3.26, 0);
  for (let i = 0; i < 6; i++) b.box('timber', .12, .14, .24, -W + .15 + i * (W * 2 - .3) / 5, 1.72, D - .06);
  for (const sz of [-1, 1]) {
    for (const x of [-W, -.55, .55, W]) b.box('timber', .13, 1.4, .08, x, 2.55, sz * D);
    for (const s of [-1, 1]) b.beam('timber', [s * W, 1.9, sz * D], [s * .55, 2.3, sz * D], .1, .07);
    windowAt(b, -1.1, 2.62, sz * (D + .01), sz > 0 ? 0 : Math.PI); windowAt(b, 1.1, 2.62, sz * (D + .01), sz > 0 ? 0 : Math.PI);
    windowAt(b, 0, 2.62, sz * (D + .01), sz > 0 ? 0 : Math.PI, { flowers: sz > 0 });
  }
  for (const s of [-1, 1]) {
    b.gable(wall, s * (W - .08), 3.3, d + .3, 1.6, .15);
    for (const x of [-D, D]) b.box('timber', .08, 1.4, .13, s * W, 2.55, x);
    windowAt(b, s * (W + .01), 2.55, 0, s * Math.PI / 2, { shutters: true });
    windowAt(b, s * (w / 2 + .01), 1.05, 0, s * Math.PI / 2);
    windowAt(b, s * (W - .02), 3.85, 0, s * Math.PI / 2, { w: .36, h: .4 });
  }
  gableRoof(b, roof, w + .3, d + .3, 3.3, 1.6);
  doorAt(b, -.65, d / 2); windowAt(b, .8, 1.05, d / 2 + .01, 0, { w: .9, shutters: false });
  b.box('cloth', 1.3, .05, .6, .8, 1.62, d / 2 + .3, [.35, 0, 0]);
  lanternAt(b, -1.35, 1.35, d / 2);
  chimney(b, -1.15, 4.4, -.5, 1.4); chimney(b, 1.15, 4.4, .5, 1.2);
  ivy(b, 1.3, -d / 2, Math.PI, 70, 1.8); ivy(b, w / 2, 1, Math.PI / 2, 60, 1.7);
  return { r: 2.5, smoke: [[-1.15, 5.4, -.5]] };
}
function tower(b, v) {
  const roof = v % 2 ? 'roof' : 'slate';
  b.cyl('stoneDark', 1.5, 1.65, .5, 0, .25, 0, 20);
  b.cyl('stone', 1.22, 1.42, 4.4, 0, 2.2, 0, 20);
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; b.box('stoneDark', .2, .32, .3, Math.sin(a) * 1.34, 4.34, Math.cos(a) * 1.34, [0, a, 0]); }
  b.cyl('stone', 1.55, 1.55, .26, 0, 4.6, 0, 20);
  b.cyl('plaster', 1.2, 1.2, 1.25, 0, 5.3, 0, 16);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .39; b.box('timber', .12, 1.25, .12, Math.sin(a) * 1.2, 5.3, Math.cos(a) * 1.2, [0, a, 0]); }
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; windowAt(b, Math.sin(a) * 1.21, 5.3, Math.cos(a) * 1.21, a, { w: .4, h: .55 }); }
  b.cone(roof, 1.8, 2.3, 0, 7.05, 0, 20); b.cyl('timber', 1.78, 1.78, .09, 0, 5.92, 0, 20);
  doorAt(b, 0, 1.38);
  windowAt(b, 0, 2.9, 1.28, 0, { w: .34, h: .6 }); windowAt(b, 1.3, 2, 0, Math.PI / 2, { w: .28, h: .55 }); windowAt(b, -1.27, 3.3, 0, -Math.PI / 2, { w: .28, h: .55 });
  b.cyl('metal', .035, .035, 1.2, 0, 8.6, 0, 6); b.add('brass', new THREE.SphereGeometry(.09, 8, 6), [0, 9.2, 0]);
  ivy(b, -.9, -1.04, Math.PI * 1.22, 90, 3.2);
  return { r: 1.9, flag: [0, 8.95, 0] };
}
function windmill(b, v) {
  b.cyl('stone', 1.45, 1.7, 1.4, 0, .7, 0, 10);
  b.cyl(v % 2 ? 'cream' : 'plaster', 1.05, 1.45, 3, 0, 2.9, 0, 10);
  b.cyl('timber', 1.2, 1.2, .18, 0, 4.45, 0, 10); b.cyl('timber', 1.52, 1.52, .14, 0, 1.45, 0, 10);
  b.cone(v % 2 ? 'slate' : 'roof', 1.38, 1.5, 0, 5.25, 0, 10);
  b.cyl('timber', .16, .16, .9, 0, 4.6, 1.3, 8, [Math.PI / 2, 0, 0]);
  doorAt(b, 0, 1.62);
  windowAt(b, 0, 2.6, 1.3, 0); windowAt(b, 1.28, 3, 0, Math.PI / 2); windowAt(b, -1.28, 3, 0, -Math.PI / 2);
  const s = new Builder();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), P = (x, y, z = 0) => [x * ca - y * sa, x * sa + y * ca, z];
    s.beam('timber', P(0, 0), P(0, 3), .12, .1);
    for (let k = 0; k <= 5; k++) s.beam('wood', P(0, .7 + k * .45), P(.72, .7 + k * .45), .06, .04);
    s.beam('wood', P(.72, .7), P(.72, 2.95), .06, .04);
    s.box('sail', .62, 2.1, .02, ...P(.38, 1.82, -.04), [0, 0, a]);
  }
  s.add('metal', new THREE.SphereGeometry(.22, 10, 8), [0, 0, .05]);
  return { r: 2.2, spin: { parts: s.build(), pos: [0, 4.6, 1.82] } };
}
function chapel(b) {
  const w = 3.6, d = 2.5;
  b.box('stone', w, 2.3, d, .4, 1.15, 0);
  const g = new Builder();
  gableRoof(g, 'slate', w, d, 2.3, 1.7, .25);
  for (const s of [-1, 1]) g.gable('stone', s * (w / 2 - .09), 2.3, d, 1.7, .18);
  for (const [k, x] of g.buckets) { const t = b.bucket(k); for (let i = 0; i < x.p.length; i += 3) t.p.push(x.p[i] + .4, x.p[i + 1], x.p[i + 2]); t.n.push(...x.n); t.u.push(...x.u); t.c.push(...x.c); }
  for (const x of [-.6, .5, 1.6]) for (const s of [-1, 1]) {
    windowAt(b, x, 1.35, s * (d / 2 + .01), s > 0 ? 0 : Math.PI, { w: .36, h: .9 });
    b.box('stoneDark', .22, 1.7, .34, x + .55, .85, s * (d / 2 + .1));
  }
  b.box('stone', 1.5, 4.3, 1.5, -1.8, 2.15, 0); b.box('stoneDark', 1.68, .18, 1.68, -1.8, 4.3, 0); b.box('stoneDark', 1.62, .14, 1.62, -1.8, 3, 0);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; windowAt(b, -1.8 + Math.sin(a) * .76, 3.68, Math.cos(a) * .76, a, { w: .34, h: .56 }); }
  b.add('slate', new THREE.ConeGeometry(1.18, 2.4, 4, 1), [-1.8, 5.58, 0], [0, Math.PI / 4, 0], [4, 1.6]);
  b.box('brass', .07, .6, .07, -1.8, 7, 0); b.box('brass', .34, .07, .07, -1.8, 7.08, 0);
  doorAt(b, -1.8, .76, { w: .72, h: 1.2 });
  b.add('glass', new THREE.CircleGeometry(.38, 16), [2.21, 2.7, 0], [0, Math.PI / 2, 0]);
  b.add('stoneDark', new THREE.TorusGeometry(.42, .08, 6, 16), [2.22, 2.7, 0], [0, Math.PI / 2, 0]);
  bushAt(b, 2.2, 1.4, .4, 36);
  return { r: 2.9 };
}
function barn(b) {
  const w = 3.8, d = 3;
  b.box('stone', w + .1, .3, d + .1, 0, .15, 0);
  b.box('red', w, 2.1, d, 0, 1.35, 0);
  for (const s of [-1, 1]) b.gable('red', s * (w / 2 - .08), 2.4, d, 1.5, .16);
  gableRoof(b, 'slate', w, d, 2.4, 1.5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .14, 2.2, .14, sx * w / 2, 1.3, sz * d / 2);
  for (const sx of [-.55, .55]) {
    b.box('timber', 1, 1.7, .08, sx, .95, d / 2 + .02);
    const x0 = sx - .46, x1 = sx + .46, z = d / 2 + .08;
    for (const [a, c] of [[[x0, .15], [x1, 1.75]], [[x1, .15], [x0, 1.75]], [[x0, .15], [x1, .15]], [[x0, 1.75], [x1, 1.75]], [[x0, .15], [x0, 1.75]], [[x1, .15], [x1, 1.75]]])
      b.beam('trim', [a[0], a[1], z], [c[0], c[1], z], .08, .05);
  }
  for (const s of [-1, 1]) windowAt(b, s * (w / 2 + .01), 1.3, 0, s * Math.PI / 2);
  windowAt(b, w / 2 + .01, 3, 0, Math.PI / 2, { w: .5, h: .5 });
  for (const [x, y, z] of [[1.75, .32, 1.95], [1.2, .32, 2.1], [1.5, .88, 2]]) b.cyl('hay', .32, .32, .7, x, y, z, 12, [Math.PI / 2, 0, rr(-.2, .2)]);
  return { r: 2.6 };
}

/* ---------- details ---------- */
function well(b) {
  b.cyl('stone', .85, .9, .75, 0, .38, 0, 16, [0, 0, 0], true);
  b.add('stoneDark', new THREE.TorusGeometry(.8, .13, 6, 18), [0, .77, 0], [Math.PI / 2, 0, 0]);
  b.add('pond', new THREE.CircleGeometry(.78, 18), [0, .6, 0], [-Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) b.box('timber', .13, 1.9, .13, s * .78, 1.25, 0);
  b.cyl('wood', .08, .08, 1.7, 0, 1.6, 0, 8, [0, 0, Math.PI / 2]);
  gableRoof(b, 'roof', 1.5, .95, 2.05, .55, .16);
  b.cyl('metal', .012, .012, .5, .1, 1.35, 0, 4); b.cyl('wood', .17, .13, .26, .1, .98, 0, 10);
  return { r: 1.1 };
}
function lamp(b) {
  b.cyl('stoneDark', .2, .26, .24, 0, .12, 0, 8); b.cyl('metal', .055, .08, 2, 0, 1.2, 0, 8);
  b.box('metal', .36, .05, .36, 0, 2.2, 0); b.box('lamp', .24, .34, .24, 0, 2.4, 0);
  for (const x of [-.14, .14]) for (const z of [-.14, .14]) b.box('metal', .035, .38, .035, x, 2.4, z);
  b.add('metal', new THREE.ConeGeometry(.3, .24, 4), [0, 2.71, 0], [0, Math.PI / 4, 0]);
  return { r: .45, light: [0, 2.4, 0] };
}
function fence(b) {
  for (let i = 0; i < 9; i++) {
    const x = -1.2 + i * .3, post = i % 4 === 0, h = post ? .95 : .72;
    b.box(post ? 'timber' : 'wood', post ? .14 : .1, h, post ? .14 : .05, x, h / 2, post ? 0 : .07, [0, 0, post ? 0 : rr(-.03, .03)]);
    if (!post) b.add('wood', new THREE.ConeGeometry(.072, .12, 4), [x, h + .05, .07], [0, Math.PI / 4, 0]);
  }
  for (const y of [.28, .58]) b.box('timber', 2.45, .09, .05, 0, y, 0);
  return { r: 1.1, thin: true };
}
function wall(b) {
  for (let row = 0; row < 3; row++) for (let x = -1.25 + (row % 2) * .18; x < 1.15;) {
    const w = Math.min(rr(.34, .56), 1.3 - x);
    b.box(rnd() < .5 ? 'stone' : 'stoneDark', w - .03, .24, rr(.4, .5), x + w / 2, .12 + row * .24, rr(-.02, .02), [0, rr(-.05, .05), 0], .9); x += w;
  }
  b.box('stoneDark', 2.6, .11, .58, 0, .77, 0);
  for (let i = 0; i < 4; i++) b.add('moss', new THREE.IcosahedronGeometry(rr(.09, .16), 0), [rr(-1.2, 1.2), .8, rr(-.1, .1)]);
  return { r: 1.1, thin: true };
}
function bench(b) {
  for (let i = 0; i < 3; i++) b.box('wood', 1.5, .07, .15, 0, .45, -.16 + i * .17);
  for (let i = 0; i < 2; i++) b.box('wood', 1.5, .14, .05, 0, .68 + i * .2, -.28 - i * .03, [-.14, 0, 0]);
  for (const s of [-1, 1]) { b.box('metal', .07, .45, .5, s * .65, .22, -.02); b.box('metal', .06, .65, .06, s * .65, .7, -.27, [-.14, 0, 0]); }
  return { r: .8, thin: true };
}
function stall(b) {
  b.box('wood', 2, .8, .9, 0, .4, 0); b.box('timber', 2.12, .09, 1, 0, .83, 0);
  for (const x of [-.98, .98]) for (const z of [-.45, .45]) b.box('timber', .09, 2, .09, x, 1, z);
  for (let i = 0; i < 8; i++) b.box(i % 2 ? 'cloth2' : 'cloth', .29, .05, 1.35, -1.015 + i * .29, 2.08, .1, [.24, 0, 0]);
  for (let i = 0; i < 30; i++) b.add(['bloomA', 'bloomB', 'moss'][Math.floor(i / 10)], new THREE.IcosahedronGeometry(.09, 1), [-.8 + Math.floor(i / 10) * .65 + rr(-.18, .18), .94 + rr(0, .08), rr(-.25, .3)]);
  b.cyl('wood', .28, .24, .55, 1.35, .28, .3, 10); b.cyl('metal', .29, .29, .05, 1.35, .4, .3, 10);
  return { r: 1.5 };
}
function hay(b) {
  b.cyl('hay', .5, .5, .8, -.3, .5, 0, 14, [Math.PI / 2, 0, .2]); b.cyl('hay', .42, .42, .75, .55, .42, .25, 14, [Math.PI / 2, 0, -.4]);
  b.cone('hay', .6, 1, .1, .5, -.75, 10);
  return { r: 1.1 };
}
function logs(b) {
  for (const [x, y] of [[-.34, .17], [0, .17], [.34, .17], [-.17, .46], [.17, .46], [0, .75]]) {
    b.cyl('bark', .17, .17, 1.3 + rr(-.12, .12), x, y, 0, 9, [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) b.add('wood', new THREE.CircleGeometry(.14, 9), [x, y, s * .72], [0, s > 0 ? 0 : Math.PI, 0]);
  }
  return { r: .8 };
}
function rock(b) {
  for (let i = 0; i < 3; i++) {
    const r = i ? rr(.25, .45) : .75;
    const g = new THREE.DodecahedronGeometry(r, 0); g.scale(1, rr(.55, .8), rr(.8, 1.1));
    const x = i ? (i === 1 ? .8 : -.65) : 0, z = i ? rr(-.4, .5) : 0;
    b.add('rock', g, [x, r * .4, z], [rr(-.2, .2), rnd() * 6, rr(-.2, .2)], .6);
    if (!i) b.add('moss', new THREE.IcosahedronGeometry(.28, 1).scale(1.2, .4, 1), [.1, r * .9, 0]);
  }
  return { r: 1 };
}
function shrub(b) { bushAt(b, 0, 0, .7, 90); bushAt(b, .65, .3, .42, 40); for (let i = 0; i < 18; i++) b.add(i % 2 ? 'bloomA' : 'cloth2', new THREE.IcosahedronGeometry(.055, 0), [rr(-.55, .55), rr(.65, 1.05), rr(-.45, .55)]); return { r: .9 }; }
function garden(b) {
  for (const s of [-1, 1]) { b.box('wood', 2.2, .24, .1, 0, .12, s * .75); b.box('wood', .1, .24, 1.5, s * 1.1, .12, 0); }
  b.box('timber', 2.1, .16, 1.45, 0, .06, 0);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    const x = -.82 + i * .41, z = -.45 + j * .45;
    b.add('moss', new THREE.IcosahedronGeometry(.14, 0), [x, .24, z], [rnd(), rnd(), 0]);
    b.add(['bloomA', 'bloomB', 'cloth2'][j], new THREE.IcosahedronGeometry(.075, 0), [x + rr(-.05, .05), .38, z + rr(-.05, .05)]);
  }
  return { r: 1.2 };
}
function boat(b) {
  const s = new THREE.Shape(); s.moveTo(-.9, -.36); s.lineTo(.3, -.45); s.quadraticCurveTo(.9, -.3, 1.15, 0); s.quadraticCurveTo(.9, .3, .3, .45); s.lineTo(-.9, .36); s.closePath();
  const ring = new THREE.Shape(s.getPoints()); ring.holes.push(new THREE.Path(s.getPoints().map(p => p.clone().multiplyScalar(.8))));
  const hull = new THREE.ExtrudeGeometry(ring, { depth: .34, bevelEnabled: false }); hull.rotateX(-Math.PI / 2);
  b.add('red', hull, [0, -.06, 0]);
  const floor = new THREE.ShapeGeometry(s); floor.rotateX(-Math.PI / 2); b.add('wood', floor, [0, .04, 0]);
  for (const x of [-.45, .3]) b.box('wood', .18, .05, .78, x, .23, 0);
  b.beam('timber', [-.2, .3, .1], [.6, .15, 1.05], .05); b.beam('timber', [-.2, .3, -.1], [.6, .15, -1.05], .05);
  return { r: 1, water: true };
}
function bridge(b, len) {
  const n = Math.max(10, Math.round(len * 3)), L = len / n, wid = 1.6;
  const top = t => .16 + Math.sin(t * Math.PI) * Math.min(1.1, len * .17);
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, x = -len / 2 + (i + .5) * L, y = (top(t0) + top(t1)) / 2, a = Math.atan2(top(t1) - top(t0), L);
    b.box('stone', L * 1.08, .26, wid, x, y - .1, 0, [0, 0, a], .7);
    b.box('stoneDark', L * .92, .06, wid - .3, x, y + .05, 0, [0, 0, a], .9);
    for (const s of [-1, 1]) {
      b.box('stone', L * 1.08, .46, .2, x, y + .2, s * wid / 2, [0, 0, a], .9);
      b.box('stoneDark', L * 1.06, .1, .28, x, y + .47, s * wid / 2, [0, 0, a], .9);
    }
    if (Math.abs(x) > len * .34) b.box('stone', L * 1.05, y + .9, wid - .06, x, (y - .9) / 2 - .1, 0, [0, 0, 0], .7);
  }
  for (const e of [-1, 1]) for (const s of [-1, 1]) { b.box('stoneDark', .34, .9, .34, e * len / 2, .45, s * wid / 2); b.cone('slate', .27, .24, e * len / 2, 1.02, s * wid / 2, 4); }
  return { r: 1, crossing: true };
}

/* ---------- trees ---------- */
function tree(b, type) {
  const V = THREE.Vector3, Q = THREE.Quaternion, E = THREE.Euler;
  const randQ = (tilt = 1) => new Q().setFromEuler(new E(rr(-tilt, tilt), rnd() * 6.28, rr(-.6, .6)));
  const clump = (key, c, centre, r, n, size) => {
    for (let i = 0; i < n; i++) {
      const d = new V(rr(-1, 1), rr(-.8, .9), rr(-1, 1)).normalize().multiplyScalar(r * rr(.35, 1));
      b.card(key, [c.x + d.x, c.y + d.y, c.z + d.z], size * rr(.8, 1.2), size * rr(.8, 1.2), randQ(), centre, rr(.9, 1.08));
    }
  };
  if (type === 'pine') {
    b.limb('bark', new V(0, 0, 0), new V(0, 5.2, 0), .28, .04, 8);
    for (let i = 0; i < 11; i++) {
      const y = 1.1 + i * .39, R = 1.95 * (1 - i / 12.5), n = 9 - Math.floor(i / 3), c = new V(0, y - .4, 0);
      for (let k = 0; k < n; k++) {
        const a = k / n * 6.283 + i * .7 + rr(-.2, .2);
        // needle sprig: lies along the branch and droops at the tip
        const q = new Q().setFromEuler(new E(0, a, rr(-.42, -.22), 'YZX'));
        const dir = new V(R * .5, 0, 0).applyQuaternion(q);
        b.card('pineLeaf', [dir.x, y + dir.y, dir.z], R * 1.1, R * .72, q.clone().multiply(new Q().setFromEuler(new E(-Math.PI / 2 + rr(-.3, .3), 0, 0))), c, rr(.85, 1.1));
      }
    }
    clump('pineLeaf', new V(0, 5.1, 0), new V(0, 4.6, 0), .25, 8, .55);
    return { r: .7 };
  }
  if (type === 'birch') {
    const top = new V(rr(-.15, .15), 3.7, rr(-.15, .15));
    b.limb('birchBark', new V(0, 0, 0), top, .17, .07, 8);
    const centre = new V(0, 3.6, 0);
    for (let i = 0; i < 9; i++) {
      const t = rr(.45, .95), from = top.clone().multiplyScalar(t), a = i * 2.4, end = from.clone().add(new V(Math.cos(a) * rr(.5, 1), rr(.3, .9), Math.sin(a) * rr(.5, 1)));
      b.limb('birchBark', from, end, .055, .015, 4); clump('birchLeaf', end, centre, .55, 22, .5);
    }
    clump('birchLeaf', new V(top.x, 4.4, top.z), centre, .6, 26, .5);
    return { r: .6 };
  }
  const willow = type === 'willow', leaf = type === 'blossom' ? 'blossomLeaf' : willow ? 'willowLeaf' : 'oakLeaf';
  const h = type === 'blossom' ? 1.3 : 1.7, fork = new V(rr(-.1, .1), h, rr(-.1, .1));
  b.limb('bark', new V(0, -.05, 0), fork, .34, .24, 9);
  for (let i = 0; i < 5; i++) { const a = i * 1.26; b.limb('bark', new V(Math.cos(a) * .55, -.05, Math.sin(a) * .55), new V(0, .5, 0), .06, .16, 5); }
  const centre = new V(0, h + 1.35, 0), tips = [];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * 6.283 + rr(-.3, .3), mid = fork.clone().add(new V(Math.cos(a) * rr(.5, .8), rr(.6, 1.1), Math.sin(a) * rr(.5, .8)));
    b.limb('bark', fork, mid, .17, .09, 6);
    for (let k = 0; k < 2; k++) {
      const a2 = a + (k ? .8 : -.8) * rr(.6, 1.1), end = mid.clone().add(new V(Math.cos(a2) * rr(.45, .8), rr(.15, .8), Math.sin(a2) * rr(.45, .8)));
      b.limb('bark', mid, end, .075, .025, 4); tips.push(end);
    }
  }
  tips.push(new V(0, h + 2, 0));
  for (const t of tips) clump(leaf, t, centre, willow ? .55 : .75, willow ? 12 : 30, type === 'blossom' ? .52 : .66);
  if (willow) for (let i = 0; i < 70; i++) {
    const a = rnd() * 6.283, R = rr(.8, 2.1), len = rr(1.5, 2.5), y = h + 2.2 - R * .3;
    b.card('willowLeaf', [Math.cos(a) * R, y - len / 2, Math.sin(a) * R], rr(.6, .9), len, new Q().setFromEuler(new E(0, -a + Math.PI / 2 + rr(-.7, .7), 0)), centre, rr(.9, 1.1));
  }
  return { r: .75 };
}

/* ---------- catalogue ---------- */
export const CATALOG = {
  build: [['cottage', 'Cottage', cottage, 3], ['house', 'Town house', house, 3], ['tower', 'Watchtower', tower, 2], ['windmill', 'Windmill', windmill, 2], ['chapel', 'Chapel', chapel, 1], ['barn', 'Barn', barn, 1]],
  nature: [['oak', 'Oak', b => tree(b, 'oak'), 3], ['pine', 'Pine', b => tree(b, 'pine'), 3], ['birch', 'Birch', b => tree(b, 'birch'), 3], ['willow', 'Willow', b => tree(b, 'willow'), 2], ['blossom', 'Blossom', b => tree(b, 'blossom'), 2], ['shrub', 'Flower bush', shrub, 2], ['rock', 'Rocks', rock, 3]],
  details: [['bridge', 'Bridge', null, 1], ['well', 'Well', well, 1], ['lamp', 'Lamp post', lamp, 1], ['fence', 'Fence', fence, 1], ['wall', 'Stone wall', wall, 2], ['bench', 'Bench', bench, 1], ['stall', 'Market stall', stall, 1], ['garden', 'Flower bed', garden, 1], ['hay', 'Hay', hay, 1], ['logs', 'Log pile', logs, 1], ['boat', 'Row boat', boat, 1]],
};
export const DEF = {};
for (const [cat, list] of Object.entries(CATALOG)) for (const [id, name, fn, variants] of list) DEF[id] = { id, name, fn, variants, cat };

const cache = new Map();
export function prototype(kind, variant = 0, len = 5) {
  const def = DEF[kind], key = kind + ':' + (kind === 'bridge' ? len.toFixed(1) : variant % def.variants);
  let p = cache.get(key);
  if (!p) {
    const b = new Builder();
    const info = kind === 'bridge' ? bridge(b, +len.toFixed(1)) : def.fn(b, variant % def.variants);
    cache.set(key, p = { parts: b.build(), ...info });
  }
  return p;
}
export function meshes(parts) {
  const g = new THREE.Group();
  for (const { geo, mat } of parts) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m);
  }
  return g;
}
