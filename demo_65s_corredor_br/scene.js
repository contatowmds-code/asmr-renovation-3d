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
// DETERMINISTIC PRNG & EASING + CÂMERA.MD 6 VELOCITY CURVES
// ============================================================================
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20260777);

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1, u = clamp(t); return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOutCubic = (t) => { const u = clamp(t); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };

// Câmera.md 6 exact speed-ramp curves
const curvePico = (u) => { const x = clamp(u); return x < 0.5 ? 0.5 * Math.pow(2 * x, 3.6) : 1 - 0.5 * Math.pow(2 * (1 - x), 3.6); };
const curveFreioLongo = (u) => 1 - Math.pow(1 - clamp(u), 3.2);
const curveSuave = (u) => easeInOutCubic(u);
const curvePicoSuave = (u) => { const x = clamp(u); return x < 0.5 ? 0.5 * Math.pow(2 * x, 2.3) : 1 - 0.5 * Math.pow(2 * (1 - x), 2.3); };
const curveAvancaERespira = (u) => { const x = clamp(u); return clamp(x - Math.sin(x * Math.PI * 4) * 0.048); };

// edit-labs-ai gradual optical flash envelope (0.43s symmetric t^2.4 curve)
function editLabsFlash(t, cutTime, halfDur = 0.215) {
  const d = Math.abs(t - cutTime);
  return d >= halfDur ? 0.0 : Math.pow(1.0 - d / halfDur, 2.4);
}

// ============================================================================
// PHOTOGRAPHIC PBR LOADER + SOBEL NORMAL MAP DERIVATION
// ============================================================================
function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img); img.onerror = reject; img.src = url;
  });
}

function deriveNormalFromImage(img, strength = 1.6, size = 256) {
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, size, size);
  const src = ctx.getImageData(0, 0, size, size).data;
  const out = document.createElement('canvas'); out.width = size; out.height = size;
  const octx = out.getContext('2d'), oimg = octx.createImageData(size, size), dst = oimg.data;
  const lum = (x, y) => {
    const i = (((y + size) % size) * size + ((x + size) % size)) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255.0;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (lum(x + 1, y - 1) + 2 * lum(x + 1, y) + lum(x + 1, y + 1) - (lum(x - 1, y - 1) + 2 * lum(x - 1, y) + lum(x - 1, y + 1))) * strength;
      const dy = (lum(x - 1, y + 1) + 2 * lum(x, y + 1) + lum(x + 1, y + 1) - (lum(x - 1, y - 1) + 2 * lum(x, y - 1) + lum(x + 1, y - 1))) * strength;
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0), idx = (y * size + x) * 4;
      dst[idx] = Math.floor((-dx * inv * 0.5 + 0.5) * 255);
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
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(rx, ry);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.needsUpdate = true;
  const normalMap = new THREE.CanvasTexture(deriveNormalFromImage(img, normalStrength, 256));
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping; normalMap.repeat.set(rx, ry);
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
  return makeTex(c);
}

// Woven Natural Jute Diamond Outdoor Rug texture derived from linen photo + braided diamond pattern
function makeJuteRugTex(linenImg) {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.drawImage(linenImg, 0, 0, S, S);
  ctx.fillStyle = 'rgba(168, 124, 72, 0.45)'; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(92, 62, 32, 0.36)'; ctx.lineWidth = 4;
  const step = 64;
  for (let y = -S; y < S * 2; y += step) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(S, y); ctx.lineTo(0, y + S); ctx.stroke();
  }
  // Clean woven border frame
  ctx.strokeStyle = 'rgba(78, 52, 26, 0.65)'; ctx.lineWidth = 18;
  ctx.strokeRect(10, 10, S - 20, S - 20);
  const t = makeTex(c); t.anisotropy = 8; return t;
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
  g.addColorStop(0, 'rgba(255, 224, 155, 0.90)'); g.addColorStop(0.32, 'rgba(255, 174, 82, 0.34)');
  g.addColorStop(0.70, 'rgba(255, 145, 50, 0.05)'); g.addColorStop(1, 'rgba(255, 130, 35, 0)');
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
// MAIN ASYNC INIT — BRAZILIAN COLONIAL CORRIDOR (3x9m) + POOL + GOURMET
// ============================================================================
async function init() {
  const [
    rawConcPBR, plasterPBR, tilePBR, woodPBR, granitePBR,
    clayRoofPBR, pedraPBR, terracottaPBR, dirtPBR, linenImg,
  ] = await Promise.all([
    loadPhotoPBR('./textures/raw_concrete.jpg', 2, 1, 2.0),
    loadPhotoPBR('./textures/plaster_stucco.jpg', 3, 2, 1.0),
    loadPhotoPBR('./textures/porcelain_tile.jpg', 1, 1, 0.8),
    loadPhotoPBR('./textures/warm_wood.jpg', 1, 1, 1.5),
    loadPhotoPBR('./textures/black_granite.jpg', 2, 1, 1.3),
    loadPhotoPBR('./textures/clay_roof.jpg', 5, 1.2, 2.2),
    loadPhotoPBR('./textures/pedra_moledo.jpg', 2, 1.5, 2.2),
    loadPhotoPBR('./textures/terracotta_wall.jpg', 3, 1.2, 1.2),
    loadPhotoPBR('./textures/raw_dirt.jpg', 1, 4, 1.8),
    loadImg('./textures/linen_fabric.jpg'),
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
  const camera = new THREE.PerspectiveCamera(64, W / H, 0.05, 90);

  const pmremGen = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGen.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.44;

  // Physically-Based Atmospheric Scattering Sky
  const sky = new Sky(); sky.scale.setScalar(70); scene.add(sky);
  const skyU = sky.material.uniforms;
  skyU['turbidity'].value = 2.4; skyU['rayleigh'].value = 2.0;
  skyU['mieCoefficient'].value = 0.005; skyU['mieDirectionalG'].value = 0.82;
  const skySunVec = new THREE.Vector3();

  // EffectComposer: RenderPass -> Calibrated Bloom -> Texture Clarity + Contour + edit-labs-ai Optical Flash -> OutputPass
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.44, 1.12);
  composer.addPass(bloomPass);

  const filmGradePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(W, H) },
      uTime: { value: 0 },
      uDusk: { value: 0 },
      uFlash: { value: 0 },
    },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 uResolution; uniform float uTime; uniform float uDusk; uniform float uFlash;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main() {
        vec2 px = 1.0 / uResolution;
        vec3 center = texture2D(tDiffuse, vUv).rgb;
        vec3 tl = texture2D(tDiffuse, vUv + px * vec2(-1.0,  1.0)).rgb;
        vec3 tc = texture2D(tDiffuse, vUv + px * vec2( 0.0,  1.0)).rgb;
        vec3 tr = texture2D(tDiffuse, vUv + px * vec2( 1.0,  1.0)).rgb;
        vec3 ml = texture2D(tDiffuse, vUv + px * vec2(-1.0,  0.0)).rgb;
        vec3 mr = texture2D(tDiffuse, vUv + px * vec2( 1.0,  0.0)).rgb;
        vec3 bl = texture2D(tDiffuse, vUv + px * vec2(-1.0, -1.0)).rgb;
        vec3 bc = texture2D(tDiffuse, vUv + px * vec2( 0.0, -1.0)).rgb;
        vec3 br = texture2D(tDiffuse, vUv + px * vec2( 1.0, -1.0)).rgb;
        vec3 blur3 = (tl + tc + tr + ml + center * 2.0 + mr + bl + bc + br) / 10.0;
        vec3 c = center + (center - blur3) * 0.56;
        float gx = -luma(tl) - 2.0 * luma(ml) - luma(bl) + luma(tr) + 2.0 * luma(mr) + luma(br);
        float gy = -luma(tl) - 2.0 * luma(tc) - luma(tr) + luma(bl) + 2.0 * luma(bc) + luma(br);
        c *= 1.0 - smoothstep(0.08, 0.42, clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0)) * 0.14;
        if (uFlash > 0.005) {
          float r = uFlash * 14.0;
          vec3 fb = c * 0.20;
          fb += texture2D(tDiffuse, vUv + px * vec2( r,  0.0)).rgb * 0.10 + texture2D(tDiffuse, vUv + px * vec2(-r,  0.0)).rgb * 0.10;
          fb += texture2D(tDiffuse, vUv + px * vec2( 0.0,  r)).rgb * 0.10 + texture2D(tDiffuse, vUv + px * vec2( 0.0, -r)).rgb * 0.10;
          fb += texture2D(tDiffuse, vUv + px * vec2( r*0.7,  r*0.7)).rgb * 0.10 + texture2D(tDiffuse, vUv + px * vec2(-r*0.7,  r*0.7)).rgb * 0.10;
          fb += texture2D(tDiffuse, vUv + px * vec2( r*0.7, -r*0.7)).rgb * 0.10 + texture2D(tDiffuse, vUv + px * vec2(-r*0.7, -r*0.7)).rgb * 0.10;
          c = mix(fb, vec3(1.0, 0.97, 0.92), clamp(uFlash * 0.88, 0.0, 0.90));
        }
        c = mix(c, smoothstep(0.0, 1.0, c), 0.10);
        c += mix(vec3(-0.006, 0.0, 0.010), vec3(0.016, 0.006, -0.006), luma(c)) * uDusk;
        float d = length((vUv - 0.5) * vec2(1.0, 1.25));
        c *= smoothstep(1.18, 0.36, d) * 0.16 + 0.84;
        float g = (hash(vUv * vec2(720.0, 1280.0) + floor(uTime * 30.0)) - 0.5) * 0.015;
        gl_FragColor = vec4(max(c + g, 0.0), 1.0);
      }
    `,
  });
  composer.addPass(filmGradePass);
  composer.addPass(new OutputPass());

  // ============================================================================
  // SHARED BRAZILIAN PHOTOGRAPHIC PBR MATERIALS
  // ============================================================================
  const leafAlphaTex = makeLeafTexture();
  const juteRugTex = makeJuteRugTex(linenImg);
  const glowTex = makeGlowSpriteTex();
  const cyanGlowTex = makeGlowSpriteTex('rgba(110,245,255,0.92)', 'rgba(30,210,225,0.34)');
  const coneTex = makeConeLightTex();
  const contactAOTex = makeContactAOTex();

  const matRawConcrete = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.92,
  });
  const matRawScreed = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, color: '#9c968d', roughness: 0.90,
  });
  const matHouseWhite = new THREE.MeshStandardMaterial({
    map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.32, 0.32), color: '#f2ece3', roughness: 0.85,
  });
  const matClayRoof = new THREE.MeshStandardMaterial({
    map: clayRoofPBR.map, normalMap: clayRoofPBR.normalMap, normalScale: new THREE.Vector2(1.15, 1.15), roughness: 0.78,
  });
  const matPedraMoledo = new THREE.MeshStandardMaterial({
    map: pedraPBR.map, normalMap: pedraPBR.normalMap, normalScale: new THREE.Vector2(1.25, 1.25), roughness: 0.86,
  });

  // Wavy Terracotta Accent Wall Material (Left wall transformation!)
  const terraWaveUniforms = { uWaveY: { value: -1.0 }, uWavePhase: { value: 0.0 } };
  const matTerracottaWave = new THREE.MeshStandardMaterial({
    map: terracottaPBR.map, normalMap: terracottaPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.86,
  });
  matTerracottaWave.onBeforeCompile = (shader) => {
    shader.uniforms.uWaveY = terraWaveUniforms.uWaveY;
    shader.uniforms.uWavePhase = terraWaveUniforms.uWavePhase;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPosWipe;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPosWipe = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWaveY;\nuniform float uWavePhase;\nvarying vec3 vWorldPosWipe;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
         float wave = 0.45 * sin(vWorldPosWipe.z * 1.15 + uWavePhase) + 0.18 * sin(vWorldPosWipe.z * 2.8 - uWavePhase * 0.7);
         if (vWorldPosWipe.y > uWaveY + wave) discard;
        `
      );
  };

  const matTile = new THREE.MeshPhysicalMaterial({
    map: tilePBR.map, normalMap: tilePBR.normalMap, normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.56, metalness: 0.03, clearcoat: 0.08, clearcoatRoughness: 0.52,
  });
  const matWood = new THREE.MeshPhysicalMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.48, metalness: 0.03, clearcoat: 0.16, clearcoatRoughness: 0.42,
  });
  const matDarkRafter = new THREE.MeshStandardMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, color: '#4d2c16', roughness: 0.65,
  });
  const matSteel = new THREE.MeshStandardMaterial({ color: '#1e2126', roughness: 0.34, metalness: 0.78 });
  const matChrome = new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.16, metalness: 0.94 });
  const matGranite = new THREE.MeshPhysicalMaterial({
    map: granitePBR.map, normalMap: granitePBR.normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.24, metalness: 0.06, clearcoat: 0.55, clearcoatRoughness: 0.22,
  });
  const matOliveCab = new THREE.MeshStandardMaterial({ color: '#4c5640', roughness: 0.52, metalness: 0.06 });
  const matDirt = new THREE.MeshStandardMaterial({ map: dirtPBR.map, normalMap: dirtPBR.normalMap, roughness: 0.96 });
  const matJuteRug = new THREE.MeshStandardMaterial({ map: juteRugTex, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.94 });
  const matGlassDoor = new THREE.MeshPhysicalMaterial({ color: '#1d2930', roughness: 0.08, metalness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.05 });
  const matContactAO = new THREE.MeshBasicMaterial({ map: contactAOTex, transparent: true, depthWrite: false, opacity: 0.70 });

  // ============================================================================
  // LIGHTING RIG (With Diagonal Afternoon Sun Casting Dappled Tree Shadows!)
  // ============================================================================
  const hemiLight = new THREE.HemisphereLight('#d6e8ff', '#8b7e6c', 1.02);
  scene.add(hemiLight);

  // Diagonal Brazilian afternoon sun coming from high-left -> projects REAL dappled tree leaf shadows across the right patio & jute rug!
  const sunLight = new THREE.DirectionalLight('#fff2db', 1.75);
  sunLight.position.set(-5.8, 8.8, 3.5);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1; sunLight.shadow.camera.far = 26;
  sunLight.shadow.camera.left = -6.5; sunLight.shadow.camera.right = 6.5;
  sunLight.shadow.camera.top = 8.0; sunLight.shadow.camera.bottom = -6.0;
  sunLight.shadow.bias = -0.0008; sunLight.shadow.normalBias = 0.025; sunLight.shadow.radius = 2.5;
  scene.add(sunLight);

  const bounceLight = new THREE.DirectionalLight('#c4d8f2', 0.34);
  bounceLight.position.set(4.0, 4.0, 6.0);
  scene.add(bounceLight);

  // Warm Twilight Practical Lights
  const stepLedLight  = new THREE.PointLight('#ffaa40', 0, 3.8, 1.8); stepLedLight.position.set(-0.78, 0.36, 1.25); scene.add(stepLedLight);
  const poolUnderLight = new THREE.PointLight('#2ee2ee', 0, 4.5, 1.7); poolUnderLight.position.set(-0.92, 0.65, -1.25); scene.add(poolUnderLight);
  const gourmetLedLight = new THREE.PointLight('#ffb152', 0, 4.2, 1.8); gourmetLedLight.position.set(0.0, 1.95, -5.25); scene.add(gourmetLedLight);
  const diningPendLight = new THREE.PointLight('#ff9e3d', 0, 4.4, 1.8); diningPendLight.position.set(0.58, 1.85, -3.65); scene.add(diningPendLight);
  const spotGourmetL = new THREE.PointLight('#ffaa4e', 0, 4.5, 1.8); spotGourmetL.position.set(-0.9, 2.75, -4.6); scene.add(spotGourmetL);
  const spotGourmetR = new THREE.PointLight('#ffaa4e', 0, 4.5, 1.8); spotGourmetR.position.set(0.9, 2.75, -4.6); scene.add(spotGourmetR);

  // ============================================================================
  // 0. BRAND-NEW ASYMMETRIC BRAZILIAN COLONIAL HOUSE CORRIDOR SHELL (3m x 9m)
  // ============================================================================
  function addMesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], cast = true, recv = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos); m.rotation.set(...rot);
    m.castShadow = cast; m.receiveShadow = recv;
    scene.add(m);
    return m;
  }

  // Raw concrete corridor floor + left dirt planting trench
  addMesh(new THREE.BoxGeometry(3.4, 0.10, 10.6), matRawScreed, [0, 0.03, -1.3], [0, 0, 0], false, true);
  const leftDirtTrench = addMesh(new THREE.PlaneGeometry(0.75, 9.6), matDirt, [-1.25, 0.083, -1.1], [-Math.PI / 2, 0, 0], false, true);

  const groutPlane = addMesh(
    new THREE.PlaneGeometry(3.32, 9.8),
    new THREE.MeshStandardMaterial({ color: '#78726a', roughness: 0.95 }),
    [0, 0.084, -1.2], [-Math.PI / 2, 0, 0], false, true
  );
  groutPlane.visible = false;

  // LEFT SIDE: Weathered Neighborhood Wall (x = -1.68) + Wavy Terracotta Overlay!
  addMesh(new THREE.BoxGeometry(0.18, 3.10, 10.6), matRawConcrete, [-1.72, 1.55, -1.3]);
  addMesh(new THREE.PlaneGeometry(10.4, 3.06), matTerracottaWave, [-1.615, 1.54, -1.3], [0, Math.PI / 2, 0], false, true);

  // BACK WALL (z = -6.2)
  addMesh(new THREE.BoxGeometry(3.55, 3.20, 0.18), matRawConcrete, [0, 1.60, -6.26]);

  // RIGHT SIDE (x = +1.68): AUTHENTIC BRAZILIAN HOUSE FACADE WITH COLONIAL CLAY ROOF EAVES!
  addMesh(new THREE.BoxGeometry(0.22, 4.40, 10.6), matHouseWhite, [1.74, 2.20, -1.3], [0, 0, 0], true, true);
  // 2 Dark-Aluminum Sliding Glass Doors / Windows on the Brazilian house facade!
  [0.25, -2.55].forEach((wz, idx) => {
    const w = idx === 0 ? 1.45 : 1.15, h = idx === 0 ? 2.15 : 1.35, cy = idx === 0 ? 1.18 : 1.58;
    addMesh(new RoundedBoxGeometry(0.08, h + 0.08, w + 0.08, 2, 0.01), matSteel, [1.62, cy, wz]);
    addMesh(new THREE.PlaneGeometry(w, h), matGlassDoor, [1.61, cy, wz], [0, -Math.PI / 2, 0], false, false);
    addMesh(new THREE.BoxGeometry(0.06, h, 0.035), matSteel, [1.61, cy, wz]); // center mullion
  });

  // COLONIAL CLAY ROOF EAVES (Telhado de Telha Portuguesa + Exposed Hardwood Rafters!)
  const roofEave = addMesh(
    new THREE.BoxGeometry(1.45, 0.09, 10.6),
    matClayRoof,
    [1.46, 3.38, -1.3],
    [0, 0, 0.42], // 24° colonial roof slope overhanging into the corridor!
    true, true
  );
  // Wood fascia board along front edge of colonial eaves
  addMesh(new THREE.BoxGeometry(0.05, 0.14, 10.6), matDarkRafter, [0.80, 3.06, -1.3]);
  // 18 Exposed Dark Hardwood Eaves Rafters (caibros) underneath the colonial clay roof!
  for (let i = 0; i < 18; i++) {
    const rz = -6.0 + i * 0.58;
    addMesh(new THREE.BoxGeometry(1.38, 0.085, 0.06), matDarkRafter, [1.44, 3.28, rz], [0, 0, 0.42], true, false);
  }

  // OVERHEAD LEFT BRAZILIAN TREE CANOPY (Casts REAL Dappled Leaf Shadows across the floor & jute rug!)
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
  {
    const treeGroup = new THREE.Group();
    const leafGeo = makeCurvedLeafGeo(0.30, 0.30);
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafAlphaTex, alphaTest: 0.45, color: '#5b8236', roughness: 0.55, side: THREE.DoubleSide,
    });
    const count = 680;
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
    leaves.castShadow = true; // CRUCIAL: casts authentic dappled leaf shadows onto the beige tiles & jute rug!
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      // Spread overhanging branches along the left wall and high above the corridor!
      const lx = -2.2 + rng() * 2.4;
      const ly = 3.25 + rng() * 1.95;
      const lz = -5.6 + rng() * 8.2;
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      const s = 0.72 + rng() * 0.95; dummy.scale.set(s, s, s); dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.24 + (rng() - 0.5) * 0.05, 0.42 + rng() * 0.15, 0.28 + rng() * 0.18);
      leaves.setColorAt(i, c);
    }
    leaves.instanceMatrix.needsUpdate = true; leaves.instanceColor.needsUpdate = true;
    treeGroup.add(leaves); scene.add(treeGroup);
  }

  // ============================================================================
  // BEAT 1: 20 BEIGE PORCELAIN CORRIDOR TILES (0.10 – 2.90s)
  // ============================================================================
  const tiles = [];
  {
    const cols = 2, rows = 10, tw = 3.24 / cols, td = 9.6 / rows;
    const geo = new RoundedBoxGeometry(tw - 0.012, 0.024, td - 0.012, 2, 0.004);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const m = new THREE.Mesh(geo, matTile);
        m.position.set(-1.62 + tw * (c + 0.5), 0.096, -6.0 + td * (r + 0.5));
        m.receiveShadow = true; m.visible = false; scene.add(m);
        tiles.push({ mesh: m, baseY: 0.096, tStart: 0.10 + idx * 0.135 });
        idx++;
      }
    }
  }

  // ============================================================================
  // BEAT 3 & 4: RAISED LAP POOL + VERTICAL CEDAR SLATS + 3 GLOWING LED STEPS + WATER
  // ============================================================================
  const poolStructGroup = new THREE.Group();
  const poolSlats = [];
  const poolSteps = [];
  const stepLedMats = [];
  const poolWaterGroup = new THREE.Group();
  let poolWaterMesh, poolWaterfallMesh, poolWaterUniforms, poolGlowMat;

  {
    // Raised concrete/travertine pool shell on the left side (x: -1.60 to -0.26, z: -2.95 to +0.55, h: 0.58)
    const wallR = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.58, 3.50, 2, 0.008), matTile);
    wallR.position.set(-0.34, 0.39, -1.20); wallR.castShadow = wallR.receiveShadow = true; poolStructGroup.add(wallR);
    const wallF = new THREE.Mesh(new RoundedBoxGeometry(1.34, 0.58, 0.16, 2, 0.008), matTile);
    wallF.position.set(-0.93, 0.39, 0.47); wallF.castShadow = wallF.receiveShadow = true; poolStructGroup.add(wallF);
    const wallB = new THREE.Mesh(new RoundedBoxGeometry(1.34, 0.58, 0.16, 2, 0.008), matTile);
    wallB.position.set(-0.93, 0.39, -2.87); wallB.castShadow = wallB.receiveShadow = true; poolStructGroup.add(wallB);

    // Wide beveled travertine coping rim
    const copR = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.055, 3.56, 2, 0.008), matTile);
    copR.position.set(-0.34, 0.70, -1.20); copR.castShadow = copR.receiveShadow = true; poolStructGroup.add(copR);
    const copF = new THREE.Mesh(new RoundedBoxGeometry(1.38, 0.055, 0.22, 2, 0.008), matTile);
    copF.position.set(-0.93, 0.70, 0.47); copF.castShadow = copF.receiveShadow = true; poolStructGroup.add(copF);
    const copB = new THREE.Mesh(new RoundedBoxGeometry(1.38, 0.055, 0.22, 2, 0.008), matTile);
    copB.position.set(-0.93, 0.70, -2.87); copB.castShadow = copB.receiveShadow = true; poolStructGroup.add(copB);

    // Pool interior deep teal floor + chrome waterfall spout at back-left
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 3.30), new THREE.MeshStandardMaterial({ color: '#0f4c58', roughness: 0.35 }));
    floor.position.set(-0.96, 0.14, -1.20); poolStructGroup.add(floor);
    const spout = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.04, 0.22, 2, 0.006), matChrome);
    spout.position.set(-0.96, 1.12, -2.84); poolStructGroup.add(spout);

    poolStructGroup.visible = false; scene.add(poolStructGroup);

    // 10 Vertical Cedar Wood Accent Slats along the right exterior side of the raised pool!
    const slatGeo = new RoundedBoxGeometry(0.032, 0.56, 0.32, 2, 0.005);
    for (let i = 0; i < 10; i++) {
      const m = addMesh(slatGeo, matWood, [-0.245, 0.39, -2.76 + i * 0.345], [0, 0, 0], true, true);
      m.visible = false;
      poolSlats.push({ mesh: m, baseY: 0.39, tStart: 6.35 + i * 0.14 });
    }

    // 3 Wide Front Floating Steps with Glowing Warm 2700K LED Strips tucked under each riser!
    const stepSpecs = [
      { y: 0.51, z: 0.72, d: 0.34, tStart: 7.95 },
      { y: 0.34, z: 1.04, d: 0.34, tStart: 8.30 },
      { y: 0.17, z: 1.36, d: 0.34, tStart: 8.65 },
    ];
    stepSpecs.forEach((sp) => {
      const g = new THREE.Group(); g.position.set(-0.93, sp.y, sp.z);
      const tread = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.065, sp.d, 2, 0.006), matTile);
      tread.castShadow = tread.receiveShadow = true; g.add(tread);
      const riser = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.13, sp.d - 0.08), matRawScreed);
      riser.position.set(0, -0.09, -0.04); g.add(riser);
      // Warm LED strip tucked right under the step nose!
      const ledMat = new THREE.MeshBasicMaterial({ color: '#3b3228' });
      stepLedMats.push(ledMat);
      const led = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.016, 0.018), ledMat);
      led.position.set(0, -0.036, sp.d * 0.5 - 0.03); g.add(led);
      g.visible = false; scene.add(g);
      poolSteps.push({ mesh: g, baseY: sp.y, tStart: sp.tStart });
    });

    // Animated Crystal Turquoise Lap Pool Water + Waterfall Curtain
    poolWaterUniforms = { uTime: { value: 0 }, uGlow: { value: 0 } };
    const wGeo = new THREE.PlaneGeometry(1.24, 3.24, 24, 48);
    poolWaterMesh = new THREE.Mesh(wGeo, new THREE.ShaderMaterial({
      transparent: true, uniforms: poolWaterUniforms,
      vertexShader: `
        uniform float uTime; varying vec2 vUv;
        void main() {
          vUv = uv; vec3 p = position;
          p.z += sin(p.y * 8.0 - uTime * 4.2) * 0.007 + cos(p.x * 11.0 + uTime * 3.1) * 0.005;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime; uniform float uGlow; varying vec2 vUv;
        void main() {
          float c1 = sin(vUv.x * 22.0 + sin(vUv.y * 28.0 + uTime * 2.0) * 1.2 + uTime * 1.6);
          float c2 = cos(vUv.y * 36.0 - sin(vUv.x * 18.0 - uTime * 1.8) * 1.1 - uTime * 2.1);
          float caust = pow(clamp((c1 * c2) * 0.5 + 0.5, 0.0, 1.0), 2.2);
          vec3 deep = mix(vec3(0.05, 0.42, 0.50), vec3(0.04, 0.62, 0.72), uGlow);
          vec3 hi   = mix(vec3(0.28, 0.80, 0.86), vec3(0.40, 0.98, 1.0), uGlow);
          float edge = smoothstep(0.18, 0.0, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
          vec3 col = mix(deep, hi, caust * 0.52 + edge * 0.34 * uGlow);
          float foam = smoothstep(0.16, 0.02, length((vUv - vec2(0.5, 0.94)) * vec2(1.2, 2.8)));
          col = mix(col, vec3(0.95, 0.99, 1.0), foam * 0.82);
          gl_FragColor = vec4(col, 0.86);
        }
      `,
    }));
    poolWaterMesh.rotation.x = -Math.PI / 2; poolWaterMesh.position.set(-0.96, 0.64, -1.20);
    poolWaterGroup.add(poolWaterMesh);

    const wfGeo = new THREE.PlaneGeometry(0.28, 0.50, 8, 14);
    const wp = wfGeo.attributes.position;
    for (let i = 0; i < wp.count; i++) wp.setZ(i, Math.pow(clamp((0.25 - wp.getY(i)) / 0.50), 0.65) * 0.14);
    wfGeo.computeVertexNormals();
    poolWaterfallMesh = new THREE.Mesh(wfGeo, new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, uniforms: poolWaterUniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uGlow; varying vec2 vUv;
        void main() {
          float fy = vUv.y * 5.5 + uTime * 9.5;
          float s = mix(sin(vUv.x * 36.0 + sin(fy * 0.8) * 1.4) * 0.5 + 0.5, sin(vUv.x * 70.0 - fy * 1.3) * 0.5 + 0.5, 0.42);
          vec3 col = mix(vec3(0.72, 0.93, 0.96), vec3(0.98, 1.0, 1.0), s * 0.68) + vec3(0.08, 0.34, 0.40) * uGlow;
          gl_FragColor = vec4(col, clamp((0.50 + 0.36 * s) * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x), 0.0, 0.92));
        }
      `,
    }));
    poolWaterfallMesh.position.set(-0.96, 0.88, -2.74);
    poolWaterGroup.add(poolWaterfallMesh);

    poolGlowMat = new THREE.SpriteMaterial({ map: cyanGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const pGlow = new THREE.Sprite(poolGlowMat); pGlow.position.set(-0.96, 0.72, -1.20); pGlow.scale.set(1.6, 2.8, 1);
    poolWaterGroup.add(pGlow);
    poolWaterGroup.visible = false; scene.add(poolWaterGroup);
  }

  // ============================================================================
  // BEAT 5 & 6: BACK GOURMET PAVILION — PEDRA MOLEDO + OLIVE CABINETRY + RANGE HOOD
  // ============================================================================
  const pedraWall = addMesh(new THREE.BoxGeometry(3.26, 2.95, 0.08), matPedraMoledo, [0, 1.56, -6.12], [0, 0, 0], false, true);
  pedraWall.visible = false;

  const gourmetCabGroup = new THREE.Group();
  const gourmetTopGroup = new THREE.Group();
  {
    // Matte Olive-Green Lower Cabinetry across back wall
    const cab = new THREE.Mesh(new RoundedBoxGeometry(3.16, 0.80, 0.64, 2, 0.006), matOliveCab);
    cab.position.set(0, 0.50, -5.74); cab.castShadow = cab.receiveShadow = true; gourmetCabGroup.add(cab);
    for (let i = 0; i < 5; i++) {
      const door = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.74, 0.024, 2, 0.004), matOliveCab);
      door.position.set(-1.24 + i * 0.62, 0.50, -5.41); gourmetCabGroup.add(door);
    }
    gourmetCabGroup.visible = false; scene.add(gourmetCabGroup);

    // Black Granite Countertop + Built-in Stainless BBQ Grill + Matte-Black Tapered Chimney Hood!
    const counter = new THREE.Mesh(new RoundedBoxGeometry(3.20, 0.055, 0.70, 2, 0.006), matGranite);
    counter.position.set(0, 0.93, -5.72); counter.castShadow = counter.receiveShadow = true; gourmetTopGroup.add(counter);

    const grill = new THREE.Mesh(new RoundedBoxGeometry(0.76, 0.06, 0.46, 2, 0.006), matChrome);
    grill.position.set(-0.32, 0.965, -5.70); gourmetTopGroup.add(grill);

    // Tapered Matte-Black Chimney Range Hood (Coifa Preta!)
    const hoodCone = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.52, 0.48, 4), matSteel);
    hoodCone.rotation.y = Math.PI / 4; hoodCone.position.set(-0.32, 1.98, -5.72); hoodCone.castShadow = true; gourmetTopGroup.add(hoodCone);
    const hoodFlue = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.78, 0.28, 2, 0.006), matSteel);
    hoodFlue.position.set(-0.32, 2.55, -5.72); gourmetTopGroup.add(hoodFlue);

    // Gooseneck Matte-Black Faucet on right side of counter
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.85, 0.95, -5.92), new THREE.Vector3(0.85, 1.24, -5.92),
      new THREE.Vector3(0.85, 1.30, -5.82), new THREE.Vector3(0.85, 1.22, -5.74),
    ]);
    gourmetTopGroup.add(new THREE.Mesh(new THREE.TubeGeometry(fCurve, 16, 0.013, 8, false), matSteel));
    gourmetTopGroup.visible = false; scene.add(gourmetTopGroup);
  }

  // ============================================================================
  // BEAT 7: GOURMET STEEL & CEDAR PERGOLA (16.85 – 20.10s)
  // ============================================================================
  const pergolaBeams = [], pergolaSlats = [];
  {
    pergolaBeams.push({ mesh: addMesh(new RoundedBoxGeometry(3.32, 0.16, 0.12, 2, 0.006), matSteel, [0, 2.92, -3.28]), baseY: 2.92, tStart: 16.90 });
    for (let i = 0; i < 3; i++) {
      const x = -1.45 + i * 1.45;
      pergolaBeams.push({ mesh: addMesh(new RoundedBoxGeometry(0.065, 0.10, 2.90, 2, 0.005), matSteel, [x, 2.86, -4.68]), baseY: 2.86, tStart: 17.14 + i * 0.24 });
    }
    pergolaBeams.forEach((b) => (b.mesh.visible = false));

    const slatGeo = new RoundedBoxGeometry(3.26, 0.036, 0.17, 2, 0.004);
    for (let i = 0; i < 12; i++) {
      const m = addMesh(slatGeo, matWood, [0, 2.94, -5.95 + i * 0.235], [0, 0, 0], true, true);
      m.visible = false;
      pergolaSlats.push({ mesh: m, baseY: 2.94, tStart: 17.90 + i * 0.15 });
    }
  }

  // ============================================================================
  // BEAT 8: ROUND WOOD DINING TABLE + 4 RATTAN/WOOD CHAIRS (20.15 – 22.80s)
  // ============================================================================
  const diningTable = new THREE.Group();
  const diningChairs = [];
  {
    diningTable.position.set(0.58, 0.10, -3.65);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.052, 32), matWood);
    top.position.y = 0.76; top.castShadow = top.receiveShadow = true; diningTable.add(top);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.74, 24), matWood);
    ped.position.y = 0.37; ped.castShadow = true; diningTable.add(ped);
    const tAO = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), matContactAO);
    tAO.rotation.x = -Math.PI / 2; tAO.position.y = 0.006; diningTable.add(tAO);
    diningTable.visible = false; scene.add(diningTable);

    const chairAngles = [0.4, 1.95, 3.55, 5.10];
    chairAngles.forEach((ang, idx) => {
      const cg = new THREE.Group();
      const cx = 0.58 + Math.cos(ang) * 0.70, cz = -3.65 + Math.sin(ang) * 0.70;
      cg.position.set(cx, 0.10, cz); cg.rotation.y = -ang - Math.PI / 2;
      const seat = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.05, 0.42, 2, 0.012), matWood);
      seat.position.y = 0.45; seat.castShadow = true; cg.add(seat);
      const back = new THREE.Mesh(new RoundedBoxGeometry(0.40, 0.36, 0.045, 2, 0.012), matWood);
      back.position.set(0, 0.68, -0.19); back.rotation.x = -0.10; back.castShadow = true; cg.add(back);
      [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.45, 8), matWood);
        leg.position.set(lx, 0.225, lz); cg.add(leg);
      });
      cg.visible = false; scene.add(cg);
      diningChairs.push({ mesh: cg, baseY: 0.10, tStart: 20.90 + idx * 0.42 });
    });
  }

  // ============================================================================
  // BEAT 9: WOVEN JUTE OUTDOOR RUG + SHELF + TRAILING VINES + TROPICAL PALMS
  // ============================================================================
  const juteRug = addMesh(
    new RoundedBoxGeometry(1.18, 0.016, 2.35, 2, 0.004),
    matJuteRug,
    [0.64, 0.114, 0.38],
    [0, 0, 0],
    false, true
  );
  juteRug.visible = false;

  const shelfGroup = new THREE.Group();
  let gourmetLedBarMat;
  {
    const shelf = new THREE.Mesh(new RoundedBoxGeometry(2.35, 0.045, 0.28, 2, 0.006), matWood);
    shelf.position.set(0.35, 1.92, -5.92); shelf.castShadow = true; shelfGroup.add(shelf);
    gourmetLedBarMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const led = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.018, 0.02), gourmetLedBarMat);
    led.position.set(0.35, 1.89, -5.96); shelfGroup.add(led);

    const vines = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.13, 0.13),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#477630', roughness: 0.42, side: THREE.DoubleSide }),
      220
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 220; i++) {
      const px = -0.55 + (i % 5) * 0.46, trail = i % 3 === 0;
      dummy.position.set(px + (rng() - 0.5) * 0.26, 2.08 - (trail ? rng() * 0.52 : -0.04 - rng() * 0.22), -5.84 + (trail ? 0.12 : (rng() - 0.5) * 0.16));
      dummy.rotation.set((rng() - 0.5) * 1.3, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
      const s = 0.72 + rng() * 0.68; dummy.scale.set(s, s, s); dummy.updateMatrix();
      vines.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.27 + (rng() - 0.5) * 0.05, 0.46 + rng() * 0.14, 0.24 + rng() * 0.18);
      vines.setColorAt(i, c);
    }
    vines.instanceMatrix.needsUpdate = true; vines.instanceColor.needsUpdate = true;
    shelfGroup.add(vines); shelfGroup.visible = false; scene.add(shelfGroup);
  }

  // Foreground-Left Terracotta Pot with Tropical Palm Framing Bottom-Left!
  const palmPotGroup = new THREE.Group();
  {
    palmPotGroup.position.set(-1.32, 0.10, 2.05);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.44, 18), new THREE.MeshStandardMaterial({ map: terracottaPBR.map, roughness: 0.78 }));
    pot.position.y = 0.22; pot.castShadow = true; palmPotGroup.add(pot);
    const leafMat = new THREE.MeshPhysicalMaterial({ color: '#3f7628', roughness: 0.36, clearcoat: 0.25, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.25, h = 0.62 + (i % 3) * 0.20;
      const lGeo = new THREE.PlaneGeometry(0.22, 0.48, 4, 8);
      const lp = lGeo.attributes.position;
      for (let k = 0; k < lp.count; k++) {
        const y = lp.getY(k), x = lp.getX(k), u = clamp((y + 0.24) / 0.48);
        lp.setX(k, x * Math.pow(Math.max(0.0, Math.sin(u * Math.PI)), 0.55));
        lp.setZ(k, -Math.pow(u, 2) * 0.14);
      }
      lGeo.computeVertexNormals();
      const leaf = new THREE.Mesh(lGeo, leafMat);
      leaf.position.set(Math.cos(ang) * (0.16 + h * 0.20), 0.38 + h * 0.65, Math.sin(ang) * (0.16 + h * 0.20));
      leaf.rotation.y = -ang + Math.PI / 2; leaf.rotation.x = 0.55 + (i % 3) * 0.15;
      leaf.castShadow = true; palmPotGroup.add(leaf);
    }
    palmPotGroup.visible = false; scene.add(palmPotGroup);
  }

  // ============================================================================
  // BEAT 10: WOVEN RATTAN DOME PENDANT LAMPS + LIGHT GLOWS
  // ============================================================================
  const pendantsGroup = new THREE.Group();
  const pendBulbMats = [], pendGlowMats = [];
  let gourmetWashSprite;
  {
    [[0.58, 2.90, 0.92, -3.65], [-0.35, 2.90, 0.85, -4.85]].forEach(([x, yTop, drop, z]) => {
      const g = new THREE.Group(); g.position.set(x, yTop, z);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, drop, 6), matSteel);
      cord.position.y = -drop / 2; g.add(cord);
      // Woven natural rattan dome shade
      const shade = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
        new THREE.MeshStandardMaterial({ map: juteRugTex, roughness: 0.85, side: THREE.DoubleSide })
      );
      shade.position.y = -drop - 0.05; g.add(shade);
      const bMat = new THREE.MeshBasicMaterial({ color: '#4a3d30' }); pendBulbMats.push(bMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 14), bMat);
      bulb.position.y = -drop - 0.14; g.add(bulb);
      const spMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
      pendGlowMats.push(spMat);
      const sp = new THREE.Sprite(spMat); sp.position.y = -drop - 0.14; sp.scale.set(0.42, 0.42, 1); g.add(sp);
      pendantsGroup.add(g);
    });
    gourmetWashSprite = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 0.72),
      new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
    );
    gourmetWashSprite.position.set(0.35, 1.56, -6.06); pendantsGroup.add(gourmetWashSprite);
    pendantsGroup.visible = false; scene.add(pendantsGroup);
  }

  // ============================================================================
  // CÂMERA.MD 3D ARC SPLINES + 6 VELOCITY CURVES + EDIT-LABS-AI TRANSITIONS
  // ============================================================================
  // Transition #1 (32.5–34.3s): Push + Desça em arco (Pico) down the Brazilian corridor toward the glowing LED pool steps!
  const arc1PushPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.28, 1.58, 3.65),
    new THREE.Vector3(0.36, 1.50, 2.75),
    new THREE.Vector3(0.46, 1.38, 1.75),
    new THREE.Vector3(0.54, 1.24, 1.10),
  ]);
  const arc1PushTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 1.22, -2.50),
    new THREE.Vector3(-0.35, 1.02, -1.60),
    new THREE.Vector3(-0.72, 0.74, -0.75),
    new THREE.Vector3(-0.92, 0.62, -0.65),
  ]);

  // Shot 2 (34.3–42.0s): Avança e respira curved 3D glide alongside glowing LED pool steps, turquoise water & colonial eaves
  const arc2PoolPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.54, 1.24, 1.10),
    new THREE.Vector3(0.68, 1.32, -0.35),
    new THREE.Vector3(0.74, 1.36, -1.85),
  ]);
  const arc2PoolTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.92, 0.62, -0.65),
    new THREE.Vector3(-0.95, 0.72, -1.65),
    new THREE.Vector3(-0.85, 0.88, -2.65),
  ]);

  // Shot 3 (42.0–49.5s): edit-labs-ai FLASH -> Freio longo orbit across Pedra Moledo, Olive Cabinetry, Black Hood & Under-Shelf LED
  const arc3GourmetPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 1.48, -3.10),
    new THREE.Vector3(-0.22, 1.44, -3.45),
    new THREE.Vector3(0.36, 1.42, -3.65),
  ]);
  const arc3GourmetTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.35, 1.32, -5.85),
    new THREE.Vector3(0.05, 1.36, -5.85),
    new THREE.Vector3(0.45, 1.38, -5.85),
  ]);

  // Shot 3->4 (49.5–56.0s): Continuous Pico -> Pico suave 3D arc sweeping to Round Dining Table, Woven Pendants & Colonial Roof Rafters
  const arc4DiningPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.36, 1.42, -3.65),
    new THREE.Vector3(-0.48, 1.52, -2.05),
    new THREE.Vector3(-0.28, 1.56, -1.65),
    new THREE.Vector3(-0.08, 1.60, -1.35),
  ]);
  const arc4DiningTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.45, 1.38, -5.85),
    new THREE.Vector3(0.56, 1.32, -3.65),
    new THREE.Vector3(0.62, 1.48, -3.65),
    new THREE.Vector3(0.75, 1.72, -3.40),
  ]);

  // Shot 5 (56.0–65.0s): edit-labs-ai FLASH -> Sobe em arco (Freio longo) rising from glowing LED steps & jute rug to full Brazilian colonial corridor!
  const arc5RevealPos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.45, 0.56, 2.35),
    new THREE.Vector3(0.42, 0.98, 2.85),
    new THREE.Vector3(0.34, 1.36, 3.35),
    new THREE.Vector3(0.28, 1.58, 3.65),
  ]);
  const arc5RevealTgt = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.38, 0.52, -0.45),
    new THREE.Vector3(-0.24, 0.88, -1.40),
    new THREE.Vector3(-0.12, 1.12, -2.10),
    new THREE.Vector3(-0.08, 1.22, -2.50),
  ]);

  const camPosTmp = new THREE.Vector3(), camTgtTmp = new THREE.Vector3();
  const daySunCol = new THREE.Color('#fff2db'), duskSunCol = new THREE.Color('#ffad66');
  const dayHemiSky = new THREE.Color('#d6e8ff'), duskHemiSky = new THREE.Color('#92b0d8');

  function updateScene(t) {
    // Beat 1: 20 Porcelain tiles (0.10–2.90s)
    groutPlane.visible = t >= 0.10;
    leftDirtTrench.visible = t < 2.60;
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

    // Beat 2: Terracotta wavy wall paint wipe on left wall (3.00–5.80s)
    terraWaveUniforms.uWaveY.value = lerp(-0.6, 4.2, smoothstep(3.00, 5.80, t));
    terraWaveUniforms.uWavePhase.value = t * 1.65;

    // Beat 3 & 4: Raised lap pool + 10 cedar slats + 3 LED steps + turquoise water (5.85–11.20s)
    const pPool = clamp((t - 5.90) / 0.45);
    poolStructGroup.visible = pPool > 0;
    if (pPool > 0) poolStructGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pPool)), 1);
    for (const sl of poolSlats) {
      const p = clamp((t - sl.tStart) / 0.14);
      sl.mesh.visible = p > 0;
      if (p > 0) { sl.mesh.scale.set(1, easeOutBack(p), 1); sl.mesh.position.y = sl.baseY + (1 - easeOutCubic(p)) * 0.10; }
    }
    for (const st of poolSteps) {
      const p = clamp((t - st.tStart) / 0.22);
      st.mesh.visible = p > 0;
      if (p > 0) { st.mesh.position.y = st.baseY + (1 - easeOutCubic(p)) * 0.14; st.mesh.scale.setScalar(easeOutBack(p)); }
    }
    const pWater = clamp((t - 9.05) / 1.60);
    poolWaterGroup.visible = pWater > 0;
    if (pWater > 0) {
      poolWaterMesh.position.y = lerp(0.24, 0.64, easeOutCubic(pWater));
      poolWaterfallMesh.scale.y = easeOutCubic(clamp((t - 9.05) / 0.6));
    }
    poolWaterUniforms.uTime.value = t;

    // Beat 5 & 6: Pedra Moledo wall + Olive Cabinetry + Granite Counter & Hood (11.25–16.80s)
    const pPedra = clamp((t - 11.30) / 1.85);
    pedraWall.visible = pPedra > 0;
    if (pPedra > 0) pedraWall.scale.set(1, easeOutCubic(pPedra), 1);
    const pCab = clamp((t - 13.90) / 0.55);
    gourmetCabGroup.visible = pCab > 0;
    if (pCab > 0) gourmetCabGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pCab)), 1);
    const pTop = clamp((t - 14.55) / 0.55);
    gourmetTopGroup.visible = pTop > 0;
    if (pTop > 0) gourmetTopGroup.position.y = (1 - easeOutCubic(pTop)) * 0.16;

    // Beat 7: Gourmet Steel & Cedar Pergola (16.85–20.10s)
    for (const b of pergolaBeams) {
      const p = clamp((t - b.tStart) / 0.18);
      b.mesh.visible = p > 0;
      if (p > 0) { b.mesh.scale.set(1, lerp(0.2, 1, easeOutBack(p)), 1); b.mesh.position.y = b.baseY + (1 - easeOutCubic(p)) * 0.14; }
    }
    for (const s of pergolaSlats) {
      const p = clamp((t - s.tStart) / 0.14);
      s.mesh.visible = p > 0;
      if (p > 0) { s.mesh.scale.set(lerp(0.88, 1, easeOutBack(p)), 1, 1); s.mesh.position.y = s.baseY + (1 - easeOutCubic(p)) * 0.08; }
    }

    // Beat 8: Round Dining Table + 4 Chairs (20.15–22.80s)
    const pTbl = clamp((t - 20.20) / 0.45);
    diningTable.visible = pTbl > 0; if (pTbl > 0) diningTable.scale.setScalar(easeOutBack(pTbl));
    for (const ch of diningChairs) {
      const p = clamp((t - ch.tStart) / 0.28);
      ch.mesh.visible = p > 0;
      if (p > 0) { ch.mesh.position.y = ch.baseY + (1 - easeOutCubic(p)) * 0.16; ch.mesh.scale.setScalar(easeOutBack(p)); }
    }

    // Beat 9: Woven Jute Rug unroll + Plant Shelf + Foreground Palm (22.85–26.20s)
    const pRug = smoothstep(22.90, 24.20, t);
    juteRug.visible = pRug > 0;
    if (pRug > 0) { juteRug.scale.set(1, 1, Math.max(0.02, pRug)); juteRug.position.z = lerp(-0.78, 0.38, pRug); }
    const pShelf = clamp((t - 24.40) / 0.40); shelfGroup.visible = pShelf > 0; if (pShelf > 0) shelfGroup.scale.set(easeOutBack(pShelf), 1, 1);
    const pPalm = clamp((t - 25.10) / 0.45); palmPotGroup.visible = pPalm > 0; if (pPalm > 0) palmPotGroup.scale.setScalar(easeOutBack(pPalm));

    // Beat 10: Woven Pendants + Golden Twilight + Glowing LED Steps & Pool (26.30–32.50s)
    const pPend = clamp((t - 26.40) / 0.40);
    pendantsGroup.visible = pPend > 0; if (pPend > 0) pendantsGroup.position.y = (1 - easeOutBack(pPend)) * 0.45;

    const dusk = smoothstep(27.50, 31.80, t);
    const elev = THREE.MathUtils.degToRad(lerp(36.0, 1.5, dusk));
    const azim = THREE.MathUtils.degToRad(lerp(-140, -158, dusk));
    skySunVec.setFromSphericalCoords(1, Math.PI * 0.5 - elev, azim);
    skyU['sunPosition'].value.copy(skySunVec);
    skyU['rayleigh'].value = lerp(2.0, 3.2, dusk);
    skyU['turbidity'].value = lerp(2.2, 7.6, dusk);

    renderer.toneMappingExposure = lerp(0.62, 0.98, dusk);
    bloomPass.strength = lerp(0.02, 0.24, dusk);
    scene.environmentIntensity = lerp(0.44, 0.22, dusk);
    hemiLight.intensity = lerp(1.02, 0.34, dusk);
    hemiLight.color.copy(dayHemiSky).lerp(duskHemiSky, dusk);
    sunLight.intensity = lerp(1.75, 0.26, dusk);
    sunLight.color.copy(daySunCol).lerp(duskSunCol, dusk);
    bounceLight.intensity = lerp(0.34, 0.10, dusk);

    const gSteps = smoothstep(27.8, 28.6, t);
    const gPool  = smoothstep(28.5, 29.4, t);
    const gGourm = smoothstep(29.2, 30.2, t);
    const gPend  = smoothstep(30.0, 31.0, t);

    stepLedLight.intensity = gSteps * 2.4;
    stepLedMats.forEach((m, idx) => {
      const gs = smoothstep(27.8 + idx * 0.25, 28.2 + idx * 0.25, t);
      m.color.setRGB(lerp(0.22, 2.5, gs), lerp(0.18, 1.65, gs), lerp(0.14, 0.72, gs));
    });

    poolUnderLight.intensity = gPool * 3.0;
    poolWaterUniforms.uGlow.value = gPool;
    poolGlowMat.opacity = gPool * 0.34;

    gourmetLedLight.intensity = gGourm * 2.4;
    spotGourmetL.intensity = gGourm * 1.8; spotGourmetR.intensity = gGourm * 1.8;
    gourmetLedBarMat.color.setRGB(lerp(0.22, 2.2, gGourm), lerp(0.18, 1.5, gGourm), lerp(0.14, 0.75, gGourm));
    gourmetWashSprite.material.opacity = gGourm * 0.42;

    diningPendLight.intensity = gPend * 2.2;
    pendBulbMats.forEach((m) => m.color.setRGB(lerp(0.28, 2.8, gPend), lerp(0.22, 2.0, gPend), lerp(0.18, 0.92, gPend)));
    pendGlowMats.forEach((m) => (m.opacity = gPend * 0.65));

    // --- CÂMERA.MD 3D ARC SPLINES + EDIT-LABS-AI OPTICAL FLASH ---
    filmGradePass.uniforms.uFlash.value = Math.max(editLabsFlash(t, 42.0, 0.22), editLabsFlash(t, 56.0, 0.22));
    filmGradePass.uniforms.uTime.value = t;
    filmGradePass.uniforms.uDusk.value = dusk;

    if (t < 32.5) {
      const breathe = Math.sin(t * 0.45) * 0.016;
      camera.fov = 64;
      camera.position.set(0.28 + breathe * 0.4, 1.58 + breathe * 0.25, 3.65);
      camera.lookAt(-0.08, 1.22, -2.50);
    } else if (t < 34.3) {
      const u = curvePico(clamp((t - 32.5) / 1.8));
      arc1PushPos.getPointAt(u, camPosTmp); arc1PushTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(64, 46, curveSuave(clamp((t - 32.5) / 1.8)));
      camera.position.copy(camPosTmp); camera.lookAt(camTgtTmp);
    } else if (t < 42.0) {
      const u = curveAvancaERespira(clamp((t - 34.3) / 7.7));
      arc2PoolPos.getPointAt(u, camPosTmp); arc2PoolTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(46, 44, curveSuave(u));
      camera.position.copy(camPosTmp); camera.lookAt(camTgtTmp);
    } else if (t < 49.5) {
      const u = curveFreioLongo(clamp((t - 42.0) / 7.5));
      arc3GourmetPos.getPointAt(u, camPosTmp); arc3GourmetTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(46, 43, u);
      camera.position.copy(camPosTmp); camera.lookAt(camTgtTmp);
    } else if (t < 56.0) {
      const raw = clamp((t - 49.5) / 6.5);
      const u = raw < 0.24 ? lerp(0.0, 0.36, curvePico(raw / 0.24)) : lerp(0.36, 1.0, curvePicoSuave((raw - 0.24) / 0.76));
      arc4DiningPos.getPointAt(u, camPosTmp); arc4DiningTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(44, 46, curveSuave(raw));
      camera.position.copy(camPosTmp); camera.lookAt(camTgtTmp);
    } else {
      const u = curveFreioLongo(clamp((t - 56.0) / 7.6));
      arc5RevealPos.getPointAt(u, camPosTmp); arc5RevealTgt.getPointAt(u, camTgtTmp);
      camera.fov = lerp(62, 64, curveSuave(u));
      camera.position.copy(camPosTmp); camera.lookAt(camTgtTmp);
    }
    camera.updateProjectionMatrix();
  }

  window.renderAtTime = function (t) { updateScene(t); composer.render(); };
  window.renderAtTime(0);
  window.__SCENE_READY__ = true;
}

init().catch((err) => console.error('SCENE INIT ERROR:', err));
