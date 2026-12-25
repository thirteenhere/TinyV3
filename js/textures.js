// All textures are painted on canvases at start-up, so the game needs no image files.
import * as THREE from 'three';

let seed = 7;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + rnd() * (b - a);
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

function tex(size, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function speckle(x, S, n, fn) {
  for (let i = 0; i < n; i++) { x.fillStyle = fn(); x.fillRect(rnd() * S, rnd() * S, rr(1, 3), rr(1, 3)); }
}

export function makeTextures() {
  const stone = tex(256, (x, S) => {
    x.fillStyle = '#8f887b'; x.fillRect(0, 0, S, S);
    const rows = 7, h = S / rows;
    for (let r = 0; r < rows; r++) {
      let px = rr(-40, 0); const start = px;
      const blocks = [];
      while (px < start + S) { let w = rr(30, 66); if (start + S - px - w < 26) w = start + S - px; blocks.push([px, w]); px += w; }
      for (const [bx, w] of blocks) {
        const col = hsl(rr(28, 45), rr(8, 18), rr(56, 76));
        for (const off of [0, S, -S]) {
          x.fillStyle = col; x.beginPath(); x.roundRect(bx + off + 2, r * h + 2, w - 4, h - 4, 7); x.fill();
          x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(bx + off + 6, r * h + 4, w - 12, 3);
          x.fillStyle = 'rgba(40,30,20,.2)'; x.fillRect(bx + off + 6, r * h + h - 7, w - 12, 3);
        }
      }
    }
    speckle(x, S, 2600, () => rnd() < .5 ? 'rgba(50,40,30,.25)' : 'rgba(255,250,235,.2)');
    speckle(x, S, 120, () => hsl(rr(75, 110), 30, rr(30, 45), .45));
  });

  const plaster = tex(256, (x, S) => {
    x.fillStyle = '#f3ece0'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 140; i++) {
      x.fillStyle = rnd() < .5 ? 'rgba(160,135,100,.06)' : 'rgba(255,255,255,.12)';
      x.beginPath(); x.ellipse(rnd() * S, rnd() * S, rr(6, 28), rr(4, 18), rr(0, 3), 0, 7); x.fill();
    }
    speckle(x, S, 3000, () => 'rgba(110,90,70,.14)');
  });

  const wood = tex(256, (x, S) => {
    const n = 6, w = S / n;
    for (let i = 0; i < n; i++) {
      x.fillStyle = hsl(26, rr(20, 30), rr(66, 82)); x.fillRect(i * w, 0, w, S);
      for (let k = 0; k < 14; k++) {
        x.strokeStyle = hsl(22, 34, rr(30, 50), rr(.2, .5)); x.lineWidth = rr(.6, 2);
        const gx = i * w + rr(4, w - 4), ph = rr(0, 6);
        x.beginPath();
        for (let y = 0; y <= S; y += 16) x.lineTo(gx + Math.sin(y * Math.PI * 4 / S + ph) * 2.5, y);
        x.stroke();
      }
      x.fillStyle = 'rgba(40,22,8,.6)'; x.fillRect(i * w, 0, 2.5, S);
    }
  });

  const tiles = tex(256, (x, S) => {
    x.fillStyle = '#6d6560'; x.fillRect(0, 0, S, S);
    const rows = 8, h = S / rows, cols = 8, w = S / cols;
    for (let r = rows - 1; r >= 0; r--) for (let c = -1; c <= cols; c++) {
      const px = c * w + (r % 2) * w / 2, py = r * h;
      seed = ((r * 31 + ((c + cols) % cols) * 977) % 2147483000) + 11;
      const l = rr(62, 92);
      const g = x.createLinearGradient(0, py, 0, py + h + 6);
      g.addColorStop(0, hsl(20, 8, l - 26)); g.addColorStop(.45, hsl(20, 8, l)); g.addColorStop(1, hsl(20, 8, l - 6));
      x.fillStyle = g; x.beginPath(); x.roundRect(px + 1, py - 4, w - 2, h + 5, [0, 0, 11, 11]); x.fill();
      x.strokeStyle = 'rgba(30,15,10,.45)'; x.lineWidth = 2; x.stroke();
    }
    seed = 4241;
    speckle(x, S, 1800, () => 'rgba(40,25,15,.2)');
  });

  const thatch = tex(256, (x, S) => {
    x.fillStyle = '#b79a5c'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 2200; i++) {
      x.strokeStyle = hsl(rr(36, 48), rr(35, 55), rr(32, 80), .9); x.lineWidth = rr(1, 2);
      const px = rnd() * S, py = rnd() * S;
      for (const off of [0, -S]) { x.beginPath(); x.moveTo(px, py + off); x.lineTo(px + rr(-4, 4), py + off + rr(14, 34)); x.stroke(); }
    }
    for (let r = 0; r < 4; r++) { x.fillStyle = 'rgba(60,40,10,.28)'; x.fillRect(0, r * S / 4 + S / 4 - 5, S, 5); }
  });

  const bark = tex(128, (x, S) => {
    x.fillStyle = '#8b7562'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      x.fillStyle = hsl(rr(20, 32), rr(15, 30), rr(18, 62), .8);
      x.fillRect(rnd() * S, rnd() * S, rr(2, 5), rr(8, 30));
    }
  });
  const birchBark = tex(128, (x, S) => {
    x.fillStyle = '#eeeae0'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(35,30,28,${rr(.3, .9)})`; x.fillRect(rnd() * S, rnd() * S, rr(6, 24), rr(1, 4)); }
    speckle(x, S, 500, () => 'rgba(120,110,90,.3)');
  });

  // foliage cards: near-white so the material colour can tint them per season
  const leafShape = (x, px, py, len, wid, ang, fill) => {
    x.save(); x.translate(px, py); x.rotate(ang); x.fillStyle = fill;
    x.beginPath(); x.moveTo(-len, 0); x.quadraticCurveTo(0, -wid, len, 0); x.quadraticCurveTo(0, wid, -len, 0); x.fill();
    x.strokeStyle = 'rgba(70,90,40,.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(-len * .8, 0); x.lineTo(len * .7, 0); x.stroke();
    x.restore();
  };
  const leaves = tex(256, (x, S) => {
    for (let i = 0; i < 150; i++) {
      const a = rnd() * 7, r = Math.sqrt(rnd()) * S * .4;
      leafShape(x, S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, rr(13, 21), rr(9, 13), rnd() * 7, hsl(rr(70, 100), rr(5, 18), rr(62, 98)));
    }
  }, { repeat: false });
  const needles = tex(256, (x, S) => {
    x.lineCap = 'round';
    for (let t = 0; t < 1; t += .016) {
      const px = 10 + t * (S - 30), len = (1 - t * .7) * S * .36;
      for (const d of [-1, 1]) for (let k = 0; k < 2; k++) {
        x.strokeStyle = hsl(rr(90, 140), rr(6, 16), rr(55, 95)); x.lineWidth = rr(3, 5);
        x.beginPath(); x.moveTo(px, S / 2); x.lineTo(px + rr(10, 30), S / 2 + d * rr(len * .4, len)); x.stroke();
      }
    }
    x.strokeStyle = '#8a7a68'; x.lineWidth = 6; x.beginPath(); x.moveTo(0, S / 2); x.lineTo(S - 20, S / 2); x.stroke();
  }, { repeat: false });
  const willow = tex(256, (x, S) => {
    for (let s = 0; s < 9; s++) {
      const bx = 20 + s * 27 + rr(-8, 8), end = rr(S * .6, S - 6);
      x.strokeStyle = '#a9a88c'; x.lineWidth = 2; x.beginPath(); x.moveTo(bx, 0); x.lineTo(bx, end); x.stroke();
      for (let y = 6; y < end; y += 8) leafShape(x, bx + (rnd() < .5 ? -6 : 6), y, rr(9, 14), 4.5, Math.PI / 2 + rr(-.5, .5), hsl(rr(70, 100), 14, rr(65, 98)));
    }
  }, { repeat: false });

  const grass = tex(512, (x, S) => {
    x.fillStyle = '#c2c2b0'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 500; i++) {
      x.fillStyle = hsl(rr(50, 110), 14, rr(58, 88), .3);
      x.beginPath(); x.arc(rr(20, S - 20), rr(20, S - 20), rr(5, 20), 0, 7); x.fill();
    }
    for (let i = 0; i < 9000; i++) {
      x.strokeStyle = hsl(rr(60, 100), rr(8, 24), rr(48, 98), .7); x.lineWidth = rr(1, 2.2);
      const px = rnd() * S, py = rnd() * S;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + rr(-4, 4), py - rr(3, 11)); x.stroke();
    }
  });
  const sand = tex(256, (x, S) => {
    x.fillStyle = '#c9b48c'; x.fillRect(0, 0, S, S);
    speckle(x, S, 5000, () => hsl(rr(28, 44), rr(18, 40), rr(40, 82), .8));
    for (let i = 0; i < 90; i++) {
      x.fillStyle = hsl(35, rr(5, 15), rr(45, 72)); x.beginPath();
      x.ellipse(rr(8, S - 8), rr(8, S - 8), rr(2, 6), rr(2, 4), rr(0, 3), 0, 7); x.fill();
    }
  });
  const glow = tex(64, (x, S) => {
    const g = x.createRadialGradient(32, 32, 1, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
  }, { repeat: false });

  return { stone, plaster, wood, tiles, thatch, bark, birchBark, leaves, needles, willow, grass, sand, glow };
}
