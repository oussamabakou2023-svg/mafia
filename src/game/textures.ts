import * as THREE from 'three';
import { mulberry32 } from './util';

let ANISO = 8;
export function setAniso(n: number) {
  ANISO = n;
}

const mk = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
function tex(c: HTMLCanvasElement, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  t.needsUpdate = true;
  return t;
}
function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, dark = true, maxA = 0.18, maxS = 2) {
  for (let i = 0; i < n; i++) {
    const a = r() * maxA;
    ctx.fillStyle = dark ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
    const s = 1 + r() * maxS;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}
function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return '#' + c.getHexString();
}

/* ---------------------------------------------------------------- FACADES */
export interface FacadeStyle {
  wall: string;
  mortar: string;
  brick: boolean;
  trim: string;
  frame: string;
  curtains: string[];
}
export const FACADE_STYLES: FacadeStyle[] = [
  { wall: '#8a4636', mortar: '#4b4038', brick: true, trim: '#cfc4a8', frame: '#e8e0cc', curtains: ['#d8c9a0', '#8a2e2e', '#31507a'] },
  { wall: '#5c382f', mortar: '#2d2622', brick: true, trim: '#a89c84', frame: '#1c1a18', curtains: ['#cdb98a', '#4a6a54'] },
  { wall: '#b5a07c', mortar: '#8c7c60', brick: false, trim: '#e4dac0', frame: '#3b342c', curtains: ['#7a2a2a', '#d8d0b8'] },
  { wall: '#8e8f8c', mortar: '#666864', brick: false, trim: '#c8c8c2', frame: '#2a2c2e', curtains: ['#c8b890', '#506078'] },
  { wall: '#c4b690', mortar: '#9a8c6c', brick: false, trim: '#efe6cc', frame: '#2f3a34', curtains: ['#8a3a3a', '#d4c9a6'] },
  { wall: '#667a72', mortar: '#44524c', brick: false, trim: '#b8c2b8', frame: '#e8e4d4', curtains: ['#d0c49a', '#7a3a3a'] },
  { wall: '#7a5a48', mortar: '#4a362c', brick: true, trim: '#d4c8aa', frame: '#e8e0cc', curtains: ['#cbb98c', '#5a4a7a'] },
];

interface Win { lit: number; color: string; curtain: string | null; cur: number }

export function makeFacade(style: FacadeStyle, seed: number) {
  const r = mulberry32(seed);
  const wins: Win[][] = [];
  for (let f = 0; f < 4; f++) {
    wins[f] = [];
    for (let b = 0; b < 4; b++) {
      const lit = r() < 0.4 ? 1 : 0;
      const col = ['#ffd58a', '#ffe2a8', '#ffcf7a', '#fff0c8', '#a9cfff'][Math.floor(r() * (r() < 0.9 ? 4 : 5))];
      wins[f][b] = { lit, color: col, curtain: r() < 0.4 ? style.curtains[Math.floor(r() * style.curtains.length)] : null, cur: 0.3 + r() * 0.5 };
    }
  }
  const draw = (S: number, emissive: boolean) => {
    const k = S / 1024;
    const c = mk(S, S);
    const ctx = c.getContext('2d')!;
    const rr = mulberry32(seed * 7 + 1);
    if (!emissive) {
      ctx.fillStyle = style.mortar;
      ctx.fillRect(0, 0, S, S);
      if (style.brick) {
        const bh = 6 * k, bw = 20 * k;
        for (let row = 0; row * bh < S; row++) {
          const off = (row % 2) * bw * 0.5;
          for (let x = -bw; x < S + bw; x += bw) {
            ctx.fillStyle = shade(style.wall, 0.8 + rr() * 0.4);
            ctx.fillRect(x + off, row * bh, bw - Math.max(1, k), bh - Math.max(1, k));
          }
        }
      } else {
        ctx.fillStyle = style.wall;
        ctx.fillRect(0, 0, S, S);
        const bs = 64 * k;
        for (let y = 0; y < S; y += bs)
          for (let x = 0; x < S; x += bs) {
            ctx.fillStyle = `rgba(${rr() < 0.5 ? '0,0,0' : '255,255,255'},${rr() * 0.07})`;
            ctx.fillRect(x, y, bs, bs);
          }
        ctx.strokeStyle = style.mortar;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = Math.max(1, 1.5 * k);
        for (let y = 0; y <= S; y += bs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
        for (let y = 0; y < S; y += bs) for (let x = (y / bs) % 2 ? bs / 2 : 0; x < S; x += bs) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + bs); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
      speckle(ctx, S, S, 5000 * k, rr, true, 0.2, 3 * k);
      speckle(ctx, S, S, 2500 * k, rr, false, 0.08, 3 * k);
    } else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, S, S);
    }
    // windows
    const bay = 256 * k;
    for (let f = 0; f < 4; f++)
      for (let b = 0; b < 4; b++) {
        const w = wins[f][b];
        const ww = 96 * k, wh = 150 * k;
        const wx = b * bay + (bay - ww) / 2, wy = f * bay + 52 * k;
        if (emissive) {
          if (w.lit) {
            ctx.fillStyle = w.color;
            ctx.fillRect(wx, wy, ww, wh);
            if (w.curtain) {
              ctx.fillStyle = w.curtain;
              ctx.globalAlpha = 0.55;
              ctx.fillRect(wx, wy, ww, wh * w.cur);
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = '#000';
            ctx.fillRect(wx + ww / 2 - 2 * k, wy, 4 * k, wh);
            ctx.fillRect(wx, wy + wh * 0.46, ww, 4 * k);
          }
          continue;
        }
        // lintel + sill
        ctx.fillStyle = style.trim;
        ctx.fillRect(wx - 10 * k, wy - 16 * k, ww + 20 * k, 14 * k);
        ctx.fillRect(wx - 12 * k, wy + wh + 2 * k, ww + 24 * k, 10 * k);
        // shadow below sill (grime streak)
        const gr = ctx.createLinearGradient(0, wy + wh + 12 * k, 0, wy + wh + 80 * k);
        gr.addColorStop(0, 'rgba(0,0,0,0.28)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(wx - 4 * k, wy + wh + 12 * k, ww + 8 * k, 68 * k);
        // frame
        ctx.fillStyle = style.frame;
        ctx.fillRect(wx - 5 * k, wy - 5 * k, ww + 10 * k, wh + 10 * k);
        // glass
        const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        g.addColorStop(0, '#2f3d4f');
        g.addColorStop(0.5, '#141b26');
        g.addColorStop(1, '#222d3c');
        ctx.fillStyle = g;
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = 'rgba(170,200,230,0.12)';
        ctx.beginPath();
        ctx.moveTo(wx, wy + wh * 0.5); ctx.lineTo(wx + ww * 0.6, wy); ctx.lineTo(wx + ww * 0.85, wy); ctx.lineTo(wx, wy + wh * 0.8);
        ctx.fill();
        if (w.curtain) {
          ctx.fillStyle = w.curtain;
          ctx.globalAlpha = 0.8;
          ctx.fillRect(wx, wy, ww, wh * w.cur);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = style.frame;
        ctx.fillRect(wx + ww / 2 - 2.5 * k, wy, 5 * k, wh);
        ctx.fillRect(wx, wy + wh * 0.46, ww, 5 * k);
      }
    if (!emissive) {
      // belt course at tile bottom + mid
      ctx.fillStyle = style.trim;
      ctx.fillRect(0, S - 12 * k, S, 12 * k);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, S - 12 * k - 4 * k, S, 4 * k);
      ctx.fillStyle = style.trim;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(0, S / 2 - 4 * k, S, 7 * k);
      ctx.globalAlpha = 1;
    }
    return c;
  };
  return { map: tex(draw(1024, false)), emissive: tex(draw(512, true)) };
}

/* ------------------------------------------------------------ SHOPFRONTS */
const SHOP_NAMES = ['BAKERY', 'TAILOR', 'DELI', 'CAFÉ', 'BARBER', 'BOOKS', 'HATS', 'PHARMACY', 'FLORIST', 'TOBACCO', 'DINER', 'CLOTHIERS', 'JEWELER', 'GROCER', 'RADIO', 'SHOES'];
export function makeShopfront(seed: number) {
  const r = mulberry32(seed);
  const names: string[] = [];
  const plan: { x: number; w: number; sign: string; awn: string; awn2: string; glow: string }[] = [];
  const awnPalettes = [['#8e2323', '#efe6d0'], ['#1f4d3a', '#efe6d0'], ['#1d2f55', '#efe6d0'], ['#a8741f', '#efe6d0'], ['#4a1f4a', '#e4d8c0']];
  const signCols = ['#1c1613', '#112a22', '#2a1216', '#14213a', '#2b2418'];
  let x = 0;
  const widths = r() < 0.5 ? [330, 340, 354] : [250, 250, 260, 264];
  for (const w of widths) {
    const p = awnPalettes[Math.floor(r() * awnPalettes.length)];
    plan.push({ x, w, sign: signCols[Math.floor(r() * signCols.length)], awn: p[0], awn2: p[1], glow: ['#ffd58a', '#ffe2a8', '#ffcf7a'][Math.floor(r() * 3)] });
    names.push(SHOP_NAMES[Math.floor(r() * SHOP_NAMES.length)]);
    x += w;
  }
  const W = 1024, H = 288;
  const draw = (emissive: boolean) => {
    const c = mk(W, H);
    const ctx = c.getContext('2d')!;
    const rr = mulberry32(seed + 3);
    ctx.fillStyle = emissive ? '#000' : '#2a221c';
    ctx.fillRect(0, 0, W, H);
    plan.forEach((s, i) => {
      const x0 = s.x, w = s.w;
      if (!emissive) {
        // pilasters
        ctx.fillStyle = '#4a3f33';
        ctx.fillRect(x0, 0, 12, H);
        // sign band
        ctx.fillStyle = s.sign;
        ctx.fillRect(x0 + 12, 6, w - 12, 54);
        ctx.strokeStyle = '#b08d3a';
        ctx.lineWidth = 3;
        ctx.strokeRect(x0 + 18, 12, w - 24, 42);
        ctx.fillStyle = '#d9b556';
        ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(names[i], x0 + w / 2 + 6, 34);
        // awning
        const aw = w - 24;
        const sw = 22;
        for (let k = 0; k * sw < aw; k++) {
          ctx.fillStyle = k % 2 ? s.awn2 : s.awn;
          ctx.beginPath();
          ctx.moveTo(x0 + 18 + k * sw, 64);
          ctx.lineTo(x0 + 18 + (k + 1) * sw, 64);
          ctx.lineTo(x0 + 18 + (k + 1) * sw + 4, 104);
          ctx.lineTo(x0 + 18 + k * sw + 4, 104);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x0 + 18, 104, aw, 8);
      }
      // display window + door
      const doorW = 62;
      const winX = x0 + 22, winW = w - 44 - doorW - 14;
      const wy = 118, wh = 140;
      if (emissive) {
        ctx.fillStyle = s.glow;
        ctx.globalAlpha = 0.65;
        ctx.fillRect(winX + 6, wy + 6, winW - 12, wh - 12);
        ctx.globalAlpha = 1;
        ctx.fillStyle = s.glow;
        ctx.fillRect(x0 + 22 + winW + 22, wy + 14, doorW - 20, 80);
        ctx.fillStyle = '#d9b556';
        ctx.globalAlpha = 0.9;
        ctx.font = 'bold 34px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(names[i], x0 + w / 2 + 6, 34);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = '#51402c';
        ctx.fillRect(winX - 5, wy - 5, winW + 10, wh + 10);
        const g = ctx.createLinearGradient(0, wy, 0, wy + wh);
        g.addColorStop(0, '#3b4552');
        g.addColorStop(1, '#1b222c');
        ctx.fillStyle = g;
        ctx.fillRect(winX, wy, winW, wh);
        // goods silhouettes
        for (let k = 0; k < 7; k++) {
          ctx.fillStyle = `rgba(${40 + rr() * 80},${30 + rr() * 60},${20 + rr() * 40},0.8)`;
          const gx = winX + 10 + rr() * (winW - 40), gh = 18 + rr() * 38;
          ctx.fillRect(gx, wy + wh - gh - 6, 14 + rr() * 22, gh);
        }
        ctx.fillStyle = 'rgba(190,210,235,0.1)';
        ctx.beginPath();
        ctx.moveTo(winX, wy + wh); ctx.lineTo(winX + 60, wy); ctx.lineTo(winX + 110, wy); ctx.lineTo(winX + 50, wy + wh);
        ctx.fill();
        // gold lettering on glass
        ctx.fillStyle = 'rgba(217,181,86,0.85)';
        ctx.font = 'italic 20px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('Est. 19' + (10 + Math.floor(rr() * 20)), winX + winW / 2, wy + 24);
        // door
        const dx = winX + winW + 14;
        ctx.fillStyle = '#3a2a1c';
        ctx.fillRect(dx, wy - 8, doorW, wh + 8 + 30);
        ctx.fillStyle = '#1f2630';
        ctx.fillRect(dx + 8, wy + 6, doorW - 16, 90);
        ctx.fillStyle = '#d9b556';
        ctx.fillRect(dx + doorW - 14, wy + 100, 5, 14);
      }
    });
    if (!emissive) {
      // plinth
      ctx.fillStyle = '#3a342c';
      ctx.fillRect(0, H - 24, W, 24);
      speckle(ctx, W, H, 2500, rr, true, 0.2, 2);
    }
    return c;
  };
  return { map: tex(draw(false)), emissive: tex(draw(true)) };
}

/* ------------------------------------------------------------- GROUND */
export function makeAsphalt() {
  const S = 512;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(11);
  ctx.fillStyle = '#323336';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.05})`;
    ctx.fillRect(r() * S, r() * S, 40 + r() * 140, 30 + r() * 120);
  }
  speckle(ctx, S, S, 22000, r, true, 0.45, 2);
  speckle(ctx, S, S, 14000, r, false, 0.22, 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 0.6 + r() * 1.2;
    ctx.beginPath();
    let x = r() * S, y = r() * S;
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // tar seams
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, S, 2);
  ctx.fillRect(0, S / 2, S, 2);
  return tex(c);
}
export function makeSidewalk() {
  const S = 512;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(21);
  ctx.fillStyle = '#8f8c84';
  ctx.fillRect(0, 0, S, S);
  const s = 128;
  for (let y = 0; y < S; y += s)
    for (let x = 0; x < S; x += s) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.08})`;
      ctx.fillRect(x, y, s, s);
    }
  speckle(ctx, S, S, 16000, r, true, 0.3, 2);
  speckle(ctx, S, S, 6000, r, false, 0.2, 2);
  ctx.strokeStyle = 'rgba(30,28,24,0.7)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= S; i += s) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = `rgba(20,16,10,${0.05 + r() * 0.1})`;
    ctx.beginPath();
    ctx.ellipse(r() * S, r() * S, 6 + r() * 26, 4 + r() * 18, r() * 3, 0, 6.3);
    ctx.fill();
  }
  return tex(c);
}
export function makeGrass() {
  const S = 256;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(31);
  ctx.fillStyle = '#3c5a2a';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const g = 60 + r() * 70;
    ctx.fillStyle = `rgba(${g * 0.55},${g},${g * 0.35},${0.3 + r() * 0.5})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 2 + r() * 4);
  }
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(80,60,30,${r() * 0.15})`;
    ctx.beginPath(); ctx.ellipse(r() * S, r() * S, 5 + r() * 20, 5 + r() * 14, 0, 0, 6.3); ctx.fill();
  }
  return tex(c);
}
export function makeConcrete() {
  const S = 512;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(41);
  ctx.fillStyle = '#767672';
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, S, 22000, r, true, 0.3, 2);
  speckle(ctx, S, S, 8000, r, false, 0.18, 2);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = `rgba(10,10,12,${0.05 + r() * 0.12})`;
    ctx.beginPath(); ctx.ellipse(r() * S, r() * S, 10 + r() * 36, 8 + r() * 24, r() * 3, 0, 6.3); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(20,20,20,0.55)';
  ctx.lineWidth = 2;
  for (const p of [0, 256]) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 10; i++) {
    ctx.beginPath(); let x = r() * S, y = r() * S; ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 50; y += (r() - 0.5) * 50; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return tex(c);
}
export function makeWood() {
  const S = 256;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(51);
  const pw = 32;
  for (let x = 0; x < S; x += pw) {
    const base = 70 + r() * 40;
    ctx.fillStyle = `rgb(${base + 30},${base * 0.75 + 14},${base * 0.5 + 6})`;
    ctx.fillRect(x, 0, pw - 1.5, S);
    for (let k = 0; k < 40; k++) {
      ctx.strokeStyle = `rgba(20,10,0,${r() * 0.25})`;
      ctx.lineWidth = 0.6 + r();
      const gx = x + r() * pw;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.bezierCurveTo(gx + 3, S * 0.3, gx - 3, S * 0.7, gx + 1, S); ctx.stroke();
    }
    const cut = r() * S;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x, cut, pw, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x + 4, cut + 6, 2, 2); ctx.fillRect(x + pw - 7, cut + 6, 2, 2);
  }
  speckle(ctx, S, S, 3000, r, true, 0.2, 2);
  return tex(c);
}
export function makeRoof() {
  const S = 256;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(61);
  ctx.fillStyle = '#3b3a38';
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, S, 9000, r, true, 0.4, 2);
  speckle(ctx, S, S, 6000, r, false, 0.25, 2);
  return tex(c);
}
export function makeCorrugated() {
  const c = mk(256, 128);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(71);
  ctx.fillStyle = '#bdbdbd';
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 8) {
    const g = ctx.createLinearGradient(x, 0, x + 8, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.35)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.15)');
    g.addColorStop(1, 'rgba(0,0,0,0.1)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 8, 128);
  }
  speckle(ctx, 256, 128, 2500, r, true, 0.3, 3);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(110,60,20,${r() * 0.25})`;
    ctx.fillRect(r() * 256, r() * 128, 2 + r() * 5, 8 + r() * 40);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, 256, 4); ctx.fillRect(0, 124, 256, 4);
  return tex(c);
}
export function makeStripes(a: string, b: string) {
  const c = mk(128, 64);
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 128; x += 16) {
    ctx.fillStyle = (x / 16) % 2 ? b : a;
    ctx.fillRect(x, 0, 16, 64);
  }
  return tex(c);
}

export function makeWaterNormal() {
  const S = 256;
  const c = mk(S, S);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const h = new Float32Array(S * S);
  const waves: [number, number, number, number][] = [];
  const r = mulberry32(81);
  for (let i = 0; i < 9; i++) waves.push([Math.floor(1 + r() * 5), Math.floor(1 + r() * 5), r() * 6.28, 0.3 + r() * 0.7]);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 0;
      for (const [fx, fy, ph, am] of waves) v += Math.sin((x / S) * fx * 6.2832 + (y / S) * fy * 6.2832 + ph) * am * (1 / (fx + fy));
      h[y * S + x] = v;
    }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x + S - 1) % S)];
      const dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
      const n = new THREE.Vector3(-dx * 6, -dy * 6, 1).normalize();
      const i = (y * S + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return tex(c, false);
}

/* ---------------------------------------------------------------- SIGNS */
export function makeSign(lines: string[], opts: { color?: string; bg?: string; w?: number; h?: number; neon?: boolean; font?: string } = {}) {
  const W = opts.w ?? 512, H = opts.h ?? 160;
  const c = mk(W, H);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = opts.bg ?? '#0c0a09';
  ctx.fillRect(0, 0, W, H);
  const col = opts.color ?? '#ffcf6a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fs = Math.min(H / (lines.length + 0.3) * 0.85, W / Math.max(...lines.map((l) => l.length)) * 1.5);
  ctx.font = `bold ${fs}px ${opts.font ?? 'Georgia, "Times New Roman", serif'}`;
  lines.forEach((l, i) => {
    const y = (H / (lines.length + 0.3)) * (i + 0.8);
    if (opts.neon) {
      ctx.shadowColor = col;
      ctx.shadowBlur = 22;
    }
    ctx.fillStyle = col;
    ctx.fillText(l, W / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = opts.neon ? '#fff7e0' : col;
    ctx.globalAlpha = opts.neon ? 0.85 : 1;
    ctx.fillText(l, W / 2, y);
    ctx.globalAlpha = 1;
  });
  ctx.strokeStyle = col;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, W - 16, H - 16);
  const t = tex(c, true, false);
  return t;
}

export function makePinstripe(base: string, stripe: string) {
  const c = mk(64, 64);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = stripe;
  for (let x = 4; x < 64; x += 12) ctx.fillRect(x, 0, 1.5, 64);
  return tex(c);
}
