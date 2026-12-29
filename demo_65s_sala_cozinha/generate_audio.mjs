// Procedural ASMR Foley Synthesizer for 65.0s Brazilian Sala + Cozinha Integrada Makeover
// Synced 1:1 to dynamic construction beats, marble island, wood slats, linen sofa, optical flash whooshes & cozy ambience

import fs from 'fs';

const SR = 44100;
const DURATION = 65.0;
const N = Math.floor(SR * DURATION);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 773311;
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

function makeWoodClack(p = 1.0) {
  const len = Math.floor(0.08 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, env = Math.exp(-t * 58);
    buf[i] = (Math.sin(2 * Math.PI * 350 * p * t) * 0.65 + Math.sin(2 * Math.PI * 720 * p * t) * 0.35) * env;
    n[i] = randSigned() * Math.exp(-t * 130);
  }
  const s = bandpass(n, 1650 * p, 2.0);
  for (let i = 0; i < len; i++) buf[i] += s[i] * 0.65;
  return buf;
}

function makeTilePop(p = 1.0) {
  const len = Math.floor(0.068 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * ((600 * p) * Math.exp(-t * 18) + 210 * p) * t) * Math.exp(-t * 72) * 0.55;
    n[i] = randSigned() * Math.exp(-t * 135);
  }
  const c = bandpass(n, 2400 * p, 2.2);
  for (let i = 0; i < len; i++) buf[i] += c[i] * 0.9;
  return buf;
}

function makeSweep(dur = 2.4, fc = 950) {
  const len = Math.floor(dur * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const mid = bandpass(raw, fc, 1.4), hi = bandpass(raw, fc * 2.7, 1.8), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    out[i] = (mid[i] * 0.72 + hi[i] * 0.34) * Math.sin(Math.PI * Math.pow(u, 0.72)) * (0.76 + 0.24 * Math.sin(u * Math.PI * 7));
  }
  return out;
}

function makeStoneThud(p = 1.0) {
  const len = Math.floor(0.20 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * (110 * p * Math.exp(-t * 14) + 45) * t) * Math.exp(-t * 22) * 0.85;
    n[i] = randSigned() * Math.exp(-t * 58);
  }
  const g = bandpass(n, 640 * p, 1.2);
  for (let i = 0; i < len; i++) buf[i] += g[i] * 0.55;
  return buf;
}

function makeMetalClank(p = 1.0) {
  const len = Math.floor(0.22 * SR), buf = new Float32Array(len), n = new Float32Array(len);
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

function makeSoftThump(p = 1.0) {
  const len = Math.floor(0.16 * SR), buf = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * (84 * p * Math.exp(-t * 12) + 38) * t) * Math.exp(-t * 28) * 0.65;
    n[i] = randSigned() * Math.exp(-t * 42);
  }
  const puff = bandpass(n, 420, 1.0);
  for (let i = 0; i < len; i++) buf[i] += puff[i] * 0.45;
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

function makeWhoosh(dur = 0.44) {
  const len = Math.floor(dur * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const lp = bandpass(raw, 680, 1.0), hi = bandpass(raw, 2200, 1.4), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len, env = Math.pow(Math.sin(Math.PI * u), 1.6);
    out[i] = (lp[i] * 0.7 + hi[i] * 0.3) * env;
  }
  return out;
}

// === 65-SECOND TIMELINE ===
// Beat 1: 20 Warm Wood Floor Planks pop-in (0.10 – 2.90s)
for (let i = 0; i < 20; i++) addStereo(0.10 + i * 0.135, makeWoodClack(0.88 + (i % 5) * 0.045), 0.52, ((i % 4) - 1.5) * 0.22);
// Beat 2: Cream Lime-Plaster Wave + Baseboards (3.00 – 5.80s)
addStereo(3.00, makeSweep(2.7, 920), 0.42, 0.0);
// Beat 3: Gypsum Ceiling + Recessed LED Cove + Sliding Glass Patio Door (5.85 – 8.80s)
addStereo(5.90, makeStoneThud(0.85), 0.58, 0.0);
addStereo(6.70, makeMetalClank(1.02), 0.48, 0.35);
addStereo(7.50, makeSweep(1.1, 1400), 0.34, 0.40); // sheer linen curtains glide
// Beat 4: Back Kitchen Cabinetry + Marble Backsplash + Range Hood (8.85 – 13.50s)
for (let i = 0; i < 6; i++) addStereo(8.90 + i * 0.32, makeWoodClack(0.76 + i * 0.04), 0.50, (i - 2.5) * 0.12);
addStereo(11.10, makeStoneThud(1.10), 0.62, 0.0);
addStereo(12.20, makeMetalClank(1.15), 0.48, -0.15);
// Beat 5: Fluted Wood & Marble Waterfall Island + 3 Bar Stools (13.55 – 17.80s)
addStereo(13.60, makeStoneThud(0.86), 0.66, 0.05);
for (let i = 0; i < 10; i++) addStereo(14.10 + i * 0.12, makeWoodClack(0.94 + (i % 4) * 0.04), 0.44, 0.05);
addStereo(15.50, makeStoneThud(1.15), 0.60, 0.05); // marble waterfall slab
addStereo(16.20, makeWoodClack(0.84), 0.48, -0.25);
addStereo(16.70, makeWoodClack(0.92), 0.48, 0.05);
addStereo(17.20, makeWoodClack(1.00), 0.48, 0.35);
// Beat 6: Fluted Wood TV Accent Wall + Floating Media Console + 4K TV (17.85 – 22.00s)
for (let i = 0; i < 16; i++) addStereo(17.90 + i * 0.11, makeWoodClack(0.92 + (i % 5) * 0.04), 0.44, -0.38);
addStereo(20.10, makeStoneThud(1.02), 0.56, -0.35);
addStereo(21.00, makeMetalClank(1.25), 0.42, -0.38);
// Beat 7: Woven Jute Rug + Plush L-Shaped Bouclé Sofa + Pillows + Travertine Coffee Table (22.05 – 26.80s)
addStereo(22.10, makeSweep(1.2, 1200), 0.42, 0.10);
addStereo(23.40, makeSoftThump(0.88), 0.62, 0.22);
addStereo(24.00, makeSoftThump(0.96), 0.58, 0.28);
addStereo(24.55, makeSoftThump(1.08), 0.52, 0.18);
addStereo(25.10, makeSoftThump(1.16), 0.50, 0.30);
addStereo(25.80, makeStoneThud(1.08), 0.58, 0.08);
// Beat 8: Linear Island Pendant + Arched Floor Lamp + Potted Ficus + Golden Hour Dusk Ignition (26.85 – 32.00s)
addStereo(26.95, makeMetalClank(1.18), 0.42, 0.0);
addStereo(27.60, makeSweep(0.65, 2200), 0.32, 0.35);
[28.2, 28.8, 29.4, 30.0, 30.6, 31.2].forEach((t, idx) => addStereo(t, makeSwitchClick(0.90 + idx * 0.06), 0.52, (idx % 2 ? 0.25 : -0.25)));

// Subtle silky cinematic whooshes synced to every edit-labs-ai optical flash & fast Pico arc transition!
[11.8, 21.8, 32.0, 38.5, 45.0, 51.5, 57.5].forEach((t) => addStereo(t - 0.20, makeWhoosh(0.46), 0.34, 0.0));

// Subtle warm cozy indoor-outdoor ambient air bed (clean fade-out last 0.8s)
const airRaw = new Float32Array(N);
for (let i = 0; i < N; i++) airRaw[i] = randSigned() * 0.014;
const airLp = lowpass(airRaw, 420);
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
fs.writeFileSync('/home/antigravity/asmr-renovation-style/demo_65s_sala_cozinha/audio.wav', buf);
console.log('Generated 65s Sala+Cozinha audio.wav:', (buf.length / 1024 / 1024).toFixed(2), 'MB');
