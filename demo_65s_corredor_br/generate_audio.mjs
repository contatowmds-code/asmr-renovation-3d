// Procedural ASMR Foley Synthesizer for 65.0s Brazilian Colonial Corridor Transformation
// Synced 1:1 to all construction beats, raised lap pool waterfall, gourmet pavilion & twilight birdsong

import fs from 'fs';

const SR = 44100;
const DURATION = 65.0;
const N = Math.floor(SR * DURATION);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 445566;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function randSigned() { return rand() * 2 - 1; }

function addStereo(startSec, samples, gain = 1.0, pan = 0.0) {
  const startIdx = Math.floor(startSec * SR);
  const gl = gain * Math.cos((pan + 1) * Math.PI * 0.25);
  const gr = gain * Math.sin((pan + 1) * Math.PI * 0.25);
  for (let i = 0; i < samples.length; i++) {
    const idx = startIdx + i;
    if (idx >= 0 && idx < N) { L[idx] += samples[i] * gl; R[idx] += samples[i] * gr; }
  }
}

function bandpass(input, fc, Q = 2.0) {
  const out = new Float32Array(input.length);
  const w0 = 2 * Math.PI * fc / SR, alpha = Math.sin(w0) / (2 * Q);
  const b0 = alpha, b2 = -alpha, a0 = 1 + alpha, a1 = -2 * Math.cos(w0), a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i], y0 = (b0 * x0 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

function lowpass(input, fc) {
  const out = new Float32Array(input.length);
  const a = (1 / SR) / (1 / (2 * Math.PI * fc) + 1 / SR);
  let y = 0;
  for (let i = 0; i < input.length; i++) { y += a * (input[i] - y); out[i] = y; }
  return out;
}

function makeTilePop(p = 1.0) {
  const len = Math.floor(0.068 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * ((610 * p) * Math.exp(-t * 18) + 210 * p) * t) * Math.exp(-t * 72) * 0.55;
    n[i] = randSigned() * Math.exp(-t * 135);
  }
  const c = bandpass(n, 2400 * p, 2.2);
  for (let i = 0; i < len; i++) buf[i] += c[i] * 0.9;
  return buf;
}

function makeSweep(dur = 2.8) {
  const len = Math.floor(dur * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const mid = bandpass(raw, 940, 1.4), hi = bandpass(raw, 2650, 1.8), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    out[i] = (mid[i] * 0.72 + hi[i] * 0.34) * Math.sin(Math.PI * Math.pow(u, 0.72)) * (0.76 + 0.24 * Math.sin(u * Math.PI * 8));
  }
  return out;
}

function makeMetalClank(p = 1.0) {
  const len = Math.floor(0.24 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  const freqs = [340, 685, 1140, 1890];
  for (let i = 0; i < len; i++) {
    const t = i / SR; let s = 0;
    for (let k = 0; k < freqs.length; k++) s += Math.sin(2 * Math.PI * freqs[k] * p * t) * Math.exp(-t * (17 + k * 9)) / (k + 1);
    buf[i] = s * 0.45; n[i] = randSigned() * Math.exp(-t * 110);
  }
  const h = bandpass(n, 1800, 1.5);
  for (let i = 0; i < len; i++) buf[i] += h[i] * 0.6;
  return buf;
}

function makeWoodClack(p = 1.0) {
  const len = Math.floor(0.085 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, env = Math.exp(-t * 56);
    buf[i] = (Math.sin(2 * Math.PI * 360 * p * t) * 0.65 + Math.sin(2 * Math.PI * 740 * p * t) * 0.35) * env;
    n[i] = randSigned() * Math.exp(-t * 125);
  }
  const s = bandpass(n, 1600 * p, 2.0);
  for (let i = 0; i < len; i++) buf[i] += s[i] * 0.65;
  return buf;
}

function makeStoneThud(p = 1.0) {
  const len = Math.floor(0.20 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * (112 * p * Math.exp(-t * 14) + 46) * t) * Math.exp(-t * 22) * 0.85;
    n[i] = randSigned() * Math.exp(-t * 58);
  }
  const g = bandpass(n, 650 * p, 1.2);
  for (let i = 0; i < len; i++) buf[i] += g[i] * 0.55;
  return buf;
}

function makeSwitchClick(p = 1.0) {
  const len = Math.floor(0.04 * SR), buf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = (Math.sin(2 * Math.PI * 1400 * p * t) * 0.5 + randSigned() * 0.5) * Math.exp(-t * 180);
  }
  return buf;
}

function makeWaterAmbience(durSec) {
  const len = Math.floor(durSec * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const stream = bandpass(raw, 1380, 0.85), sparkle = bandpass(raw, 4100, 1.35), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    out[i] = (stream[i] * 0.62 + sparkle[i] * 0.24) * (0.78 + 0.22 * Math.sin(2 * Math.PI * 1.4 * t) * Math.cos(2 * Math.PI * 0.55 * t));
  }
  for (let d = 0; d < durSec * 12; d++) {
    const pos = Math.floor(rand() * (len - 2000)), baseF = 850 + rand() * 1300;
    const dropLen = Math.floor((0.025 + rand() * 0.03) * SR), amp = 0.04 + rand() * 0.055;
    for (let j = 0; j < dropLen && pos + j < len; j++) {
      const tj = j / SR;
      out[pos + j] += Math.sin(2 * Math.PI * baseF * (1 + tj * 12) * tj) * Math.exp(-tj * 105) * amp;
    }
  }
  return out;
}

function makeBirdChirp(baseFreq = 3100, notes = 2) {
  const noteDur = 0.095, gap = 0.055, totalLen = Math.floor((notes * (noteDur + gap) + 0.05) * SR), out = new Float32Array(totalLen);
  for (let k = 0; k < notes; k++) {
    const off = Math.floor(k * (noteDur + gap) * SR), nLen = Math.floor(noteDur * SR);
    const fStart = baseFreq * (0.92 + rand() * 0.16), fSweep = (rand() > 0.5 ? 1 : -1) * (420 + rand() * 520);
    let phase = 0;
    for (let i = 0; i < nLen; i++) {
      const u = i / nLen, env = Math.sin(Math.PI * u) * Math.pow(1 - u, 0.3);
      phase += 2 * Math.PI * (fStart + fSweep * Math.sin(Math.PI * u * 0.85) + 42 * Math.sin(2 * Math.PI * 36 * (i / SR))) / SR;
      out[off + i] += Math.sin(phase) * env * 0.16;
    }
  }
  return out;
}

// === 65-SECOND TIMELINE ===
// Beat 1: 20 Porcelain tiles down corridor (0.10 – 2.90s)
for (let i = 0; i < 20; i++) addStereo(0.10 + i * 0.135, makeTilePop(0.90 + (i % 5) * 0.045), 0.54, ((i % 3) - 1) * 0.25);
// Beat 2: Terracotta wavy wall paint wipe (3.00 – 5.80s)
addStereo(3.00, makeSweep(2.8), 0.42, -0.35);
// Beat 3: Raised lap pool + wood slats + 3 front steps (5.85 – 8.95s)
addStereo(5.90, makeStoneThud(0.84), 0.66, -0.30);
for (let i = 0; i < 10; i++) addStereo(6.35 + i * 0.14, makeWoodClack(0.86 + (i % 4) * 0.05), 0.46, -0.28);
addStereo(7.95, makeStoneThud(0.98), 0.58, -0.22);
addStereo(8.30, makeStoneThud(1.06), 0.58, -0.18);
addStereo(8.65, makeStoneThud(1.14), 0.58, -0.15);
// Beat 4: Turquoise pool water fills + chrome waterfall (9.00 – 11.20s)
addStereo(9.05, makeSweep(1.8), 0.36, -0.28);
// Beat 5: Pedra Moledo natural stone back wall (11.25 – 13.80s)
for (let i = 0; i < 6; i++) addStereo(11.30 + i * 0.38, makeStoneThud(0.92 + i * 0.04), 0.56, 0.0);
// Beat 6: Olive-green cabinetry + granite counter + black range hood (13.85 – 16.80s)
addStereo(13.90, makeWoodClack(0.76), 0.56, 0.05);
addStereo(14.55, makeStoneThud(1.12), 0.62, 0.08);
addStereo(15.30, makeMetalClank(1.05), 0.52, -0.10);
addStereo(16.00, makeMetalClank(1.22), 0.44, 0.15);
// Beat 7: Gourmet steel & cedar pergola + recessed spots (16.85 – 20.10s)
for (let i = 0; i < 4; i++) addStereo(16.90 + i * 0.24, makeMetalClank(0.92 + i * 0.04), 0.44, (i - 1.5) * 0.18);
for (let i = 0; i < 12; i++) addStereo(17.90 + i * 0.15, makeWoodClack(0.88 + (i % 5) * 0.04), 0.46, (i % 2 ? 0.15 : -0.15));
// Beat 8: Round wood dining table + 4 chairs (20.15 – 22.80s)
addStereo(20.20, makeStoneThud(1.10), 0.52, 0.30);
for (let i = 0; i < 4; i++) addStereo(20.90 + i * 0.42, makeWoodClack(0.82 + i * 0.05), 0.48, 0.28 + (i % 2 ? 0.12 : -0.10));
// Beat 9: Woven jute rug unroll + plant shelf + tropical palms (22.85 – 26.20s)
addStereo(22.90, makeSweep(1.35), 0.44, 0.30);
addStereo(24.40, makeMetalClank(1.18), 0.36, 0.0);
addStereo(25.10, makeSweep(0.75), 0.34, -0.25);
// Beat 10: Woven pendants + LED steps + twilight ignition (26.30 – 32.50s)
[26.5, 27.2, 28.0, 28.6, 29.2, 29.8, 30.5, 31.2].forEach((t, idx) => {
  addStereo(t, makeSwitchClick(0.90 + idx * 0.05), 0.50, (idx % 2 ? 0.25 : -0.25));
});
// Soft cinematic whoosh on edit-labs-ai optical flash transitions (42.0s & 56.0s)
addStereo(41.80, makeSweep(0.45), 0.30, 0.0);
addStereo(55.80, makeSweep(0.45), 0.30, 0.0);

// Live pool waterfall ambience (peaking in Shot 2: 34.3–42.0s)
const waterBuf = makeWaterAmbience(56.0);
for (let i = 0; i < waterBuf.length; i++) {
  const t = 9.05 + i / SR, idx = Math.floor(t * SR);
  if (idx >= N) break;
  let env = t < 34.3 ? Math.min(1, (t - 9.05) / 0.8) * 0.12 : (t < 42.0 ? 0.46 : 0.11);
  if (t > 64.0) env *= Math.max(0, (65.0 - t) / 1.0);
  L[idx] += waterBuf[i] * env * 0.95; R[idx] += waterBuf[i] * env * 0.85;
}

// Peaceful Brazilian afternoon/twilight birdsong
[1.2, 5.4, 12.6, 21.5, 29.5, 35.8, 43.2, 46.8, 50.5, 53.6, 57.2, 60.4, 62.8].forEach((t, idx) => {
  addStereo(t, makeBirdChirp(2850 + (idx % 4) * 350, (idx % 3) + 2), t >= 42.0 ? 0.42 : 0.20, (idx % 2 ? 0.45 : -0.45));
});

const airRaw = new Float32Array(N);
for (let i = 0; i < N; i++) airRaw[i] = randSigned() * 0.014;
const airLp = lowpass(airRaw, 480);
for (let i = 0; i < N; i++) {
  const fade = i / SR > 64.2 ? Math.max(0, (65.0 - i / SR) / 0.8) : 1.0;
  L[i] = Math.tanh((L[i] + airLp[i]) * 1.15) * 0.88 * fade;
  R[i] = Math.tanh((R[i] + airLp[i]) * 1.15) * 0.88 * fade;
}

const dataBytes = N * 4, buf = Buffer.alloc(44 + dataBytes);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);
let off = 44;
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), off); off += 2;
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), off); off += 2;
}
fs.writeFileSync('/home/antigravity/asmr-renovation-style/demo_65s_corredor_br/audio.wav', buf);
console.log('Generated 65s Brazilian corridor audio.wav:', (buf.length / 1024 / 1024).toFixed(2), 'MB');
