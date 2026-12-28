import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================================
// DETERMINISTIC PRNG & VALUE NOISE (fBm)
// ============================================================================
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261228);

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1, u = clamp(t);
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOutCubic = (t) => {
  const u = clamp(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};

// ============================================================================
// SOBEL HEIGHTMAP -> TANGENT-SPACE NORMAL MAP GENERATOR (True PBR Relief!)
// ============================================================================
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTex(canvas, rx = 1, ry = 1, isColor = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function heightCanvasToNormalCanvas(heightCanvas, strength = 2.4) {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const dst = img.data;

  const sample = (x, y) => {
    const xx = (x + w) % w;
    const yy = (y + h) % h;
    return src[(yy * w + xx) * 4] / 255.0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1), tc = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const ml = sample(x - 1, y),                           mr = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), bc = sample(x, y + 1), br = sample(x + 1, y + 1);
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const dz = 1.0;
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst[idx]     = Math.floor((-dx * inv * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.floor((-dy * inv * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.floor((dz * inv * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// ============================================================================
// HIGH-RES PROCEDURAL PBR TEXTURES (Albedo + Normal + Roughness)
// ============================================================================
function makeLeafTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(S * 0.5, S * 0.05);
  ctx.bezierCurveTo(S * 0.90, S * 0.28, S * 0.90, S * 0.74, S * 0.5, S * 0.95);
  ctx.bezierCurveTo(S * 0.10, S * 0.74, S * 0.10, S * 0.28, S * 0.5, S * 0.05);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#eef7e2');
  g.addColorStop(0.5, '#cde0bc');
  g.addColorStop(1, '#8fb07a');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = 'rgba(240, 255, 220, 0.55)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(S * 0.5, S * 0.93);
  ctx.lineTo(S * 0.5, S * 0.10);
  ctx.stroke();
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const y = S * (0.28 + i * 0.16);
    ctx.beginPath();
    ctx.moveTo(S * 0.5, y); ctx.lineTo(S * 0.77, y - S * 0.09);
    ctx.moveTo(S * 0.5, y); ctx.lineTo(S * 0.23, y - S * 0.09);
    ctx.stroke();
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRawConcretePBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d'), rctx = rgh.getContext('2d');

  ctx.fillStyle = '#9c978d'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#e0e0e0'; rctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 650; i++) {
    const x = rng() * S, y = rng() * S, r = 12 + rng() * 68;
    const s = Math.floor(110 + rng() * 76);
    const a = 0.035 + rng() * 0.09;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(${s},${s - 4},${s - 9},${a})`);
    g.addColorStop(1, `rgba(${s},${s - 4},${s - 9},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    const hs = Math.floor(85 + rng() * 90);
    hctx.fillStyle = `rgba(${hs},${hs},${hs},0.10)`;
    hctx.beginPath(); hctx.arc(x, y, r * 0.55, 0, Math.PI * 2); hctx.fill();
  }
  // Rain streaks from top coping
  for (let i = 0; i < 34; i++) {
    const x = rng() * S, len = 60 + rng() * 240;
    const g = ctx.createLinearGradient(x, 0, x, len);
    g.addColorStop(0, 'rgba(60, 56, 50, 0.26)');
    g.addColorStop(1, 'rgba(60, 56, 50, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 3 + rng() * 14, len);
  }
  // Rising damp & efflorescence + darker damp roughness near bottom
  const damp = ctx.createLinearGradient(0, S * 0.58, 0, S);
  damp.addColorStop(0, 'rgba(54,50,44,0)');
  damp.addColorStop(0.6, 'rgba(54,50,44,0.28)');
  damp.addColorStop(1, 'rgba(42,39,34,0.55)');
  ctx.fillStyle = damp; ctx.fillRect(0, S * 0.58, S, S * 0.42);

  const dampR = rctx.createLinearGradient(0, S * 0.65, 0, S);
  dampR.addColorStop(0, 'rgba(180,180,180,0)');
  dampR.addColorStop(1, 'rgba(155,155,155,0.6)');
  rctx.fillStyle = dampR; rctx.fillRect(0, S * 0.65, S, S * 0.35);

  // Corner AO baked into edges
  const aoL = ctx.createLinearGradient(0, 0, 54, 0);
  aoL.addColorStop(0, 'rgba(32,30,26,0.34)'); aoL.addColorStop(1, 'rgba(32,30,26,0)');
  ctx.fillStyle = aoL; ctx.fillRect(0, 0, 54, S);
  const aoR = ctx.createLinearGradient(S - 54, 0, S, 0);
  aoR.addColorStop(0, 'rgba(32,30,26,0)'); aoR.addColorStop(1, 'rgba(32,30,26,0.34)');
  ctx.fillStyle = aoR; ctx.fillRect(S - 54, 0, 54, S);

  for (let i = 0; i < 6500; i++) {
    const x = rng() * S, y = rng() * S, v = rng() > 0.5 ? 210 : 50;
    ctx.fillStyle = `rgba(${v},${v},${v},0.065)`; ctx.fillRect(x, y, 2, 2);
    hctx.fillStyle = `rgba(${v},${v},${v},0.22)`; hctx.fillRect(x, y, 2, 2);
  }
  const nrm = heightCanvasToNormalCanvas(hgt, 2.2);
  return { map: toTex(col, 1, 1, true), normalMap: toTex(nrm, 1, 1, false), roughnessMap: toTex(rgh, 1, 1, false) };
}

function makePlasterPBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d'), rctx = rgh.getContext('2d');

  ctx.fillStyle = '#dfd5c6'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d4d4d4'; rctx.fillRect(0, 0, S, S);

  // Subtle architectural limewash / Venetian plaster clouding
  for (let i = 0; i < 420; i++) {
    const x = rng() * S, y = rng() * S, r = 18 + rng() * 64;
    const d = Math.floor(204 + rng() * 26);
    ctx.fillStyle = `rgba(${d},${d - 9},${d - 20},0.055)`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    const rs = Math.floor(185 + rng() * 55);
    rctx.fillStyle = `rgba(${rs},${rs},${rs},0.08)`;
    rctx.beginPath(); rctx.arc(x, y, r, 0, Math.PI * 2); rctx.fill();
  }
  // Fine stucco sand relief for realistic sconce grazing light!
  for (let i = 0; i < 14000; i++) {
    const x = rng() * S, y = rng() * S, v = rng() > 0.5 ? 255 : 10;
    hctx.fillStyle = `rgba(${v},${v},${v},0.20)`; hctx.fillRect(x, y, 2, 2);
    ctx.fillStyle = `rgba(${v},${v},${v},0.022)`; ctx.fillRect(x, y, 2, 2);
  }
  const nrm = heightCanvasToNormalCanvas(hgt, 1.5);
  return { map: toTex(col, 2, 2, true), normalMap: toTex(nrm, 2, 2, false), roughnessMap: toTex(rgh, 2, 2, false) };
}

function makeTilePBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d'), rctx = rgh.getContext('2d');

  ctx.fillStyle = '#dad0c0'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#909090'; hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#9a9a9a'; rctx.fillRect(0, 0, S, S); // satin porcelain sheen!

  for (let i = 0; i < 240; i++) {
    const x = rng() * S, y = rng() * S, r = 24 + rng() * 82;
    const c = Math.floor(204 + rng() * 24);
    ctx.fillStyle = `rgba(${c},${c - 8},${c - 18},0.055)`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    const rs = Math.floor(130 + rng() * 60);
    rctx.fillStyle = `rgba(${rs},${rs},${rs},0.08)`;
    rctx.beginPath(); rctx.arc(x, y, r, 0, Math.PI * 2); rctx.fill();
  }
  // Delicate travertine mineral veins
  ctx.strokeStyle = 'rgba(176, 165, 148, 0.16)';
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 1 + rng() * 2.5;
    ctx.beginPath();
    let y0 = rng() * S;
    ctx.moveTo(0, y0);
    for (let x = 0; x <= S; x += 32) ctx.lineTo(x, y0 + Math.sin(x * 0.02 + i) * 14);
    ctx.stroke();
  }
  // Beveled porcelain edge
  ctx.strokeStyle = 'rgba(115, 108, 96, 0.32)'; ctx.lineWidth = 5; ctx.strokeRect(2, 2, S - 4, S - 4);
  hctx.strokeStyle = '#303030'; hctx.lineWidth = 8; hctx.strokeRect(4, 4, S - 8, S - 8);

  const nrm = heightCanvasToNormalCanvas(hgt, 1.3);
  return { map: toTex(col, 1, 1, true), normalMap: toTex(nrm, 1, 1, false), roughnessMap: toTex(rgh, 1, 1, false) };
}

function makeWoodPBR(base = '#ad6e3b', dark = '#653918') {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d'), rctx = rgh.getContext('2d');

  ctx.fillStyle = base; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#888888'; rctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 340; i++) {
    const y = rng() * S, h = 1 + rng() * 4.2;
    ctx.fillStyle = rng() > 0.35 ? dark : '#cc8f54';
    ctx.globalAlpha = 0.06 + rng() * 0.15;
    ctx.fillRect(0, y, S, h);

    hctx.fillStyle = rng() > 0.5 ? '#c4c4c4' : '#404040';
    hctx.globalAlpha = 0.18;
    hctx.fillRect(0, y, S, h);

    rctx.fillStyle = rng() > 0.5 ? '#a8a8a8' : '#6c6c6c';
    rctx.globalAlpha = 0.16;
    rctx.fillRect(0, y, S, h);
  }
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = dark;
  for (let i = 0; i < 28; i++) {
    const y0 = rng() * S;
    ctx.lineWidth = 1 + rng() * 2;
    ctx.beginPath();
    for (let x = 0; x <= S; x += 16) {
      const y = y0 + Math.sin(x * 0.024 + i) * 8;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1; hctx.globalAlpha = 1; rctx.globalAlpha = 1;
  const nrm = heightCanvasToNormalCanvas(hgt, 1.8);
  return { map: toTex(col, 1, 1, true), normalMap: toTex(nrm, 1, 1, false), roughnessMap: toTex(rgh, 1, 1, false) };
}

function makeBasaltPBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S), rgh = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d'), rctx = rgh.getContext('2d');

  ctx.fillStyle = '#262a2f'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#686868'; rctx.fillRect(0, 0, S, S); // honed satin stone!

  for (let i = 0; i < 6500; i++) {
    const x = rng() * S, y = rng() * S;
    const s = Math.floor(26 + rng() * 54);
    ctx.fillStyle = `rgba(${s},${s + 2},${s + 5},0.35)`; ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    const bv = Math.floor(45 + rng() * 155);
    hctx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`; hctx.fillRect(x, y, 2, 2);
    const rv = Math.floor(60 + rng() * 110);
    rctx.fillStyle = `rgba(${rv},${rv},${rv},0.22)`; rctx.fillRect(x, y, 3, 3);
  }
  // Architectural stone slab joints
  ctx.strokeStyle = 'rgba(10, 12, 14, 0.65)'; ctx.lineWidth = 3;
  hctx.strokeStyle = '#121212'; hctx.lineWidth = 5;
  for (let y = 128; y < S; y += 128) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
    hctx.beginPath(); hctx.moveTo(0, y); hctx.lineTo(S, y); hctx.stroke();
  }
  const nrm = heightCanvasToNormalCanvas(hgt, 2.2);
  return { map: toTex(col, 1, 2, true), normalMap: toTex(nrm, 1, 2, false), roughnessMap: toTex(rgh, 1, 2, false) };
}

function makePoolMosaicTex() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e4854'; ctx.fillRect(0, 0, S, S);
  const n = 16, step = S / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const h = 186 + (rng() - 0.5) * 10;
      const l = 22 + rng() * 10;
      ctx.fillStyle = `hsl(${h}, 64%, ${l}%)`;
      ctx.fillRect(x * step + 1.5, y * step + 1.5, step - 3, step - 3);
    }
  }
  return toTex(c, 3, 3, true);
}

function makeDirtPBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d');
  ctx.fillStyle = '#5a4d3c'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080'; hctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 420; i++) {
    const x = rng() * S, y = rng() * S, r = 6 + rng() * 34;
    const isWeed = rng() < 0.36;
    ctx.fillStyle = isWeed
      ? `rgba(${56 + Math.floor(rng() * 32)},${78 + Math.floor(rng() * 34)},${32 + Math.floor(rng() * 18)},0.28)`
      : `rgba(${68 + Math.floor(rng() * 38)},${56 + Math.floor(rng() * 28)},${42 + Math.floor(rng() * 22)},0.30)`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 8000; i++) {
    const x = rng() * S, y = rng() * S, v = rng() > 0.5 ? 210 : 25;
    hctx.fillStyle = `rgba(${v},${v},${v},0.32)`; hctx.fillRect(x, y, 2, 2);
  }
  return { map: toTex(col, 2, 2, true), normalMap: toTex(heightCanvasToNormalCanvas(hgt, 2.5), 2, 2, false) };
}

function makeTurfPBR() {
  const S = 512;
  const col = makeCanvas(S, S), hgt = makeCanvas(S, S);
  const ctx = col.getContext('2d'), hctx = hgt.getContext('2d');
  ctx.fillStyle = '#2d4b1b'; ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#555555'; hctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 16000; i++) {
    const x = rng() * S, y = rng() * S, len = 4 + rng() * 11, ang = (rng() - 0.5) * 1.4;
    const g = 74 + Math.floor(rng() * 76);
    ctx.strokeStyle = `rgb(${Math.floor(g * 0.54)},${g},${Math.floor(g * 0.24)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len); ctx.stroke();
    const bv = 115 + Math.floor(rng() * 140);
    hctx.fillStyle = `rgb(${bv},${bv},${bv})`; hctx.fillRect(x, y, 2, 3);
  }
  return { map: toTex(col, 3, 2, true), normalMap: toTex(heightCanvasToNormalCanvas(hgt, 2.2), 3, 2, false) };
}

function makeGlowSpriteTex(inner = 'rgba(255,212,135,0.92)', mid = 'rgba(255,165,70,0.34)') {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner); g.addColorStop(0.28, mid);
  g.addColorStop(0.68, 'rgba(255,140,45,0.05)'); g.addColorStop(1, 'rgba(255,130,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c, 1, 1, true);
}

function makeConeLightTex() {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, 18, 4, S / 2, S * 0.44, S * 0.48);
  g.addColorStop(0, 'rgba(255, 224, 155, 0.90)');
  g.addColorStop(0.32, 'rgba(255, 174, 82, 0.34)');
  g.addColorStop(0.70, 'rgba(255, 145, 50, 0.05)');
  g.addColorStop(1, 'rgba(255, 130, 35, 0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c, 1, 1, true);
}

function makeContactAOTex() {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.46)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTex(c, 1, 1, true);
}

// ============================================================================
// RENDERER, PMREM ENVIRONMENT & POST-PROCESSING PIPELINE
// ============================================================================
const W = 720, H = 1280;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, W / H, 0.05, 80);

// Physically-based PMREM reflections (gives steel, stone, porcelain, glass & water REAL reflections!)
const pmremGen = new THREE.PMREMGenerator(renderer);
const roomEnvRT = pmremGen.fromScene(new RoomEnvironment(), 0.04);
scene.environment = roomEnvRT.texture;
scene.environmentIntensity = 0.58;

// Physically-Based Atmospheric Scattering Sky (Three.js Sky addon!)
const sky = new Sky();
sky.scale.setScalar(60);
scene.add(sky);
const skyU = sky.material.uniforms;
skyU['turbidity'].value = 3.2;
skyU['rayleigh'].value = 1.65;
skyU['mieCoefficient'].value = 0.005;
skyU['mieDirectionalG'].value = 0.82;
const skySunVec = new THREE.Vector3();

// Post-Processing: RenderPass -> Subtle UnrealBloom -> Photographic Filmic Grade/Vignette/Grain -> OutputPass
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.45, 1.15);
composer.addPass(bloomPass);

const filmGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDusk: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDusk;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      // Subtle photographic S-curve micro-contrast
      vec3 c = col.rgb;
      c = mix(c, smoothstep(0.0, 1.0, c), 0.10);
      // Subtle warm highlights / cool shadows split-tone at dusk
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c += mix(vec3(-0.006, 0.0, 0.012), vec3(0.016, 0.006, -0.006), lum) * uDusk;
      // Gentle natural lens vignette
      float d = length((vUv - 0.5) * vec2(1.0, 1.25));
      c *= smoothstep(1.18, 0.36, d) * 0.18 + 0.82;
      // Ultra-fine organic camera sensor grain (prevents smooth CG banding)
      float g = (hash(vUv * vec2(720.0, 1280.0) + floor(uTime * 30.0)) - 0.5) * 0.018;
      gl_FragColor = vec4(max(c + g, 0.0), col.a);
    }
  `,
};
const filmGradePass = new ShaderPass(filmGradeShader);
composer.addPass(filmGradePass);
composer.addPass(new OutputPass());

// ============================================================================
// SHARED PBR MATERIALS (Normal + Roughness + Clearcoat)
// ============================================================================
const leafAlphaTex = makeLeafTexture();
const rawConcPBR = makeRawConcretePBR();
const plasterPBR = makePlasterPBR();
const tilePBR = makeTilePBR();
const cedarPBR = makeWoodPBR('#b4743f', '#6b3e1b');
const teakPBR = makeWoodPBR('#9e6437', '#5a3215');
const basaltPBR = makeBasaltPBR();
const dirtPBR = makeDirtPBR();
const turfPBR = makeTurfPBR();
const poolMosaicTex = makePoolMosaicTex();
const glowTex = makeGlowSpriteTex();
const cyanGlowTex = makeGlowSpriteTex('rgba(110,245,255,0.92)', 'rgba(30,210,225,0.34)');
const coneTex = makeConeLightTex();
const contactAOTex = makeContactAOTex();

const matRawConcrete = new THREE.MeshStandardMaterial({
  map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
  roughnessMap: rawConcPBR.roughnessMap, roughness: 0.94, metalness: 0.02,
});

const matRawScreed = new THREE.MeshStandardMaterial({
  map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.8, 0.8),
  color: '#9d9890', roughness: 0.92,
});

const plasterWaveUniforms = { uWaveY: { value: -1.0 }, uWavePhase: { value: 0.0 } };
const matPlasterWave = new THREE.MeshStandardMaterial({
  map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.42, 0.42),
  roughnessMap: plasterPBR.roughnessMap, roughness: 0.86, metalness: 0.0,
});
matPlasterWave.onBeforeCompile = (shader) => {
  shader.uniforms.uWaveY = plasterWaveUniforms.uWaveY;
  shader.uniforms.uWavePhase = plasterWaveUniforms.uWavePhase;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosWipe;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosWipe = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uWaveY;\nuniform float uWavePhase;\nvarying vec3 vWorldPosWipe;')
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
       float wave = 0.42 * sin(vWorldPosWipe.x * 1.95 + vWorldPosWipe.z * 1.35 + uWavePhase)
                  + 0.18 * sin(vWorldPosWipe.x * 4.1 - vWorldPosWipe.z * 2.7 - uWavePhase * 0.7);
       if (vWorldPosWipe.y > uWaveY + wave) discard;
      `
    );
};

// Porcelain tiles with subtle architectural satin sheen
const matTile = new THREE.MeshPhysicalMaterial({
  map: tilePBR.map, normalMap: tilePBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
  roughnessMap: tilePBR.roughnessMap, roughness: 0.56, metalness: 0.03, clearcoat: 0.08, clearcoatRoughness: 0.55,
});

const matSteel = new THREE.MeshStandardMaterial({ color: '#1e2126', roughness: 0.34, metalness: 0.78 });

const matTeak = new THREE.MeshPhysicalMaterial({
  map: teakPBR.map, normalMap: teakPBR.normalMap, normalScale: new THREE.Vector2(0.8, 0.8),
  roughnessMap: teakPBR.roughnessMap, roughness: 0.48, metalness: 0.04, clearcoat: 0.18, clearcoatRoughness: 0.42,
});

const matBasalt = new THREE.MeshPhysicalMaterial({
  map: basaltPBR.map, normalMap: basaltPBR.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
  roughnessMap: basaltPBR.roughnessMap, roughness: 0.38, metalness: 0.08, clearcoat: 0.22, clearcoatRoughness: 0.38,
});

const matCabinet = new THREE.MeshStandardMaterial({ color: '#565a60', roughness: 0.48, metalness: 0.12 });
const matMicrocement = new THREE.MeshStandardMaterial({
  map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
  color: '#b4aea4', roughness: 0.76,
});
const matDirt = new THREE.MeshStandardMaterial({
  map: dirtPBR.map, normalMap: dirtPBR.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.96,
});
const matTurf = new THREE.MeshStandardMaterial({
  map: turfPBR.map, normalMap: turfPBR.normalMap, normalScale: new THREE.Vector2(1.0, 1.0), roughness: 0.90,
});
const matSteppingStone = new THREE.MeshStandardMaterial({
  map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
  color: '#c7c2b9', roughness: 0.82,
});
const matCeramicPot = new THREE.MeshPhysicalMaterial({
  color: '#9c9488', roughness: 0.56, metalness: 0.04, clearcoat: 0.22, clearcoatRoughness: 0.4,
});
const matContactAO = new THREE.MeshBasicMaterial({
  map: contactAOTex, transparent: true, depthWrite: false, opacity: 0.72,
});

// ============================================================================
// LIGHTING RIG
// ============================================================================
const hemiLight = new THREE.HemisphereLight('#d6e8ff', '#8b7e6c', 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#fff5e4', 1.55);
sunLight.position.set(-4.2, 10.5, 4.4);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 26;
sunLight.shadow.camera.left = -5.5;
sunLight.shadow.camera.right = 5.5;
sunLight.shadow.camera.top = 7.0;
sunLight.shadow.camera.bottom = -4.5;
sunLight.shadow.bias = -0.0007;
sunLight.shadow.normalBias = 0.028;
sunLight.shadow.radius = 4;
scene.add(sunLight);

const bounceLight = new THREE.DirectionalLight('#c4d8f2', 0.40);
bounceLight.position.set(3.5, 4.5, 6.0);
scene.add(bounceLight);

// Calibrated Dusk Practical Lights
const spotLeftLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8);
spotLeftLight.position.set(-1.15, 2.75, -1.0);
scene.add(spotLeftLight);

const spotRightLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8);
spotRightLight.position.set(1.15, 2.75, -1.0);
scene.add(spotRightLight);

const shelfLedLight = new THREE.PointLight('#ffb156', 0, 2.7, 2.0);
shelfLedLight.position.set(0.42, 1.92, -2.28);
scene.add(shelfLedLight);

const pendantLight1 = new THREE.PointLight('#ff9d3b', 0, 4.4, 1.8);
pendantLight1.position.set(0.84, 1.84, 0.05);
scene.add(pendantLight1);

const pendantLight2 = new THREE.PointLight('#ff9d3b', 0, 4.4, 1.8);
pendantLight2.position.set(1.36, 1.84, 0.05);
scene.add(pendantLight2);

const sconceLight = new THREE.PointLight('#ffab4e', 0, 3.6, 1.9);
sconceLight.position.set(1.66, 1.86, 0.12);
scene.add(sconceLight);

const poolUnderLight = new THREE.PointLight('#2ee2ee', 0, 3.8, 1.8);
poolUnderLight.position.set(-0.88, 0.62, -1.65);
scene.add(poolUnderLight);

const plantUpLight = new THREE.PointLight('#ffb24c', 0, 3.2, 1.7);
plantUpLight.position.set(1.52, 0.38, 1.82);
scene.add(plantUpLight);

// ============================================================================
// 0. BASE ARCHITECTURE (RAW CONCRETE + PARAPET COPING + BACKGROUND TREE)
// ============================================================================
function addMesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], cast = true, recv = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.castShadow = cast;
  m.receiveShadow = recv;
  scene.add(m);
  return m;
}

addMesh(new THREE.BoxGeometry(3.84, 0.10, 3.64), matRawScreed, [0, 0.03, -0.9], [0, 0, 0], false, true);

const groutPlane = addMesh(
  new THREE.PlaneGeometry(3.78, 3.58),
  new THREE.MeshStandardMaterial({ color: '#6b665f', roughness: 0.95 }),
  [0, 0.0815, -0.9], [-Math.PI / 2, 0, 0], false, true
);
groutPlane.visible = false;

addMesh(new THREE.PlaneGeometry(4.4, 3.8), matDirt, [0, 0.002, 2.75], [-Math.PI / 2, 0, 0], false, true);

// Raw Concrete Walls + Parapet Top Coping Caps
addMesh(new THREE.BoxGeometry(3.96, 3.45, 0.16), matRawConcrete, [0, 1.725, -2.78]);
addMesh(new THREE.BoxGeometry(0.16, 4.9, 7.6), matRawConcrete, [-1.98, 2.45, 1.0]);
addMesh(new THREE.BoxGeometry(0.16, 5.0, 7.6), matRawConcrete, [1.98, 2.50, 1.0]);
// Subtle top concrete coping ledge on back wall
addMesh(new RoundedBoxGeometry(3.96, 0.07, 0.22, 2, 0.012), matRawConcrete, [0, 3.46, -2.78]);

// Plaster Wave Overlay Walls
addMesh(new THREE.PlaneGeometry(3.82, 3.44), matPlasterWave, [0, 1.72, -2.685], [0, 0, 0], false, true);
addMesh(new THREE.PlaneGeometry(7.4, 4.85), matPlasterWave, [-1.885, 2.42, 1.0], [0, Math.PI / 2, 0], false, true);
addMesh(new THREE.PlaneGeometry(7.4, 4.95), matPlasterWave, [1.885, 2.47, 1.0], [0, -Math.PI / 2, 0], false, true);

// Curved 3D Botanical Leaf Geometry (for tree, shelf vines & herbs — no flat cards!)
function makeCurvedLeafGeo(w, h) {
  const g = new THREE.PlaneGeometry(w, h, 2, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const u = (y + h * 0.5) / h;
    // Slight midrib fold + gentle arch
    p.setZ(i, -Math.pow(u - 0.35, 2) * h * 0.25 + Math.abs(x) * 0.18);
  }
  g.computeVertexNormals();
  return g;
}

// Background Tree Crown peeking over back-left wall
{
  const treeGroup = new THREE.Group();
  treeGroup.position.set(-0.92, 3.55, -3.55);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3d30', roughness: 0.95 });
  const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.085, 1.9, 7), trunkMat);
  b1.position.set(0, -0.25, 0); b1.rotation.z = -0.18;
  treeGroup.add(b1);

  const leafGeo = makeCurvedLeafGeo(0.28, 0.28);
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafAlphaTex, alphaTest: 0.45, color: '#5c7f3b', roughness: 0.55, side: THREE.DoubleSide,
  });
  const count = 520;
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
  const dummy = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const theta = rng() * Math.PI * 2, phi = Math.acos(2 * rng() - 1);
    const rad = Math.pow(rng(), 0.45) * 1.25;
    dummy.position.set(
      Math.sin(phi) * Math.cos(theta) * rad * 1.3,
      Math.cos(phi) * rad * 0.9 + 0.55,
      Math.sin(phi) * Math.sin(theta) * rad * 0.9
    );
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    const s = 0.7 + rng() * 0.9;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    c.setHSL(0.24 + (rng() - 0.5) * 0.05, 0.40 + rng() * 0.15, 0.26 + rng() * 0.18);
    leaves.setColorAt(i, c);
  }
  leaves.instanceMatrix.needsUpdate = true;
  leaves.instanceColor.needsUpdate = true;
  treeGroup.add(leaves);
  scene.add(treeGroup);
}

// ============================================================================
// BEAT 1: 16 BEVELED PORCELAIN FLOOR TILES (0.04s – 1.35s)
// ============================================================================
const tiles = [];
{
  const cols = 4, rows = 4;
  const tw = 3.74 / cols, td = 3.54 / rows;
  const geo = new RoundedBoxGeometry(tw - 0.010, 0.024, td - 0.010, 2, 0.004);
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const m = new THREE.Mesh(geo, matTile);
      m.position.set(-1.87 + tw * (c + 0.5), 0.092, -2.67 + td * (r + 0.5));
      m.receiveShadow = true;
      m.visible = false;
      scene.add(m);
      tiles.push({ mesh: m, baseY: 0.092, tStart: 0.04 + idx * 0.078 });
      idx++;
    }
  }
}

// ============================================================================
// BEAT 3: BEVELED MATTE BLACK STEEL PERGOLA FRAME (2.85s – 3.30s)
// ============================================================================
const steelBeams = [];
{
  const frontGirder = addMesh(new RoundedBoxGeometry(3.84, 0.19, 0.12, 2, 0.008), matSteel, [0, 2.95, 0.72]);
  steelBeams.push({ mesh: frontGirder, baseY: 2.95, tStart: 2.86 });
  const backLedger = addMesh(new RoundedBoxGeometry(3.84, 0.12, 0.08, 2, 0.006), matSteel, [0, 2.74, -2.64]);
  steelBeams.push({ mesh: backLedger, baseY: 2.74, tStart: 2.94 });
  for (let i = 0; i < 5; i++) {
    const x = -1.82 + i * 0.91;
    const rafter = addMesh(new RoundedBoxGeometry(0.065, 0.11, 3.42, 2, 0.006), matSteel, [x, 2.84, -0.96], [0.058, 0, 0]);
    steelBeams.push({ mesh: rafter, baseY: 2.84, tStart: 3.00 + i * 0.055 });
  }
  steelBeams.forEach((b) => (b.mesh.visible = false));
}

// ============================================================================
// BEAT 4: 16 TONALLY-VARIED CEDAR SLATS + SOLID ROOF + 2 SPOTS (3.30s – 4.35s)
// ============================================================================
const ceilingSlats = [];
const roofBacking = addMesh(
  new THREE.BoxGeometry(3.84, 0.03, 3.36),
  new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.9 }),
  [0, 3.03, -0.96], [0.058, 0, 0], true, false
);
roofBacking.visible = false;

{
  const nSlats = 16;
  const z0 = -2.56, z1 = 0.62;
  const slatGeo = new RoundedBoxGeometry(3.78, 0.038, (z1 - z0) / nSlats - 0.011, 2, 0.004);
  for (let i = 0; i < nSlats; i++) {
    const u = i / (nSlats - 1);
    const z = lerp(z0, z1, u);
    const y = lerp(2.81, 3.00, u);
    // Natural timber tonal variation per plank!
    const plankMat = new THREE.MeshPhysicalMaterial({
      map: cedarPBR.map, normalMap: cedarPBR.normalMap, normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: cedarPBR.roughnessMap, roughness: 0.56, metalness: 0.03,
      color: new THREE.Color().setHSL(0.075 + (rng() - 0.5) * 0.012, 0.45, 0.88 + (rng() - 0.5) * 0.18),
    });
    const m = addMesh(slatGeo, plankMat, [0, y, z], [0.058, 0, 0], false, true);
    m.visible = false;
    ceilingSlats.push({ mesh: m, baseY: y, tStart: 3.30 + i * 0.054 });
  }
}

const spotCans = [];
const spotLensMats = [];
{
  const canGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.11, 20);
  const lensGeo = new THREE.CircleGeometry(0.044, 18);
  [[-1.18, 2.86, -1.05, 4.22], [1.18, 2.86, -1.05, 4.30]].forEach(([x, y, z, tStart]) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.add(new THREE.Mesh(canGeo, matSteel));
    const lMat = new THREE.MeshBasicMaterial({ color: '#332920' });
    spotLensMats.push(lMat);
    const lens = new THREE.Mesh(lensGeo, lMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.y = -0.056;
    g.add(lens);
    g.visible = false;
    scene.add(g);
    spotCans.push({ mesh: g, baseY: y, tStart });
  });
}

// ============================================================================
// BEAT 5: PLUNGE POOL, BASALT WATERFALL, FRESNEL WATER & TEAK DECK (4.35s – 5.80s)
// ============================================================================
const poolShellGroup = new THREE.Group();
const poolWaterGroup = new THREE.Group();
const deckPlanks = [];
let waterMesh, waterfallMesh, mistPoints, waterUniforms, poolUnderGlowMat;

{
  // Beveled microcement pool basin (zero Z-fighting)
  const frontWall = new THREE.Mesh(new RoundedBoxGeometry(2.12, 0.62, 0.16, 2, 0.008), matMicrocement);
  frontWall.position.set(-0.81, 0.41, -0.76);
  frontWall.castShadow = frontWall.receiveShadow = true;
  poolShellGroup.add(frontWall);

  const rightWall = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.62, 1.82, 2, 0.008), matMicrocement);
  rightWall.position.set(0.17, 0.41, -1.755);
  rightWall.castShadow = rightWall.receiveShadow = true;
  poolShellGroup.add(rightWall);

  // Honed dark basalt stone coping rim
  const copingFront = new THREE.Mesh(new RoundedBoxGeometry(2.16, 0.058, 0.22, 2, 0.008), matBasalt);
  copingFront.position.set(-0.81, 0.735, -0.76);
  copingFront.castShadow = copingFront.receiveShadow = true;
  poolShellGroup.add(copingFront);

  const copingRight = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.058, 1.82, 2, 0.008), matBasalt);
  copingRight.position.set(0.17, 0.735, -1.78);
  copingRight.castShadow = copingRight.receiveShadow = true;
  poolShellGroup.add(copingRight);

  // Submerged mosaic tile pool interior (visible through translucent water!)
  const mosaicMat = new THREE.MeshStandardMaterial({ map: poolMosaicTex, roughness: 0.30, metalness: 0.05 });
  const linerFloor = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.05, 1.82), mosaicMat);
  linerFloor.position.set(-0.88, 0.14, -1.72);
  poolShellGroup.add(linerFloor);

  // Vertical Dark Basalt Waterfall Feature Column
  const wfCol = new THREE.Mesh(new RoundedBoxGeometry(0.86, 1.66, 0.34, 2, 0.010), matBasalt);
  wfCol.position.set(-1.42, 1.48, -2.50);
  wfCol.castShadow = wfCol.receiveShadow = true;
  poolShellGroup.add(wfCol);

  // Brushed stainless steel waterfall spout lip (reflects PMREM HDRI!)
  const spoutMat = new THREE.MeshStandardMaterial({ color: '#d8dde3', metalness: 0.94, roughness: 0.16 });
  const spout = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.048, 0.20, 2, 0.006), spoutMat);
  spout.position.set(-1.42, 1.56, -2.27);
  spout.castShadow = true;
  poolShellGroup.add(spout);

  // Matte Charcoal Built-in Cabinet with individual beveled drawer fronts!
  const cabBody = new THREE.Mesh(new RoundedBoxGeometry(1.58, 0.56, 1.84, 2, 0.006), matCabinet);
  cabBody.position.set(1.06, 0.38, -1.75);
  cabBody.castShadow = cabBody.receiveShadow = true;
  poolShellGroup.add(cabBody);

  for (let i = 0; i < 3; i++) {
    const door = new THREE.Mesh(new RoundedBoxGeometry(0.49, 0.52, 0.022, 2, 0.005), matCabinet);
    door.position.set(0.55 + i * 0.51, 0.38, -0.82);
    door.castShadow = door.receiveShadow = true;
    poolShellGroup.add(door);
  }

  // Contact AO shadow strip at base of pool & cabinet
  const baseAO = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.55), matContactAO);
  baseAO.rotation.x = -Math.PI / 2;
  baseAO.position.set(0.0, 0.105, -0.62);
  poolShellGroup.add(baseAO);

  poolShellGroup.visible = false;
  scene.add(poolShellGroup);

  // Photorealistic Fresnel + Animated Caustics Plunge Pool Water Shader
  waterUniforms = {
    uTime: { value: 0 },
    uGlow: { value: 0 },
  };
  const waterGeo = new THREE.PlaneGeometry(1.94, 1.82, 48, 48);
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: waterUniforms,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNorm;
      void main() {
        vUv = uv;
        vec3 p = position;
        vec2 wfPos = vec2(0.24, 0.80);
        float d = length((uv - wfPos) * vec2(2.0, 2.0));
        float r1 = sin(d * 20.0 - uTime * 6.2) * exp(-d * 1.4) * 0.011;
        float r2 = sin(p.x * 11.0 + uTime * 3.2) * cos(p.y * 9.5 - uTime * 2.5) * 0.005;
        float r3 = sin((p.x + p.y) * 18.0 - uTime * 4.4) * 0.0025;
        p.z += r1 + r2 + r3;
        // Analytical normal perturbation for realistic Fresnel specular
        float dx = cos(p.x * 11.0 + uTime * 3.2) * 0.14 + cos(d * 20.0 - uTime * 6.2) * exp(-d * 1.4) * 0.22;
        float dy = -sin(p.y * 9.5 - uTime * 2.5) * 0.14 + cos(d * 20.0 - uTime * 6.2) * exp(-d * 1.4) * 0.22;
        vec3 nLocal = normalize(vec3(-dx, -dy, 1.0));
        vNorm = normalize(mat3(modelMatrix) * nLocal);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uGlow;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNorm;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vNorm);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

        // Dual-layer animated underwater caustic web
        float c1 = sin(vUv.x * 28.0 + sin(vUv.y * 16.0 + uTime * 2.1) * 1.3 + uTime * 1.8);
        float c2 = cos(vUv.y * 26.0 - sin(vUv.x * 18.0 - uTime * 1.9) * 1.2 - uTime * 2.3);
        float caustic = pow(clamp((c1 * c2) * 0.5 + 0.5, 0.0, 1.0), 2.4);

        vec3 deepCol = mix(vec3(0.05, 0.34, 0.42), vec3(0.03, 0.52, 0.62), uGlow);
        vec3 brightCol = mix(vec3(0.24, 0.72, 0.78), vec3(0.32, 0.95, 1.0), uGlow);
        float edgeGlow = smoothstep(0.24, 0.0, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
        vec3 waterCol = mix(deepCol, brightCol, caustic * 0.55 + edgeGlow * 0.34 * uGlow);

        // Specular reflection of warm pergola & sky
        vec3 L = normalize(vec3(0.3, 1.0, 0.4));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0);
        vec3 reflCol = mix(vec3(0.65, 0.80, 0.94), vec3(0.95, 0.65, 0.38), uGlow * 0.55);
        waterCol = mix(waterCol, reflCol, clamp(fresnel * 0.52, 0.0, 0.62));
        waterCol += vec3(0.95, 0.99, 1.0) * spec * (0.45 + 0.35 * uGlow);

        // Aerated white foam splash under waterfall
        float wfDist = length((vUv - vec2(0.24, 0.80)) * vec2(1.4, 2.2));
        float foam = smoothstep(0.25, 0.04, wfDist) * (0.68 + 0.32 * sin(uTime * 14.0 + wfDist * 28.0));
        waterCol = mix(waterCol, vec3(0.94, 0.99, 1.0), foam * 0.82);

        gl_FragColor = vec4(waterCol, clamp(0.76 + fresnel * 0.22 + foam * 0.2, 0.74, 0.96));
      }
    `,
  });
  waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(-0.88, 0.65, -1.72);
  poolWaterGroup.add(waterMesh);

  // Smooth vertical flowing waterfall curtain
  const wfCurveGeo = new THREE.PlaneGeometry(0.44, 0.94, 10, 20);
  const posAttr = wfCurveGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const u = clamp((0.47 - y) / 0.94);
    posAttr.setZ(i, Math.pow(u, 0.65) * 0.22);
  }
  wfCurveGeo.computeVertexNormals();
  const wfMat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: waterUniforms.uTime, uGlow: waterUniforms.uGlow },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform float uGlow; varying vec2 vUv;
      void main() {
        float flowY = vUv.y * 5.5 + uTime * 10.0;
        float s1 = sin(vUv.x * 38.0 + sin(flowY * 0.8) * 1.4) * 0.5 + 0.5;
        float s2 = sin(vUv.x * 78.0 - flowY * 1.3) * 0.5 + 0.5;
        float streak = mix(s1, s2, 0.44);
        float bottomFoam = smoothstep(0.28, 0.0, vUv.y) * 0.6;
        vec3 col = mix(vec3(0.70, 0.92, 0.96), vec3(0.98, 1.0, 1.0), streak * 0.66 + bottomFoam);
        col += vec3(0.08, 0.34, 0.40) * uGlow;
        float edgeMask = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        gl_FragColor = vec4(col, clamp((0.46 + 0.38 * streak + bottomFoam * 0.32) * edgeMask, 0.0, 0.92));
      }
    `,
  });
  waterfallMesh = new THREE.Mesh(wfCurveGeo, wfMat);
  waterfallMesh.position.set(-1.42, 1.10, -2.20);
  poolWaterGroup.add(waterfallMesh);

  // Subtle animated splash mist droplets at waterfall impact
  const mistCount = 48;
  const mistPos = new Float32Array(mistCount * 3);
  for (let i = 0; i < mistCount; i++) {
    mistPos[i * 3] = -1.42 + (rng() - 0.5) * 0.44;
    mistPos[i * 3 + 1] = 0.67 + rng() * 0.14;
    mistPos[i * 3 + 2] = -2.02 + (rng() - 0.5) * 0.18;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  mistPoints = new THREE.Points(
    mistGeo,
    new THREE.PointsMaterial({ color: '#e8fbff', size: 0.022, transparent: true, opacity: 0.55, depthWrite: false })
  );
  poolWaterGroup.add(mistPoints);

  poolUnderGlowMat = new THREE.SpriteMaterial({
    map: cyanGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
  });
  const poolGlowSprite = new THREE.Sprite(poolUnderGlowMat);
  poolGlowSprite.position.set(-0.88, 0.72, -1.65);
  poolGlowSprite.scale.set(2.0, 1.25, 1);
  poolWaterGroup.add(poolGlowSprite);

  poolWaterGroup.visible = false;
  scene.add(poolWaterGroup);

  // 7 Beveled Teak Sun-Deck Planks + Folded Cream Linen Pool Towel
  const nPlanks = 7, pw = 1.60 / nPlanks;
  const plankGeo = new RoundedBoxGeometry(pw - 0.012, 0.046, 1.88, 2, 0.005);
  for (let i = 0; i < nPlanks; i++) {
    const m = addMesh(plankGeo, matTeak, [0.27 + pw * (i + 0.5), 0.685, -1.74], [0, 0, 0], true, true);
    m.visible = false;
    deckPlanks.push({ mesh: m, baseY: 0.685, tStart: 5.26 + i * 0.07 });
  }
}

// ============================================================================
// BEAT 6: BEVELED TEAK & STEEL BAR TABLE + 3 STOOLS + CONTACT AO (5.80s – 6.80s)
// ============================================================================
const tableGroup = new THREE.Group();
const stools = [];
{
  tableGroup.position.set(1.08, 0.10, 0.05);
  const topMesh = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.074, 0.58, 3, 0.008), matTeak);
  topMesh.position.set(0, 0.96, 0);
  topMesh.castShadow = topMesh.receiveShadow = true;
  tableGroup.add(topMesh);

  const legGeo = new RoundedBoxGeometry(0.048, 0.94, 0.048, 2, 0.005);
  [[-0.54, -0.24], [0.54, -0.24], [-0.54, 0.24], [0.54, 0.24]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(legGeo, matSteel);
    leg.position.set(lx, 0.47, lz);
    leg.castShadow = true;
    tableGroup.add(leg);
  });
  [-0.54, 0.54].forEach((lx) => {
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.04, 0.52, 2, 0.005), matSteel);
    bar.position.set(lx, 0.04, 0);
    tableGroup.add(bar);
  });
  const tblAO = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.85), matContactAO);
  tblAO.rotation.x = -Math.PI / 2;
  tblAO.position.set(0, 0.005, 0);
  tableGroup.add(tblAO);

  tableGroup.visible = false;
  scene.add(tableGroup);

  const stoolPositions = [
    { x: 0.72, z: 0.28, tStart: 6.26 },
    { x: 1.28, z: 0.30, tStart: 6.44 },
    { x: 1.02, z: -0.18, tStart: 6.60 },
  ];
  const seatGeo = new THREE.CylinderGeometry(0.185, 0.182, 0.046, 28);
  const sLegGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.68, 10);
  const ringGeo = new THREE.TorusGeometry(0.145, 0.011, 10, 24);

  stoolPositions.forEach((sp) => {
    const sg = new THREE.Group();
    sg.position.set(sp.x, 0.10, sp.z);
    const seat = new THREE.Mesh(seatGeo, matTeak);
    seat.position.y = 0.68;
    seat.castShadow = seat.receiveShadow = true;
    sg.add(seat);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(sLegGeo, matSteel);
      leg.position.set(Math.cos(a) * 0.135, 0.34, Math.sin(a) * 0.135);
      leg.rotation.z = Math.cos(a) * 0.07;
      leg.rotation.x = -Math.sin(a) * 0.07;
      leg.castShadow = true;
      sg.add(leg);
    }
    const ring = new THREE.Mesh(ringGeo, matSteel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.22;
    sg.add(ring);
    const sAO = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), matContactAO);
    sAO.rotation.x = -Math.PI / 2;
    sAO.position.y = 0.005;
    sg.add(sAO);
    sg.visible = false;
    scene.add(sg);
    stools.push({ mesh: sg, targetX: sp.x, tStart: sp.tStart });
  });
}

// ============================================================================
// BEAT 7: UNROLLING TURF ROLLS + 32,500 TAPERED CURVED GRASS BLADES!
// ============================================================================
const turfPlane = addMesh(new THREE.PlaneGeometry(3.84, 2.55), matTurf, [0, 0.012, 2.18], [-Math.PI / 2, 0, 0], false, true);
turfPlane.visible = false;

const rollGeo = new THREE.CylinderGeometry(0.17, 0.17, 1.72, 24);
rollGeo.rotateZ(Math.PI / 2);
const grassRollLeft = addMesh(rollGeo, matTurf, [-0.92, 0.17, 0.96], [0, 0, 0], true, true);
const grassRollRight = addMesh(rollGeo, matTurf, [0.92, 0.17, 0.96], [0, 0, 0], true, true);
grassRollLeft.visible = false;
grassRollRight.visible = false;

// Custom 5-Blade Tapered Curved Grass Tuft Geometry with Root-to-Tip Vertex Color AO!
function makeGrassTuftGeometry() {
  const positions = [];
  const colors = [];
  const normals = [];
  const rootCol = new THREE.Color('#233b14');
  const midCol = new THREE.Color('#477526');
  const tipCol = new THREE.Color('#70a63a');

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + (b * 0.47);
    const ox = Math.cos(ang) * 0.014;
    const oz = Math.sin(ang) * 0.014;
    const w = 0.0065;
    const h = 0.068 + (b % 3) * 0.016;
    const lean = 0.022 + (b % 2) * 0.012;
    const lx = Math.cos(ang) * lean, lz = Math.sin(ang) * lean;
    const px = -Math.sin(ang) * w, pz = Math.cos(ang) * w;

    // 2 segments per blade: bottom quad (2 tris) + pointed tip triangle
    const p0L = [ox - px, 0, oz - pz], p0R = [ox + px, 0, oz + pz];
    const p1L = [ox + lx * 0.45 - px * 0.55, h * 0.52, oz + lz * 0.45 - pz * 0.55];
    const p1R = [ox + lx * 0.45 + px * 0.55, h * 0.52, oz + lz * 0.45 + pz * 0.55];
    const p2T = [ox + lx, h, oz + lz];

    const pushTri = (a, cA, bPt, cB, cPt, cC) => {
      positions.push(...a, ...bPt, ...cPt);
      colors.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    };
    pushTri(p0L, rootCol, p0R, rootCol, p1R, midCol);
    pushTri(p0L, rootCol, p1R, midCol, p1L, midCol);
    pushTri(p1L, midCol, p1R, midCol, p2T, tipCol);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

const grassTuftsCount = 6200; // 6,200 tufts * 5 blades = 31,000 individual tapered grass blades!
const grassTuftsData = [];
let grassBladesMesh;
{
  const tuftGeo = makeGrassTuftGeometry();
  const bladeMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.78, side: THREE.DoubleSide,
  });
  grassBladesMesh = new THREE.InstancedMesh(tuftGeo, bladeMat, grassTuftsCount);
  const c = new THREE.Color();
  const stoneZones = [[-0.86, 1.34], [-0.82, 1.98], [-0.78, 2.62]];
  for (let i = 0; i < grassTuftsCount; i++) {
    let x = -1.78 + rng() * 3.56;
    let z = 0.94 + rng() * 2.44;
    if (x < -1.56 || stoneZones.some(([sx, sz]) => Math.abs(x - sx) < 0.29 && Math.abs(z - sz) < 0.27)) {
      x = 0.05 + rng() * 1.72;
    }
    grassTuftsData.push({ x, z, rotY: rng() * Math.PI * 2, s: 0.72 + rng() * 0.58 });
    c.setHSL(0.25 + (rng() - 0.5) * 0.03, 0.14, 0.85 + rng() * 0.28);
    grassBladesMesh.setColorAt(i, c);
  }
  grassBladesMesh.instanceColor.needsUpdate = true;
  grassBladesMesh.visible = false;
  scene.add(grassBladesMesh);
}

// ============================================================================
// BEAT 8: BEVELED STEPPING STONES + 3D RIVER PEBBLES + SHELF + BOTANICALS
// ============================================================================
const steppingStones = [];
{
  const stoneGeo = new RoundedBoxGeometry(0.50, 0.048, 0.44, 2, 0.008);
  [[-0.86, 1.34, 7.82], [-0.82, 1.98, 7.96], [-0.78, 2.62, 8.10]].forEach(([x, z, tStart]) => {
    const m = addMesh(stoneGeo, matSteppingStone, [x, 0.034, z], [0, (rng() - 0.5) * 0.04, 0], true, true);
    m.visible = false;
    steppingStones.push({ mesh: m, baseY: 0.034, tStart });
  });
}

// Real 3D Instanced White River Pebbles + Matte Black Steel Garden Edging!
const pebbleGroup = new THREE.Group();
{
  const edging = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.045, 2.48), matSteel);
  edging.position.set(-1.60, 0.024, 2.14);
  pebbleGroup.add(edging);

  const bed = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.016, 2.48),
    new THREE.MeshStandardMaterial({ color: '#c4beb2', roughness: 0.95 })
  );
  bed.position.set(-1.75, 0.012, 2.14);
  pebbleGroup.add(bed);

  const pebGeo = new THREE.IcosahedronGeometry(0.024, 1);
  const pebMat = new THREE.MeshStandardMaterial({ color: '#e6e1d8', roughness: 0.62 });
  const pebbles = new THREE.InstancedMesh(pebGeo, pebMat, 340);
  const dummy = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < 340; i++) {
    dummy.position.set(-1.86 + rng() * 0.24, 0.024 + rng() * 0.01, 0.94 + rng() * 2.40);
    dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    dummy.scale.set(0.8 + rng() * 0.7, 0.45 + rng() * 0.3, 0.7 + rng() * 0.7);
    dummy.updateMatrix();
    pebbles.setMatrixAt(i, dummy.matrix);
    const v = 0.78 + rng() * 0.20;
    c.setRGB(v, v * 0.98, v * 0.94);
    pebbles.setColorAt(i, c);
  }
  pebbles.instanceMatrix.needsUpdate = true;
  pebbles.instanceColor.needsUpdate = true;
  pebbleGroup.add(pebbles);
  pebbleGroup.visible = false;
  scene.add(pebbleGroup);
}

// Floating Shelf + Under-Shelf LED + Curved Botanical Trailing Vines
const shelfGroup = new THREE.Group();
let ledStripMat;
{
  const board = new THREE.Mesh(new RoundedBoxGeometry(2.15, 0.048, 0.34, 2, 0.006), matTeak);
  board.position.set(0.42, 2.04, -2.50);
  board.castShadow = board.receiveShadow = true;
  shelfGroup.add(board);

  [-0.62, 1.46].forEach((x) => {
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.78, 0.028), matSteel);
    rod.position.set(x, 2.42, -2.35);
    shelfGroup.add(rod);
  });

  ledStripMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
  const ledBar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.018, 0.022), ledStripMat);
  ledBar.position.set(0.42, 2.01, -2.58);
  shelfGroup.add(ledBar);

  const potGeo = new THREE.CylinderGeometry(0.11, 0.085, 0.18, 20);
  const potXs = [-0.42, 0.02, 0.48, 0.96, 1.34];
  const stemMat = new THREE.MeshStandardMaterial({ color: '#2b4a1e', roughness: 0.75 });
  const soilMat = new THREE.MeshStandardMaterial({ color: '#2b221a', roughness: 0.98 });

  potXs.forEach((px, idx) => {
    const pot = new THREE.Mesh(potGeo, idx % 2 === 0 ? matCeramicPot : matBasalt);
    pot.position.set(px, 2.15, -2.48);
    pot.castShadow = true;
    shelfGroup.add(pot);
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.10, 14), soilMat);
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(px, 2.238, -2.48);
    shelfGroup.add(soil);
    for (let s = 0; s < 3; s++) {
      const h = 0.28 + rng() * 0.34;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.003, h, 5), stemMat);
      stem.position.set(px + (s - 1) * 0.08, 2.16 - h * 0.5, -2.32 + rng() * 0.04);
      stem.rotation.z = (rng() - 0.5) * 0.14;
      shelfGroup.add(stem);
    }
  });

  const vineLeafGeo = makeCurvedLeafGeo(0.13, 0.13);
  const vineLeafMat = new THREE.MeshStandardMaterial({
    map: leafAlphaTex, alphaTest: 0.45, color: '#4d7e34', roughness: 0.42, side: THREE.DoubleSide,
  });
  const vineCount = 310;
  const vines = new THREE.InstancedMesh(vineLeafGeo, vineLeafMat, vineCount);
  const dummy = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < vineCount; i++) {
    const potX = potXs[i % potXs.length];
    const isTrailing = i % 3 === 0;
    const drop = isTrailing ? rng() * 0.54 : -0.04 - rng() * 0.24;
    dummy.position.set(
      potX + (rng() - 0.5) * 0.30,
      2.22 - drop,
      -2.44 + (isTrailing ? 0.13 + rng() * 0.08 : (rng() - 0.5) * 0.20)
    );
    dummy.rotation.set((rng() - 0.5) * 1.3, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
    const s = 0.70 + rng() * 0.72;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    vines.setMatrixAt(i, dummy.matrix);
    c.setHSL(0.27 + (rng() - 0.5) * 0.05, 0.46 + rng() * 0.14, 0.26 + rng() * 0.18);
    vines.setColorAt(i, c);
  }
  vines.instanceMatrix.needsUpdate = true;
  vines.instanceColor.needsUpdate = true;
  shelfGroup.add(vines);

  shelfGroup.visible = false;
  scene.add(shelfGroup);
}

// Tabletop Ceramic Planter Bowl + Botanical Herbs + Frosted Glasses (Shot 3 Hero!)
const tabletopProps = new THREE.Group();
{
  tabletopProps.position.set(1.08, 1.095, 0.05);
  const bowl = new THREE.Mesh(
    new THREE.SphereGeometry(0.165, 26, 16, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56),
    matCeramicPot
  );
  bowl.position.y = 0.10;
  bowl.scale.set(1.0, 0.72, 1.0);
  bowl.castShadow = bowl.receiveShadow = true;
  tabletopProps.add(bowl);

  const herbGeo = makeCurvedLeafGeo(0.082, 0.082);
  const herbMat = new THREE.MeshStandardMaterial({
    map: leafAlphaTex, alphaTest: 0.45, color: '#5c8d3e', roughness: 0.44, side: THREE.DoubleSide,
  });
  const herbs = new THREE.InstancedMesh(herbGeo, herbMat, 155);
  const dummy = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < 155; i++) {
    const a = rng() * Math.PI * 2, r = Math.pow(rng(), 0.58) * 0.155;
    dummy.position.set(Math.cos(a) * r, 0.11 + rng() * 0.13, Math.sin(a) * r);
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
    const s = 0.75 + rng() * 0.72;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    herbs.setMatrixAt(i, dummy.matrix);
    c.setHSL(0.26 + (rng() - 0.5) * 0.04, 0.44 + rng() * 0.14, 0.30 + rng() * 0.16);
    herbs.setColorAt(i, c);
  }
  herbs.instanceMatrix.needsUpdate = true;
  herbs.instanceColor.needsUpdate = true;
  tabletopProps.add(herbs);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#eef6f8', roughness: 0.10, metalness: 0.05, transmission: 0.65, transparent: true, opacity: 0.72, ior: 1.48,
  });
  [-0.36, -0.25].forEach((gx, idx) => {
    const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.095, 18), glassMat);
    gl.position.set(gx, 0.05, idx === 0 ? 0.12 : 0.04);
    tabletopProps.add(gl);
  });

  // Folded cream linen towel resting on teak sun-deck
  const towelMat = new THREE.MeshStandardMaterial({ color: '#e6dfd3', roughness: 0.92 });
  const towel = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.055, 0.30, 3, 0.018), towelMat);
  towel.position.set(0.22, -0.35, -1.65);
  towel.rotation.y = 0.18;
  towel.castShadow = true;
  tabletopProps.add(towel);

  tabletopProps.visible = false;
  scene.add(tabletopProps);
}

// Foreground-Right Tall Tropical Strelitzia Plant
const tropicalPlantGroup = new THREE.Group();
{
  tropicalPlantGroup.position.set(1.55, 0.02, 1.85);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.36, 20), matBasalt);
  pot.position.y = 0.18;
  pot.castShadow = true;
  tropicalPlantGroup.add(pot);

  const leafMat = new THREE.MeshPhysicalMaterial({
    color: '#427b2a', roughness: 0.36, clearcoat: 0.25, clearcoatRoughness: 0.4, side: THREE.DoubleSide,
  });
  const stemMat = new THREE.MeshStandardMaterial({ color: '#335d20', roughness: 0.65 });
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2 + 0.35;
    const h = 0.65 + (i % 3) * 0.24;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, h, 8), stemMat);
    stem.position.set(Math.cos(ang) * 0.08, 0.34 + h * 0.42, Math.sin(ang) * 0.08);
    stem.rotation.z = -Math.cos(ang) * 0.35;
    stem.rotation.x = Math.sin(ang) * 0.35;
    tropicalPlantGroup.add(stem);

    const lGeo = new THREE.PlaneGeometry(0.24, 0.48, 4, 8);
    const lp = lGeo.attributes.position;
    for (let k = 0; k < lp.count; k++) {
      const y = lp.getY(k), x = lp.getX(k);
      const u = clamp((y + 0.24) / 0.48);
      const taper = Math.max(0.0, Math.sin(u * Math.PI));
      lp.setX(k, x * Math.pow(taper, 0.55));
      lp.setZ(k, -Math.pow(u, 2) * 0.14);
    }
    lGeo.computeVertexNormals();
    const leaf = new THREE.Mesh(lGeo, leafMat);
    leaf.position.set(Math.cos(ang) * (0.18 + h * 0.22), 0.36 + h * 0.85, Math.sin(ang) * (0.18 + h * 0.22));
    leaf.rotation.y = -ang + Math.PI / 2;
    leaf.rotation.x = 0.55 + (i % 3) * 0.15;
    leaf.castShadow = true;
    tropicalPlantGroup.add(leaf);
  }
  tropicalPlantGroup.visible = false;
  scene.add(tropicalPlantGroup);
}

// ============================================================================
// BEAT 9: 3D-STRUT DIAMOND WIRE EDISON PENDANTS + WALL SCONCE + LIGHT CONES
// ============================================================================
const pendantsGroup = new THREE.Group();
const filamentMats = [];
const bulbGlassMats = [];
const bulbGlowSprites = [];
let sconceConeUp, sconceConeDown, shelfWashSprite;

function addWireStrut(parent, p1, p2, radius = 0.0042) {
  const v1 = new THREE.Vector3(...p1), v2 = new THREE.Vector3(...p2);
  const dir = new THREE.Vector3().subVectors(v2, v1);
  const mid = new THREE.Vector3().addVectors(v1, v2).multiplyScalar(0.5);
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, dir.length(), 6), matSteel);
  cyl.position.copy(mid);
  cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(cyl);
}

function buildDiamondPendant(x, yTop, dropLen, z) {
  const g = new THREE.Group();
  g.position.set(x, yTop, z);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, dropLen, 8), matSteel);
  cord.position.y = -dropLen / 2;
  g.add(cord);
  const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.068, 14), matSteel);
  sock.position.y = -dropLen - 0.032;
  g.add(sock);

  const y0 = -dropLen - 0.05, yMid = -dropLen - 0.165, yBot = -dropLen - 0.275;
  const rTop = 0.055, rMid = 0.155, rBot = 0.105, sides = 6;
  const topPts = [], midPts = [], botPts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2, aMid = a + Math.PI / sides;
    topPts.push([Math.cos(a) * rTop, y0, Math.sin(a) * rTop]);
    midPts.push([Math.cos(aMid) * rMid, yMid, Math.sin(aMid) * rMid]);
    botPts.push([Math.cos(a) * rBot, yBot, Math.sin(a) * rBot]);
  }
  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    addWireStrut(g, topPts[i], topPts[nxt]);
    addWireStrut(g, midPts[i], midPts[nxt]);
    addWireStrut(g, botPts[i], botPts[nxt]);
    addWireStrut(g, topPts[i], midPts[i]);
    addWireStrut(g, topPts[nxt], midPts[i]);
    addWireStrut(g, midPts[i], botPts[i]);
    addWireStrut(g, midPts[i], botPts[nxt]);
  }

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#f5cb86', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.40, clearcoat: 0.9,
  });
  bulbGlassMats.push(glassMat);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 18), glassMat);
  bulb.scale.set(0.82, 1.25, 0.82);
  bulb.position.y = -dropLen - 0.12;
  g.add(bulb);

  // Bright HDR filament triggers subtle UnrealBloom!
  const filMat = new THREE.MeshBasicMaterial({ color: '#4a3d30' });
  filamentMats.push(filMat);
  const filament = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.050, 8), filMat);
  filament.position.y = -dropLen - 0.125;
  g.add(filament);

  const spMat = new THREE.SpriteMaterial({
    map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
  });
  const sp = new THREE.Sprite(spMat);
  sp.position.y = -dropLen - 0.12;
  sp.scale.set(0.32, 0.32, 1);
  g.add(sp);
  bulbGlowSprites.push(spMat);

  return g;
}

{
  pendantsGroup.add(buildDiamondPendant(0.84, 2.94, 0.94, 0.05));
  pendantsGroup.add(buildDiamondPendant(1.36, 2.94, 0.94, 0.05));

  const sconceBox = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.15, 0.095, 2, 0.008), matSteel);
  sconceBox.position.set(1.85, 1.88, 0.12);
  pendantsGroup.add(sconceBox);

  const coneMatDown = new THREE.MeshBasicMaterial({
    map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide,
  });
  sconceConeDown = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.05), coneMatDown);
  sconceConeDown.position.set(1.872, 1.36, 0.12);
  sconceConeDown.rotation.y = -Math.PI / 2;
  pendantsGroup.add(sconceConeDown);

  const coneMatUp = coneMatDown.clone();
  sconceConeUp = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.82), coneMatUp);
  sconceConeUp.position.set(1.872, 2.30, 0.12);
  sconceConeUp.rotation.y = -Math.PI / 2;
  sconceConeUp.rotation.z = Math.PI;
  pendantsGroup.add(sconceConeUp);

  const washMat = new THREE.MeshBasicMaterial({
    map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
  });
  shelfWashSprite = new THREE.Mesh(new THREE.PlaneGeometry(2.20, 0.54), washMat);
  shelfWashSprite.position.set(0.42, 1.78, -2.665);
  pendantsGroup.add(shelfWashSprite);

  pendantsGroup.visible = false;
  scene.add(pendantsGroup);
}

// ============================================================================
// DETERMINISTIC TIMELINE & 4-SHOT CAMERA CHOREOGRAPHY
// ============================================================================
const dummyBlade = new THREE.Object3D();
const daySunCol = new THREE.Color('#fff5e4');
const duskSunCol = new THREE.Color('#ffb574');
const dayHemiSky = new THREE.Color('#d6e8ff');
const duskHemiSky = new THREE.Color('#9ab8de');

function updateScene(t) {
  // --- BEAT 1: Floor tiles ---
  groutPlane.visible = t >= 0.04;
  for (const tile of tiles) {
    const p = clamp((t - tile.tStart) / 0.085);
    if (p <= 0) tile.mesh.visible = false;
    else {
      tile.mesh.visible = true;
      const s = easeOutBack(p);
      tile.mesh.scale.set(lerp(0.84, 1, s), 1, lerp(0.84, 1, s));
      tile.mesh.position.y = tile.baseY + (1 - easeOutCubic(p)) * 0.055;
    }
  }

  // --- BEAT 2: Plaster Wave Wipe ---
  const pWave = smoothstep(1.35, 2.85, t);
  plasterWaveUniforms.uWaveY.value = lerp(-0.65, 5.6, pWave);
  plasterWaveUniforms.uWavePhase.value = t * 2.1;

  // --- BEAT 3: Steel Pergola ---
  for (const b of steelBeams) {
    const p = clamp((t - b.tStart) / 0.08);
    if (p <= 0) b.mesh.visible = false;
    else {
      b.mesh.visible = true;
      b.mesh.scale.set(1, lerp(0.2, 1, easeOutBack(p)), 1);
      b.mesh.position.y = b.baseY + (1 - easeOutCubic(p)) * 0.14;
    }
  }

  // --- BEAT 4: Cedar Slats + Roof + Spots ---
  roofBacking.visible = t >= 4.18;
  for (const s of ceilingSlats) {
    const p = clamp((t - s.tStart) / 0.065);
    if (p <= 0) s.mesh.visible = false;
    else {
      s.mesh.visible = true;
      s.mesh.scale.set(lerp(0.88, 1, easeOutBack(p)), 1, 1);
      s.mesh.position.y = s.baseY + (1 - easeOutCubic(p)) * 0.08;
    }
  }
  for (const c of spotCans) {
    const p = clamp((t - c.tStart) / 0.08);
    c.mesh.visible = p > 0;
    if (p > 0) c.mesh.scale.setScalar(easeOutBack(p));
  }

  // --- BEAT 5: Plunge Pool, Waterfall & Teak Sun-Deck ---
  const pPool = clamp((t - 4.38) / 0.32);
  poolShellGroup.visible = pPool > 0;
  if (pPool > 0) poolShellGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pPool)), 1);

  const pWater = clamp((t - 4.86) / 0.34);
  poolWaterGroup.visible = pWater > 0;
  if (pWater > 0) {
    waterMesh.position.y = lerp(0.20, 0.65, easeOutCubic(pWater));
    waterfallMesh.scale.y = easeOutCubic(pWater);
    // Gentle rising mist animation
    mistPoints.position.y = Math.sin(t * 7.5) * 0.015;
  }
  waterUniforms.uTime.value = t;

  for (const dp of deckPlanks) {
    const p = clamp((t - dp.tStart) / 0.075);
    dp.mesh.visible = p > 0;
    if (p > 0) {
      dp.mesh.position.y = dp.baseY + (1 - easeOutCubic(p)) * 0.12;
      dp.mesh.scale.set(1, 1, easeOutBack(p));
    }
  }

  // --- BEAT 6: Furniture Slide-In ---
  const pTable = clamp((t - 5.85) / 0.36);
  tableGroup.visible = pTable > 0;
  if (pTable > 0) tableGroup.position.x = lerp(2.65, 1.08, easeOutCubic(pTable));
  for (const st of stools) {
    const p = clamp((t - st.tStart) / 0.22);
    st.mesh.visible = p > 0;
    if (p > 0) {
      st.mesh.position.x = lerp(st.targetX + 0.85, st.targetX, easeOutCubic(p));
      st.mesh.position.y = 0.10 + Math.sin(p * Math.PI) * 0.12;
      st.mesh.scale.setScalar(lerp(0.75, 1, easeOutBack(p)));
    }
  }

  // --- BEAT 7: Unrolling Turf Rolls + 31,000 Tapered Grass Blades ---
  const pGrass = smoothstep(6.82, 7.75, t);
  if (pGrass > 0) {
    turfPlane.visible = true;
    const zFront = lerp(0.92, 3.45, pGrass);
    const len = zFront - 0.90;
    turfPlane.scale.set(1, Math.max(0.01, len / 2.55), 1);
    turfPlane.position.z = 0.90 + len * 0.5;

    const rolling = pGrass < 0.98;
    grassRollLeft.visible = rolling;
    grassRollRight.visible = rolling;
    if (rolling) {
      const radScale = lerp(1.0, 0.24, pGrass);
      grassRollLeft.scale.set(1, radScale, radScale);
      grassRollRight.scale.set(1, radScale, radScale);
      grassRollLeft.position.set(-0.92, 0.17 * radScale, zFront);
      grassRollRight.position.set(0.92, 0.17 * radScale, zFront - 0.22 * (1 - pGrass));
      grassRollLeft.rotation.x = pGrass * Math.PI * 6;
      grassRollRight.rotation.x = pGrass * Math.PI * 6;
    }

    grassBladesMesh.visible = true;
    for (let i = 0; i < grassTuftsCount; i++) {
      const b = grassTuftsData[i];
      if (b.z <= zFront - 0.05) {
        const pop = clamp((zFront - 0.05 - b.z) * 6);
        dummyBlade.position.set(b.x, 0.008, b.z);
        dummyBlade.rotation.set(0, b.rotY, 0);
        dummyBlade.scale.set(b.s, b.s * pop, b.s);
      } else {
        dummyBlade.scale.set(0, 0, 0);
      }
      dummyBlade.updateMatrix();
      grassBladesMesh.setMatrixAt(i, dummyBlade.matrix);
    }
    grassBladesMesh.instanceMatrix.needsUpdate = true;
  } else {
    turfPlane.visible = false;
    grassRollLeft.visible = false;
    grassRollRight.visible = false;
    grassBladesMesh.visible = false;
  }

  // --- BEAT 8: Stepping Stones + 3D River Pebbles + Shelf + Foliage ---
  for (const st of steppingStones) {
    const p = clamp((t - st.tStart) / 0.12);
    st.mesh.visible = p > 0;
    if (p > 0) {
      st.mesh.position.y = st.baseY + (1 - easeOutCubic(p)) * 0.14;
      st.mesh.scale.setScalar(easeOutBack(p));
    }
  }
  pebbleGroup.visible = t >= 8.05;

  const pShelf = clamp((t - 8.20) / 0.22);
  shelfGroup.visible = pShelf > 0;
  if (pShelf > 0) shelfGroup.scale.set(easeOutBack(pShelf), 1, 1);

  const pProps = clamp((t - 8.38) / 0.20);
  tabletopProps.visible = pProps > 0;
  if (pProps > 0) tabletopProps.scale.setScalar(easeOutBack(pProps));

  const pTrop = clamp((t - 8.46) / 0.22);
  tropicalPlantGroup.visible = pTrop > 0;
  if (pTrop > 0) tropicalPlantGroup.scale.setScalar(easeOutBack(pTrop));

  // --- BEAT 9: Pendants + Physically-Based Atmospheric Dusk Transition ---
  const pPend = clamp((t - 8.74) / 0.22);
  pendantsGroup.visible = pPend > 0;
  if (pPend > 0) pendantsGroup.position.y = (1 - easeOutBack(pPend)) * 0.45;

  const dusk = smoothstep(8.75, 9.75, t);
  const elev = THREE.MathUtils.degToRad(lerp(34.0, 1.4, dusk));
  const azim = THREE.MathUtils.degToRad(lerp(-145, -162, dusk));
  skySunVec.setFromSphericalCoords(1, Math.PI * 0.5 - elev, azim);
  skyU['sunPosition'].value.copy(skySunVec);
  skyU['rayleigh'].value = lerp(2.1, 3.2, dusk);
  skyU['turbidity'].value = lerp(2.2, 7.5, dusk);

  // Crisp natural daylight exposure -> rich cozy dusk exposure + dusk-only bloom!
  renderer.toneMappingExposure = lerp(0.62, 0.98, dusk);
  bloomPass.strength = lerp(0.02, 0.22, dusk);

  scene.environmentIntensity = lerp(0.45, 0.24, dusk);
  hemiLight.intensity = lerp(1.05, 0.36, dusk);
  hemiLight.color.copy(dayHemiSky).lerp(duskHemiSky, dusk);
  sunLight.intensity = lerp(1.35, 0.24, dusk);
  sunLight.color.copy(daySunCol).lerp(duskSunCol, dusk);
  bounceLight.intensity = lerp(0.35, 0.10, dusk);

  const gSpots = smoothstep(8.85, 9.05, t);
  const gShelf = smoothstep(9.02, 9.22, t);
  const gPool = smoothstep(9.15, 9.42, t);
  const gSconce = smoothstep(9.30, 9.52, t);
  const gPendants = smoothstep(9.45, 9.70, t);

  spotLeftLight.intensity = gSpots * 1.9;
  spotRightLight.intensity = gSpots * 1.9;
  spotLensMats.forEach((m) => m.color.setRGB(lerp(0.2, 2.2, gSpots), lerp(0.16, 1.6, gSpots), lerp(0.12, 0.9, gSpots)));

  shelfLedLight.intensity = gShelf * 1.65;
  ledStripMat.color.setRGB(lerp(0.22, 2.0, gShelf), lerp(0.19, 1.45, gShelf), lerp(0.15, 0.78, gShelf));
  shelfWashSprite.material.opacity = gShelf * 0.34;

  poolUnderLight.position.set(-0.92, 0.56, -1.88);
  poolUnderLight.intensity = gPool * 2.4;
  waterUniforms.uGlow.value = gPool;
  poolUnderGlowMat.opacity = gPool * 0.30;

  sconceLight.intensity = gSconce * 1.25;
  sconceConeDown.material.opacity = gSconce * 0.38;
  sconceConeUp.material.opacity = gSconce * 0.30;

  pendantLight1.intensity = gPendants * 1.65;
  pendantLight2.intensity = gPendants * 1.65;
  filamentMats.forEach((m) => m.color.setRGB(lerp(0.28, 2.8, gPendants), lerp(0.22, 2.0, gPendants), lerp(0.18, 0.95, gPendants)));
  bulbGlassMats.forEach((m) => {
    m.emissive.set(gPendants > 0.1 ? '#ff9d36' : '#000000');
    m.emissiveIntensity = gPendants * 0.95;
  });
  bulbGlowSprites.forEach((m) => (m.opacity = gPendants * 0.62));

  plantUpLight.intensity = gSconce * 2.2;

  filmGradePass.uniforms.uTime.value = t;
  filmGradePass.uniforms.uDusk.value = dusk;

  // --- 4-SHOT CAMERA CHOREOGRAPHY ---
  if (t < 10.0) {
    camera.fov = 68;
    camera.position.set(0.04, 1.50, 4.45);
    camera.lookAt(-0.02, 1.24, -1.20);
  } else if (t < 12.97) {
    const u = clamp((t - 10.0) / 2.97);
    camera.fov = 46;
    camera.position.set(lerp(-0.55, 0.45, u), 1.30, lerp(0.85, 0.68, u));
    camera.lookAt(lerp(-1.15, 0.10, u), lerp(1.00, 1.25, u), -1.85);
  } else if (t < 16.13) {
    const u = clamp((t - 12.97) / 3.16);
    camera.fov = 44;
    camera.position.set(lerp(-0.42, -0.28, u), lerp(1.44, 1.46, u), lerp(1.82, 1.66, u));
    camera.lookAt(lerp(1.08, 1.12, u), lerp(1.36, 1.38, u), lerp(0.08, 0.06, u));
  } else {
    const u = easeInOutCubic(clamp((t - 16.13) / 3.35));
    camera.fov = lerp(66, 68, u);
    camera.position.set(lerp(-0.42, 0.04, u), lerp(0.72, 1.50, u), lerp(3.65, 4.45, u));
    camera.lookAt(lerp(0.04, -0.02, u), lerp(0.92, 1.24, u), lerp(-0.85, -1.20, u));
  }
  camera.updateProjectionMatrix();
}

window.renderAtTime = function (t) {
  updateScene(t);
  composer.render();
};

window.renderAtTime(0);
window.__SCENE_READY__ = true;
