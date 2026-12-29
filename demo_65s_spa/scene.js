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
// DETERMINISTIC PRNG & EASING
// ============================================================================
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20266565);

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
// FAST PHOTOGRAPHIC TEXTURE LOADER + SOBEL NORMAL MAP DERIVATION (256px fast)
// ============================================================================
function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function deriveNormalFromImage(img, strength = 1.6, size = 256) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  const src = ctx.getImageData(0, 0, size, size).data;

  const out = document.createElement('canvas');
  out.width = size; out.height = size;
  const octx = out.getContext('2d');
  const oimg = octx.createImageData(size, size);
  const dst = oimg.data;

  const lum = (x, y) => {
    const xx = (x + size) % size, yy = (y + size) % size;
    const i = (yy * size + xx) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255.0;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = lum(x - 1, y - 1), tc = lum(x, y - 1), tr = lum(x + 1, y - 1);
      const ml = lum(x - 1, y),                         mr = lum(x + 1, y);
      const bl = lum(x - 1, y + 1), bc = lum(x, y + 1), br = lum(x + 1, y + 1);
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const idx = (y * size + x) * 4;
      dst[idx]     = Math.floor((-dx * inv * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.floor((-dy * inv * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.floor((inv * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  octx.putImageData(oimg, 0, 0);
  return out;
}

async function loadPhotoPBR(url, rx = 1, ry = 1, normalStrength = 1.5) {
  const img = await loadImg(url);
  const map = new THREE.Texture(img);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rx, ry);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const normalMap = new THREE.CanvasTexture(deriveNormalFromImage(img, normalStrength, 256));
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(rx, ry);
  return { map, normalMap };
}

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function makeTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

function makeLeafTexture() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.beginPath();
  ctx.moveTo(S * 0.5, S * 0.05);
  ctx.bezierCurveTo(S * 0.90, S * 0.28, S * 0.90, S * 0.74, S * 0.5, S * 0.95);
  ctx.bezierCurveTo(S * 0.10, S * 0.74, S * 0.10, S * 0.28, S * 0.5, S * 0.05);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#eef7e2'); g.addColorStop(0.5, '#c6dca8'); g.addColorStop(1, '#7ea264');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(235, 250, 215, 0.5)'; ctx.lineWidth = 2.0;
  ctx.beginPath(); ctx.moveTo(S * 0.5, S * 0.93); ctx.lineTo(S * 0.5, S * 0.10); ctx.stroke();
  return makeTex(c);
}

function makeGlowSpriteTex(inner = 'rgba(255,212,135,0.92)', mid = 'rgba(255,165,70,0.34)') {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner); g.addColorStop(0.28, mid);
  g.addColorStop(0.68, 'rgba(255,140,45,0.05)'); g.addColorStop(1, 'rgba(255,130,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTex(c);
}

function makeConeLightTex() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, 10, 2, S / 2, S * 0.44, S * 0.48);
  g.addColorStop(0, 'rgba(255, 224, 155, 0.90)');
  g.addColorStop(0.32, 'rgba(255, 174, 82, 0.34)');
  g.addColorStop(0.70, 'rgba(255, 145, 50, 0.05)');
  g.addColorStop(1, 'rgba(255, 130, 35, 0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTex(c);
}

function makeContactAOTex() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 5, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.52)'); g.addColorStop(0.55, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTex(c);
}

// ============================================================================
// MAIN ASYNC INIT (65.0s Photorealistic Spa Ofurô & Fire Pit Sanctuary)
// ============================================================================
async function init() {
  const [
    rawConcPBR, plasterPBR, tilePBR, woodPBR, granitePBR,
    microPBR, dirtPBR, turfPBR, embersPBR, linenPBR,
  ] = await Promise.all([
    loadPhotoPBR('./textures/raw_concrete.jpg', 1, 1, 2.0),
    loadPhotoPBR('./textures/plaster_stucco.jpg', 2, 2, 1.0),
    loadPhotoPBR('./textures/porcelain_tile.jpg', 1, 1, 0.8),
    loadPhotoPBR('./textures/warm_wood.jpg', 1, 1, 1.4),
    loadPhotoPBR('./textures/black_granite.jpg', 2, 1, 1.3),
    loadPhotoPBR('./textures/microcement.jpg', 1, 2, 1.2),
    loadPhotoPBR('./textures/raw_dirt.jpg', 2, 2, 1.8),
    loadPhotoPBR('./textures/grass_turf.jpg', 3, 2, 1.6),
    loadPhotoPBR('./textures/bbq_embers.jpg', 1, 1, 1.8),
    loadPhotoPBR('./textures/linen_fabric.jpg', 2, 2, 1.5),
  ]);

  const W = 720, H = 1280;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H); renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.65;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, W / H, 0.05, 80);

  const pmremGen = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGen.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.44;

  // Physically-Based Atmospheric Scattering Sky
  const sky = new Sky(); sky.scale.setScalar(60); scene.add(sky);
  const skyU = sky.material.uniforms;
  skyU['turbidity'].value = 2.4; skyU['rayleigh'].value = 2.0;
  skyU['mieCoefficient'].value = 0.005; skyU['mieDirectionalG'].value = 0.82;
  const skySunVec = new THREE.Vector3();

  // Post-Processing: RenderPass -> Calibrated Dusk-Only Bloom -> Film Grade -> OutputPass
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.44, 1.12);
  composer.addPass(bloomPass);

  // Combined Post-Process: Texture Unsharp-Mask Clarity + Architectural Contour Accentuation + edit-labs-ai Optical Flash Transition + Filmic Grade
  const filmGradePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(W, H) },
      uTime: { value: 0 },
      uDusk: { value: 0 },
      uFlash: { value: 0 }, // edit-labs-ai gradual optical blur + soft warm-white flash (0..1)
    },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uDusk;
      uniform float uFlash;
      varying vec2 vUv;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

      void main() {
        vec2 px = 1.0 / uResolution;
        vec3 center = texture2D(tDiffuse, vUv).rgb;

        // 1. 3x3 Unsharp-Mask Micro-Texture Clarity + Sobel Architectural Contour Accentuation
        vec3 tl = texture2D(tDiffuse, vUv + px * vec2(-1.0,  1.0)).rgb;
        vec3 tc = texture2D(tDiffuse, vUv + px * vec2( 0.0,  1.0)).rgb;
        vec3 tr = texture2D(tDiffuse, vUv + px * vec2( 1.0,  1.0)).rgb;
        vec3 ml = texture2D(tDiffuse, vUv + px * vec2(-1.0,  0.0)).rgb;
        vec3 mr = texture2D(tDiffuse, vUv + px * vec2( 1.0,  0.0)).rgb;
        vec3 bl = texture2D(tDiffuse, vUv + px * vec2(-1.0, -1.0)).rgb;
        vec3 bc = texture2D(tDiffuse, vUv + px * vec2( 0.0, -1.0)).rgb;
        vec3 br = texture2D(tDiffuse, vUv + px * vec2( 1.0, -1.0)).rgb;

        vec3 blur3 = (tl + tc + tr + ml + center * 2.0 + mr + bl + bc + br) / 10.0;
        vec3 detail = center - blur3;
        // Valorizar texturas: crisp photographic micro-detail boost
        vec3 c = center + detail * 0.58;

        // Valorizar contornos: subtle Sobel architectural bevel & crease definition (never cartoonish)
        float gx = -luma(tl) - 2.0 * luma(ml) - luma(bl) + luma(tr) + 2.0 * luma(mr) + luma(br);
        float gy = -luma(tl) - 2.0 * luma(tc) - luma(tr) + luma(bl) + 2.0 * luma(bc) + luma(br);
        float edge = clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);
        float contourMask = smoothstep(0.08, 0.42, edge);
        // Subtle dark crease grounding on architectural edges
        c *= 1.0 - contourMask * 0.14;

        // 2. edit-labs-ai Optical Flash Transition (gradual Gaussian-style defocus + soft warm-white bloom)
        if (uFlash > 0.005) {
          float r = uFlash * 14.0;
          vec3 fBlur = c * 0.20;
          fBlur += texture2D(tDiffuse, vUv + px * vec2( r,  0.0)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2(-r,  0.0)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2( 0.0,  r)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2( 0.0, -r)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2( r*0.7,  r*0.7)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2(-r*0.7,  r*0.7)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2( r*0.7, -r*0.7)).rgb * 0.10;
          fBlur += texture2D(tDiffuse, vUv + px * vec2(-r*0.7, -r*0.7)).rgb * 0.10;
          c = mix(fBlur, vec3(1.0, 0.97, 0.92), clamp(uFlash * 0.88, 0.0, 0.90));
        }

        // 3. Filmic S-curve micro-contrast, dusk split-tone, gentle vignette & fine camera grain
        c = mix(c, smoothstep(0.0, 1.0, c), 0.11);
        float lum = luma(c);
        c += mix(vec3(-0.006, 0.0, 0.010), vec3(0.016, 0.006, -0.006), lum) * uDusk;
        float d = length((vUv - 0.5) * vec2(1.0, 1.25));
        c *= smoothstep(1.18, 0.36, d) * 0.17 + 0.83;
        float g = (hash(vUv * vec2(720.0, 1280.0) + floor(uTime * 30.0)) - 0.5) * 0.015;
        gl_FragColor = vec4(max(c + g, 0.0), 1.0);
      }
    `,
  });
  composer.addPass(filmGradePass);
  composer.addPass(new OutputPass());

  // ============================================================================
  // SHARED PHOTOGRAPHIC PBR MATERIALS
  // ============================================================================
  const leafAlphaTex = makeLeafTexture();
  const glowTex = makeGlowSpriteTex();
  const cyanGlowTex = makeGlowSpriteTex('rgba(110,245,255,0.92)', 'rgba(30,210,225,0.34)');
  const steamTex = makeGlowSpriteTex('rgba(245,250,255,0.55)', 'rgba(235,245,255,0.18)');
  const coneTex = makeConeLightTex();
  const contactAOTex = makeContactAOTex();

  const matRawConcrete = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92,
  });
  const matRawScreed = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.65, 0.65), color: '#9c968d', roughness: 0.90,
  });

  const plasterWaveUniforms = { uWaveY: { value: -1.0 }, uWavePhase: { value: 0.0 } };
  const matPlasterWave = new THREE.MeshStandardMaterial({
    map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.32, 0.32), roughness: 0.86,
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

  const matTile = new THREE.MeshPhysicalMaterial({
    map: tilePBR.map, normalMap: tilePBR.normalMap, normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.56, metalness: 0.03, clearcoat: 0.08, clearcoatRoughness: 0.52,
  });
  const matSteel = new THREE.MeshStandardMaterial({ color: '#1e2126', roughness: 0.34, metalness: 0.78 });
  const matChrome = new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.16, metalness: 0.94 });
  const matWood = new THREE.MeshPhysicalMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.48, metalness: 0.03, clearcoat: 0.16, clearcoatRoughness: 0.42,
  });
  const matGranite = new THREE.MeshPhysicalMaterial({
    map: granitePBR.map, normalMap: granitePBR.normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.24, metalness: 0.06, clearcoat: 0.55, clearcoatRoughness: 0.22,
  });
  const matMicrocement = new THREE.MeshStandardMaterial({
    map: microPBR.map, normalMap: microPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.78,
  });
  const matLinen = new THREE.MeshStandardMaterial({
    map: linenPBR.map, normalMap: linenPBR.normalMap, normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.92,
  });
  const matTerracotta = new THREE.MeshStandardMaterial({
    map: linenPBR.map, normalMap: linenPBR.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), color: '#b55d3c', roughness: 0.90,
  });
  const matOlivePillow = new THREE.MeshStandardMaterial({
    map: linenPBR.map, normalMap: linenPBR.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), color: '#637552', roughness: 0.90,
  });
  const matDirt = new THREE.MeshStandardMaterial({
    map: dirtPBR.map, normalMap: dirtPBR.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.96,
  });
  const matTurf = new THREE.MeshStandardMaterial({
    map: turfPBR.map, normalMap: turfPBR.normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.90,
  });
  const matSteppingStone = new THREE.MeshStandardMaterial({
    map: microPBR.map, normalMap: microPBR.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), color: '#c9c4bb', roughness: 0.84,
  });
  const matCeramicPot = new THREE.MeshPhysicalMaterial({
    color: '#9c9488', roughness: 0.56, clearcoat: 0.20, clearcoatRoughness: 0.42,
  });
  const matContactAO = new THREE.MeshBasicMaterial({ map: contactAOTex, transparent: true, depthWrite: false, opacity: 0.72 });

  // ============================================================================
  // LIGHTING RIG (Fast Soft 1024 Shadows + Calibrated Dusk Lights)
  // ============================================================================
  const hemiLight = new THREE.HemisphereLight('#d6e8ff', '#8b7e6c', 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#fff5e4', 1.35);
  sunLight.position.set(-4.2, 10.5, 4.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1; sunLight.shadow.camera.far = 26;
  sunLight.shadow.camera.left = -5.5; sunLight.shadow.camera.right = 5.5;
  sunLight.shadow.camera.top = 7.0; sunLight.shadow.camera.bottom = -4.5;
  sunLight.shadow.bias = -0.0008; sunLight.shadow.normalBias = 0.03; sunLight.shadow.radius = 4;
  scene.add(sunLight);

  const bounceLight = new THREE.DirectionalLight('#c4d8f2', 0.36);
  bounceLight.position.set(3.5, 4.5, 6.0);
  scene.add(bounceLight);

  const spotLeftLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8); spotLeftLight.position.set(-1.15, 2.75, -1.0); scene.add(spotLeftLight);
  const spotMidLight  = new THREE.PointLight('#ffaa4e', 0, 4.4, 1.8); spotMidLight.position.set(0.0, 2.75, -1.0); scene.add(spotMidLight);
  const spotRightLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8); spotRightLight.position.set(1.15, 2.75, -1.0); scene.add(spotRightLight);
  const shelfLedLight = new THREE.PointLight('#ffb156', 0, 2.9, 2.0); shelfLedLight.position.set(0.72, 1.92, -2.28); scene.add(shelfLedLight);
  const pendantLight1 = new THREE.PointLight('#ff9d3b', 0, 4.2, 1.8); pendantLight1.position.set(0.68, 1.84, 0.02); scene.add(pendantLight1);
  const pendantLight2 = new THREE.PointLight('#ff9d3b', 0, 4.2, 1.8); pendantLight2.position.set(1.26, 1.84, 0.02); scene.add(pendantLight2);
  const sconceLight   = new THREE.PointLight('#ffab4e', 0, 3.6, 1.9); sconceLight.position.set(1.66, 1.86, 0.12); scene.add(sconceLight);
  const spaUnderLight = new THREE.PointLight('#2ee2ee', 0, 3.4, 1.8); spaUnderLight.position.set(-0.92, 0.92, -1.65); scene.add(spaUnderLight);
  const firePitLight  = new THREE.PointLight('#ff6a1a', 0, 4.2, 1.7); firePitLight.position.set(0.72, 0.72, -0.02); scene.add(firePitLight);
  const plantUpLight  = new THREE.PointLight('#ffb24c', 0, 3.2, 1.7); plantUpLight.position.set(1.52, 0.38, 1.82); scene.add(plantUpLight);

  // ============================================================================
  // 0. BASE COURTYARD & BACKGROUND TREE
  // ============================================================================
  function addMesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], cast = true, recv = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos); m.rotation.set(...rot);
    m.castShadow = cast; m.receiveShadow = recv;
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
  addMesh(new THREE.BoxGeometry(3.96, 3.45, 0.16), matRawConcrete, [0, 1.725, -2.78]);
  addMesh(new THREE.BoxGeometry(0.16, 4.9, 7.6), matRawConcrete, [-1.98, 2.45, 1.0]);
  addMesh(new THREE.BoxGeometry(0.16, 5.0, 7.6), matRawConcrete, [1.98, 2.50, 1.0]);
  addMesh(new RoundedBoxGeometry(3.96, 0.07, 0.22, 2, 0.012), matRawConcrete, [0, 3.46, -2.78]);

  addMesh(new THREE.PlaneGeometry(3.82, 3.44), matPlasterWave, [0, 1.72, -2.685], [0, 0, 0], false, true);
  addMesh(new THREE.PlaneGeometry(7.4, 4.85), matPlasterWave, [-1.885, 2.42, 1.0], [0, Math.PI / 2, 0], false, true);
  addMesh(new THREE.PlaneGeometry(7.4, 4.95), matPlasterWave, [1.885, 2.47, 1.0], [0, -Math.PI / 2, 0], false, true);

  function makeCurvedLeafGeo(w, h) {
    const g = new THREE.PlaneGeometry(w, h, 2, 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), u = (y + h * 0.5) / h;
      p.setZ(i, -Math.pow(u - 0.35, 2) * h * 0.25 + Math.abs(x) * 0.18);
    }
    g.computeVertexNormals();
    return g;
  }

  // Background Tree Crown
  {
    const treeGroup = new THREE.Group(); treeGroup.position.set(-0.92, 3.55, -3.55);
    const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.085, 1.9, 7), new THREE.MeshStandardMaterial({ color: '#4a3d30', roughness: 0.95 }));
    b1.position.set(0, -0.25, 0); b1.rotation.z = -0.18; treeGroup.add(b1);
    const leaves = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.28, 0.28),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#5c7f3b', roughness: 0.55, side: THREE.DoubleSide }),
      500
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 500; i++) {
      const theta = rng() * Math.PI * 2, phi = Math.acos(2 * rng() - 1), rad = Math.pow(rng(), 0.45) * 1.25;
      dummy.position.set(Math.sin(phi) * Math.cos(theta) * rad * 1.3, Math.cos(phi) * rad * 0.9 + 0.55, Math.sin(phi) * Math.sin(theta) * rad * 0.9);
      dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      const s = 0.7 + rng() * 0.9; dummy.scale.set(s, s, s); dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.24 + (rng() - 0.5) * 0.05, 0.40 + rng() * 0.15, 0.26 + rng() * 0.18);
      leaves.setColorAt(i, c);
    }
    leaves.instanceMatrix.needsUpdate = true; leaves.instanceColor.needsUpdate = true;
    treeGroup.add(leaves); scene.add(treeGroup);
  }

  // ============================================================================
  // BEAT 1: 16 PORCELAIN FLOOR TILES (0.10s – 2.55s)
  // ============================================================================
  const tiles = [];
  {
    const cols = 4, rows = 4, tw = 3.74 / cols, td = 3.54 / rows;
    const geo = new RoundedBoxGeometry(tw - 0.010, 0.024, td - 0.010, 2, 0.004);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const m = new THREE.Mesh(geo, matTile);
        m.position.set(-1.87 + tw * (c + 0.5), 0.092, -2.67 + td * (r + 0.5));
        m.receiveShadow = true; m.visible = false; scene.add(m);
        tiles.push({ mesh: m, baseY: 0.092, tStart: 0.10 + idx * 0.15 });
        idx++;
      }
    }
  }

  // ============================================================================
  // BEAT 3: 18 VERTICAL CEDAR WOOD SLATS (RIPADO DE MADEIRA: 5.80s – 7.35s)
  // ============================================================================
  const wallSlats = [];
  {
    const nW = 18;
    const slatGeo = new RoundedBoxGeometry(0.068, 2.66, 0.032, 2, 0.004);
    for (let i = 0; i < nW; i++) {
      const x = 0.08 + i * 0.098;
      const m = addMesh(slatGeo, matWood, [x, 1.43, -2.66], [0, 0, 0], true, true);
      m.visible = false;
      wallSlats.push({ mesh: m, baseX: x, tStart: 5.82 + i * 0.082 });
    }
  }

  // ============================================================================
  // BEAT 4: STEEL PERGOLA FRAME (7.40s – 9.15s)
  // ============================================================================
  const steelBeams = [];
  {
    steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(3.84, 0.19, 0.12, 2, 0.008), matSteel, [0, 2.95, 0.72]), baseY: 2.95, tStart: 7.42 });
    steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(3.84, 0.12, 0.08, 2, 0.006), matSteel, [0, 2.74, -2.64]), baseY: 2.74, tStart: 7.65 });
    for (let i = 0; i < 5; i++) {
      const x = -1.82 + i * 0.91;
      steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(0.065, 0.11, 3.42, 2, 0.006), matSteel, [x, 2.84, -0.96], [0.058, 0, 0]), baseY: 2.84, tStart: 7.88 + i * 0.23 });
    }
    steelBeams.forEach((b) => (b.mesh.visible = false));
  }

  // ============================================================================
  // BEAT 5: 16 CEDAR ROOF SLATS + ROOF BACKING + 3 SPOTS (9.20s – 12.15s)
  // ============================================================================
  const ceilingSlats = [];
  const roofBacking = addMesh(
    new THREE.BoxGeometry(3.84, 0.03, 3.36),
    new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.9 }),
    [0, 3.03, -0.96], [0.058, 0, 0], true, false
  );
  roofBacking.visible = false;

  {
    const nSlats = 16, z0 = -2.56, z1 = 0.62;
    const slatGeo = new RoundedBoxGeometry(3.78, 0.038, (z1 - z0) / nSlats - 0.011, 2, 0.004);
    for (let i = 0; i < nSlats; i++) {
      const u = i / (nSlats - 1), z = lerp(z0, z1, u), y = lerp(2.81, 3.00, u);
      const plankMat = new THREE.MeshPhysicalMaterial({
        map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.56, metalness: 0.03,
        color: new THREE.Color().setHSL(0.075 + (rng() - 0.5) * 0.010, 0.18, 0.92 + (rng() - 0.5) * 0.14),
      });
      const m = addMesh(slatGeo, plankMat, [0, y, z], [0.058, 0, 0], false, true);
      m.visible = false;
      ceilingSlats.push({ mesh: m, baseY: y, tStart: 9.22 + i * 0.145 });
    }
  }

  const spotCans = [], spotLensMats = [];
  {
    const canGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.11, 18);
    const lensGeo = new THREE.CircleGeometry(0.044, 16);
    [[-1.18, 2.86, -1.05, 11.65], [0.0, 2.86, -1.05, 11.82], [1.18, 2.86, -1.05, 11.98]].forEach(([x, y, z, tStart]) => {
      const g = new THREE.Group(); g.position.set(x, y, z);
      g.add(new THREE.Mesh(canGeo, matSteel));
      const lMat = new THREE.MeshBasicMaterial({ color: '#332920' });
      spotLensMats.push(lMat);
      const lens = new THREE.Mesh(lensGeo, lMat);
      lens.rotation.x = Math.PI / 2; lens.position.y = -0.056;
      g.add(lens); g.visible = false; scene.add(g);
      spotCans.push({ mesh: g, baseY: y, tStart });
    });
  }

  // ============================================================================
  // BEAT 6: RAISED TEAK WOOD SPA DECK PLATFORM (12.20s – 14.95s)
  // ============================================================================
  const deckBase = addMesh(
    new RoundedBoxGeometry(2.04, 0.22, 2.12, 2, 0.006),
    new THREE.MeshStandardMaterial({ color: '#2b241e', roughness: 0.9 }),
    [-0.86, 0.20, -1.61]
  );
  deckBase.visible = false;

  const deckPlanks = [];
  {
    const nP = 12, pz0 = -2.64, pz1 = -0.56, pd = (pz1 - pz0) / nP;
    const pGeo = new RoundedBoxGeometry(2.06, 0.042, pd - 0.010, 2, 0.005);
    for (let i = 0; i < nP; i++) {
      const z = pz0 + pd * (i + 0.5);
      const m = addMesh(pGeo, matWood, [-0.86, 0.33, z], [0, 0, 0], true, true);
      m.visible = false;
      deckPlanks.push({ mesh: m, baseY: 0.33, tStart: 12.50 + i * 0.19 });
    }
  }

  // ============================================================================
  // BEAT 7 & 8: HEATED CEDAR & GRANITE OFURÔ SPA TUB + STEAMING TURQUOISE WATER
  // ============================================================================
  const ofuroGroup = new THREE.Group();
  const spaWaterGroup = new THREE.Group();
  let spaWaterMesh, spaWaterfallMesh, spaSteamPoints, spaWaterUniforms, spaGlowMat;

  {
    const sx = -0.92, sz = -1.65;
    // Cedar stave cylindrical ofurô body (on top of deck y=0.35 -> 1.04)
    const outerTub = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.74, 0.68, 36, 1, true), matWood);
    outerTub.position.set(sx, 0.69, sz); outerTub.castShadow = outerTub.receiveShadow = true;
    ofuroGroup.add(outerTub);

    // 2 Matte-black architectural steel barrel bands around the cedar ofurô
    [0.50, 0.88].forEach((by) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.758, 0.012, 10, 42), matSteel);
      band.rotation.x = Math.PI / 2; band.position.set(sx, by, sz);
      ofuroGroup.add(band);
    });

    // Honed Black São Gabriel Granite Top Rim Ring (Torus / Lathe)
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.068, 14, 42), matGranite);
    rim.rotation.x = Math.PI / 2; rim.scale.set(1, 1, 0.45); rim.position.set(sx, 1.03, sz);
    rim.castShadow = rim.receiveShadow = true;
    ofuroGroup.add(rim);

    // Dark teal interior tub floor
    const tubFloor = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.06, 32), new THREE.MeshStandardMaterial({ color: '#104954', roughness: 0.35 }));
    tubFloor.position.set(sx, 0.44, sz); ofuroGroup.add(tubFloor);

    // Dark Granite Waterfall Feature Column behind the Ofurô + Chrome Spout
    const wfCol = new THREE.Mesh(new RoundedBoxGeometry(0.66, 1.56, 0.28, 2, 0.010), matGranite);
    wfCol.position.set(sx, 1.12, -2.52); wfCol.castShadow = wfCol.receiveShadow = true;
    ofuroGroup.add(wfCol);

    const spout = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.042, 0.24, 2, 0.006), matChrome);
    spout.position.set(sx, 1.56, -2.30); spout.castShadow = true;
    ofuroGroup.add(spout);

    ofuroGroup.visible = false;
    scene.add(ofuroGroup);

    // Steaming Turquoise Fresnel Spa Water
    spaWaterUniforms = { uTime: { value: 0 }, uGlow: { value: 0 } };
    const wGeo = new THREE.CircleGeometry(0.70, 40);
    const wMat = new THREE.ShaderMaterial({
      transparent: true, uniforms: spaWaterUniforms,
      vertexShader: `
        uniform float uTime; varying vec2 vUv; varying vec3 vWorldPos;
        void main() {
          vUv = uv; vec3 p = position;
          float d = length((uv - vec2(0.5, 0.85)) * 2.0);
          p.z += sin(d * 18.0 - uTime * 5.8) * exp(-d * 1.4) * 0.009 + sin(p.x * 12.0 + uTime * 3.0) * 0.004;
          vec4 wp = modelMatrix * vec4(p, 1.0); vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime; uniform float uGlow; varying vec2 vUv; varying vec3 vWorldPos;
        void main() {
          float c1 = sin(vUv.x * 26.0 + sin(vUv.y * 14.0 + uTime * 2.0) * 1.3 + uTime * 1.7);
          float c2 = cos(vUv.y * 24.0 - sin(vUv.x * 16.0 - uTime * 1.8) * 1.2 - uTime * 2.1);
          float caustic = pow(clamp((c1 * c2) * 0.5 + 0.5, 0.0, 1.0), 2.2);
          vec3 deepCol = mix(vec3(0.05, 0.38, 0.46), vec3(0.04, 0.58, 0.68), uGlow);
          vec3 brightCol = mix(vec3(0.24, 0.76, 0.82), vec3(0.36, 0.96, 1.0), uGlow);
          float rEdge = smoothstep(0.34, 0.50, length(vUv - 0.5));
          vec3 col = mix(deepCol, brightCol, caustic * 0.55 + rEdge * 0.32 * uGlow);
          float wfD = length((vUv - vec2(0.5, 0.86)) * vec2(1.4, 2.0));
          float foam = smoothstep(0.26, 0.04, wfD) * (0.68 + 0.32 * sin(uTime * 13.0 + wfD * 26.0));
          col = mix(col, vec3(0.95, 0.99, 1.0), foam * 0.82);
          gl_FragColor = vec4(col, 0.86);
        }
      `,
    });
    spaWaterMesh = new THREE.Mesh(wGeo, wMat);
    spaWaterMesh.rotation.x = -Math.PI / 2; spaWaterMesh.position.set(sx, 0.98, sz);
    spaWaterGroup.add(spaWaterMesh);

    // Waterfall Sheet flowing from Chrome Spout into Ofurô
    const wfGeo = new THREE.PlaneGeometry(0.32, 0.62, 8, 16);
    const wp = wfGeo.attributes.position;
    for (let i = 0; i < wp.count; i++) {
      const u = clamp((0.31 - wp.getY(i)) / 0.62);
      wp.setZ(i, Math.pow(u, 0.65) * 0.16);
    }
    wfGeo.computeVertexNormals();
    spaWaterfallMesh = new THREE.Mesh(wfGeo, new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, uniforms: spaWaterUniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uGlow; varying vec2 vUv;
        void main() {
          float fy = vUv.y * 5.5 + uTime * 9.5;
          float s = mix(sin(vUv.x * 36.0 + sin(fy * 0.8) * 1.4) * 0.5 + 0.5, sin(vUv.x * 70.0 - fy * 1.3) * 0.5 + 0.5, 0.42);
          float foam = smoothstep(0.28, 0.0, vUv.y) * 0.6;
          vec3 col = mix(vec3(0.72, 0.93, 0.96), vec3(0.98, 1.0, 1.0), s * 0.66 + foam) + vec3(0.08, 0.34, 0.40) * uGlow;
          float mask = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          gl_FragColor = vec4(col, clamp((0.46 + 0.38 * s + foam * 0.3) * mask, 0.0, 0.92));
        }
      `,
    }));
    spaWaterfallMesh.position.set(sx, 1.26, -2.22);
    spaWaterGroup.add(spaWaterfallMesh);

    // Rising Soft Spa Steam Wisps (using soft radial steamTex!)
    const stCount = 26;
    const stPos = new Float32Array(stCount * 3);
    for (let i = 0; i < stCount; i++) {
      const a = rng() * Math.PI * 2, r = rng() * 0.55;
      stPos[i * 3] = sx + Math.cos(a) * r;
      stPos[i * 3 + 1] = 1.04 + rng() * 0.38;
      stPos[i * 3 + 2] = sz + Math.sin(a) * r;
    }
    const stGeo = new THREE.BufferGeometry(); stGeo.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
    spaSteamPoints = new THREE.Points(
      stGeo,
      new THREE.PointsMaterial({ map: steamTex, color: '#f2f7fa', size: 0.28, transparent: true, opacity: 0.22, depthWrite: false })
    );
    spaWaterGroup.add(spaSteamPoints);

    spaGlowMat = new THREE.SpriteMaterial({ map: cyanGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const spGlow = new THREE.Sprite(spaGlowMat); spGlow.position.set(sx, 1.04, sz); spGlow.scale.set(1.55, 1.1, 1);
    spaWaterGroup.add(spGlow);

    spaWaterGroup.visible = false;
    scene.add(spaWaterGroup);
  }

  // ============================================================================
  // BEAT 9: BUILT-IN L-SHAPED LOUNGE BENCH + PLUSH LINEN CUSHIONS & PILLOWS
  // ============================================================================
  const benchGroup = new THREE.Group();
  const cushions = [];
  {
    // Microcement L-Bench along right wall (x: 1.24 to 1.86, z: -1.15 to +0.62) & back-right return
    const bRight = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.40, 1.78, 2, 0.008), matMicrocement);
    bRight.position.set(1.54, 0.30, -0.26); bRight.castShadow = bRight.receiveShadow = true;
    benchGroup.add(bRight);

    const bBack = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.40, 0.62, 2, 0.008), matMicrocement);
    bBack.position.set(1.26, 0.30, -1.42); bBack.castShadow = bBack.receiveShadow = true;
    benchGroup.add(bBack);

    const bAO = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), matContactAO);
    bAO.rotation.x = -Math.PI / 2; bAO.position.set(1.38, 0.105, -0.45);
    benchGroup.add(bAO);

    benchGroup.visible = false;
    scene.add(benchGroup);

    // Plush Woven Cream Linen Seat & Back Cushions + Terracotta/Olive Throw Pillows!
    const cushSpecs = [
      { geo: new RoundedBoxGeometry(0.60, 0.14, 1.72, 3, 0.045), mat: matLinen, pos: [1.54, 0.56, -0.26], rot: [0, 0, 0], tStart: 20.25 },
      { geo: new RoundedBoxGeometry(1.12, 0.14, 0.58, 3, 0.045), mat: matLinen, pos: [1.26, 0.56, -1.40], rot: [0, 0, 0], tStart: 20.52 },
      { geo: new RoundedBoxGeometry(0.14, 0.42, 1.66, 3, 0.045), mat: matLinen, pos: [1.78, 0.82, -0.26], rot: [0, 0, -0.10], tStart: 20.80 },
      { geo: new RoundedBoxGeometry(0.38, 0.36, 0.13, 3, 0.048), mat: matTerracotta, pos: [1.62, 0.80, 0.25], rot: [0.12, -1.25, -0.18], tStart: 21.10 },
      { geo: new RoundedBoxGeometry(0.36, 0.34, 0.12, 3, 0.045), mat: matOlivePillow, pos: [1.60, 0.79, -0.35], rot: [-0.08, -1.45, -0.16], tStart: 21.30 },
      { geo: new RoundedBoxGeometry(0.38, 0.36, 0.13, 3, 0.048), mat: matTerracotta, pos: [1.22, 0.80, -1.52], rot: [-0.22, 0.18, 0.05], tStart: 21.50 },
    ];
    cushSpecs.forEach((cs) => {
      const m = addMesh(cs.geo, cs.mat, cs.pos, cs.rot, true, true);
      m.visible = false;
      cushions.push({ mesh: m, baseY: cs.pos[1], tStart: cs.tStart });
    });
  }

  // ============================================================================
  // BEAT 10: ROUND MICROCEMENT FIRE PIT TABLE (FOGO DE CHÃO) + FLAMES!
  // ============================================================================
  const firePitGroup = new THREE.Group();
  const pitFireGroup = new THREE.Group();
  let pitEmbersMat, pitFireUniforms, pitSmokePoints;

  {
    const fx = 0.68, fz = -0.04;
    // Sculptural round microcement fire pit bowl
    const pitBody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.40, 32), matMicrocement);
    pitBody.position.set(fx, 0.295, fz); pitBody.castShadow = pitBody.receiveShadow = true;
    firePitGroup.add(pitBody);

    const pitRim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.048, 12, 36), matMicrocement);
    pitRim.rotation.x = Math.PI / 2; pitRim.scale.set(1, 1, 0.55); pitRim.position.set(fx, 0.52, fz);
    firePitGroup.add(pitRim);

    // Dark volcanic lava stones ring inside pit
    const lavaGeo = new THREE.IcosahedronGeometry(0.036, 1);
    const lava = new THREE.InstancedMesh(lavaGeo, matGranite, 42);
    const d = new THREE.Object3D();
    for (let i = 0; i < 42; i++) {
      const a = rng() * Math.PI * 2, r = 0.05 + rng() * 0.28;
      d.position.set(fx + Math.cos(a) * r, 0.50 + rng() * 0.03, fz + Math.sin(a) * r);
      d.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      d.scale.set(0.8 + rng() * 0.6, 0.5 + rng() * 0.4, 0.8 + rng() * 0.6);
      d.updateMatrix(); lava.setMatrixAt(i, d.matrix);
    }
    lava.instanceMatrix.needsUpdate = true; firePitGroup.add(lava);

    const fAO = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), matContactAO);
    fAO.rotation.x = -Math.PI / 2; fAO.position.set(fx, 0.105, fz);
    firePitGroup.add(fAO);

    firePitGroup.visible = false;
    scene.add(firePitGroup);

    // Glowing Embers + Animated Volumetric Flames + Soft Rising Sparks/Smoke
    pitEmbersMat = new THREE.MeshStandardMaterial({
      map: embersPBR.map, normalMap: embersPBR.normalMap,
      emissiveMap: embersPBR.map, emissive: new THREE.Color('#ff520e'), emissiveIntensity: 0.0, roughness: 0.9,
    });
    const emberDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 24), pitEmbersMat);
    emberDisc.position.set(fx, 0.50, fz); pitFireGroup.add(emberDisc);

    pitFireUniforms = { uTime: { value: 0 }, uIntensity: { value: 0 } };
    const flameMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: pitFireUniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uIntensity; varying vec2 vUv;
        void main() {
          float sway = sin(vUv.y * 8.5 - uTime * 10.5 + vUv.x * 8.0) * 0.14 * vUv.y;
          float x = abs((vUv.x - 0.5) + sway);
          float shape = smoothstep(0.46 * (1.0 - vUv.y * 0.84), 0.0, x) * smoothstep(1.0, 0.15, vUv.y) * smoothstep(0.0, 0.12, vUv.y);
          float flk = 0.72 + 0.28 * sin(uTime * 15.0 + vUv.x * 12.0);
          vec3 col = mix(vec3(1.5, 0.30, 0.02), vec3(2.3, 1.50, 0.38), clamp(1.0 - vUv.y * 0.88, 0.0, 1.0));
          gl_FragColor = vec4(col * shape * flk * uIntensity, shape * uIntensity * 0.88);
        }
      `,
    });
    for (let k = 0; k < 3; k++) {
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), flameMat);
      fl.position.set(fx, 0.67, fz); fl.rotation.y = (k / 3) * Math.PI;
      pitFireGroup.add(fl);
    }

    const spPos = new Float32Array(20 * 3);
    for (let i = 0; i < 20; i++) {
      spPos[i * 3] = fx + (rng() - 0.5) * 0.34;
      spPos[i * 3 + 1] = 0.66 + rng() * 0.45;
      spPos[i * 3 + 2] = fz + (rng() - 0.5) * 0.34;
    }
    const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    pitSmokePoints = new THREE.Points(
      spGeo,
      new THREE.PointsMaterial({ map: glowTex, color: '#ffbb66', size: 0.045, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    pitFireGroup.add(pitSmokePoints);
    pitFireGroup.visible = false; scene.add(pitFireGroup);
  }

  // ============================================================================
  // BEAT 11 & 12: UNROLLING TURF + 6,500 SHORT ESMERALDA GRASS TUFTS + STEPPING STONES
  // ============================================================================
  const turfPlane = addMesh(new THREE.PlaneGeometry(3.84, 2.55), matTurf, [0, 0.012, 2.18], [-Math.PI / 2, 0, 0], false, true);
  turfPlane.visible = false;

  const rollGeo = new THREE.CylinderGeometry(0.17, 0.17, 1.72, 22); rollGeo.rotateZ(Math.PI / 2);
  const grassRollLeft = addMesh(rollGeo, matTurf, [-0.92, 0.17, 0.96]);
  const grassRollRight = addMesh(rollGeo, matTurf, [0.92, 0.17, 0.96]);
  grassRollLeft.visible = false; grassRollRight.visible = false;

  function makeNaturalGrassTuftGeo() {
    const positions = [], colors = [], normals = [];
    const rootCol = new THREE.Color('#1c3211'), midCol = new THREE.Color('#355a1f'), tipCol = new THREE.Color('#517c2c');
    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2 + b * 0.47;
      const ox = Math.cos(ang) * 0.012, oz = Math.sin(ang) * 0.012;
      const w = 0.0055, h = 0.038 + (b % 3) * 0.010, lean = 0.018 + (b % 2) * 0.010;
      const lx = Math.cos(ang) * lean, lz = Math.sin(ang) * lean;
      const px = -Math.sin(ang) * w, pz = Math.cos(ang) * w;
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

  const grassTuftsCount = 6200;
  const grassTuftsData = [];
  let grassSettled = false;
  const grassBladesMesh = new THREE.InstancedMesh(
    makeNaturalGrassTuftGeo(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, side: THREE.DoubleSide }),
    grassTuftsCount
  );
  {
    const c = new THREE.Color();
    const stoneZones = [[-0.86, 1.34], [-0.82, 1.98], [-0.78, 2.62]];
    for (let i = 0; i < grassTuftsCount; i++) {
      let x = -1.78 + rng() * 3.56, z = 0.94 + rng() * 2.44;
      if (x < -1.56 || stoneZones.some(([sx, sz]) => Math.abs(x - sx) < 0.28 && Math.abs(z - sz) < 0.26)) x = 0.05 + rng() * 1.72;
      grassTuftsData.push({ x, z, rotY: rng() * Math.PI * 2, s: 0.72 + rng() * 0.52 });
      c.setHSL(0.25 + (rng() - 0.5) * 0.03, 0.14, 0.80 + rng() * 0.24);
      grassBladesMesh.setColorAt(i, c);
    }
    grassBladesMesh.instanceColor.needsUpdate = true;
    grassBladesMesh.visible = false;
    scene.add(grassBladesMesh);
  }

  const steppingStones = [];
  {
    const stoneGeo = new RoundedBoxGeometry(0.50, 0.044, 0.44, 2, 0.008);
    [[-0.86, 1.34, 26.05], [-0.82, 1.98, 26.45], [-0.78, 2.62, 26.85]].forEach(([x, z, tStart]) => {
      const m = addMesh(stoneGeo, matSteppingStone, [x, 0.028, z], [0, (rng() - 0.5) * 0.03, 0], true, true);
      m.visible = false; steppingStones.push({ mesh: m, baseY: 0.028, tStart });
    });
  }

  const pebbleGroup = new THREE.Group();
  {
    const edging = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.045, 2.48), matSteel);
    edging.position.set(-1.60, 0.024, 2.14); pebbleGroup.add(edging);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.016, 2.48), new THREE.MeshStandardMaterial({ color: '#c4beb2', roughness: 0.95 }));
    bed.position.set(-1.75, 0.012, 2.14); pebbleGroup.add(bed);
    const pebbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.024, 1), new THREE.MeshStandardMaterial({ color: '#e6e1d8', roughness: 0.62 }), 320);
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 320; i++) {
      dummy.position.set(-1.86 + rng() * 0.24, 0.024 + rng() * 0.01, 0.94 + rng() * 2.40);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(0.8 + rng() * 0.7, 0.45 + rng() * 0.3, 0.7 + rng() * 0.7);
      dummy.updateMatrix(); pebbles.setMatrixAt(i, dummy.matrix);
      const v = 0.78 + rng() * 0.20; c.setRGB(v, v * 0.98, v * 0.94); pebbles.setColorAt(i, c);
    }
    pebbles.instanceMatrix.needsUpdate = true; pebbles.instanceColor.needsUpdate = true;
    pebbleGroup.add(pebbles); pebbleGroup.visible = false; scene.add(pebbleGroup);
  }

  // ============================================================================
  // BEAT 13: FLOATING SHELF + TRAILING VINES + SPA TOWELS/WINE TRAY + TROPICAL PLANT
  // ============================================================================
  const shelfGroup = new THREE.Group();
  let ledStripMat;
  {
    const board = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.048, 0.32, 2, 0.006), matWood);
    board.position.set(0.72, 2.04, -2.48); board.castShadow = board.receiveShadow = true; shelfGroup.add(board);
    [-0.12, 1.56].forEach((x) => {
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.78, 0.026), matSteel);
      rod.position.set(x, 2.42, -2.34); shelfGroup.add(rod);
    });
    ledStripMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.018, 0.022), ledStripMat);
    ledBar.position.set(0.72, 2.01, -2.56); shelfGroup.add(ledBar);

    const potGeo = new THREE.CylinderGeometry(0.105, 0.082, 0.17, 18);
    const potXs = [0.08, 0.50, 0.94, 1.38];
    const stemMat = new THREE.MeshStandardMaterial({ color: '#2b4a1e', roughness: 0.75 });
    potXs.forEach((px, idx) => {
      const pot = new THREE.Mesh(potGeo, idx % 2 === 0 ? matCeramicPot : matGranite);
      pot.position.set(px, 2.15, -2.46); pot.castShadow = true; shelfGroup.add(pot);
      for (let s = 0; s < 3; s++) {
        const h = 0.28 + rng() * 0.34;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.003, h, 5), stemMat);
        stem.position.set(px + (s - 1) * 0.07, 2.16 - h * 0.5, -2.30 + rng() * 0.04);
        stem.rotation.z = (rng() - 0.5) * 0.14; shelfGroup.add(stem);
      }
    });

    const vines = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.13, 0.13),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#477630', roughness: 0.42, side: THREE.DoubleSide }),
      280
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 280; i++) {
      const potX = potXs[i % potXs.length], isTrailing = i % 3 === 0;
      const drop = isTrailing ? rng() * 0.52 : -0.04 - rng() * 0.24;
      dummy.position.set(potX + (rng() - 0.5) * 0.28, 2.22 - drop, -2.42 + (isTrailing ? 0.13 + rng() * 0.08 : (rng() - 0.5) * 0.18));
      dummy.rotation.set((rng() - 0.5) * 1.3, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
      const s = 0.70 + rng() * 0.72; dummy.scale.set(s, s, s); dummy.updateMatrix();
      vines.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.27 + (rng() - 0.5) * 0.05, 0.46 + rng() * 0.14, 0.24 + rng() * 0.18);
      vines.setColorAt(i, c);
    }
    vines.instanceMatrix.needsUpdate = true; vines.instanceColor.needsUpdate = true;
    shelfGroup.add(vines); shelfGroup.visible = false; scene.add(shelfGroup);
  }

  // Folded Cream Spa Towels + Wooden Tray with 2 Wine Glasses on Teak Deck!
  const spaPropsGroup = new THREE.Group();
  {
    const towel1 = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.055, 0.30, 3, 0.018), matLinen);
    towel1.position.set(-0.22, 0.38, -0.82); towel1.rotation.y = 0.14; towel1.castShadow = true; spaPropsGroup.add(towel1);
    const towel2 = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.048, 0.26, 3, 0.016), matLinen);
    towel2.position.set(-0.21, 0.43, -0.82); towel2.rotation.y = 0.22; towel2.castShadow = true; spaPropsGroup.add(towel2);

    const tray = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.022, 0.24, 2, 0.006), matWood);
    tray.position.set(-1.58, 0.365, -0.78); tray.rotation.y = -0.18; spaPropsGroup.add(tray);

    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#eef6f8', roughness: 0.10, transparent: true, opacity: 0.72 });
    [[-1.63, -0.76], [-1.52, -0.80]].forEach(([gx, gz]) => {
      const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.09, 14), glassMat);
      gl.position.set(gx, 0.42, gz); spaPropsGroup.add(gl);
    });
    spaPropsGroup.visible = false; scene.add(spaPropsGroup);
  }

  // Tall Tropical Strelitzia Plant
  const tropicalPlantGroup = new THREE.Group();
  {
    tropicalPlantGroup.position.set(1.55, 0.02, 1.85);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.36, 18), matGranite);
    pot.position.y = 0.18; pot.castShadow = true; tropicalPlantGroup.add(pot);
    const leafMat = new THREE.MeshPhysicalMaterial({ color: '#3f7628', roughness: 0.36, clearcoat: 0.25, side: THREE.DoubleSide });
    const stemMat = new THREE.MeshStandardMaterial({ color: '#335d20', roughness: 0.65 });
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + 0.35, h = 0.65 + (i % 3) * 0.24;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, h, 8), stemMat);
      stem.position.set(Math.cos(ang) * 0.08, 0.34 + h * 0.42, Math.sin(ang) * 0.08);
      stem.rotation.z = -Math.cos(ang) * 0.35; stem.rotation.x = Math.sin(ang) * 0.35;
      tropicalPlantGroup.add(stem);
      const lGeo = new THREE.PlaneGeometry(0.24, 0.48, 4, 8);
      const lp = lGeo.attributes.position;
      for (let k = 0; k < lp.count; k++) {
        const y = lp.getY(k), x = lp.getX(k), u = clamp((y + 0.24) / 0.48);
        lp.setX(k, x * Math.pow(Math.max(0.0, Math.sin(u * Math.PI)), 0.55));
        lp.setZ(k, -Math.pow(u, 2) * 0.14);
      }
      lGeo.computeVertexNormals();
      const leaf = new THREE.Mesh(lGeo, leafMat);
      leaf.position.set(Math.cos(ang) * (0.18 + h * 0.22), 0.36 + h * 0.85, Math.sin(ang) * (0.18 + h * 0.22));
      leaf.rotation.y = -ang + Math.PI / 2; leaf.rotation.x = 0.55 + (i % 3) * 0.15;
      leaf.castShadow = true; tropicalPlantGroup.add(leaf);
    }
    tropicalPlantGroup.visible = false; scene.add(tropicalPlantGroup);
  }

  // ============================================================================
  // BEAT 14: 3D-STRUT DIAMOND WIRE EDISON PENDANTS + WALL SCONCE + LIGHT CONES
  // ============================================================================
  const pendantsGroup = new THREE.Group();
  const filamentMats = [], bulbGlassMats = [], bulbGlowSprites = [];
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
    const g = new THREE.Group(); g.position.set(x, yTop, z);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, dropLen, 8), matSteel);
    cord.position.y = -dropLen / 2; g.add(cord);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.068, 14), matSteel);
    sock.position.y = -dropLen - 0.032; g.add(sock);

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
      addWireStrut(g, topPts[i], topPts[nxt]); addWireStrut(g, midPts[i], midPts[nxt]); addWireStrut(g, botPts[i], botPts[nxt]);
      addWireStrut(g, topPts[i], midPts[i]); addWireStrut(g, topPts[nxt], midPts[i]);
      addWireStrut(g, midPts[i], botPts[i]); addWireStrut(g, midPts[i], botPts[nxt]);
    }
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#f5cb86', roughness: 0.12, transparent: true, opacity: 0.40, clearcoat: 0.9 });
    bulbGlassMats.push(glassMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 16), glassMat);
    bulb.scale.set(0.82, 1.25, 0.82); bulb.position.y = -dropLen - 0.12; g.add(bulb);
    const filMat = new THREE.MeshBasicMaterial({ color: '#4a3d30' }); filamentMats.push(filMat);
    const filament = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.050, 8), filMat);
    filament.position.y = -dropLen - 0.125; g.add(filament);
    const spMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(spMat); sp.position.y = -dropLen - 0.12; sp.scale.set(0.32, 0.32, 1); g.add(sp);
    bulbGlowSprites.push(spMat);
    return g;
  }

  {
    pendantsGroup.add(buildDiamondPendant(0.68, 2.94, 0.94, 0.02));
    pendantsGroup.add(buildDiamondPendant(1.26, 2.94, 0.94, 0.02));
    const sconceBox = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.15, 0.095, 2, 0.008), matSteel);
    sconceBox.position.set(1.85, 1.88, 0.12); pendantsGroup.add(sconceBox);

    const coneMatDown = new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
    sconceConeDown = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.05), coneMatDown);
    sconceConeDown.position.set(1.872, 1.36, 0.12); sconceConeDown.rotation.y = -Math.PI / 2; pendantsGroup.add(sconceConeDown);
    sconceConeUp = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.82), coneMatDown.clone());
    sconceConeUp.position.set(1.872, 2.30, 0.12); sconceConeUp.rotation.y = -Math.PI / 2; sconceConeUp.rotation.z = Math.PI; pendantsGroup.add(sconceConeUp);

    shelfWashSprite = new THREE.Mesh(
      new THREE.PlaneGeometry(1.90, 0.52),
      new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
    );
    shelfWashSprite.position.set(0.72, 1.78, -2.62); pendantsGroup.add(shelfWashSprite);
    pendantsGroup.visible = false; scene.add(pendantsGroup);
  }

  // ============================================================================
  // 65-SECOND TIMELINE & 5-SHOT CAMERA CHOREOGRAPHY
  // ============================================================================
  const dummyBlade = new THREE.Object3D();
  const daySunCol = new THREE.Color('#fff5e4'), duskSunCol = new THREE.Color('#ffb574');
  const dayHemiSky = new THREE.Color('#d6e8ff'), duskHemiSky = new THREE.Color('#9ab8de');

  // ============================================================================
  // CÂMERA.MD — 6 VELOCITY CURVES + 3D ARC SPLINES + EDIT-LABS-AI TRANSITIONS
  // ============================================================================
  // Normalized cumulative integral curves matching Câmera.md (shot2.png):
  function curvePico(u) {
    const x = clamp(u);
    return x < 0.5 ? 0.5 * Math.pow(2 * x, 3.6) : 1 - 0.5 * Math.pow(2 * (1 - x), 3.6);
  }
  function curveFreioLongo(u) {
    const x = clamp(u);
    return 1 - Math.pow(1 - x, 3.2);
  }
  function curveSuave(u) {
    return easeInOutCubic(u);
  }
  function curvePicoSuave(u) {
    const x = clamp(u);
    return x < 0.5 ? 0.5 * Math.pow(2 * x, 2.3) : 1 - 0.5 * Math.pow(2 * (1 - x), 2.3);
  }
  function curveArranqueTardio(u) {
    const x = clamp(u);
    return Math.pow(x, 3.1);
  }
  function curveAvancaERespira(u) {
    const x = clamp(u);
    return clamp(x - Math.sin(x * Math.PI * 4) * 0.048);
  }

  // edit-labs-ai gradual optical flash envelope (0.43s symmetric t^2.4 curve around cutTime)
  function editLabsFlash(t, cutTime, halfDur = 0.215) {
    const d = Math.abs(t - cutTime);
    if (d >= halfDur) return 0.0;
    const k = 1.0 - d / halfDur;
    return Math.pow(k, 2.4);
  }

  // 3D Spline Camera Paths (Desça em arco, Ofurô orbit, Fire pit orbit, Pendants whip-arc, Sobe em arco)
  const arcShot1PushPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.04, 1.50, 4.45),
    new THREE.Vector3(0.02, 1.54, 3.65),
    new THREE.Vector3(-0.08, 1.62, 2.10),
    new THREE.Vector3(-0.22, 1.60, 0.25),
  ]);
  const arcShot1PushTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.02, 1.24, -1.20),
    new THREE.Vector3(-0.22, 1.20, -1.38),
    new THREE.Vector3(-0.68, 1.12, -1.58),
    new THREE.Vector3(-0.96, 1.06, -1.72),
  ]);

  // Shot 2 (34.0–41.5s): Avança e respira curved 3D arc around steaming heated ofurô & chrome waterfall
  const arcShot2Pos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 1.60, 0.25),
    new THREE.Vector3(0.14, 1.52, -0.02),
    new THREE.Vector3(0.46, 1.40, -0.22),
  ]);
  const arcShot2Tgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.96, 1.06, -1.72),
    new THREE.Vector3(-0.90, 1.02, -1.66),
    new THREE.Vector3(-0.78, 0.96, -1.58),
  ]);

  // Shot 3 (41.5–48.5s): Freio longo curved orbit around crackling fire pit & linen bouclé lounge
  const arcShot3Pos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 1.32, 1.15),
    new THREE.Vector3(-0.50, 1.18, 1.34),
    new THREE.Vector3(-0.24, 1.14, 1.44),
  ]);
  const arcShot3Tgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.72, 0.68, -0.04),
    new THREE.Vector3(0.88, 0.76, -0.18),
    new THREE.Vector3(1.02, 0.80, -0.32),
  ]);

  // Shot 3->4 Continuous Pico Whip-Arc Upward (48.5–50.0s) -> Shot 4 Pico suave drift on Pendants & Ripado (50.0–55.5s)
  const arcShot4Pos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.24, 1.14, 1.44),
    new THREE.Vector3(-0.58, 1.54, 1.78),
    new THREE.Vector3(-0.42, 1.60, 1.62),
    new THREE.Vector3(-0.24, 1.64, 1.42),
  ]);
  const arcShot4Tgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.02, 0.80, -0.32),
    new THREE.Vector3(0.92, 1.72, -0.15),
    new THREE.Vector3(0.98, 1.76, -0.38),
    new THREE.Vector3(1.04, 1.78, -0.62),
  ]);

  // Shot 5 (55.5–65.0s): Sobe em arco (Freio longo) rising from Esmeralda grass & stepping stones to hero twilight wide
  const arcShot5Pos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.52, 0.62, 3.55),
    new THREE.Vector3(-0.34, 1.05, 3.92),
    new THREE.Vector3(-0.08, 1.38, 4.28),
    new THREE.Vector3(0.04, 1.50, 4.45),
  ]);
  const arcShot5Tgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.10, 0.86, -0.75),
    new THREE.Vector3(0.04, 1.08, -0.98),
    new THREE.Vector3(0.00, 1.20, -1.14),
    new THREE.Vector3(-0.02, 1.24, -1.20),
  ]);

  const camPosTmp = new THREE.Vector3();
  const camTgtTmp = new THREE.Vector3();

  function updateScene(t) {
    // Beat 1: Floor tiles (0.10–2.55s)
    groutPlane.visible = t >= 0.10;
    for (const tile of tiles) {
      const p = clamp((t - tile.tStart) / 0.14);
      if (p <= 0) tile.mesh.visible = false;
      else {
        tile.mesh.visible = true;
        const s = easeOutBack(p);
        tile.mesh.scale.set(lerp(0.84, 1, s), 1, lerp(0.84, 1, s));
        tile.mesh.position.y = tile.baseY + (1 - easeOutCubic(p)) * 0.055;
      }
    }

    // Beat 2: Plaster Wave Wipe (2.60–5.75s)
    plasterWaveUniforms.uWaveY.value = lerp(-0.65, 5.6, smoothstep(2.60, 5.75, t));
    plasterWaveUniforms.uWavePhase.value = t * 1.65;

    // Beat 3: 18 Vertical Wood Accent Slats (5.80–7.35s)
    for (const ws of wallSlats) {
      const p = clamp((t - ws.tStart) / 0.10);
      ws.mesh.visible = p > 0;
      if (p > 0) ws.mesh.scale.set(1, easeOutCubic(p), 1);
    }

    // Beat 4: Steel Pergola (7.40–9.15s)
    for (const b of steelBeams) {
      const p = clamp((t - b.tStart) / 0.14);
      if (p <= 0) b.mesh.visible = false;
      else {
        b.mesh.visible = true;
        b.mesh.scale.set(1, lerp(0.2, 1, easeOutBack(p)), 1);
        b.mesh.position.y = b.baseY + (1 - easeOutCubic(p)) * 0.14;
      }
    }

    // Beat 5: 16 Cedar Roof Slats + 3 Spots (9.20–12.15s)
    roofBacking.visible = t >= 11.50;
    for (const s of ceilingSlats) {
      const p = clamp((t - s.tStart) / 0.12);
      if (p <= 0) s.mesh.visible = false;
      else {
        s.mesh.visible = true;
        s.mesh.scale.set(lerp(0.88, 1, easeOutBack(p)), 1, 1);
        s.mesh.position.y = s.baseY + (1 - easeOutCubic(p)) * 0.08;
      }
    }
    for (const c of spotCans) {
      const p = clamp((t - c.tStart) / 0.12);
      c.mesh.visible = p > 0; if (p > 0) c.mesh.scale.setScalar(easeOutBack(p));
    }

    // Beat 6: Teak Spa Deck Platform (12.20–14.95s)
    const pDeckBase = clamp((t - 12.22) / 0.25);
    deckBase.visible = pDeckBase > 0;
    if (pDeckBase > 0) deckBase.scale.set(1, easeOutCubic(pDeckBase), 1);
    for (const dp of deckPlanks) {
      const p = clamp((t - dp.tStart) / 0.14);
      dp.mesh.visible = p > 0;
      if (p > 0) {
        dp.mesh.position.y = dp.baseY + (1 - easeOutCubic(p)) * 0.12;
        dp.mesh.scale.set(easeOutBack(p), 1, 1);
      }
    }

    // Beat 7 & 8: Heated Ofurô + Steaming Water (15.00–19.55s)
    const pOfuro = clamp((t - 15.05) / 0.65);
    ofuroGroup.visible = pOfuro > 0;
    if (pOfuro > 0) ofuroGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pOfuro)), 1);

    const pWater = clamp((t - 17.65) / 1.45);
    spaWaterGroup.visible = pWater > 0;
    if (pWater > 0) {
      spaWaterMesh.position.y = lerp(0.50, 0.98, easeOutCubic(pWater));
      spaWaterfallMesh.scale.y = easeOutCubic(clamp((t - 17.65) / 0.55));
      spaSteamPoints.position.y = (t * 0.14) % 0.18;
    }
    spaWaterUniforms.uTime.value = t;

    // Beat 9: L-Bench + Plush Linen Cushions & Pillows (19.60–21.75s)
    const pBench = clamp((t - 19.65) / 0.45);
    benchGroup.visible = pBench > 0;
    if (pBench > 0) benchGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pBench)), 1);
    for (const cu of cushions) {
      const p = clamp((t - cu.tStart) / 0.24);
      cu.mesh.visible = p > 0;
      if (p > 0) {
        cu.mesh.position.y = cu.baseY + (1 - easeOutCubic(p)) * 0.18;
        cu.mesh.scale.setScalar(easeOutBack(p));
      }
    }

    // Beat 10: Round Fire Pit Table (21.80–23.75s)
    const pPit = clamp((t - 21.88) / 0.42);
    firePitGroup.visible = pPit > 0;
    if (pPit > 0) firePitGroup.scale.setScalar(easeOutBack(pPit));

    // Beat 11: Unrolling Turf Grass Rolls (23.80–25.95s)
    const pGrass = smoothstep(23.85, 25.85, t);
    if (pGrass > 0) {
      turfPlane.visible = true;
      const zFront = lerp(0.92, 3.45, pGrass), len = zFront - 0.90;
      turfPlane.scale.set(1, Math.max(0.01, len / 2.55), 1);
      turfPlane.position.z = 0.90 + len * 0.5;
      const rolling = pGrass < 0.98;
      grassRollLeft.visible = rolling; grassRollRight.visible = rolling;
      if (rolling) {
        const radScale = lerp(1.0, 0.24, pGrass);
        grassRollLeft.scale.set(1, radScale, radScale); grassRollRight.scale.set(1, radScale, radScale);
        grassRollLeft.position.set(-0.92, 0.17 * radScale, zFront);
        grassRollRight.position.set(0.92, 0.17 * radScale, zFront - 0.22 * (1 - pGrass));
        grassRollLeft.rotation.x = pGrass * Math.PI * 6; grassRollRight.rotation.x = pGrass * Math.PI * 6;
      }
      grassBladesMesh.visible = true;
      if (pGrass < 1.0 || !grassSettled) {
        for (let i = 0; i < grassTuftsCount; i++) {
          const b = grassTuftsData[i];
          if (b.z <= zFront - 0.05) {
            const pop = pGrass >= 1.0 ? 1.0 : clamp((zFront - 0.05 - b.z) * 6);
            dummyBlade.position.set(b.x, 0.008, b.z);
            dummyBlade.rotation.set(0, b.rotY, 0);
            dummyBlade.scale.set(b.s, b.s * pop, b.s);
          } else dummyBlade.scale.set(0, 0, 0);
          dummyBlade.updateMatrix();
          grassBladesMesh.setMatrixAt(i, dummyBlade.matrix);
        }
        grassBladesMesh.instanceMatrix.needsUpdate = true;
        if (pGrass >= 1.0) grassSettled = true;
      }
    } else {
      turfPlane.visible = false; grassRollLeft.visible = false; grassRollRight.visible = false; grassBladesMesh.visible = false;
      grassSettled = false;
    }

    // Beat 12 & 13: Stepping Stones, Pebbles, Shelf, Towels/Wine Tray, Tropical Plant
    for (const st of steppingStones) {
      const p = clamp((t - st.tStart) / 0.20);
      st.mesh.visible = p > 0;
      if (p > 0) { st.mesh.position.y = st.baseY + (1 - easeOutCubic(p)) * 0.14; st.mesh.scale.setScalar(easeOutBack(p)); }
    }
    pebbleGroup.visible = t >= 27.15;
    const pShelf = clamp((t - 27.88) / 0.35); shelfGroup.visible = pShelf > 0; if (pShelf > 0) shelfGroup.scale.set(easeOutBack(pShelf), 1, 1);
    const pSpaP = clamp((t - 28.95) / 0.30); spaPropsGroup.visible = pSpaP > 0; if (pSpaP > 0) spaPropsGroup.scale.setScalar(easeOutBack(pSpaP));
    const pTrop = clamp((t - 29.45) / 0.35); tropicalPlantGroup.visible = pTrop > 0; if (pTrop > 0) tropicalPlantGroup.scale.setScalar(easeOutBack(pTrop));

    // Beat 14: Pendants + Golden Twilight + Fire Pit & Spa LED Ignition (30.20–34.00s)
    const pPend = clamp((t - 30.25) / 0.35);
    pendantsGroup.visible = pPend > 0;
    if (pPend > 0) pendantsGroup.position.y = (1 - easeOutBack(pPend)) * 0.45;

    const dusk = smoothstep(30.40, 33.40, t);
    const elev = THREE.MathUtils.degToRad(lerp(34.0, 1.3, dusk));
    const azim = THREE.MathUtils.degToRad(lerp(-145, -162, dusk));
    skySunVec.setFromSphericalCoords(1, Math.PI * 0.5 - elev, azim);
    skyU['sunPosition'].value.copy(skySunVec);
    skyU['rayleigh'].value = lerp(2.1, 3.2, dusk);
    skyU['turbidity'].value = lerp(2.2, 7.6, dusk);

    renderer.toneMappingExposure = lerp(0.62, 0.98, dusk);
    bloomPass.strength = lerp(0.02, 0.22, dusk);
    scene.environmentIntensity = lerp(0.44, 0.23, dusk);
    hemiLight.intensity = lerp(1.05, 0.35, dusk);
    hemiLight.color.copy(dayHemiSky).lerp(duskHemiSky, dusk);
    sunLight.intensity = lerp(1.35, 0.22, dusk);
    sunLight.color.copy(daySunCol).lerp(duskSunCol, dusk);
    bounceLight.intensity = lerp(0.35, 0.10, dusk);

    const gSpots = smoothstep(30.75, 31.10, t);
    const gShelf = smoothstep(31.20, 31.55, t);
    const gSpa   = smoothstep(31.65, 32.10, t);
    const gFire  = smoothstep(32.15, 32.65, t);
    const gSconce = smoothstep(32.60, 33.05, t);
    const gPend  = smoothstep(33.05, 33.55, t);

    spotLeftLight.intensity = gSpots * 1.7; spotMidLight.intensity = gSpots * 1.4; spotRightLight.intensity = gSpots * 1.7;
    spotLensMats.forEach((m) => m.color.setRGB(lerp(0.2, 2.2, gSpots), lerp(0.16, 1.6, gSpots), lerp(0.12, 0.9, gSpots)));

    shelfLedLight.intensity = gShelf * 1.65;
    ledStripMat.color.setRGB(lerp(0.22, 2.0, gShelf), lerp(0.19, 1.45, gShelf), lerp(0.15, 0.78, gShelf));
    shelfWashSprite.material.opacity = gShelf * 0.34;

    spaUnderLight.intensity = gSpa * 2.6;
    spaWaterUniforms.uGlow.value = gSpa;
    spaGlowMat.opacity = gSpa * 0.30;

    pitFireGroup.visible = t >= 32.10;
    const flk = 0.86 + 0.14 * Math.sin(t * 17.0) * Math.cos(t * 10.3);
    pitEmbersMat.emissiveIntensity = gFire * 2.2 * flk;
    firePitLight.intensity = gFire * 3.4 * flk;
    pitFireUniforms.uTime.value = t;
    pitFireUniforms.uIntensity.value = gFire;
    pitSmokePoints.material.opacity = gFire * 0.55;
    pitSmokePoints.position.y = (t * 0.24) % 0.28;

    sconceLight.intensity = gSconce * 1.25;
    sconceConeDown.material.opacity = gSconce * 0.38;
    sconceConeUp.material.opacity = gSconce * 0.30;

    pendantLight1.intensity = gPend * 1.55; pendantLight2.intensity = gPend * 1.55;
    filamentMats.forEach((m) => m.color.setRGB(lerp(0.28, 2.8, gPend), lerp(0.22, 2.0, gPend), lerp(0.18, 0.95, gPend)));
    bulbGlassMats.forEach((m) => { m.emissive.set(gPend > 0.1 ? '#ff9d36' : '#000000'); m.emissiveIntensity = gPend * 0.95; });
    bulbGlowSprites.forEach((m) => (m.opacity = gPend * 0.58));
    plantUpLight.intensity = gSconce * 2.2;

    // --- CÂMERA.MD 3D ARC SPLINES + 6 VELOCITY CURVES + EDIT-LABS-AI TRANSITIONS ---
    // Compute edit-labs-ai optical flash at the 2 angle jumps (41.5s & 55.5s) — never dry cuts!
    const flashVal = Math.max(editLabsFlash(t, 41.5, 0.22), editLabsFlash(t, 55.5, 0.22));
    filmGradePass.uniforms.uFlash.value = flashVal;
    filmGradePass.uniforms.uTime.value = t;
    filmGradePass.uniforms.uDusk.value = dusk;

    if (t < 32.6) {
      // Shot 1 (0.0–32.6s): Architectural tripod with subtle organic micro-breathing (zero jarring motion)
      const breathe = Math.sin(t * 0.45) * 0.018;
      camera.fov = 68;
      camera.position.set(0.04 + breathe * 0.4, 1.50 + breathe * 0.25, 4.45);
      camera.lookAt(-0.02, 1.24, -1.20);
    } else if (t < 34.4) {
      // Transition #1 (32.6–34.4s): edit-labs-ai PUSH + Câmera.md "Desça em arco" with PICO curve straight into the Ofurô!
      const u = curvePico(clamp((t - 32.6) / 1.8));
      arcShot1PushPos.getPointAt(u, camPosTmp);
      arcShot1PushTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(68, 44, curveSuave(clamp((t - 32.6) / 1.8)));
      camera.position.copy(camPosTmp);
      camera.lookAt(camTgtTmp);
    } else if (t < 41.5) {
      // Shot 2 (34.4–41.5s): Câmera.md "Avança e respira" 3D spline arc around steaming heated ofurô & chrome waterfall
      const u = curveAvancaERespira(clamp((t - 34.4) / 7.1));
      arcShot2Pos.getPointAt(u, camPosTmp);
      arcShot2Tgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(44, 41, curveSuave(u));
      camera.position.copy(camPosTmp);
      camera.lookAt(camTgtTmp);
    } else if (t < 48.5) {
      // Shot 3 (41.5–48.5s): edit-labs-ai FLASH entry -> Câmera.md "Freio longo" 3D orbit around crackling fire pit & linen cushions
      const u = curveFreioLongo(clamp((t - 41.5) / 7.0));
      arcShot3Pos.getPointAt(u, camPosTmp);
      arcShot3Tgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(47, 43, u);
      camera.position.copy(camPosTmp);
      camera.lookAt(camTgtTmp);
    } else if (t < 55.5) {
      // Shot 3->4 (48.5–55.5s): Continuous Câmera.md "Pico" whip-arc upward into "Pico suave" drift on Pendants, Sconce & Ripado!
      const raw = clamp((t - 48.5) / 7.0);
      // First 22% uses sharp Pico upward sweep, remaining 78% settles into Pico suave drift
      const u = raw < 0.22
        ? lerp(0.0, 0.38, curvePico(raw / 0.22))
        : lerp(0.38, 1.0, curvePicoSuave((raw - 0.22) / 0.78));
      arcShot4Pos.getPointAt(u, camPosTmp);
      arcShot4Tgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(43, 45, curveSuave(raw));
      camera.position.copy(camPosTmp);
      camera.lookAt(camTgtTmp);
    } else {
      // Shot 5 (55.5–65.0s): edit-labs-ai FLASH entry -> Câmera.md "Sobe em arco" with "Freio longo" deceleration into final wide hero!
      const u = curveFreioLongo(clamp((t - 55.5) / 8.0));
      arcShot5Pos.getPointAt(u, camPosTmp);
      arcShot5Tgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(65, 68, curveSuave(u));
      camera.position.copy(camPosTmp);
      camera.lookAt(camTgtTmp);
    }
    camera.updateProjectionMatrix();
  }

  window.renderAtTime = function (t) {
    updateScene(t);
    composer.render();
  };

  window.renderAtTime(0);
  window.__SCENE_READY__ = true;
}

init().catch((err) => console.error('SCENE INIT ERROR:', err));
