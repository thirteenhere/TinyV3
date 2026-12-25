// Ground, rivers, water, grass, flowers, sky and weather.
import * as THREE from 'three';
import { rnd } from './textures.js';
import { uni } from './models.js';

export const SIZE = 96, RES = 192, STEP = SIZE / RES, N = RES + 1, WATER_Y = -.24, PLAY = 36;
const rr = (a, b) => a + rnd() * (b - a);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}

export function makeWorld(scene, T, lowEnd) {
  const sdf = new Float32Array(N * N).fill(9), flow = new Float32Array(N * N * 2), height = new Float32Array(N * N);

  /* ----- ground ----- */
  const gGeo = new THREE.PlaneGeometry(SIZE, SIZE, RES, RES); gGeo.rotateX(-Math.PI / 2);
  const sandAttr = new THREE.BufferAttribute(new Float32Array(N * N), 1); gGeo.setAttribute('aSand', sandAttr);
  const groundU = { uSand: { value: T.sand }, uSnow: uni.snow };
  const groundMat = new THREE.MeshStandardMaterial({ map: T.grass, color: 0x78a842, roughness: 1 });
  groundMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, groundU);
    sh.vertexShader = 'attribute float aSand;varying float vSand;varying vec3 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvSand=aSand;vW=(modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = 'uniform sampler2D uSand;uniform float uSnow;varying float vSand;varying vec3 vW;\n' + sh.fragmentShader.replace('#include <map_fragment>',
      `vec3 g1=texture2D(map,vW.xz*.21).rgb, g2=texture2D(map,vW.xz*.047+.37).rgb;
       diffuseColor.rgb*=g1*g2*1.75;
       diffuseColor.rgb*=mix(vec3(1.),vec3(1.22,1.1,.72),smoothstep(.55,.8,g2.g)*.6);
       vec3 sand=texture2D(uSand,vW.xz*.34).rgb*mix(.55,1.,smoothstep(-.55,-.08,vW.y));
       diffuseColor.rgb=mix(diffuseColor.rgb,sand,vSand);
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.95)*(.85+.2*g1.g),uSnow*(1.-vSand*.5));`);
  };
  const ground = new THREE.Mesh(gGeo, groundMat); ground.receiveShadow = true; scene.add(ground);
  // flat apron out to the horizon
  const ring = new THREE.RingGeometry(1, 2, 4, 1); ring.rotateZ(Math.PI / 4); ring.rotateX(-Math.PI / 2);
  const rp = ring.attributes.position, half = SIZE / 2;
  for (let i = 0; i < rp.count; i++) {
    const k = Math.hypot(rp.getX(i), rp.getZ(i)) < 1.5 ? half : 320;
    rp.setXYZ(i, Math.sign(rp.getX(i)) * k, 0, Math.sign(rp.getZ(i)) * k);
  }
  ring.setAttribute('aSand', new THREE.BufferAttribute(new Float32Array(rp.count), 1));
  const apron = new THREE.Mesh(ring, groundMat); apron.receiveShadow = false; scene.add(apron);

  /* ----- water ----- */
  const waterU = {
    uTime: uni.time, uDeep: { value: new THREE.Color(0x0f4a5e) }, uShallow: { value: new THREE.Color(0x4fa9a4) },
    uSky: { value: new THREE.Color(0xbfdfff) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uLight: { value: 1 }, uIce: uni.snow,
    uRip: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -10, 0)) },
  };
  const waterMat = new THREE.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `attribute float aDepth;attribute vec2 aFlow;varying float vD;varying vec2 vF;varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){vD=aDepth;vF=aFlow;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vec4 mvPosition=viewMatrix*w;gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime,uLight,uIce;uniform vec3 uDeep,uShallow,uSky,uSun;uniform vec4 uRip[8];
      varying float vD;varying vec2 vF;varying vec3 vW;
      #include <fog_pars_fragment>
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float waves(vec2 p){return ns(p*1.7)*.6+ns(p*3.9+7.)*.3+ns(p*8.3+3.)*.1;}
      float surf(vec2 p){
        float a=fract(uTime*.35),b=fract(uTime*.35+.5);vec2 f=vF*2.4*(1.-uIce);
        float v=mix(waves(p-f*a),waves(p-f*b+13.),abs(a*2.-1.));
        for(int i=0;i<8;i++){float age=uTime-uRip[i].z;if(age>0.&&age<2.6){float d=length(p-uRip[i].xy)-age*1.7;
          v+=sin(d*11.)*exp(-d*d*5.)*exp(-age*1.4)*uRip[i].w*.5;}}
        return v;}
      void main(){
        vec2 p=vW.xz;float e=.09,c=surf(p);
        vec3 n=normalize(vec3((c-surf(p+vec2(e,0)))*1.5*(1.-uIce*.9),1.,(c-surf(p+vec2(0,e)))*1.5*(1.-uIce*.9)));
        vec3 V=normalize(cameraPosition-vW);
        float fr=.06+.94*pow(1.-max(dot(n,V),0.),3.);
        float depth=smoothstep(0.,.5,vD);
        vec3 col=mix(uShallow,uDeep,depth)*(.25+.75*uLight);
        col=mix(col,uSky,clamp(fr*.9,0.,1.));
        col+=vec3(1.,.93,.75)*pow(max(dot(reflect(-uSun,n),V),0.),90.)*1.6*uLight;
        float foam=(1.-smoothstep(.01,.13,vD))*smoothstep(.42,.68,surf(p*2.2)+.04*sin(uTime*2.+p.x*3.));
        col=mix(col,vec3(.9,.97,1.)*(.3+.7*uLight),foam*.75);
        col=mix(col,vec3(.72,.85,.93)*(.3+.7*uLight),uIce*.7);
        float al=smoothstep(-.02,.04,vD)*mix(.62,.94,max(depth,fr));
        gl_FragColor=vec4(col,max(al,foam*.6*step(0.,vD)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  Object.assign(waterMat.uniforms, waterU);
  const water = new THREE.Mesh(new THREE.BufferGeometry(), waterMat); water.renderOrder = 1; scene.add(water);

  function sample(arr, x, z) {
    const fx = (x + half) / STEP, fz = (z + half) / STEP, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= RES || j >= RES) return arr === sdf ? 9 : 0;
    const u = fx - i, v = fz - j, k = j * N + i;
    return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + N] * (1 - u) + arr[k + N + 1] * u) * v;
  }

  // rivers: [{pts:[[x,z],...], w:halfWidth}]
  function setRivers(rivers) {
    sdf.fill(9); flow.fill(0);
    for (const r of rivers) for (let s = 0; s < r.pts.length - 1; s++) {
      const [ax, az] = r.pts[s], [bx, bz] = r.pts[s + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, L = Math.sqrt(L2), pad = r.w + 2.6;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad + half) / STEP)), i1 = Math.min(RES, Math.ceil((Math.max(ax, bx) + pad + half) / STEP));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad + half) / STEP)), j1 = Math.min(RES, Math.ceil((Math.max(az, bz) + pad + half) / STEP));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i * STEP - half, z = j * STEP - half;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r.w, k = j * N + i;
        if (d < sdf[k]) { sdf[k] = d; flow[k * 2] = dx / L; flow[k * 2 + 1] = dz / L; }
      }
    }
    const pos = gGeo.attributes.position;
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
      const x = i * STEP - half, z = j * STEP - half;
      let h = 0, sand = 0;
      if (sdf[k] < 2.4) {
        const s = sdf[k] + (noise(x * .7, z * .7) - .5) * .8 + (noise(x * 2.1, z * 2.1) - .5) * .25;
        h = -.85 * (1 - smooth(-1.1, .65, s));
        sand = 1 - smooth(.3, .85, s);
      }
      height[k] = h; pos.setY(k, h); sandAttr.array[k] = sand;
    }
    pos.needsUpdate = sandAttr.needsUpdate = true;
    gGeo.computeVertexNormals(); gGeo.computeBoundingSphere();

    const P = [], D = [], F = [], I = [], map = new Map();
    const vert = k => {
      let v = map.get(k);
      if (v === undefined) {
        v = map.size; map.set(k, v);
        P.push((k % N) * STEP - half, WATER_Y, Math.floor(k / N) * STEP - half);
        D.push(WATER_Y - height[k]); F.push(flow[k * 2], flow[k * 2 + 1]);
      }
      return v;
    };
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      const k = j * N + i;
      if (Math.min(height[k], height[k + 1], height[k + N], height[k + N + 1]) < WATER_Y) {
        const a = vert(k), b = vert(k + 1), c = vert(k + N), d = vert(k + N + 1);
        I.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(D, 1));
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(F, 2));
    g.setIndex(I);
    water.geometry.dispose(); water.geometry = g; water.visible = I.length > 0;
  }
  let rip = 0;
  const ripple = (x, z, s = 1) => { waterU.uRip.value[rip].set(x, z, uni.time.value, s); rip = (rip + 1) % 8; };

  /* ----- grass + flowers ----- */
  function windMat(mat) {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = uni.time; sh.uniforms.uWind = uni.wind;
      sh.vertexShader = 'uniform float uTime,uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         vec3 ip=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
         float bend=position.y*position.y*uWind;
         float gust=sin(uTime*1.7+ip.x*.45+ip.z*.3)+.5*sin(uTime*3.1+ip.x*1.3-ip.z);
         transformed.x+=gust*.2*bend;transformed.z+=cos(uTime*1.3+ip.z*.6)*.12*bend;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    };
    return mat;
  }
  function tuftGeo() {
    const P = [], C = [], Nn = [];
    for (let b = 0; b < 7; b++) {
      const a = rnd() * 6.283, r = rr(0, .2), x = Math.cos(a) * r, z = Math.sin(a) * r, h = rr(.24, .52), w = rr(.022, .038);
      const lx = Math.cos(a) * rr(.04, .2), lz = Math.sin(a) * rr(.04, .2), sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
      const p0 = [x - sx, 0, z - sz], p1 = [x + sx, 0, z + sz], m0 = [x + lx * .35 - sx * .7, h * .6, z + lz * .35 - sz * .7], m1 = [x + lx * .35 + sx * .7, h * .6, z + lz * .35 + sz * .7], tip = [x + lx, h, z + lz];
      for (const v of [p0, p1, m1, p0, m1, m0, m0, m1, tip]) {
        P.push(...v); const l = .68 + v[1] * 1.45; C.push(l, l, l * .85); Nn.push(0, 1, 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    return g;
  }
  const grassMat = windMat(new THREE.MeshLambertMaterial({ color: 0x6c9c3a, vertexColors: true, side: THREE.DoubleSide }));
  const flowerMat = windMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const stemMat = windMat(new THREE.MeshLambertMaterial({ color: 0x4c7a2e, side: THREE.DoubleSide }));
  const chunks = [], CH = 6, CW = PLAY * 2 / CH, FULL = lowEnd ? 17000 : 24000;
  const geo = tuftGeo(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const head = new THREE.CircleGeometry(.075, 6); head.rotateX(-Math.PI / 2 + .35); head.translate(0, .42, 0);
  head.setAttribute('color', new THREE.Float32BufferAttribute(new Array(head.attributes.position.count * 3).fill(1), 3));
  { const c = head.attributes.color; c.setXYZ(0, 1, .75, .15); }
  const stem = new THREE.PlaneGeometry(.018, .42); stem.translate(0, .21, 0);
  const flowers = [], flowerCols = [0xffffff, 0xffd34d, 0xff8fb0, 0xb99cff, 0xff6b57];
  for (let a = 0; a < CH; a++) for (let b = 0; b < CH; b++) {
    const x0 = -PLAY + a * CW, z0 = -PLAY + b * CW, centre = new THREE.Vector3(x0 + CW / 2, 0, z0 + CW / 2);
    const count = Math.ceil(FULL / CH / CH);
    const im = new THREE.InstancedMesh(geo, grassMat, count); im.receiveShadow = true;
    const spots = [];
    for (let i = 0; i < count; i++) {
      const x = x0 + rnd() * CW, z = z0 + rnd() * CW, meadow = noise(x * .22, z * .22);
      const s = rr(.6, 1.05) * (.65 + meadow * .85);
      spots.push({ x, z, s, r: rnd() * 6.283 });
      im.setColorAt(i, C.setHSL(.19 + noise(x * .13 + 9, z * .13) * .1, .32, .42 + rnd() * .2).multiplyScalar(1.7));
    }
    im.boundingSphere = new THREE.Sphere(centre, CW);
    scene.add(im); chunks.push({ im, spots, full: count });
    // flowers grow in clusters
    const fs = [];
    for (let c = 0; c < 4; c++) {
      const cx = x0 + rnd() * CW, cz = z0 + rnd() * CW, col = flowerCols[Math.floor(rnd() * 5)];
      for (let i = 0; i < 11; i++) fs.push({ x: cx + rr(-1.1, 1.1) * rnd(), z: cz + rr(-1.1, 1.1) * rnd(), s: rr(.7, 1.15), r: rnd() * 6.283, col });
    }
    const fh = new THREE.InstancedMesh(head, flowerMat, fs.length), ft = new THREE.InstancedMesh(stem, stemMat, fs.length);
    fs.forEach((f, i) => fh.setColorAt(i, C.set(f.col)));
    fh.boundingSphere = ft.boundingSphere = new THREE.Sphere(centre, CW);
    scene.add(fh, ft); flowers.push({ fh, ft, spots: fs });
  }
  // hide plants under water and under buildings
  function mow(blockers) {
    const put = (im, list, i) => {
      const p = list[i];
      let hide = sample(sdf, p.x, p.z) < .55;
      if (!hide) for (const o of blockers) {
        const dx = p.x - o.x, dz = p.z - o.z;
        if (Math.abs(dx) < o.hx + .2 && Math.abs(dz) < o.hx + .2 && dx * dx + dz * dz < o.hx * o.hx) { hide = true; break; }
      }
      Q.setFromAxisAngle(UP, p.r); S.setScalar(hide ? 0 : p.s); V.set(p.x, 0, p.z);
      im.setMatrixAt(i, M4.compose(V, Q, S));
    };
    for (const c of chunks) { c.spots.forEach((_, i) => put(c.im, c.spots, i)); c.im.instanceMatrix.needsUpdate = true; }
    for (const f of flowers) {
      f.spots.forEach((_, i) => { put(f.fh, f.spots, i); put(f.ft, f.spots, i); });
      f.fh.instanceMatrix.needsUpdate = f.ft.instanceMatrix.needsUpdate = true;
    }
  }
  const setDensity = k => { for (const c of chunks) c.im.count = Math.floor(c.full * k); };

  /* ----- sky ----- */
  const skyU = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: waterU.uSun, uNight: { value: 0 }, uTime: uni.time };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: `varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 uTop,uHor,uSun;uniform float uNight,uTime;varying vec3 vD;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(vD);float y=max(d.y,0.);
        vec3 c=mix(uHor,uTop,pow(y,.55));
        float s=max(dot(d,uSun),0.);c+=vec3(1.,.75,.45)*(pow(s,600.)*3.+pow(s,12.)*.22)*(1.-uNight);
        vec2 p=d.xz/(y+.18)*2.2+uTime*.012;
        float cl=ns(p)*.55+ns(p*2.3)*.3+ns(p*5.1)*.15;
        c=mix(c,mix(vec3(1.),uHor,.3)*(1.-uNight*.85),smoothstep(.54,.8,cl)*smoothstep(.02,.22,y)*.85);
        vec3 st=floor(d*170.);float r=fract(sin(dot(st,vec3(12.9,78.2,37.7)))*43758.5);
        c+=step(.996,r)*uNight*smoothstep(.05,.3,y)*(.6+.4*sin(uTime*2.+r*900.));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1; scene.add(sky);

  /* ----- rain + drifting leaves / petals / snow (animated on the GPU) ----- */
  function particles(n, lines) {
    const P = [], A = [];
    for (let i = 0; i < n; i++) {
      const x = rr(-30, 30), y = rnd() * 22, z = rr(-30, 30), sp = rr(.7, 1.3);
      if (lines) { P.push(x, y, z, x + .1, y - .7, z); A.push(sp, sp); } else { P.push(x, y, z); A.push(sp); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(A, 1));
    return g;
  }
  const fallShader = (speed, sway, extra) => `uniform float uTime;uniform vec3 uC;attribute float aS;${extra}
    void main(){vec3 p=position;float y0=${speed}*aS*uTime;
      p.y=mod(p.y-y0,22.);p.x+=sin(uTime*1.4+position.z)*${sway};
      p.x=uC.x+mod(p.x-uC.x+30.,60.)-30.;p.z=uC.z+mod(p.z-uC.z+30.,60.)-30.;
      vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;`;
  const centre = { value: new THREE.Vector3() };
  const rain = new THREE.LineSegments(particles(700, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: uni.time, uC: centre },
    vertexShader: fallShader('18.', '0.', '') + '}', fragmentShader: `void main(){gl_FragColor=vec4(.78,.87,.95,.45);}`,
  }));
  const driftU = { uTime: uni.time, uC: centre, uCol: { value: new THREE.Color(0xffffff) }, uSize: { value: 90 } };
  const drift = new THREE.Points(particles(350, false), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: driftU,
    vertexShader: fallShader('1.3', '.9', 'uniform float uSize;') + 'gl_PointSize=min(uSize*aS/-mv.z,14.);}',
    fragmentShader: `uniform vec3 uCol;void main(){vec2 c=gl_PointCoord-.5;if(length(c*vec2(1.,1.5))>.45)discard;gl_FragColor=vec4(uCol,.9);}`,
  }));
  rain.frustumCulled = drift.frustumCulled = false; rain.visible = false; scene.add(rain, drift);

  return {
    setRivers, ripple, mow, setDensity, groundMat, grassMat, waterU, skyU, sky, rain, drift, driftU, centre,
    flowers: v => { for (const f of flowers) f.fh.visible = f.ft.visible = v; },
    sdf: (x, z) => sample(sdf, x, z), heightAt: (x, z) => sample(height, x, z),
    flowAt: (x, z) => { const i = Math.round((x + half) / STEP), j = Math.round((z + half) / STEP), k = j * N + i; return [flow[k * 2] || 0, flow[k * 2 + 1] || 0]; },
  };
}
