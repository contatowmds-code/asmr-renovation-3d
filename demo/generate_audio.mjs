// Procedural ASMR Foley Synthesizer for 20s Architectural Stop-Motion Renovation
// Generates 44.1kHz 16-bit Stereo WAV synced 1:1 to Three.js construction timeline

import fs from 'fs';

const SR = 44100;
const DURATION = 20.0;
const N = Math.floor(SR * DURATION);
const L = new Float32Array(N);
const R = new Float32Array(N);

// Seeded PRNG for deterministic audio
let seed = 133742;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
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

// Simple 1-pole / 2-pole biquad bandpass filter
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
    out[i] = y0;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

function lowpass(input, fc) {
  const out = new Float32Array(input.length);
  const rc = 1 / (2 * Math.PI * fc);
  const dt = 1 / SR;
  const a = dt / (rc + dt);
  let y = 0;
  for (let i = 0; i < input.length; i++) {
    y += a * (input[i] - y);
    out[i] = y;
  }
  return out;
}

// 1. Ceramic tile crisp pop-clack
function makeTilePop(pitchMul = 1.0) {
  const len = Math.floor(0.065 * SR);
  const buf = new Float32Array(len);
  const noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 75);
    const freq = (620 * pitchMul) * Math.exp(-t * 18) + 210 * pitchMul;
    buf[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.55;
    noise[i] = randSigned() * Math.exp(-t * 140);
  }
  const click = bandpass(noise, 2400 * pitchMul, 2.2);
  for (let i = 0; i < len; i++) buf[i] += click[i] * 0.9;
  return buf;
}

// 2. Plaster wave smooth brush sweep
function makePlasterSweep(durSec = 1.55) {
  const len = Math.floor(durSec * SR);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const mid = bandpass(raw, 950, 1.4);
  const hi = bandpass(raw, 2800, 1.8);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.sin(Math.PI * Math.pow(u, 0.7)) * (0.75 + 0.25 * Math.sin(u * Math.PI * 6));
    out[i] = (mid[i] * 0.7 + hi[i] * 0.35) * env;
  }
  return out;
}

// 3. Steel pergola metallic clank
function makeMetalClank(pitchMul = 1.0) {
  const len = Math.floor(0.22 * SR);
  const buf = new Float32Array(len);
  const noise = new Float32Array(len);
  const freqs = [340, 685, 1140, 1890];
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < freqs.length; k++) {
      s += Math.sin(2 * Math.PI * freqs[k] * pitchMul * t) * Math.exp(-t * (18 + k * 9)) / (k + 1);
    }
    buf[i] = s * 0.45;
    noise[i] = randSigned() * Math.exp(-t * 110);
  }
  const hit = bandpass(noise, 1800, 1.5);
  for (let i = 0; i < len; i++) buf[i] += hit[i] * 0.6;
  return buf;
}

// 4. Wood ceiling slat knock/clack
function makeWoodClack(pitchMul = 1.0) {
  const len = Math.floor(0.08 * SR);
  const buf = new Float32Array(len);
  const noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 58);
    const f1 = 360 * pitchMul;
    const f2 = 740 * pitchMul;
    buf[i] = (Math.sin(2 * Math.PI * f1 * t) * 0.65 + Math.sin(2 * Math.PI * f2 * t) * 0.35) * env;
    noise[i] = randSigned() * Math.exp(-t * 130);
  }
  const snap = bandpass(noise, 1600 * pitchMul, 2.0);
  for (let i = 0; i < len; i++) buf[i] += snap[i] * 0.65;
  return buf;
}

// 5. Heavy stone / concrete thud
function makeStoneThud(pitchMul = 1.0) {
  const len = Math.floor(0.18 * SR);
  const buf = new Float32Array(len);
  const noise = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = 115 * pitchMul * Math.exp(-t * 14) + 48;
    buf[i] = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 24) * 0.85;
    noise[i] = randSigned() * Math.exp(-t * 60);
  }
  const grit = bandpass(noise, 650 * pitchMul, 1.2);
  for (let i = 0; i < len; i++) buf[i] += grit[i] * 0.55;
  return buf;
}

// 6. Grass unroll rustle
function makeGrassUnroll(durSec = 0.95) {
  const len = Math.floor(durSec * SR);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const f1 = bandpass(raw, 3400, 1.3);
  const f2 = bandpass(raw, 1200, 1.5);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.sin(Math.PI * u) * (0.7 + 0.3 * Math.sin(u * Math.PI * 10));
    out[i] = (f1[i] * 0.65 + f2[i] * 0.35) * env;
  }
  return out;
}

// 7. Light switch soft click-pop
function makeSwitchClick(pitchMul = 1.0) {
  const len = Math.floor(0.04 * SR);
  const buf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    buf[i] = (Math.sin(2 * Math.PI * 1400 * pitchMul * t) * 0.5 + randSigned() * 0.5) * Math.exp(-t * 180);
  }
  return buf;
}

// 8. Authentic BBQ Fire Crackle + Sizzling Steaks ASMR (peaking in Shot 2!)
function makeBbqSizzleAndFire(durSec) {
  const len = Math.floor(durSec * SR);
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = randSigned();
  const sizzleHi = bandpass(raw, 5200, 1.1);
  const sizzleMid = bandpass(raw, 2600, 1.3);
  const fireRumble = lowpass(raw, 220);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const mod = 0.72 + 0.28 * Math.sin(2 * Math.PI * 2.3 * t) * Math.cos(2 * Math.PI * 0.9 * t);
    out[i] = (sizzleHi[i] * 0.58 + sizzleMid[i] * 0.30 + fireRumble[i] * 0.45) * mod;
  }
  // Crisp wood charcoal crackles & fat sizzle pops
  for (let c = 0; c < durSec * 28; c++) {
    const pos = Math.floor(rand() * (len - 1500));
    const pLen = Math.floor((0.008 + rand() * 0.018) * SR);
    const amp = 0.12 + rand() * 0.28;
    for (let j = 0; j < pLen && pos + j < len; j++) {
      const tj = j / SR;
      out[pos + j] += randSigned() * Math.exp(-tj * 260) * amp;
    }
  }
  return out;
}

// 9. Soft natural dusk bird chirp
function makeBirdChirp(baseFreq = 3200, notes = 2) {
  const noteDur = 0.095;
  const gap = 0.055;
  const totalLen = Math.floor((notes * (noteDur + gap) + 0.05) * SR);
  const out = new Float32Array(totalLen);
  for (let k = 0; k < notes; k++) {
    const off = Math.floor(k * (noteDur + gap) * SR);
    const nLen = Math.floor(noteDur * SR);
    const fStart = baseFreq * (0.92 + rand() * 0.16);
    const fSweep = (rand() > 0.5 ? 1 : -1) * (450 + rand() * 550);
    let phase = 0;
    for (let i = 0; i < nLen; i++) {
      const u = i / nLen;
      const env = Math.sin(Math.PI * u) * Math.pow(1 - u, 0.3);
      const f = fStart + fSweep * Math.sin(Math.PI * u * 0.85) + 45 * Math.sin(2 * Math.PI * 38 * (i / SR));
      phase += 2 * Math.PI * f / SR;
      out[off + i] += Math.sin(phase) * env * 0.16;
    }
  }
  return out;
}

// === TIMELINE ASSEMBLY (synced 1:1 to churrasqueira scene.js) ===

// Beat 1: 16 Floor tiles pop-in (0.04s to 1.32s)
for (let i = 0; i < 16; i++) {
  const t = 0.04 + i * 0.078;
  const pan = ((i % 4) - 1.5) * 0.25;
  addStereo(t, makeTilePop(0.92 + (i % 5) * 0.045), 0.55, pan);
}

// Beat 2: Plaster wave sweep (1.35s to 2.85s)
addStereo(1.35, makePlasterSweep(1.5), 0.42, 0.0);

// Beat 3: Steel pergola frame snaps (2.85s to 3.28s)
for (let i = 0; i < 5; i++) {
  addStereo(2.86 + i * 0.085, makeMetalClank(0.95 + i * 0.04), 0.45, (i - 2) * 0.2);
}

// Beat 4: 16 Wood ceiling slats snap in (3.30s to 4.25s) + 2 spots
for (let i = 0; i < 16; i++) {
  const t = 3.30 + i * 0.054;
  addStereo(t, makeWoodClack(0.88 + (i % 6) * 0.05), 0.48, ((i % 2) ? 0.15 : -0.15));
}
addStereo(4.22, makeSwitchClick(0.9), 0.45, -0.35);
addStereo(4.30, makeSwitchClick(1.1), 0.45, 0.35);

// Beat 5: Churrasqueira masonry + charcoal cabinets + black granite counter & faucet (4.35s to 5.80s)
addStereo(4.38, makeStoneThud(0.82), 0.68, -0.35);
addStereo(4.64, makeStoneThud(0.98), 0.58, -0.30);
addStereo(4.92, makeWoodClack(0.76), 0.54, 0.10);
addStereo(5.16, makeWoodClack(0.84), 0.52, 0.22);
addStereo(5.42, makeStoneThud(1.15), 0.62, 0.15); // black granite countertop clunk
addStereo(5.66, makeMetalClank(1.25), 0.40, 0.20); // black faucet & sink snap

// Beat 6: Bar table + 4 stools slide & settle (5.80s to 6.80s)
addStereo(5.85, makePlasterSweep(0.35), 0.28, 0.45);
addStereo(6.15, makeStoneThud(1.25), 0.48, 0.35);
addStereo(6.35, makeWoodClack(0.82), 0.50, 0.30);
addStereo(6.50, makeWoodClack(0.90), 0.48, 0.42);
addStereo(6.65, makeWoodClack(0.96), 0.48, 0.35);

// Beat 7: Grass rolls unroll (6.80s to 7.80s)
addStereo(6.82, makeGrassUnroll(0.95), 0.48, -0.15);
addStereo(7.10, makeGrassUnroll(0.75), 0.38, 0.25);

// Beat 8: 3 Stepping stones + shelf + plants + cutting boards (7.80s to 8.70s)
addStereo(7.82, makeStoneThud(0.95), 0.62, -0.3);
addStereo(7.96, makeStoneThud(1.02), 0.62, -0.25);
addStereo(8.10, makeStoneThud(1.08), 0.62, -0.2);
addStereo(8.24, makeMetalClank(1.2), 0.32, 0.0);
addStereo(8.36, makeGrassUnroll(0.38), 0.32, 0.2);

// Beat 9: Pendants & Dusk lighting + BBQ fire ignition (8.70s to 9.95s)
const clicks = [8.78, 8.94, 9.10, 9.26, 9.42, 9.58];
clicks.forEach((t, idx) => {
  addStereo(t, makeSwitchClick(0.9 + idx * 0.07), 0.5, (idx % 2 ? 0.25 : -0.25));
});
addStereo(9.12, makePlasterSweep(0.42), 0.34, -0.35); // soft fire ignition whoosh

// Live BBQ Sizzle & Fire Crackle (ignites at 9.1s, peaks richly in Shot 2: 10.0-12.97s, fades gently in Shots 3-4)
const bbqBuf = makeBbqSizzleAndFire(11.0);
for (let i = 0; i < bbqBuf.length; i++) {
  const t = 9.05 + i / SR;
  const idx = Math.floor(t * SR);
  if (idx >= N) break;
  let env = 0.0;
  if (t < 10.0) env = Math.min(1, (t - 9.05) / 0.4) * 0.22;
  else if (t < 12.97) env = 0.68; // Shot 2 close-up of sizzling steaks on churrasqueira!
  else env = 0.09; // Shots 3 & 4 gentle background
  if (t > 19.5) env *= Math.max(0, (20.0 - t) / 0.5);
  L[idx] += bbqBuf[i] * env * 0.95;
  R[idx] += bbqBuf[i] * env * 0.85;
}

// Peaceful dusk birdsong (9.1s to 19.8s)
const birdTimes = [9.3, 10.6, 11.9, 13.1, 13.9, 14.8, 15.6, 16.4, 17.2, 18.1, 18.9];
birdTimes.forEach((t, idx) => {
  const chirp = makeBirdChirp(2900 + (idx % 4) * 380, (idx % 3) + 2);
  const gain = (t >= 12.97) ? 0.45 : 0.24;
  addStereo(t, chirp, gain, ((idx % 2) ? 0.45 : -0.45));
});

// Subtle warm outdoor air bed throughout
const airRaw = new Float32Array(N);
for (let i = 0; i < N; i++) airRaw[i] = randSigned() * 0.015;
const airLp = lowpass(airRaw, 500);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = t > 19.5 ? Math.max(0, (20.0 - t) / 0.5) : 1.0;
  L[i] = Math.tanh((L[i] + airLp[i]) * 1.15) * 0.88 * fade;
  R[i] = Math.tanh((R[i] + airLp[i]) * 1.15) * 0.88 * fade;
}

// Write 16-bit PCM Stereo WAV
const dataBytes = N * 4;
const buf = Buffer.alloc(44 + dataBytes);
buf.write('RIFF', 0);
buf.writeUInt32LE(36 + dataBytes, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); // PCM
buf.writeUInt16LE(2, 22); // Stereo
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(dataBytes, 40);

let offset = 44;
for (let i = 0; i < N; i++) {
  const ls = Math.max(-1, Math.min(1, L[i]));
  const rs = Math.max(-1, Math.min(1, R[i]));
  buf.writeInt16LE(Math.round(ls * 32767), offset); offset += 2;
  buf.writeInt16LE(Math.round(rs * 32767), offset); offset += 2;
}

fs.writeFileSync('/home/antigravity/asmr-renovation-style/demo/audio.wav', buf);
console.log('Generated audio.wav:', (buf.length / 1024).toFixed(1), 'KB');
