// Procedural ASMR Foley Synthesizer for 65.0s Architectural Stop-Motion Renovation
// Topic: Quintal 3x5m -> Ofurô Aquecido, Deck de Madeira, Ripado & Lareira Fogo de Chão
// Synced 1:1 to all 14 construction beats + 4 cinematic twilight shots (44.1kHz Stereo WAV)

import fs from 'fs';

const SR = 44100;
const DURATION = 65.0;
const N = Math.floor(SR * DURATION);
const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 889922;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function randSigned() { return rand() * 2 - 1; }

function addStereo(startSec, samples, gain = 1.0, pan = 0.0) {
  const startIdx = Math.floor(startSec * SR);
  const gl = gain * Math.cos((pan + 1) * Math.PI * 0.25);
  const gr = gain * Math.sin((pan + 1) * Math.PI * 0.25);
  for (let i = 0; i < samples.length; i++) {
    const idx = startIdx + i;
    if (idx >= 0 && idx < N) {
      L[idx] += samples[i] * gl;
      R[idx] += samples[i] * gr;
    }
  }
}

function bandpass(input, fc, Q = 2.0) {
  const out = new Float32Array(input.length);
  const w0 = 2 * Math.PI * fc / SR;
  const alpha = Math.sin(w0) / (2 * Q);
  const b0 = alpha, b1 = 0, b2 = -alpha;
  const a0 = 1 + alpha, a1 = -2 * Math.cos(w0), a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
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

function makeTilePop(pitchMul = 1.0) {
  const len = Math.floor(0.068 * SR), buf = new Float32Array(len), noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * ((620 * pitchMul) * Math.exp(-t * 18) + 210 * pitchMul) * t) * Math.exp(-t * 72) * 0.55;
    noise[i] = randSigned() * Math.exp(-t * 135);
  }
  const click = bandpass(noise, 2400 * pitchMul, 2.2);
  for (let i = 0; i < len; i++) buf[i] += click[i] * 0.9;
  return buf;
}

function makePlasterSweep(durSec = 2.9) {
  const len = Math.floor(durSec * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const mid = bandpass(raw, 920, 1.4), hi = bandpass(raw, 2600, 1.8), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.sin(Math.PI * Math.pow(u, 0.72)) * (0.76 + 0.24 * Math.sin(u * Math.PI * 8));
    out[i] = (mid[i] * 0.72 + hi[i] * 0.34) * env;
  }
  return out;
}

function makeMetalClank(pitchMul = 1.0) {
  const len = Math.floor(0.24 * SR), buf = new Float32Array(len), noise = new Float32Array(len);
  const freqs = [340, 685, 1140, 1890];
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < freqs.length; k++) s += Math.sin(2 * Math.PI * freqs[k] * pitchMul * t) * Math.exp(-t * (17 + k * 9)) / (k + 1);
    buf[i] = s * 0.45; noise[i] = randSigned() * Math.exp(-t * 110);
  }
  const hit = bandpass(noise, 1800, 1.5);
  for (let i = 0; i < len; i++) buf[i] += hit[i] * 0.6;
  return buf;
}

function makeWoodClack(pitchMul = 1.0) {
  const len = Math.floor(0.085 * SR), buf = new Float32Array(len), noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR, env = Math.exp(-t * 56);
    buf[i] = (Math.sin(2 * Math.PI * 360 * pitchMul * t) * 0.65 + Math.sin(2 * Math.PI * 740 * pitchMul * t) * 0.35) * env;
    noise[i] = randSigned() * Math.exp(-t * 125);
  }
  const snap = bandpass(noise, 1600 * pitchMul, 2.0);
  for (let i = 0; i < len; i++) buf[i] += snap[i] * 0.65;
  return buf;
}

function makeStoneThud(pitchMul = 1.0) {
  const len = Math.floor(0.20 * SR), buf = new Float32Array(len), noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * (112 * pitchMul * Math.exp(-t * 14) + 46) * t) * Math.exp(-t * 22) * 0.85;
    noise[i] = randSigned() * Math.exp(-t * 58);
  }
  const grit = bandpass(noise, 650 * pitchMul, 1.2);
  for (let i = 0; i < len; i++) buf[i] += grit[i] * 0.55;
  return buf;
}

function makeSoftCushionThump(pitchMul = 1.0) {
  const len = Math.floor(0.16 * SR), buf = new Float32Array(len), noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = Math.sin(2 * Math.PI * (85 * pitchMul * Math.exp(-t * 12) + 38) * t) * Math.exp(-t * 28) * 0.65;
    noise[i] = randSigned() * Math.exp(-t * 40);
  }
  const puff = bandpass(noise, 420, 1.0);
  for (let i = 0; i < len; i++) buf[i] += puff[i] * 0.45;
  return buf;
}

function makeGrassUnroll(durSec = 1.8) {
  const len = Math.floor(durSec * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const f1 = bandpass(raw, 3400, 1.3), f2 = bandpass(raw, 1200, 1.5), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    out[i] = (f1[i] * 0.65 + f2[i] * 0.35) * Math.sin(Math.PI * u) * (0.7 + 0.3 * Math.sin(u * Math.PI * 14));
  }
  return out;
}

function makeSwitchClick(pitchMul = 1.0) {
  const len = Math.floor(0.04 * SR), buf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = (Math.sin(2 * Math.PI * 1400 * pitchMul * t) * 0.5 + randSigned() * 0.5) * Math.exp(-t * 180);
  }
  return buf;
}

function makeSpaWaterAmbience(durSec) {
  const len = Math.floor(durSec * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const stream = bandpass(raw, 1350, 0.85), sparkle = bandpass(raw, 4000, 1.35), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const mod = 0.78 + 0.22 * Math.sin(2 * Math.PI * 1.4 * t) * Math.cos(2 * Math.PI * 0.55 * t);
    out[i] = (stream[i] * 0.62 + sparkle[i] * 0.24) * mod;
  }
  for (let d = 0; d < durSec * 12; d++) {
    const pos = Math.floor(rand() * (len - 2000));
    const baseF = 850 + rand() * 1300;
    const dropLen = Math.floor((0.025 + rand() * 0.03) * SR);
    const amp = 0.04 + rand() * 0.055;
    for (let j = 0; j < dropLen && pos + j < len; j++) {
      const tj = j / SR;
      out[pos + j] += Math.sin(2 * Math.PI * baseF * (1 + tj * 12) * tj) * Math.exp(-tj * 105) * amp;
    }
  }
  return out;
}

function makeFireCrackle(durSec) {
  const len = Math.floor(durSec * SR), raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const crackHi = bandpass(raw, 4800, 1.2), rumble = lowpass(raw, 210), out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const mod = 0.70 + 0.30 * Math.sin(2 * Math.PI * 2.1 * t) * Math.cos(2 * Math.PI * 0.85 * t);
    out[i] = (crackHi[i] * 0.36 + rumble[i] * 0.55) * mod;
  }
  for (let c = 0; c < durSec * 24; c++) {
    const pos = Math.floor(rand() * (len - 1500));
    const pLen = Math.floor((0.008 + rand() * 0.018) * SR);
    const amp = 0.14 + rand() * 0.30;
    for (let j = 0; j < pLen && pos + j < len; j++) {
      const tj = j / SR;
      out[pos + j] += randSigned() * Math.exp(-tj * 250) * amp;
    }
  }
  return out;
}

function makeBirdChirp(baseFreq = 3100, notes = 2) {
  const noteDur = 0.095, gap = 0.055;
  const totalLen = Math.floor((notes * (noteDur + gap) + 0.05) * SR), out = new Float32Array(totalLen);
  for (let k = 0; k < notes; k++) {
    const off = Math.floor(k * (noteDur + gap) * SR), nLen = Math.floor(noteDur * SR);
    const fStart = baseFreq * (0.92 + rand() * 0.16);
    const fSweep = (rand() > 0.5 ? 1 : -1) * (420 + rand() * 520);
    let phase = 0;
    for (let i = 0; i < nLen; i++) {
      const u = i / nLen, env = Math.sin(Math.PI * u) * Math.pow(1 - u, 0.3);
      const f = fStart + fSweep * Math.sin(Math.PI * u * 0.85) + 42 * Math.sin(2 * Math.PI * 36 * (i / SR));
      phase += 2 * Math.PI * f / SR;
      out[off + i] += Math.sin(phase) * env * 0.16;
    }
  }
  return out;
}

// ============================================================================
// 65-SECOND TIMELINE ASSEMBLY (Synced 1:1 to demo_65s_spa/scene.js)
// ============================================================================

// Beat 1: 16 Porcelain floor tiles pop-in (0.10s – 2.55s)
for (let i = 0; i < 16; i++) addStereo(0.10 + i * 0.15, makeTilePop(0.90 + (i % 5) * 0.045), 0.54, ((i % 4) - 1.5) * 0.24);

// Beat 2: Signature wavy lime-plaster wipe (2.60s – 5.75s)
addStereo(2.60, makePlasterSweep(3.15), 0.42, 0.0);

// Beat 3: 18 Vertical cedar wood slats (ripado) on back-right wall (5.80s – 7.35s)
for (let i = 0; i < 18; i++) addStereo(5.82 + i * 0.082, makeWoodClack(0.95 + (i % 6) * 0.04), 0.44, 0.25);

// Beat 4: Matte black steel pergola frame (7.40s – 9.15s)
for (let i = 0; i < 7; i++) addStereo(7.42 + i * 0.23, makeMetalClank(0.92 + i * 0.03), 0.45, (i - 3) * 0.16);

// Beat 5: 16 Warm cedar roof slats + 3 recessed spots (9.20s – 12.15s)
for (let i = 0; i < 16; i++) addStereo(9.22 + i * 0.145, makeWoodClack(0.86 + (i % 5) * 0.045), 0.48, (i % 2 ? 0.18 : -0.18));
addStereo(11.65, makeSwitchClick(0.92), 0.44, -0.35);
addStereo(11.82, makeSwitchClick(1.04), 0.44, 0.0);
addStereo(11.98, makeSwitchClick(1.14), 0.44, 0.35);

// Beat 6: Raised teak wood spa deck (12 planks + step riser: 12.20s – 14.95s)
addStereo(12.22, makeStoneThud(0.86), 0.56, -0.30);
for (let i = 0; i < 12; i++) addStereo(12.50 + i * 0.19, makeWoodClack(0.80 + (i % 4) * 0.05), 0.48, -0.25);

// Beat 7: Heated Cedar & Basalt Ofurô Spa Tub + Waterfall Filler (15.00s – 17.55s)
addStereo(15.05, makeStoneThud(0.82), 0.66, -0.32);
addStereo(15.65, makeWoodClack(0.74), 0.58, -0.30);
addStereo(16.25, makeStoneThud(1.08), 0.54, -0.28);
addStereo(16.85, makeMetalClank(1.22), 0.44, -0.35);

// Beat 8: Warm turquoise spa water fills ofurô (17.60s – 19.55s)
addStereo(17.65, makePlasterSweep(1.6), 0.34, -0.30);

// Beat 9: Built-in L-shaped Lounge Bench + Plush Linen Cushions & Pillows (19.60s – 21.75s)
addStereo(19.65, makeStoneThud(0.90), 0.62, 0.35);
addStereo(20.25, makeSoftCushionThump(0.95), 0.54, 0.38);
addStereo(20.68, makeSoftCushionThump(1.04), 0.52, 0.32);
addStereo(21.10, makeSoftCushionThump(1.12), 0.48, 0.42);
addStereo(21.42, makeSoftCushionThump(1.18), 0.46, 0.28);

// Beat 10: Round Microcement Fire Pit Table + Lava Stones (21.80s – 23.75s)
addStereo(21.88, makeStoneThud(0.84), 0.68, 0.24);
addStereo(22.45, makeTilePop(0.75), 0.45, 0.22);
addStereo(22.65, makeTilePop(0.85), 0.42, 0.26);
addStereo(22.88, makeTilePop(0.92), 0.42, 0.20);

// Beat 11: 2 Turf Grass Rolls unroll across foreground (23.80s – 25.95s)
addStereo(23.85, makeGrassUnroll(1.95), 0.50, -0.15);
addStereo(24.25, makeGrassUnroll(1.60), 0.38, 0.22);

// Beat 12: 3 Stepping Stones + 3D River Pebbles border (26.00s – 27.75s)
addStereo(26.05, makeStoneThud(0.95), 0.62, -0.32);
addStereo(26.45, makeStoneThud(1.02), 0.62, -0.26);
addStereo(26.85, makeStoneThud(1.08), 0.62, -0.20);
addStereo(27.25, makeGrassUnroll(0.45), 0.32, -0.45);

// Beat 13: Floating plant shelf + vines + tropical plant + spa towels/wine tray (27.80s – 30.15s)
addStereo(27.88, makeMetalClank(1.18), 0.36, 0.05);
addStereo(28.35, makeGrassUnroll(0.65), 0.36, 0.15);
addStereo(29.05, makeSoftCushionThump(1.22), 0.42, -0.15);
addStereo(29.55, makeGrassUnroll(0.50), 0.35, 0.42);

// Beat 14: Pendants Drop + Golden Twilight Lighting + Fire Pit Ignition (30.20s – 34.00s)
[30.35, 30.80, 31.25, 31.70, 32.15, 32.65, 33.15].forEach((t, idx) => {
  addStereo(t, makeSwitchClick(0.88 + idx * 0.06), 0.50, (idx % 2 ? 0.28 : -0.28));
});
addStereo(32.20, makePlasterSweep(0.48), 0.36, 0.25); // soft fire pit ignition whoosh

// Live Spa Waterfall Ambience (starts at 17.65s, PEAKS in Shot 2: 34.0–41.5s, gentle afterwards)
const waterBuf = makeSpaWaterAmbience(47.5);
for (let i = 0; i < waterBuf.length; i++) {
  const t = 17.65 + i / SR;
  const idx = Math.floor(t * SR);
  if (idx >= N) break;
  let env = 0.0;
  if (t < 34.0) env = Math.min(1, (t - 17.65) / 0.8) * 0.12;
  else if (t < 41.5) env = 0.46; // Shot 2 close-up of steaming ofurô & waterfall!
  else env = 0.09;
  if (t > 64.0) env *= Math.max(0, (65.0 - t) / 1.0);
  L[idx] += waterBuf[i] * env * 0.95;
  R[idx] += waterBuf[i] * env * 0.85;
}

// Live Fire Pit Crackle (ignites at 32.2s, PEAKS in Shot 3: 41.5–48.5s, gentle afterwards)
const fireBuf = makeFireCrackle(33.0);
for (let i = 0; i < fireBuf.length; i++) {
  const t = 32.15 + i / SR;
  const idx = Math.floor(t * SR);
  if (idx >= N) break;
  let env = 0.0;
  if (t < 41.5) env = Math.min(1, (t - 32.15) / 0.6) * 0.14;
  else if (t < 48.5) env = 0.62; // Shot 3 close-up of crackling fire pit!
  else env = 0.11;
  if (t > 64.0) env *= Math.max(0, (65.0 - t) / 1.0);
  L[idx] += fireBuf[i] * env * 0.88;
  R[idx] += fireBuf[i] * env * 0.96;
}

// Peaceful twilight birdsong (31.5s – 64.2s, richest in Shots 4 & 5!)
const birdTimes = [32.4, 35.2, 38.6, 42.8, 46.1, 49.0, 50.8, 52.5, 54.1, 56.2, 57.9, 59.8, 61.5, 63.0];
birdTimes.forEach((t, idx) => {
  const chirp = makeBirdChirp(2850 + (idx % 4) * 360, (idx % 3) + 2);
  const gain = (t >= 48.5) ? 0.44 : 0.20;
  addStereo(t, chirp, gain, (idx % 2 ? 0.45 : -0.45));
});

// Subtle warm outdoor air bed + soft limiting + clean 0.8s tail fade
const airRaw = new Float32Array(N);
for (let i = 0; i < N; i++) airRaw[i] = randSigned() * 0.014;
const airLp = lowpass(airRaw, 480);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = t > 64.2 ? Math.max(0, (65.0 - t) / 0.8) : 1.0;
  L[i] = Math.tanh((L[i] + airLp[i]) * 1.15) * 0.88 * fade;
  R[i] = Math.tanh((R[i] + airLp[i]) * 1.15) * 0.88 * fade;
}

const dataBytes = N * 4;
const buf = Buffer.alloc(44 + dataBytes);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40);

let offset = 44;
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), offset); offset += 2;
  buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), offset); offset += 2;
}
fs.writeFileSync('/home/antigravity/asmr-renovation-style/demo_65s_spa/audio.wav', buf);
console.log('Generated 65s audio.wav:', (buf.length / 1024 / 1024).toFixed(2), 'MB');
