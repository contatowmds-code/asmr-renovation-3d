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
// DETERMINISTIC PRNG & CÂMERA.MD 6 VELOCITY CURVES + EDIT-LABS-AI FLASH
// ============================================================================
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20269988);

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1, u = clamp(t); return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOutCubic = (t) => { const u = clamp(t); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };

const curvePico = (u) => { const x = clamp(u); return x < 0.5 ? 0.5 * Math.pow(2 * x, 3.6) : 1 - 0.5 * Math.pow(2 * (1 - x), 3.6); };
const curveFreioLongo = (u) => 1 - Math.pow(1 - clamp(u), 3.0);
const curveSuave = (u) => easeInOutCubic(u);
const curvePicoSuave = (u) => { const x = clamp(u); return x < 0.5 ? 0.5 * Math.pow(2 * x, 2.2) : 1 - 0.5 * Math.pow(2 * (1 - x), 2.2); };
const curveArranqueTardio = (u) => Math.pow(clamp(u), 2.8);
const curveAvancaERespira = (u) => { const x = clamp(u); return clamp(x - Math.sin(x * Math.PI * 4) * 0.045); };

function editLabsFlash(t, cutTime, halfDur = 0.21) {
  const d = Math.abs(t - cutTime);
  return d >= halfDur ? 0.0 : Math.pow(1.0 - d / halfDur, 2.4);
}

// ============================================================================
// PHOTOGRAPHIC PBR LOADER + SOBEL NORMAL MAPS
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

function makeJuteRugTex(linenImg) {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.drawImage(linenImg, 0, 0, S, S);
  ctx.fillStyle = 'rgba(176, 146, 108, 0.35)'; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(102, 78, 50, 0.28)'; ctx.lineWidth = 4;
  for (let y = -S; y < S * 2; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(S, y); ctx.lineTo(0, y + S); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(84, 62, 38, 0.52)'; ctx.lineWidth = 16;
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

function makeContactAOTex() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 5, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTex(c);
}

// ============================================================================
// MAIN ASYNC INIT — BRAZILIAN SALA + COZINHA INTEGRADA 4x6m (65s NON-STOP CAMERA!)
// ============================================================================
async function init() {
  const [
    rawConcPBR, plasterPBR, marblePBR, woodPBR, granitePBR, linenPBR, linenImg,
  ] = await Promise.all([
    loadPhotoPBR('./textures/raw_concrete.jpg', 2, 1, 2.0),
    loadPhotoPBR('./textures/plaster_stucco.jpg', 3, 2, 1.0),
    loadPhotoPBR('./textures/porcelain_tile.jpg', 2, 2, 0.9),
    loadPhotoPBR('./textures/warm_wood.jpg', 1, 1, 1.5),
    loadPhotoPBR('./textures/black_granite.jpg', 2, 1, 1.3),
    loadPhotoPBR('./textures/linen_fabric.jpg', 2, 2, 1.5),
    loadImg('./textures/linen_fabric.jpg'),
  ]);

  const W = 720, H = 1280;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H); renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.72;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, W / H, 0.05, 80);

  const pmremGen = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGen.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.48;

  // Physically-Based Sky visible outside the floor-to-ceiling sliding glass patio door!
  const sky = new Sky(); sky.scale.setScalar(65); scene.add(sky);
  const skyU = sky.material.uniforms;
  skyU['turbidity'].value = 2.6; skyU['rayleigh'].value = 2.0;
  skyU['mieCoefficient'].value = 0.005; skyU['mieDirectionalG'].value = 0.82;
  const skySunVec = new THREE.Vector3();

  // EffectComposer: RenderPass -> Calibrated Bloom -> Texture Clarity + Sobel Contour + edit-labs-ai Optical Flash -> OutputPass
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.20, 0.42, 1.15);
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
        vec3 c = center + (center - blur3) * 0.60;
        float gx = -luma(tl) - 2.0 * luma(ml) - luma(bl) + luma(tr) + 2.0 * luma(mr) + luma(br);
        float gy = -luma(tl) - 2.0 * luma(tc) - luma(tr) + luma(bl) + 2.0 * luma(bc) + luma(br);
        c *= 1.0 - smoothstep(0.08, 0.42, clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0)) * 0.15;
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
        float g = (hash(vUv * vec2(720.0, 1280.0) + floor(uTime * 30.0)) - 0.5) * 0.014;
        gl_FragColor = vec4(max(c + g, 0.0), 1.0);
      }
    `,
  });
  composer.addPass(filmGradePass);
  composer.addPass(new OutputPass());

  // ============================================================================
  // SHARED PHOTOGRAPHIC PBR MATERIALS (Indoor ArchViz Quality!)
  // ============================================================================
  const leafAlphaTex = makeLeafTexture();
  const juteRugTex = makeJuteRugTex(linenImg);
  const glowTex = makeGlowSpriteTex();
  const contactAOTex = makeContactAOTex();

  const matRawConcrete = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.92,
  });
  const plasterWaveUniforms = { uWaveY: { value: -1.0 }, uWavePhase: { value: 0.0 } };
  const matPlasterWave = new THREE.MeshStandardMaterial({
    map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.32, 0.32), color: '#f0eae0', roughness: 0.86,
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
         float wave = 0.40 * sin(vWorldPosWipe.x * 1.6 + vWorldPosWipe.z * 1.3 + uWavePhase)
                    + 0.16 * sin(vWorldPosWipe.x * 3.8 - vWorldPosWipe.z * 2.5 - uWavePhase * 0.7);
         if (vWorldPosWipe.y > uWaveY + wave) discard;
        `
      );
  };

  const matWoodFloor = new THREE.MeshPhysicalMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.42, metalness: 0.03, clearcoat: 0.22, clearcoatRoughness: 0.36,
  });
  const matWalnut = new THREE.MeshPhysicalMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.48, 0.48),
    color: '#c9a684', roughness: 0.46, clearcoat: 0.16,
  });
  const matMarble = new THREE.MeshPhysicalMaterial({
    map: marblePBR.map, normalMap: marblePBR.normalMap, normalScale: new THREE.Vector2(0.25, 0.25),
    color: '#f5f1ea', roughness: 0.22, metalness: 0.04, clearcoat: 0.65, clearcoatRoughness: 0.18,
  });
  const matGranite = new THREE.MeshPhysicalMaterial({
    map: granitePBR.map, normalMap: granitePBR.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.24, metalness: 0.06, clearcoat: 0.55,
  });
  const matSageCab = new THREE.MeshStandardMaterial({ color: '#586250', roughness: 0.48, metalness: 0.06 });
  const matGypsum = new THREE.MeshStandardMaterial({ color: '#f4f0e8', roughness: 0.90 });
  const matSteel = new THREE.MeshStandardMaterial({ color: '#1b1e23', roughness: 0.32, metalness: 0.80 });
  const matChrome = new THREE.MeshStandardMaterial({ color: '#dde2e8', roughness: 0.14, metalness: 0.94 });
  const matLinen = new THREE.MeshStandardMaterial({ map: linenPBR.map, normalMap: linenPBR.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.92 });
  const matTerracotta = new THREE.MeshStandardMaterial({ map: linenPBR.map, normalMap: linenPBR.normalMap, color: '#b55d3c', roughness: 0.90 });
  const matOlivePillow = new THREE.MeshStandardMaterial({ map: linenPBR.map, normalMap: linenPBR.normalMap, color: '#5d6e4c', roughness: 0.90 });
  const matSheerCurtain = new THREE.MeshStandardMaterial({
    map: linenPBR.map, color: '#faf6ee', roughness: 0.92, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
  });
  const matJuteRug = new THREE.MeshStandardMaterial({ map: juteRugTex, normalMap: plasterPBR.normalMap, roughness: 0.94 });
  const matTVScreen = new THREE.MeshPhysicalMaterial({ color: '#10141a', roughness: 0.06, metalness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.04 });
  const matContactAO = new THREE.MeshBasicMaterial({ map: contactAOTex, transparent: true, depthWrite: false, opacity: 0.72 });

  // ============================================================================
  // LIGHTING RIG (Golden Sunlight Streaming Through Right Patio Glass Door + Indoor LED Cove!)
  // ============================================================================
  const hemiLight = new THREE.HemisphereLight('#dceaff', '#8b7a68', 1.15);
  scene.add(hemiLight);

  // Diagonal sunlight pouring THROUGH the right sliding glass patio door onto the wood floor & sofa!
  const sunLight = new THREE.DirectionalLight('#fff1d6', 1.85);
  sunLight.position.set(7.5, 4.8, 2.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 1; sunLight.shadow.camera.far = 22;
  sunLight.shadow.camera.left = -5.5; sunLight.shadow.camera.right = 5.5;
  sunLight.shadow.camera.top = 5.0; sunLight.shadow.camera.bottom = -4.0;
  sunLight.shadow.bias = -0.0008; sunLight.shadow.normalBias = 0.028; sunLight.shadow.radius = 3.5;
  scene.add(sunLight);

  // Warm Indoor Practical Lights (ignite sequentially at 28–32s!)
  const coveLight1 = new THREE.PointLight('#ffb868', 0, 6.0, 1.7); coveLight1.position.set(0.0, 2.75, -1.8); scene.add(coveLight1);
  const coveLight2 = new THREE.PointLight('#ffb868', 0, 6.0, 1.7); coveLight2.position.set(0.0, 2.75, 1.2); scene.add(coveLight2);
  const kitchenLedLight = new THREE.PointLight('#ffb254', 0, 3.8, 1.8); kitchenLedLight.position.set(0.0, 1.48, -2.55); scene.add(kitchenLedLight);
  const islandPendLight = new THREE.PointLight('#ffa848', 0, 4.6, 1.7); islandPendLight.position.set(0.05, 1.92, -1.10); scene.add(islandPendLight);
  const tvWallLedLight  = new THREE.PointLight('#ffaa4a', 0, 4.2, 1.8); tvWallLedLight.position.set(-1.75, 1.55, 0.85); scene.add(tvWallLedLight);
  const floorLampLight  = new THREE.PointLight('#ffa544', 0, 4.2, 1.8); floorLampLight.position.set(1.22, 1.78, 1.85); scene.add(floorLampLight);

  // ============================================================================
  // 0. BRAND-NEW ARCHITECTURAL SHELL: BRAZILIAN SALA + COZINHA (4.2m x 6.2m x 2.95m)
  // ============================================================================
  function addMesh(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], cast = true, recv = true) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos); m.rotation.set(...rot);
    m.castShadow = cast; m.receiveShadow = recv;
    scene.add(m);
    return m;
  }

  // Raw concrete floor slab + walls (x: -2.1 to +2.1, z: -3.1 to +3.1, y: 0 to 2.95)
  addMesh(new THREE.BoxGeometry(4.4, 0.10, 6.4), matRawConcrete, [0, -0.05, 0], [0, 0, 0], false, true);
  addMesh(new THREE.BoxGeometry(4.4, 3.1, 0.18), matRawConcrete, [0, 1.55, -3.18]); // Back wall (Kitchen)
  addMesh(new THREE.BoxGeometry(0.18, 3.1, 6.4), matRawConcrete, [-2.18, 1.55, 0]); // Left wall (TV Wall)
  // Right wall with HUGE 3.6m x 2.55m floor-to-ceiling patio door opening (z: -1.4 to +2.2)!
  addMesh(new THREE.BoxGeometry(0.18, 3.1, 1.8), matRawConcrete, [2.18, 1.55, -2.30]);
  addMesh(new THREE.BoxGeometry(0.18, 3.1, 1.0), matRawConcrete, [2.18, 1.55, 2.70]);
  addMesh(new THREE.BoxGeometry(0.18, 0.55, 3.6), matRawConcrete, [2.18, 2.82, 0.40]);
  // Concrete ceiling slab
  addMesh(new THREE.BoxGeometry(4.4, 0.14, 6.4), matRawConcrete, [0, 3.05, 0], [0, 0, 0], false, true);

  // Plaster Wave Overlay Walls (inside raw concrete)
  addMesh(new THREE.PlaneGeometry(4.2, 3.0), matPlasterWave, [0, 1.50, -3.08], [0, 0, 0], false, true);
  addMesh(new THREE.PlaneGeometry(6.2, 3.0), matPlasterWave, [-2.08, 1.50, 0], [0, Math.PI / 2, 0], false, true);
  addMesh(new THREE.PlaneGeometry(1.75, 3.0), matPlasterWave, [2.08, 1.50, -2.28], [0, -Math.PI / 2, 0], false, true);
  addMesh(new THREE.PlaneGeometry(0.95, 3.0), matPlasterWave, [2.08, 1.50, 2.68], [0, -Math.PI / 2, 0], false, true);

  // Architectural 12cm White Baseboards (Rodapé Branco — instant indoor ArchViz realism!)
  const baseboards = new THREE.Group();
  baseboards.add(new THREE.Mesh(new THREE.BoxGeometry(4.18, 0.12, 0.025), matGypsum).translateY(0.08).translateZ(-3.065));
  baseboards.add(new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 6.18), matGypsum).translateX(-2.065).translateY(0.08));
  baseboards.visible = false; scene.add(baseboards);

  // Sunlit Tropical Brazilian Garden OUTSIDE the right glass patio door!
  function makeCurvedLeafGeo(w, h) {
    const g = new THREE.PlaneGeometry(w, h, 2, 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), u = (y + h * 0.5) / h;
      p.setZ(i, -Math.pow(u - 0.35, 2) * h * 0.25 + Math.abs(x) * 0.18);
    }
    g.computeVertexNormals(); return g;
  }
  {
    const extGround = addMesh(new THREE.PlaneGeometry(5.0, 9.0), new THREE.MeshStandardMaterial({ color: '#395c24', roughness: 0.92 }), [4.6, -0.02, 0.4], [-Math.PI / 2, 0, 0], false, true);
    const leaves = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.32, 0.32),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#588234', roughness: 0.52, side: THREE.DoubleSide }),
      420
    );
    leaves.castShadow = true; // Casts delicate organic garden leaf shadows through the glass door onto the wood floor!
    const d = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 420; i++) {
      d.position.set(2.85 + rng() * 1.8, 0.4 + rng() * 2.8, -1.8 + rng() * 4.4);
      d.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      const s = 0.75 + rng() * 0.9; d.scale.set(s, s, s); d.updateMatrix();
      leaves.setMatrixAt(i, d.matrix);
      c.setHSL(0.24 + (rng() - 0.5) * 0.05, 0.44 + rng() * 0.15, 0.26 + rng() * 0.18);
      leaves.setColorAt(i, c);
    }
    leaves.instanceMatrix.needsUpdate = true; leaves.instanceColor.needsUpdate = true;
    scene.add(leaves);
  }

  // ============================================================================
  // BEAT 1: 20 WARM OILED-WOOD FLOOR PLANKS (0.10 – 2.90s)
  // ============================================================================
  const floorPlanks = [];
  {
    const cols = 4, rows = 5, pw = 4.16 / cols, pd = 6.16 / rows;
    const geo = new RoundedBoxGeometry(pw - 0.008, 0.024, pd - 0.008, 2, 0.003);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const m = new THREE.Mesh(geo, matWoodFloor);
        m.position.set(-2.08 + pw * (c + 0.5), 0.014, -3.08 + pd * (r + 0.5));
        m.receiveShadow = true; m.visible = false; scene.add(m);
        floorPlanks.push({ mesh: m, baseY: 0.014, tStart: 0.10 + idx * 0.135 });
        idx++;
      }
    }
  }

  // ============================================================================
  // BEAT 3: GYPSUM CEILING + RECESSED LED COVE + SLIDING GLASS DOOR + SHEER CURTAINS
  // ============================================================================
  const ceilingGroup = new THREE.Group();
  let coveLedMat;
  const spotLensMats = [];
  {
    // Dropped gypsum island ceiling leaving a 22cm perimeter LED light cove!
    const dropCeil = new THREE.Mesh(new RoundedBoxGeometry(3.62, 0.14, 5.62, 2, 0.008), matGypsum);
    dropCeil.position.set(0, 2.86, 0); dropCeil.receiveShadow = true; ceilingGroup.add(dropCeil);

    coveLedMat = new THREE.MeshBasicMaterial({ color: '#40382e' });
    // Glowing perimeter cove strips
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 5.58), coveLedMat); sL.position.set(-1.82, 2.86, 0); ceilingGroup.add(sL);
    const sR = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 5.58), coveLedMat); sR.position.set(1.82, 2.86, 0); ceilingGroup.add(sR);
    const sB = new THREE.Mesh(new THREE.BoxGeometry(3.60, 0.025, 0.025), coveLedMat); sB.position.set(0, 2.86, -2.82); ceilingGroup.add(sB);

    // 6 Recessed matte-black architectural LED downlights
    [[-1.1, -1.8], [1.1, -1.8], [-1.1, 0.2], [1.1, 0.2], [-1.1, 1.8], [1.1, 1.8]].forEach(([x, z]) => {
      const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16), matSteel);
      trim.position.set(x, 2.785, z); ceilingGroup.add(trim);
      const lm = new THREE.MeshBasicMaterial({ color: '#3b332a' }); spotLensMats.push(lm);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 14), lm);
      lens.rotation.x = Math.PI / 2; lens.position.set(x, 2.773, z); ceilingGroup.add(lens);
    });
    ceilingGroup.visible = false; scene.add(ceilingGroup);
  }

  const patioDoorGroup = new THREE.Group();
  const curtainsGroup = new THREE.Group();
  {
    // Black aluminum floor-to-ceiling sliding glass door frame on right wall (x = 2.09, z: -1.4 to +2.2)
    patioDoorGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 3.64), matSteel).translateX(2.09).translateY(2.55).translateZ(0.40));
    patioDoorGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 3.64), matSteel).translateX(2.09).translateY(0.03).translateZ(0.40));
    [-1.40, -0.20, 1.00, 2.20].forEach((z) => {
      patioDoorGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.54, 0.05), matSteel).translateX(2.09).translateY(1.28).translateZ(z));
    });
    patioDoorGroup.visible = false; scene.add(patioDoorGroup);

    // Pleated Translucent Sheer Linen Curtains flanking the sliding glass door!
    [-1.18, 1.98].forEach((cz) => {
      const cGeo = new THREE.PlaneGeometry(0.75, 2.72, 14, 4);
      const cp = cGeo.attributes.position;
      for (let i = 0; i < cp.count; i++) cp.setZ(i, Math.sin(cp.getX(i) * 28.0) * 0.045);
      cGeo.computeVertexNormals();
      const curt = new THREE.Mesh(cGeo, matSheerCurtain);
      curt.rotation.y = -Math.PI / 2; curt.position.set(1.96, 1.40, cz);
      curtainsGroup.add(curt);
    });
    curtainsGroup.visible = false; scene.add(curtainsGroup);
  }

  // ============================================================================
  // BEAT 4 & 5: BACK KITCHEN + FLUTED WOOD & MARBLE WATERFALL ISLAND + 3 STOOLS
  // ============================================================================
  const kitchenBackGroup = new THREE.Group();
  const islandGroup = new THREE.Group();
  const islandSlats = [];
  const barStools = [];
  let kitchenLedMat;

  {
    // Lower sage-green cabinets across back wall (z = -2.76)
    const lowerCab = new THREE.Mesh(new RoundedBoxGeometry(4.06, 0.84, 0.62, 2, 0.006), matSageCab);
    lowerCab.position.set(0, 0.44, -2.76); lowerCab.castShadow = lowerCab.receiveShadow = true; kitchenBackGroup.add(lowerCab);
    for (let i = 0; i < 6; i++) {
      const door = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.78, 0.024, 2, 0.004), matSageCab);
      door.position.set(-1.68 + i * 0.67, 0.44, -2.44); kitchenBackGroup.add(door);
    }
    // Veined Marble Countertop + Full-Height Marble Backsplash!
    const counter = new THREE.Mesh(new RoundedBoxGeometry(4.10, 0.05, 0.66, 2, 0.006), matMarble);
    counter.position.set(0, 0.885, -2.74); counter.castShadow = counter.receiveShadow = true; kitchenBackGroup.add(counter);
    const bsplash = new THREE.Mesh(new THREE.BoxGeometry(4.10, 0.74, 0.03), matMarble);
    bsplash.position.set(0, 1.28, -3.055); kitchenBackGroup.add(bsplash);

    // Warm walnut upper cabinets + under-cabinet LED strip
    const upperL = new THREE.Mesh(new RoundedBoxGeometry(1.55, 0.74, 0.36, 2, 0.006), matWalnut);
    upperL.position.set(-1.26, 2.02, -2.88); upperL.castShadow = true; kitchenBackGroup.add(upperL);
    const upperR = new THREE.Mesh(new RoundedBoxGeometry(1.55, 0.74, 0.36, 2, 0.006), matWalnut);
    upperR.position.set(1.26, 2.02, -2.88); upperR.castShadow = true; kitchenBackGroup.add(upperR);

    kitchenLedMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const kLed = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.018, 0.022), kitchenLedMat);
    kLed.position.set(0, 1.635, -2.92); kitchenBackGroup.add(kLed);

    // Matte-black Range Hood + Gooseneck Faucet
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.42, 0.42, 4), matSteel);
    hood.rotation.y = Math.PI / 4; hood.position.set(0, 1.88, -2.76); hood.castShadow = true; kitchenBackGroup.add(hood);
    const flue = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.85, 0.24, 2, 0.005), matSteel);
    flue.position.set(0, 2.48, -2.76); kitchenBackGroup.add(flue);

    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.15, 0.90, -2.92), new THREE.Vector3(1.15, 1.20, -2.92),
      new THREE.Vector3(1.15, 1.26, -2.82), new THREE.Vector3(1.15, 1.18, -2.74),
    ]);
    kitchenBackGroup.add(new THREE.Mesh(new THREE.TubeGeometry(fCurve, 16, 0.013, 8, false), matSteel));
    kitchenBackGroup.visible = false; scene.add(kitchenBackGroup);

    // FLUTED WOOD & VEINED MARBLE WATERFALL ISLAND (z = -1.10)!
    const islCore = new THREE.Mesh(new RoundedBoxGeometry(2.14, 0.86, 0.78, 2, 0.008), matWalnut);
    islCore.position.set(0.05, 0.45, -1.12); islCore.castShadow = islCore.receiveShadow = true; islandGroup.add(islCore);
    // Marble Waterfall Top + Left/Right Waterfall Legs!
    const islTop = new THREE.Mesh(new RoundedBoxGeometry(2.26, 0.058, 0.92, 2, 0.008), matMarble);
    islTop.position.set(0.05, 0.91, -1.10); islTop.castShadow = islTop.receiveShadow = true; islandGroup.add(islTop);
    [-1.05, 1.15].forEach((ix) => {
      const wf = new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.92, 0.92, 2, 0.008), matMarble);
      wf.position.set(ix, 0.47, -1.10); wf.castShadow = wf.receiveShadow = true; islandGroup.add(wf);
    });
    const islAO = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 1.25), matContactAO);
    islAO.rotation.x = -Math.PI / 2; islAO.position.set(0.05, 0.028, -1.10); islandGroup.add(islAO);
    islandGroup.visible = false; scene.add(islandGroup);

    // 10 Fluted Cedar Slats on the front face of the island
    const slatGeo = new RoundedBoxGeometry(0.14, 0.84, 0.028, 2, 0.006);
    for (let i = 0; i < 10; i++) {
      const m = addMesh(slatGeo, matWalnut, [-0.85 + i * 0.20, 0.45, -0.715], [0, 0, 0], true, true);
      m.visible = false; islandSlats.push({ mesh: m, baseY: 0.45, tStart: 14.10 + i * 0.12 });
    }

    // 3 Upholstered Linen & Black-Steel Bar Stools tucked under the marble island!
    [-0.65, 0.05, 0.75].forEach((sx, idx) => {
      const sg = new THREE.Group(); sg.position.set(sx, 0.026, -0.58);
      const seat = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.07, 0.36, 3, 0.024), matLinen);
      seat.position.y = 0.65; seat.castShadow = true; sg.add(seat);
      const back = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.18, 0.055, 3, 0.022), matLinen);
      back.position.set(0, 0.78, 0.16); sg.add(back);
      [[-0.15, -0.14], [0.15, -0.14], [-0.15, 0.14], [0.15, 0.14]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.64, 8), matSteel);
        leg.position.set(lx, 0.32, lz); sg.add(leg);
      });
      sg.visible = false; scene.add(sg);
      barStools.push({ mesh: sg, baseY: 0.026, tStart: 16.20 + idx * 0.50 });
    });
  }

  // ============================================================================
  // BEAT 6: FLUTED WOOD TV WALL + FLOATING MARBLE CONSOLE + 65" 4K TV (17.85 – 22.00s)
  // ============================================================================
  const tvWallSlats = [];
  const tvConsoleGroup = new THREE.Group();
  let tvLedMat;
  {
    const sGeo = new RoundedBoxGeometry(0.036, 2.74, 0.085, 2, 0.005);
    for (let i = 0; i < 16; i++) {
      const m = addMesh(sGeo, matWalnut, [-2.055, 1.40, 0.02 + i * 0.125], [0, 0, 0], true, true);
      m.visible = false; tvWallSlats.push({ mesh: m, tStart: 17.90 + i * 0.11 });
    }
    // Floating media console (marble top + walnut drawers)
    const cons = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.28, 2.15, 2, 0.008), matWalnut);
    cons.position.set(-1.86, 0.42, 1.05); cons.castShadow = cons.receiveShadow = true; tvConsoleGroup.add(cons);
    const cTop = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.032, 2.18, 2, 0.006), matMarble);
    cTop.position.set(-1.86, 0.57, 1.05); tvConsoleGroup.add(cTop);

    // Slim 65" 4K TV mounted cleanly on the fluted wood wall
    const tvFrame = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.86, 1.48, 2, 0.008), matSteel);
    tvFrame.position.set(-2.01, 1.32, 1.05); tvFrame.castShadow = true; tvConsoleGroup.add(tvFrame);
    const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.80), matTVScreen);
    tvScreen.rotation.y = Math.PI / 2; tvScreen.position.set(-1.988, 1.32, 1.05); tvConsoleGroup.add(tvScreen);

    tvLedMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const tvLed = new THREE.Mesh(new THREE.BoxGeometry(0.02, 2.68, 0.025), tvLedMat);
    tvLed.position.set(-2.04, 1.40, -0.02); tvConsoleGroup.add(tvLed);
    tvConsoleGroup.visible = false; scene.add(tvConsoleGroup);
  }

  // ============================================================================
  // BEAT 7: JUTE RUG + PLUSH L-SHAPED BOUCLÉ SOFA + PILLOWS + TRAVERTINE COFFEE TABLE
  // ============================================================================
  const areaRug = addMesh(new RoundedBoxGeometry(2.15, 0.016, 2.55, 2, 0.004), matJuteRug, [0.18, 0.034, 1.25], [0, 0, 0], false, true);
  areaRug.visible = false;

  const sofaParts = [];
  {
    const specs = [
      { geo: new RoundedBoxGeometry(0.92, 0.34, 2.25, 3, 0.055), mat: matLinen, pos: [1.18, 0.24, 1.12], rot: [0, 0, 0], tStart: 23.40 },
      { geo: new RoundedBoxGeometry(0.86, 0.34, 0.85, 3, 0.055), mat: matLinen, pos: [0.34, 0.24, 1.82], rot: [0, 0, 0], tStart: 23.85 },
      { geo: new RoundedBoxGeometry(0.22, 0.56, 2.25, 3, 0.065), mat: matLinen, pos: [1.56, 0.54, 1.12], rot: [0, 0, -0.08], tStart: 24.25 },
      { geo: new RoundedBoxGeometry(0.40, 0.38, 0.14, 3, 0.05), mat: matTerracotta, pos: [1.34, 0.58, 0.45], rot: [0.10, -1.25, -0.18], tStart: 24.65 },
      { geo: new RoundedBoxGeometry(0.38, 0.36, 0.13, 3, 0.05), mat: matOlivePillow, pos: [1.32, 0.57, 1.12], rot: [-0.08, -1.45, -0.16], tStart: 24.95 },
      { geo: new RoundedBoxGeometry(0.40, 0.38, 0.14, 3, 0.05), mat: matTerracotta, pos: [1.34, 0.58, 1.78], rot: [0.06, -1.18, -0.18], tStart: 25.25 },
    ];
    specs.forEach((sp) => {
      const m = addMesh(sp.geo, sp.mat, sp.pos, sp.rot, true, true);
      m.visible = false; sofaParts.push({ mesh: m, baseY: sp.pos[1], tStart: sp.tStart });
    });
  }

  // Round Travertine Coffee Table + Ceramic Vase
  const coffeeTable = new THREE.Group();
  {
    coffeeTable.position.set(-0.08, 0.04, 1.08);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.045, 32), matMarble);
    top.position.y = 0.36; top.castShadow = top.receiveShadow = true; coffeeTable.add(top);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.34, 24), matMarble);
    base.position.y = 0.17; base.castShadow = true; coffeeTable.add(base);
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.20, 18), matTerracotta);
    vase.position.set(-0.10, 0.48, -0.06); vase.castShadow = true; coffeeTable.add(vase);
    const cAO = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), matContactAO);
    cAO.rotation.x = -Math.PI / 2; cAO.position.y = 0.005; coffeeTable.add(cAO);
    coffeeTable.visible = false; scene.add(coffeeTable);
  }

  // ============================================================================
  // BEAT 8: LINEAR ISLAND PENDANT + ARCHED FLOOR LAMP + POTTED FICUS PLANT
  // ============================================================================
  const lightingProps = new THREE.Group();
  let islandBarLedMat, floorLampBulbMat, floorLampGlowMat;
  {
    // Matte-Black Architectural Linear LED Pendant over the Marble Island!
    const bar = new THREE.Mesh(new RoundedBoxGeometry(1.65, 0.042, 0.045, 2, 0.006), matSteel);
    bar.position.set(0.05, 1.98, -1.10); lightingProps.add(bar);
    [-0.65, 0.75].forEach((x) => {
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.86, 6), matSteel);
      wire.position.set(x, 2.41, -1.10); lightingProps.add(wire);
    });
    islandBarLedMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const diff = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.015, 0.032), islandBarLedMat);
    diff.position.set(0.05, 1.956, -1.10); lightingProps.add(diff);

    // Sculptural Arched Matte-Black Floor Lamp beside the Sofa!
    const fBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.05, 20), matGranite);
    fBase.position.set(1.62, 0.05, 2.18); lightingProps.add(fBase);
    const arch = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.62, 0.07, 2.18), new THREE.Vector3(1.62, 1.65, 2.18),
      new THREE.Vector3(1.48, 2.02, 2.04), new THREE.Vector3(1.22, 1.88, 1.85),
    ]);
    lightingProps.add(new THREE.Mesh(new THREE.TubeGeometry(arch, 20, 0.012, 8, false), matSteel));
    const shade = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), matSteel);
    shade.position.set(1.22, 1.84, 1.85); lightingProps.add(shade);
    floorLampBulbMat = new THREE.MeshBasicMaterial({ color: '#4a3d30' });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 12), floorLampBulbMat);
    bulb.position.set(1.22, 1.78, 1.85); lightingProps.add(bulb);
    floorLampGlowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(floorLampGlowMat); sp.position.set(1.22, 1.78, 1.85); sp.scale.set(0.45, 0.45, 1); lightingProps.add(sp);

    // Potted Tropical Ficus next to the Glass Patio Door
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.36, 18), matMarble);
    pot.position.set(1.68, 0.20, -1.55); pot.castShadow = true; lightingProps.add(pot);
    const lMat = new THREE.MeshPhysicalMaterial({ color: '#3f7628', roughness: 0.36, clearcoat: 0.25, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, h = 0.60 + (i % 3) * 0.20;
      const lf = new THREE.Mesh(makeCurvedLeafGeo(0.24, 0.44), lMat);
      lf.position.set(1.68 + Math.cos(a) * 0.22, 0.62 + h * 0.55, -1.55 + Math.sin(a) * 0.22);
      lf.rotation.set(0.55, -a + Math.PI / 2, 0); lightingProps.add(lf);
    }
    lightingProps.visible = false; scene.add(lightingProps);
  }

  // ============================================================================
  // NON-STOP DYNAMIC CAMERA ENGINE (NEVER STATIC > 1.2s — 11 DISTINCT 3D ARCS!)
  // ============================================================================
  const arcs = [
    // 0 (0.0–5.8s): High-right -> low-left diagonal crane-down as wood floor & plaster wave build!
    {
      t0: 0.0, t1: 5.8, curve: curveAvancaERespira, fov0: 62, fov1: 56,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(1.15, 2.05, 2.88), new THREE.Vector3(0.45, 1.65, 2.82), new THREE.Vector3(-0.35, 1.38, 2.75)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.35, 0.95, -1.50), new THREE.Vector3(-0.10, 1.15, -1.65), new THREE.Vector3(0.15, 1.35, -1.80)]),
    },
    // 1 (5.8–11.8s): Continuous sweeping arc left-to-right across ceiling cove, glass patio door & back kitchen!
    {
      t0: 5.8, t1: 11.8, curve: curveFreioLongo, fov0: 56, fov1: 54,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.35, 1.38, 2.75), new THREE.Vector3(-0.95, 1.68, 1.85), new THREE.Vector3(-1.25, 1.56, 0.85)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.15, 1.35, -1.80), new THREE.Vector3(0.55, 1.50, -1.65), new THREE.Vector3(0.35, 1.30, -2.55)]),
    },
    // 2 (11.8–17.8s): [FLASH 11.8s] Dynamic low-to-high orbit around the assembling marble waterfall island & bar stools!
    {
      t0: 11.8, t1: 17.8, curve: curvePicoSuave, fov0: 50, fov1: 48,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(1.42, 1.05, 0.55), new THREE.Vector3(0.55, 1.28, 0.92), new THREE.Vector3(-0.68, 1.38, 0.78)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, 0.72, -1.10), new THREE.Vector3(0.05, 0.82, -1.10), new THREE.Vector3(0.05, 0.88, -1.10)]),
    },
    // 3 (17.8–21.8s): Continuous Pico whip-arc panning left onto the fluted wood TV wall & floating console!
    {
      t0: 17.8, t1: 21.8, curve: curvePico, fov0: 48, fov1: 52,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.68, 1.38, 0.78), new THREE.Vector3(0.45, 1.32, 1.55), new THREE.Vector3(1.15, 1.26, 2.25)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, 0.88, -1.10), new THREE.Vector3(-1.45, 1.18, 0.75), new THREE.Vector3(-1.95, 1.22, 1.05)]),
    },
    // 4 (21.8–27.5s): [FLASH 21.8s] Low-angle Avança e respira skim across the jute rug, plush bouclé sofa & coffee table!
    {
      t0: 21.8, t1: 27.5, curve: curveAvancaERespira, fov0: 54, fov1: 52,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-1.32, 0.72, 2.48), new THREE.Vector3(-0.85, 0.92, 2.68), new THREE.Vector3(-0.22, 1.15, 2.82)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.55, 0.45, 1.15), new THREE.Vector3(0.75, 0.58, 1.12), new THREE.Vector3(0.68, 0.72, 0.85)]),
    },
    // 5 (27.5–32.0s): Arranque tardio push & crane-up as all architectural lights & golden dusk ignite!
    {
      t0: 27.5, t1: 32.0, curve: curveArranqueTardio, fov0: 52, fov1: 60,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.22, 1.15, 2.82), new THREE.Vector3(0.05, 1.48, 2.88), new THREE.Vector3(0.18, 1.68, 2.88)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.68, 0.72, 0.85), new THREE.Vector3(0.12, 1.25, -0.85), new THREE.Vector3(0.02, 1.38, -1.65)]),
    },
    // 6 (32.0–38.5s): [FLASH 32.0s] Desça em arco (Pico -> Freio longo) swooping across marble waterfall island & linear pendant!
    {
      t0: 32.0, t1: 38.5, curve: curveFreioLongo, fov0: 46, fov1: 42,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-1.35, 1.72, 0.25), new THREE.Vector3(-0.42, 1.34, 0.32), new THREE.Vector3(0.95, 1.18, 0.18)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, 1.25, -1.25), new THREE.Vector3(0.05, 1.12, -1.18), new THREE.Vector3(0.05, 1.05, -1.35)]),
    },
    // 7 (38.5–45.0s): [FLASH 38.5s] Intimate close-up Avança e respira across woven bouclé cushions, terracotta pillows & coffee table!
    {
      t0: 38.5, t1: 45.0, curve: curveAvancaERespira, fov0: 42, fov1: 40,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.85, 0.92, 0.15), new THREE.Vector3(-0.62, 0.86, 0.88), new THREE.Vector3(-0.42, 0.82, 1.62)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.95, 0.56, 0.85), new THREE.Vector3(0.98, 0.54, 1.12), new THREE.Vector3(0.95, 0.52, 1.45)]),
    },
    // 8 (45.0–51.5s): [FLASH 45.0s] Oblique Freio longo orbit on fluted wood TV wall, glowing LED wash & floating marble console!
    {
      t0: 45.0, t1: 51.5, curve: curveFreioLongo, fov0: 45, fov1: 43,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(0.45, 1.22, 2.38), new THREE.Vector3(0.68, 1.28, 1.45), new THREE.Vector3(0.58, 1.36, 0.42)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(-1.92, 1.15, 0.95), new THREE.Vector3(-1.95, 1.18, 1.05), new THREE.Vector3(-1.92, 1.22, 1.08)]),
    },
    // 9 (51.5–57.5s): [FLASH 51.5s] Pico suave glide toward backlit sheer linen curtains, black glass patio doors & arched floor lamp!
    {
      t0: 51.5, t1: 57.5, curve: curvePicoSuave, fov0: 48, fov1: 45,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-1.12, 1.28, -0.35), new THREE.Vector3(-0.45, 1.36, 0.25), new THREE.Vector3(0.25, 1.42, 0.85)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(1.95, 1.35, 0.45), new THREE.Vector3(1.85, 1.38, 1.05), new THREE.Vector3(1.65, 1.42, 1.65)]),
    },
    // 10 (57.5–65.0s): [FLASH 57.5s] Grand Sobe em arco (Freio longo) rising continuously over coffee table & sofa into full Sala+Cozinha hero!
    {
      t0: 57.5, t1: 65.0, curve: curveFreioLongo, fov0: 56, fov1: 62,
      pos: new THREE.CatmullRomCurve3([new THREE.Vector3(-0.78, 0.65, 2.25), new THREE.Vector3(-0.35, 1.12, 2.58), new THREE.Vector3(0.12, 1.46, 2.82), new THREE.Vector3(0.32, 1.62, 2.88)]),
      tgt: new THREE.CatmullRomCurve3([new THREE.Vector3(0.15, 0.72, 0.25), new THREE.Vector3(0.05, 1.05, -0.65), new THREE.Vector3(0.00, 1.22, -1.35), new THREE.Vector3(-0.04, 1.28, -1.65)]),
    },
  ];
  const flashTimes = [11.8, 21.8, 32.0, 38.5, 45.0, 51.5, 57.5];
  const camPosTmp = new THREE.Vector3(), camTgtTmp = new THREE.Vector3();
  const daySunCol = new THREE.Color('#fff1d6'), duskSunCol = new THREE.Color('#ffaa5e');
  const dayHemi = new THREE.Color('#dceaff'), duskHemi = new THREE.Color('#89a8d4');

  function updateScene(t) {
    // Beat 1: 20 Warm wood floor planks (0.10–2.90s)
    for (const fp of floorPlanks) {
      const p = clamp((t - fp.tStart) / 0.14);
      fp.mesh.visible = p > 0;
      if (p > 0) { fp.mesh.scale.set(lerp(0.85, 1, easeOutBack(p)), 1, lerp(0.85, 1, easeOutBack(p))); fp.mesh.position.y = fp.baseY + (1 - easeOutCubic(p)) * 0.05; }
    }
    // Beat 2: Cream lime plaster wave + baseboards (3.00–5.80s)
    plasterWaveUniforms.uWaveY.value = lerp(-0.5, 3.8, smoothstep(3.00, 5.80, t));
    plasterWaveUniforms.uWavePhase.value = t * 1.6;
    baseboards.visible = t >= 5.30;

    // Beat 3: Gypsum ceiling + sliding glass door + sheer curtains (5.85–8.80s)
    const pCeil = clamp((t - 5.90) / 0.65); ceilingGroup.visible = pCeil > 0; if (pCeil > 0) ceilingGroup.position.y = (1 - easeOutCubic(pCeil)) * 0.25;
    const pDoor = clamp((t - 6.70) / 0.65); patioDoorGroup.visible = pDoor > 0; if (pDoor > 0) patioDoorGroup.scale.set(1, easeOutCubic(pDoor), 1);
    const pCurt = clamp((t - 7.50) / 0.95); curtainsGroup.visible = pCurt > 0; if (pCurt > 0) curtainsGroup.scale.set(1, easeOutCubic(pCurt), 1);

    // Beat 4 & 5: Back Kitchen + Fluted Wood & Marble Waterfall Island + 3 Stools (8.85–17.80s)
    const pKit = clamp((t - 8.90) / 1.85); kitchenBackGroup.visible = pKit > 0; if (pKit > 0) kitchenBackGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pKit)), 1);
    const pIsl = clamp((t - 13.60) / 0.65); islandGroup.visible = pIsl > 0; if (pIsl > 0) islandGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pIsl)), 1);
    for (const sl of islandSlats) { const p = clamp((t - sl.tStart) / 0.14); sl.mesh.visible = p > 0; if (p > 0) sl.mesh.scale.set(1, easeOutBack(p), 1); }
    for (const st of barStools) { const p = clamp((t - st.tStart) / 0.28); st.mesh.visible = p > 0; if (p > 0) { st.mesh.position.y = st.baseY + (1 - easeOutCubic(p)) * 0.16; st.mesh.scale.setScalar(easeOutBack(p)); } }

    // Beat 6: Fluted TV Wall + Console + 4K TV (17.85–22.00s)
    for (const sl of tvWallSlats) { const p = clamp((t - sl.tStart) / 0.14); sl.mesh.visible = p > 0; if (p > 0) sl.mesh.scale.set(1, easeOutCubic(p), 1); }
    const pTv = clamp((t - 20.10) / 0.55); tvConsoleGroup.visible = pTv > 0; if (pTv > 0) tvConsoleGroup.scale.set(easeOutBack(pTv), 1, 1);

    // Beat 7: Jute Rug + L-Shaped Bouclé Sofa + Coffee Table (22.05–26.80s)
    const pRug = smoothstep(22.10, 23.25, t); areaRug.visible = pRug > 0; if (pRug > 0) areaRug.scale.set(Math.max(0.02, pRug), 1, 1);
    for (const sp of sofaParts) { const p = clamp((t - sp.tStart) / 0.30); sp.mesh.visible = p > 0; if (p > 0) { sp.mesh.position.y = sp.baseY + (1 - easeOutCubic(p)) * 0.18; sp.mesh.scale.setScalar(easeOutBack(p)); } }
    const pCof = clamp((t - 25.80) / 0.45); coffeeTable.visible = pCof > 0; if (pCof > 0) coffeeTable.scale.setScalar(easeOutBack(pCof));

    // Beat 8: Linear Pendant + Arched Lamp + Ficus + Golden Hour Dusk Ignition (26.85–32.00s)
    const pLgt = clamp((t - 26.95) / 0.55); lightingProps.visible = pLgt > 0; if (pLgt > 0) lightingProps.scale.setScalar(easeOutBack(pLgt));

    const dusk = smoothstep(28.00, 31.80, t);
    const elev = THREE.MathUtils.degToRad(lerp(28.0, 2.2, dusk));
    skySunVec.setFromSphericalCoords(1, Math.PI * 0.5 - elev, THREE.MathUtils.degToRad(82));
    skyU['sunPosition'].value.copy(skySunVec);
    skyU['rayleigh'].value = lerp(2.0, 3.2, dusk); skyU['turbidity'].value = lerp(2.4, 7.5, dusk);

    renderer.toneMappingExposure = lerp(0.72, 0.98, dusk);
    bloomPass.strength = lerp(0.02, 0.22, dusk);
    scene.environmentIntensity = lerp(0.48, 0.26, dusk);
    hemiLight.intensity = lerp(1.15, 0.38, dusk); hemiLight.color.copy(dayHemi).lerp(duskHemi, dusk);
    sunLight.intensity = lerp(1.85, 0.32, dusk); sunLight.color.copy(daySunCol).lerp(duskSunCol, dusk);

    const gCove = smoothstep(28.2, 29.0, t), gKit = smoothstep(28.8, 29.6, t), gIsl = smoothstep(29.4, 30.2, t), gTv = smoothstep(30.0, 30.8, t), gLamp = smoothstep(30.6, 31.4, t);
    coveLight1.intensity = gCove * 1.45; coveLight2.intensity = gCove * 1.55;
    coveLedMat.color.setRGB(lerp(0.25, 2.2, gCove), lerp(0.22, 1.6, gCove), lerp(0.18, 0.85, gCove));
    spotLensMats.forEach((m) => m.color.setRGB(lerp(0.22, 2.2, gCove), lerp(0.18, 1.6, gCove), lerp(0.14, 0.9, gCove)));
    kitchenLedLight.intensity = gKit * 2.2;
    kitchenLedMat.color.setRGB(lerp(0.22, 2.2, gKit), lerp(0.18, 1.5, gKit), lerp(0.14, 0.78, gKit));
    islandPendLight.intensity = gIsl * 2.4;
    islandBarLedMat.color.setRGB(lerp(0.22, 2.6, gIsl), lerp(0.18, 1.85, gIsl), lerp(0.14, 0.9, gIsl));
    tvWallLedLight.intensity = gTv * 2.2;
    tvLedMat.color.setRGB(lerp(0.22, 2.3, gTv), lerp(0.18, 1.55, gTv), lerp(0.14, 0.75, gTv));
    floorLampLight.intensity = gLamp * 2.1;
    floorLampBulbMat.color.setRGB(lerp(0.28, 2.8, gLamp), lerp(0.22, 2.0, gLamp), lerp(0.18, 0.95, gLamp));
    floorLampGlowMat.opacity = gLamp * 0.65;

    // --- NON-STOP DYNAMIC 3D SPLINE CAMERA + EDIT-LABS-AI OPTICAL FLASH ---
    let flashVal = 0;
    for (const ft of flashTimes) flashVal = Math.max(flashVal, editLabsFlash(t, ft, 0.21));
    filmGradePass.uniforms.uFlash.value = flashVal;
    filmGradePass.uniforms.uTime.value = t;
    filmGradePass.uniforms.uDusk.value = dusk;

    let seg = arcs[arcs.length - 1];
    for (const a of arcs) { if (t >= a.t0 && t < a.t1) { seg = a; break; } }
    const rawU = clamp((t - seg.t0) / (seg.t1 - seg.t0));
    const u = seg.curve(rawU);
    seg.pos.getPointAt(u, camPosTmp);
    seg.tgt.getPointAt(u, camTgtTmp);
    camera.fov = lerp(seg.fov0, seg.fov1, curveSuave(rawU));
    camera.position.copy(camPosTmp);
    camera.lookAt(camTgtTmp);
    camera.updateProjectionMatrix();
  }

  window.renderAtTime = function (t) { updateScene(t); composer.render(); };
  window.renderAtTime(0);
  window.__SCENE_READY__ = true;
}

init().catch((err) => console.error('SCENE INIT ERROR:', err));
