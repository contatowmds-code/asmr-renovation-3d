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
// PHOTOGRAPHIC TEXTURE LOADER + FAST SOBEL NORMAL MAP DERIVATION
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

function deriveNormalFromImage(img, strength = 1.8, size = 512) {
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

async function loadPhotoPBR(url, rx = 1, ry = 1, normalStrength = 1.6) {
  const img = await loadImg(url);
  const map = new THREE.Texture(img);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rx, ry);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  map.needsUpdate = true;

  const nCanvas = deriveNormalFromImage(img, normalStrength, 512);
  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(rx, ry);
  normalMap.anisotropy = 16;

  return { map, normalMap };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function makeTexFromCanvas(c, isColor = true) {
  const t = new THREE.CanvasTexture(c);
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeLeafTexture() {
  const S = 128;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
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
  return makeTexFromCanvas(c, true);
}

function makeGlowSpriteTex(inner = 'rgba(255,212,135,0.92)', mid = 'rgba(255,165,70,0.34)') {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner); g.addColorStop(0.28, mid);
  g.addColorStop(0.68, 'rgba(255,140,45,0.05)'); g.addColorStop(1, 'rgba(255,130,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTexFromCanvas(c, true);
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
  return makeTexFromCanvas(c, true);
}

function makeContactAOTex() {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.24)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return makeTexFromCanvas(c, true);
}

function makeSearedSteakTex() {
  const S = 256;
  const c = makeCanvas(S, S), ctx = c.getContext('2d');
  // Rich caramelized grilled picanha crust + golden fat cap
  const g = ctx.createLinearGradient(0, 0, S, 0);
  g.addColorStop(0, '#4f2414'); g.addColorStop(0.72, '#6b321b'); g.addColorStop(0.84, '#d9a468'); g.addColorStop(1, '#c28342');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // Dark char grill sear stripes
  ctx.strokeStyle = 'rgba(28, 12, 6, 0.72)'; ctx.lineWidth = 10;
  for (let y = 24; y < S; y += 36) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y + 18); ctx.stroke();
  }
  return makeTexFromCanvas(c, true);
}

// ============================================================================
// MAIN ASYNC INIT (Loads all 9 real photographic PBR textures first!)
// ============================================================================
async function init() {
  const [
    rawConcPBR,
    plasterPBR,
    tilePBR,
    woodPBR,
    granitePBR,
    microPBR,
    dirtPBR,
    turfPBR,
    embersPBR,
  ] = await Promise.all([
    loadPhotoPBR('./textures/raw_concrete.jpg', 1, 1, 2.2),
    loadPhotoPBR('./textures/plaster_stucco.jpg', 2, 2, 1.1),
    loadPhotoPBR('./textures/porcelain_tile.jpg', 1, 1, 0.9),
    loadPhotoPBR('./textures/warm_wood.jpg', 1, 1, 1.5),
    loadPhotoPBR('./textures/black_granite.jpg', 2, 1, 1.4),
    loadPhotoPBR('./textures/microcement.jpg', 1, 2, 1.3),
    loadPhotoPBR('./textures/raw_dirt.jpg', 2, 2, 2.0),
    loadPhotoPBR('./textures/grass_turf.jpg', 3, 2, 1.8),
    loadPhotoPBR('./textures/bbq_embers.jpg', 1, 1, 2.0),
  ]);

  // Renderer, PMREM HDRI & Post-Processing
  const W = 720, H = 1280;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setPixelRatio(1);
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
  const sky = new Sky();
  sky.scale.setScalar(60);
  scene.add(sky);
  const skyU = sky.material.uniforms;
  skyU['turbidity'].value = 2.4;
  skyU['rayleigh'].value = 2.0;
  skyU['mieCoefficient'].value = 0.005;
  skyU['mieDirectionalG'].value = 0.82;
  const skySunVec = new THREE.Vector3();

  // Post-Processing: RenderPass -> Calibrated Dusk-Only Bloom -> Photographic Film Grade -> OutputPass
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.44, 1.12);
  composer.addPass(bloomPass);

  const filmGradePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uDusk: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float uTime; uniform float uDusk; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec4 col = texture2D(tDiffuse, vUv);
        vec3 c = col.rgb;
        c = mix(c, smoothstep(0.0, 1.0, c), 0.09);
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        c += mix(vec3(-0.006, 0.0, 0.010), vec3(0.015, 0.005, -0.006), lum) * uDusk;
        float d = length((vUv - 0.5) * vec2(1.0, 1.25));
        c *= smoothstep(1.18, 0.36, d) * 0.16 + 0.84;
        float g = (hash(vUv * vec2(720.0, 1280.0) + floor(uTime * 30.0)) - 0.5) * 0.016;
        gl_FragColor = vec4(max(c + g, 0.0), col.a);
      }
    `,
  });
  composer.addPass(filmGradePass);
  composer.addPass(new OutputPass());

  // ============================================================================
  // PHOTOGRAPHIC PBR MATERIALS
  // ============================================================================
  const leafAlphaTex = makeLeafTexture();
  const glowTex = makeGlowSpriteTex();
  const coneTex = makeConeLightTex();
  const contactAOTex = makeContactAOTex();
  const steakTex = makeSearedSteakTex();

  const matRawConcrete = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.92, metalness: 0.02,
  });

  const matRawScreed = new THREE.MeshStandardMaterial({
    map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, normalScale: new THREE.Vector2(0.65, 0.65),
    color: '#9c968d', roughness: 0.90,
  });

  const plasterWaveUniforms = { uWaveY: { value: -1.0 }, uWavePhase: { value: 0.0 } };
  const matPlasterWave = new THREE.MeshStandardMaterial({
    map: plasterPBR.map, normalMap: plasterPBR.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.86, metalness: 0.0,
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
  const matChrome = new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.18, metalness: 0.92 });

  const matWood = new THREE.MeshPhysicalMaterial({
    map: woodPBR.map, normalMap: woodPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.46, metalness: 0.03, clearcoat: 0.18, clearcoatRoughness: 0.40,
  });

  const matGranite = new THREE.MeshPhysicalMaterial({
    map: granitePBR.map, normalMap: granitePBR.normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.24, metalness: 0.06, clearcoat: 0.58, clearcoatRoughness: 0.22,
  });

  const matMicrocement = new THREE.MeshStandardMaterial({
    map: microPBR.map, normalMap: microPBR.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.78, metalness: 0.02,
  });

  const matCabinet = new THREE.MeshStandardMaterial({ color: '#585b60', roughness: 0.46, metalness: 0.10 });
  const matDirt = new THREE.MeshStandardMaterial({
    map: dirtPBR.map, normalMap: dirtPBR.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 0.96,
  });
  const matTurf = new THREE.MeshStandardMaterial({
    map: turfPBR.map, normalMap: turfPBR.normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.90,
  });
  const matSteppingStone = new THREE.MeshStandardMaterial({
    map: microPBR.map, normalMap: microPBR.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
    color: '#c9c4bb', roughness: 0.84,
  });
  const matCeramicPot = new THREE.MeshPhysicalMaterial({
    color: '#9c9488', roughness: 0.56, metalness: 0.04, clearcoat: 0.20, clearcoatRoughness: 0.42,
  });
  const matContactAO = new THREE.MeshBasicMaterial({
    map: contactAOTex, transparent: true, depthWrite: false, opacity: 0.72,
  });

  // ============================================================================
  // LIGHTING RIG
  // ============================================================================
  const hemiLight = new THREE.HemisphereLight('#d6e8ff', '#8b7e6c', 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#fff5e4', 1.35);
  sunLight.position.set(-4.2, 10.5, 4.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 1; sunLight.shadow.camera.far = 26;
  sunLight.shadow.camera.left = -5.5; sunLight.shadow.camera.right = 5.5;
  sunLight.shadow.camera.top = 7.0; sunLight.shadow.camera.bottom = -4.5;
  sunLight.shadow.bias = -0.0007; sunLight.shadow.normalBias = 0.028; sunLight.shadow.radius = 4;
  scene.add(sunLight);

  const bounceLight = new THREE.DirectionalLight('#c4d8f2', 0.36);
  bounceLight.position.set(3.5, 4.5, 6.0);
  scene.add(bounceLight);

  // Dusk Practical Lights + Flickering BBQ Fire Light!
  const spotLeftLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8);
  spotLeftLight.position.set(-1.15, 2.75, -1.0);
  scene.add(spotLeftLight);

  const spotRightLight = new THREE.PointLight('#ffaa4e', 0, 4.8, 1.8);
  spotRightLight.position.set(1.15, 2.75, -1.0);
  scene.add(spotRightLight);

  const shelfLedLight = new THREE.PointLight('#ffb156', 0, 2.9, 2.0);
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

  const bbqFireLight = new THREE.PointLight('#ff6a1a', 0, 3.6, 1.7);
  bbqFireLight.position.set(-1.34, 1.24, -2.08);
  scene.add(bbqFireLight);

  const plantUpLight = new THREE.PointLight('#ffb24c', 0, 3.2, 1.7);
  plantUpLight.position.set(1.52, 0.38, 1.82);
  scene.add(plantUpLight);

  // ============================================================================
  // 0. BASE ARCHITECTURE (RAW CONCRETE + COPING + BACKGROUND TREE)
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

  // Raw Concrete Walls + Parapet Top Coping
  addMesh(new THREE.BoxGeometry(3.96, 3.45, 0.16), matRawConcrete, [0, 1.725, -2.78]);
  addMesh(new THREE.BoxGeometry(0.16, 4.9, 7.6), matRawConcrete, [-1.98, 2.45, 1.0]);
  addMesh(new THREE.BoxGeometry(0.16, 5.0, 7.6), matRawConcrete, [1.98, 2.50, 1.0]);
  addMesh(new RoundedBoxGeometry(3.96, 0.07, 0.22, 2, 0.012), matRawConcrete, [0, 3.46, -2.78]);

  // Plaster Wave Overlay Walls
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

  // Background Tree Crown peeking over back-left wall
  {
    const treeGroup = new THREE.Group();
    treeGroup.position.set(-0.92, 3.55, -3.55);
    const b1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.085, 1.9, 7),
      new THREE.MeshStandardMaterial({ color: '#4a3d30', roughness: 0.95 })
    );
    b1.position.set(0, -0.25, 0); b1.rotation.z = -0.18;
    treeGroup.add(b1);

    const leaves = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.28, 0.28),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#5c7f3b', roughness: 0.55, side: THREE.DoubleSide }),
      520
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 520; i++) {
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
  // BEAT 1: 16 BEVELED PORCELAIN FLOOR TILES (0.04s – 1.35s)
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
        m.receiveShadow = true; m.visible = false;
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
    steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(3.84, 0.19, 0.12, 2, 0.008), matSteel, [0, 2.95, 0.72]), baseY: 2.95, tStart: 2.86 });
    steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(3.84, 0.12, 0.08, 2, 0.006), matSteel, [0, 2.74, -2.64]), baseY: 2.74, tStart: 2.94 });
    for (let i = 0; i < 5; i++) {
      const x = -1.82 + i * 0.91;
      steelBeams.push({ mesh: addMesh(new RoundedBoxGeometry(0.065, 0.11, 3.42, 2, 0.006), matSteel, [x, 2.84, -0.96], [0.058, 0, 0]), baseY: 2.84, tStart: 3.00 + i * 0.055 });
    }
    steelBeams.forEach((b) => (b.mesh.visible = false));
  }

  // ============================================================================
  // BEAT 4: 16 PHOTOGRAPHIC CEDAR SLATS + SOLID ROOF + 2 SPOTS (3.30s – 4.35s)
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
      ceilingSlats.push({ mesh: m, baseY: y, tStart: 3.30 + i * 0.054 });
    }
  }

  const spotCans = [], spotLensMats = [];
  {
    const canGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.11, 20);
    const lensGeo = new THREE.CircleGeometry(0.044, 18);
    [[-1.18, 2.86, -1.05, 4.22], [1.18, 2.86, -1.05, 4.30]].forEach(([x, y, z, tStart]) => {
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
  // BEAT 5: AUTHENTIC BRAZILIAN CHURRASQUEIRA + CHARCOAL CABINETRY + GRANITE SINK
  // ============================================================================
  const churrasqueiraGroup = new THREE.Group();
  const cabinetsGroup = new THREE.Group();
  const counterGroup = new THREE.Group();
  const fireGroup = new THREE.Group();
  let embersMat, fireUniforms, smokePoints;

  {
    // 1. Churrasqueira Masonry Body (back-left: x -1.87 to -0.82, z -2.67 to -1.78)
    const cx = -1.345, cz = -2.225;
    // Lower pedestal base (y: 0.10 to 0.96)
    const base = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.86, 0.88, 2, 0.010), matMicrocement);
    base.position.set(cx, 0.53, cz); base.castShadow = base.receiveShadow = true;
    churrasqueiraGroup.add(base);

    // Brushed stainless steel ash drawer door on lower front face
    const ashDoor = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.12, 0.025, 2, 0.004), matChrome);
    ashDoor.position.set(cx, 0.56, -1.785);
    churrasqueiraGroup.add(ashDoor);

    // Glossy Black São Gabriel Granite Hearth Sill (projects forward!)
    const sill = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.055, 0.18, 2, 0.006), matGranite);
    sill.position.set(cx, 0.98, -1.78); sill.castShadow = sill.receiveShadow = true;
    churrasqueiraGroup.add(sill);

    // Left & Right Firebox Side Pillars (y: 0.96 to 1.70)
    const pillarGeo = new RoundedBoxGeometry(0.15, 0.74, 0.88, 2, 0.008);
    const pL = new THREE.Mesh(pillarGeo, matMicrocement); pL.position.set(cx - 0.445, 1.33, cz); pL.castShadow = pL.receiveShadow = true;
    const pR = new THREE.Mesh(pillarGeo, matMicrocement); pR.position.set(cx + 0.445, 1.33, cz); pR.castShadow = pR.receiveShadow = true;
    churrasqueiraGroup.add(pL, pR);

    // Firebox Dark Refractory Interior Back & Side Liners
    const matRefractory = new THREE.MeshStandardMaterial({
      map: rawConcPBR.map, normalMap: rawConcPBR.normalMap, color: '#3b3530', roughness: 0.95,
    });
    const fbBack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.74, 0.06), matRefractory);
    fbBack.position.set(cx, 1.33, -2.63); churrasqueiraGroup.add(fbBack);

    // Chrome side height-adjustment grate rails (3 levels)
    for (let lvl = 0; lvl < 3; lvl++) {
      const ry = 1.18 + lvl * 0.16;
      [-0.355, 0.355].forEach((ox) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.014, 0.76), matChrome);
        rail.position.set(cx + ox, ry, cz);
        churrasqueiraGroup.add(rail);
      });
    }

    // Iconic Tapered Concrete Chimney Hood (y: 1.70 to 2.86, smoothly narrowing into ceiling!)
    const hoodGeo = new THREE.CylinderGeometry(0.32, 0.735, 0.56, 4, 1);
    hoodGeo.rotateY(Math.PI / 4);
    const hood = new THREE.Mesh(hoodGeo, matMicrocement);
    hood.position.set(cx, 1.98, cz);
    hood.scale.set(1.0, 1.0, 0.85);
    hood.castShadow = hood.receiveShadow = true;
    churrasqueiraGroup.add(hood);

    const flue = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.72, 0.42, 2, 0.008), matMicrocement);
    flue.position.set(cx, 2.58, cz - 0.08);
    flue.castShadow = flue.receiveShadow = true;
    churrasqueiraGroup.add(flue);

    // Stainless Steel Grill Grate + 2 Turned Wooden Handles
    const grateY = 1.20;
    for (let r = 0; r < 14; r++) {
      const rx = cx - 0.32 + (r / 13) * 0.64;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.74, 6), matChrome);
      rod.rotation.x = Math.PI / 2;
      rod.position.set(rx, grateY, cz + 0.02);
      churrasqueiraGroup.add(rod);
    }
    // Front & back grate crossbars
    [-0.34, 0.38].forEach((oz) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.012, 0.014), matChrome);
      bar.position.set(cx, grateY, cz + oz);
      churrasqueiraGroup.add(bar);
    });
    // 2 Turned Wooden Grate Handles sticking out the front!
    [-0.24, 0.24].forEach((ox) => {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.014, 0.14, 12), matWood);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(cx + ox, grateY, -1.75);
      churrasqueiraGroup.add(handle);
    });

    // Contact AO shadow under churrasqueira
    const bbqAO = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.60), matContactAO);
    bbqAO.rotation.x = -Math.PI / 2; bbqAO.position.set(cx, 0.105, -1.68);
    churrasqueiraGroup.add(bbqAO);

    churrasqueiraGroup.visible = false;
    scene.add(churrasqueiraGroup);

    // 2. Glowing Photographic Charcoal Bed + 5 Seared Picanha Steaks + Flickering Flames + Smoke!
    embersMat = new THREE.MeshStandardMaterial({
      map: embersPBR.map, normalMap: embersPBR.normalMap,
      emissiveMap: embersPBR.map, emissive: new THREE.Color('#ff5510'), emissiveIntensity: 0.0,
      roughness: 0.9,
    });
    const emberBed = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.07, 0.74), embersMat);
    emberBed.position.set(cx, 1.01, cz);
    fireGroup.add(emberBed);

    // 5 Thick Seared Picanha/Ribeye Steaks sizzling on the grill grate!
    const matSteak = new THREE.MeshPhysicalMaterial({
      map: steakTex, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.28,
    });
    const steakSpecs = [
      [-0.20, -0.08, 0.18, 0.12, 0.18],
      [0.02, -0.10, 0.20, 0.13, -0.12],
      [0.22, -0.05, 0.17, 0.11, 0.25],
      [-0.12, 0.14, 0.19, 0.12, -0.08],
      [0.14, 0.15, 0.18, 0.12, 0.15],
    ];
    steakSpecs.forEach(([ox, oz, sw, sd, rot]) => {
      const steak = new THREE.Mesh(new RoundedBoxGeometry(sw, 0.042, sd, 3, 0.014), matSteak);
      steak.position.set(cx + ox, grateY + 0.024, cz + oz);
      steak.rotation.y = rot;
      steak.castShadow = true;
      fireGroup.add(steak);
    });

    // Animated Procedural GLSL Fire Tongues rising under the grate
    fireUniforms = { uTime: { value: 0 }, uIntensity: { value: 0 } };
    const flameMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: fireUniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform float uIntensity; varying vec2 vUv;
        void main() {
          float sway = sin(vUv.y * 8.0 - uTime * 11.0 + vUv.x * 9.0) * 0.14 * vUv.y;
          float x = abs((vUv.x - 0.5) + sway);
          float shape = smoothstep(0.45 * (1.0 - vUv.y * 0.85), 0.0, x) * smoothstep(1.0, 0.15, vUv.y) * smoothstep(0.0, 0.12, vUv.y);
          float flicker = 0.72 + 0.28 * sin(uTime * 16.0 + vUv.x * 14.0);
          vec3 col = mix(vec3(1.4, 0.28, 0.02), vec3(2.2, 1.45, 0.35), clamp(1.0 - vUv.y * 0.9, 0.0, 1.0));
          gl_FragColor = vec4(col * shape * flicker * uIntensity, shape * uIntensity * 0.85);
        }
      `,
    });
    [[-0.18, -0.02, 0.24], [0.0, 0.05, 0.28], [0.17, -0.04, 0.23]].forEach(([ox, oz, w]) => {
      const f1 = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.24), flameMat);
      f1.position.set(cx + ox, 1.13, cz + oz);
      fireGroup.add(f1);
      const f2 = f1.clone(); f2.rotation.y = Math.PI * 0.38;
      fireGroup.add(f2);
    });

    // Subtle rising BBQ smoke wisps
    const smCount = 24;
    const smPos = new Float32Array(smCount * 3);
    for (let i = 0; i < smCount; i++) {
      smPos[i * 3] = cx + (rng() - 0.5) * 0.48;
      smPos[i * 3 + 1] = 1.28 + rng() * 0.38;
      smPos[i * 3 + 2] = cz + (rng() - 0.5) * 0.36;
    }
    const smGeo = new THREE.BufferGeometry();
    smGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3));
    smokePoints = new THREE.Points(
      smGeo,
      new THREE.PointsMaterial({ map: glowTex, color: '#e6ddd4', size: 0.22, transparent: true, opacity: 0.0, depthWrite: false })
    );
    fireGroup.add(smokePoints);

    fireGroup.visible = false;
    scene.add(fireGroup);

    // 3. Matte Charcoal Lower Cabinetry (right of churrasqueira: x -0.82 to +1.86, z -2.67 to -1.96)
    const cabBody = new THREE.Mesh(new RoundedBoxGeometry(2.64, 0.78, 0.68, 2, 0.006), matCabinet);
    cabBody.position.set(0.52, 0.50, -2.32); cabBody.castShadow = cabBody.receiveShadow = true;
    cabinetsGroup.add(cabBody);

    // 3 Left Drawers + 3 Right Cabinet Doors with crisp dark recessed reveal seams
    for (let d = 0; d < 3; d++) {
      const drw = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.23, 0.024, 2, 0.004), matCabinet);
      drw.position.set(-0.44, 0.25 + d * 0.25, -1.97); drw.castShadow = drw.receiveShadow = true;
      cabinetsGroup.add(drw);
    }
    for (let i = 0; i < 3; i++) {
      const door = new THREE.Mesh(new RoundedBoxGeometry(0.61, 0.74, 0.024, 2, 0.004), matCabinet);
      door.position.set(0.24 + i * 0.64, 0.50, -1.97); door.castShadow = door.receiveShadow = true;
      cabinetsGroup.add(door);
    }
    const cabAO = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 0.55), matContactAO);
    cabAO.rotation.x = -Math.PI / 2; cabAO.position.set(0.52, 0.105, -1.86);
    cabinetsGroup.add(cabAO);

    cabinetsGroup.visible = false;
    scene.add(cabinetsGroup);

    // 4. Glossy São Gabriel Black Granite Countertop + Backsplash + Sink + Matte-Black Faucet + Cutting Boards!
    const counter = new THREE.Mesh(new RoundedBoxGeometry(2.68, 0.055, 0.74, 2, 0.006), matGranite);
    counter.position.set(0.52, 0.92, -2.31); counter.castShadow = counter.receiveShadow = true;
    counterGroup.add(counter);

    const splash = new THREE.Mesh(new RoundedBoxGeometry(2.68, 0.11, 0.025, 2, 0.004), matGranite);
    splash.position.set(0.52, 0.99, -2.66); counterGroup.add(splash);

    // Undermount stainless sink basin
    const sinkRecess = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.012, 0.36), matSteel);
    sinkRecess.position.set(0.32, 0.946, -2.30); counterGroup.add(sinkRecess);

    // Sleek Matte-Black Gooseneck Faucet (TubeGeometry curve!)
    const faucetCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.32, 0.94, -2.54),
      new THREE.Vector3(0.32, 1.24, -2.54),
      new THREE.Vector3(0.32, 1.32, -2.44),
      new THREE.Vector3(0.32, 1.24, -2.34),
    ]);
    const faucet = new THREE.Mesh(new THREE.TubeGeometry(faucetCurve, 18, 0.013, 10, false), matSteel);
    faucet.castShadow = true;
    counterGroup.add(faucet);

    // Two Leaning Oiled-Wood Cutting Boards right beside the churrasqueira (iconic Shot 2 detail!)
    const board1 = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.36, 0.022, 2, 0.006), matWood);
    board1.position.set(-0.56, 1.12, -2.55); board1.rotation.set(-0.16, 0.14, 0.03); board1.castShadow = true;
    counterGroup.add(board1);

    const board2 = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.28, 0.018, 2, 0.005), matWood);
    board2.position.set(-0.46, 1.08, -2.50); board2.rotation.set(-0.20, 0.18, -0.02); board2.castShadow = true;
    counterGroup.add(board2);

    counterGroup.visible = false;
    scene.add(counterGroup);
  }

  // ============================================================================
  // BEAT 6: INDUSTRIAL WOOD & BLACK STEEL BAR TABLE + 4 STOOLS (5.80s – 6.80s)
  // ============================================================================
  const tableGroup = new THREE.Group();
  const stools = [];
  {
    tableGroup.position.set(1.06, 0.10, 0.05);
    const topMesh = new THREE.Mesh(new RoundedBoxGeometry(1.18, 0.074, 0.58, 3, 0.008), matWood);
    topMesh.position.set(0, 0.96, 0); topMesh.castShadow = topMesh.receiveShadow = true;
    tableGroup.add(topMesh);

    const legGeo = new RoundedBoxGeometry(0.048, 0.94, 0.048, 2, 0.005);
    [[-0.54, -0.24], [0.54, -0.24], [-0.54, 0.24], [0.54, 0.24]].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, matSteel);
      leg.position.set(lx, 0.47, lz); leg.castShadow = true;
      tableGroup.add(leg);
    });
    [-0.54, 0.54].forEach((lx) => {
      const bar = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.04, 0.52, 2, 0.005), matSteel);
      bar.position.set(lx, 0.04, 0); tableGroup.add(bar);
    });
    const tblAO = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.85), matContactAO);
    tblAO.rotation.x = -Math.PI / 2; tblAO.position.set(0, 0.005, 0);
    tableGroup.add(tblAO);
    tableGroup.visible = false; scene.add(tableGroup);

    // 4 Round Wooden Bar Stools (matching reference 1-of-1!)
    const stoolPositions = [
      { x: 0.72, z: 0.28, tStart: 6.22 },
      { x: 1.28, z: 0.30, tStart: 6.38 },
      { x: 0.76, z: -0.18, tStart: 6.52 },
      { x: 1.32, z: -0.18, tStart: 6.66 },
    ];
    const seatGeo = new THREE.CylinderGeometry(0.185, 0.182, 0.046, 28);
    const sLegGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.68, 10);
    const ringGeo = new THREE.TorusGeometry(0.145, 0.011, 10, 24);

    stoolPositions.forEach((sp) => {
      const sg = new THREE.Group(); sg.position.set(sp.x, 0.10, sp.z);
      const seat = new THREE.Mesh(seatGeo, matWood);
      seat.position.y = 0.68; seat.castShadow = seat.receiveShadow = true; sg.add(seat);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const leg = new THREE.Mesh(sLegGeo, matSteel);
        leg.position.set(Math.cos(a) * 0.135, 0.34, Math.sin(a) * 0.135);
        leg.rotation.z = Math.cos(a) * 0.07; leg.rotation.x = -Math.sin(a) * 0.07;
        leg.castShadow = true; sg.add(leg);
      }
      const ring = new THREE.Mesh(ringGeo, matSteel);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.22; sg.add(ring);
      const sAO = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), matContactAO);
      sAO.rotation.x = -Math.PI / 2; sAO.position.y = 0.005; sg.add(sAO);
      sg.visible = false; scene.add(sg);
      stools.push({ mesh: sg, targetX: sp.x, tStart: sp.tStart });
    });
  }

  // ============================================================================
  // BEAT 7: UNROLLING TURF ROLLS + DENSE NATURAL SHORT ESMERALDA GRASS!
  // ============================================================================
  const turfPlane = addMesh(new THREE.PlaneGeometry(3.84, 2.55), matTurf, [0, 0.012, 2.18], [-Math.PI / 2, 0, 0], false, true);
  turfPlane.visible = false;

  const rollGeo = new THREE.CylinderGeometry(0.17, 0.17, 1.72, 24);
  rollGeo.rotateZ(Math.PI / 2);
  const grassRollLeft = addMesh(rollGeo, matTurf, [-0.92, 0.17, 0.96], [0, 0, 0], true, true);
  const grassRollRight = addMesh(rollGeo, matTurf, [0.92, 0.17, 0.96], [0, 0, 0], true, true);
  grassRollLeft.visible = false; grassRollRight.visible = false;

  // Natural shorter (4.8cm) curved multi-blade grass tuft blending seamlessly into grass_turf.jpg!
  function makeNaturalGrassTuftGeo() {
    const positions = [], colors = [], normals = [];
    const rootCol = new THREE.Color('#1c3211');
    const midCol = new THREE.Color('#355a1f');
    const tipCol = new THREE.Color('#517c2c');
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

  const grassTuftsCount = 6500;
  const grassTuftsData = [];
  let grassBladesMesh;
  {
    grassBladesMesh = new THREE.InstancedMesh(
      makeNaturalGrassTuftGeo(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, side: THREE.DoubleSide }),
      grassTuftsCount
    );
    const c = new THREE.Color();
    const stoneZones = [[-0.86, 1.34], [-0.82, 1.98], [-0.78, 2.62]];
    for (let i = 0; i < grassTuftsCount; i++) {
      let x = -1.78 + rng() * 3.56, z = 0.94 + rng() * 2.44;
      if (x < -1.56 || stoneZones.some(([sx, sz]) => Math.abs(x - sx) < 0.28 && Math.abs(z - sz) < 0.26)) {
        x = 0.05 + rng() * 1.72;
      }
      grassTuftsData.push({ x, z, rotY: rng() * Math.PI * 2, s: 0.72 + rng() * 0.52 });
      c.setHSL(0.25 + (rng() - 0.5) * 0.03, 0.14, 0.80 + rng() * 0.24);
      grassBladesMesh.setColorAt(i, c);
    }
    grassBladesMesh.instanceColor.needsUpdate = true;
    grassBladesMesh.visible = false;
    scene.add(grassBladesMesh);
  }

  // ============================================================================
  // BEAT 8: STEPPING STONES + 3D RIVER PEBBLES + PLANT SHELF + BOTANICALS
  // ============================================================================
  const steppingStones = [];
  {
    const stoneGeo = new RoundedBoxGeometry(0.50, 0.044, 0.44, 2, 0.008);
    [[-0.86, 1.34, 7.82], [-0.82, 1.98, 7.96], [-0.78, 2.62, 8.10]].forEach(([x, z, tStart]) => {
      const m = addMesh(stoneGeo, matSteppingStone, [x, 0.028, z], [0, (rng() - 0.5) * 0.03, 0], true, true);
      m.visible = false;
      steppingStones.push({ mesh: m, baseY: 0.028, tStart });
    });
  }

  const pebbleGroup = new THREE.Group();
  {
    const edging = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.045, 2.48), matSteel);
    edging.position.set(-1.60, 0.024, 2.14); pebbleGroup.add(edging);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.016, 2.48), new THREE.MeshStandardMaterial({ color: '#c4beb2', roughness: 0.95 }));
    bed.position.set(-1.75, 0.012, 2.14); pebbleGroup.add(bed);
    const pebbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.024, 1), new THREE.MeshStandardMaterial({ color: '#e6e1d8', roughness: 0.62 }), 340);
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 340; i++) {
      dummy.position.set(-1.86 + rng() * 0.24, 0.024 + rng() * 0.01, 0.94 + rng() * 2.40);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(0.8 + rng() * 0.7, 0.45 + rng() * 0.3, 0.7 + rng() * 0.7);
      dummy.updateMatrix(); pebbles.setMatrixAt(i, dummy.matrix);
      const v = 0.78 + rng() * 0.20; c.setRGB(v, v * 0.98, v * 0.94); pebbles.setColorAt(i, c);
    }
    pebbles.instanceMatrix.needsUpdate = true; pebbles.instanceColor.needsUpdate = true;
    pebbleGroup.add(pebbles); pebbleGroup.visible = false; scene.add(pebbleGroup);
  }

  // Floating Matte Black Steel Back Shelf + Warm Under-Shelf LED + Trailing Plants
  const shelfGroup = new THREE.Group();
  let ledStripMat;
  {
    const board = new THREE.Mesh(new RoundedBoxGeometry(2.15, 0.048, 0.34, 2, 0.006), matWood);
    board.position.set(0.42, 2.04, -2.50); board.castShadow = board.receiveShadow = true;
    shelfGroup.add(board);

    [-0.62, 1.46].forEach((x) => {
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.78, 0.028), matSteel);
      rod.position.set(x, 2.42, -2.35); shelfGroup.add(rod);
    });

    ledStripMat = new THREE.MeshBasicMaterial({ color: '#3b332a' });
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.018, 0.022), ledStripMat);
    ledBar.position.set(0.42, 2.01, -2.58); shelfGroup.add(ledBar);

    const potGeo = new THREE.CylinderGeometry(0.11, 0.085, 0.18, 20);
    const potXs = [-0.42, 0.02, 0.48, 0.96, 1.34];
    const stemMat = new THREE.MeshStandardMaterial({ color: '#2b4a1e', roughness: 0.75 });
    const soilMat = new THREE.MeshStandardMaterial({ color: '#2b221a', roughness: 0.98 });

    potXs.forEach((px, idx) => {
      const pot = new THREE.Mesh(potGeo, idx % 2 === 0 ? matCeramicPot : matGranite);
      pot.position.set(px, 2.15, -2.48); pot.castShadow = true; shelfGroup.add(pot);
      const soil = new THREE.Mesh(new THREE.CircleGeometry(0.10, 14), soilMat);
      soil.rotation.x = -Math.PI / 2; soil.position.set(px, 2.238, -2.48); shelfGroup.add(soil);
      for (let s = 0; s < 3; s++) {
        const h = 0.28 + rng() * 0.34;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.003, h, 5), stemMat);
        stem.position.set(px + (s - 1) * 0.08, 2.16 - h * 0.5, -2.32 + rng() * 0.04);
        stem.rotation.z = (rng() - 0.5) * 0.14; shelfGroup.add(stem);
      }
    });

    const vines = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.13, 0.13),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#477630', roughness: 0.42, side: THREE.DoubleSide }),
      320
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 320; i++) {
      const potX = potXs[i % potXs.length], isTrailing = i % 3 === 0;
      const drop = isTrailing ? rng() * 0.54 : -0.04 - rng() * 0.24;
      dummy.position.set(potX + (rng() - 0.5) * 0.30, 2.22 - drop, -2.44 + (isTrailing ? 0.13 + rng() * 0.08 : (rng() - 0.5) * 0.20));
      dummy.rotation.set((rng() - 0.5) * 1.3, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
      const s = 0.70 + rng() * 0.72; dummy.scale.set(s, s, s); dummy.updateMatrix();
      vines.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.27 + (rng() - 0.5) * 0.05, 0.46 + rng() * 0.14, 0.24 + rng() * 0.18);
      vines.setColorAt(i, c);
    }
    vines.instanceMatrix.needsUpdate = true; vines.instanceColor.needsUpdate = true;
    shelfGroup.add(vines); shelfGroup.visible = false; scene.add(shelfGroup);
  }

  // Tabletop Ceramic Planter Bowl + Lush Herbs (Shot 3 Hero Prop!)
  const tabletopProps = new THREE.Group();
  {
    tabletopProps.position.set(1.06, 1.095, 0.05);
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 26, 16, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56),
      matCeramicPot
    );
    bowl.position.y = 0.10; bowl.scale.set(1.0, 0.72, 1.0); bowl.castShadow = bowl.receiveShadow = true;
    tabletopProps.add(bowl);

    const herbs = new THREE.InstancedMesh(
      makeCurvedLeafGeo(0.082, 0.082),
      new THREE.MeshStandardMaterial({ map: leafAlphaTex, alphaTest: 0.45, color: '#538236', roughness: 0.44, side: THREE.DoubleSide }),
      165
    );
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 165; i++) {
      const a = rng() * Math.PI * 2, r = Math.pow(rng(), 0.58) * 0.155;
      dummy.position.set(Math.cos(a) * r, 0.11 + rng() * 0.13, Math.sin(a) * r);
      dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
      const s = 0.75 + rng() * 0.72; dummy.scale.set(s, s, s); dummy.updateMatrix();
      herbs.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.26 + (rng() - 0.5) * 0.04, 0.44 + rng() * 0.14, 0.28 + rng() * 0.16);
      herbs.setColorAt(i, c);
    }
    herbs.instanceMatrix.needsUpdate = true; herbs.instanceColor.needsUpdate = true;
    tabletopProps.add(herbs);
    tabletopProps.visible = false; scene.add(tabletopProps);
  }

  // Foreground-Right Tall Tropical Strelitzia Plant
  const tropicalPlantGroup = new THREE.Group();
  {
    tropicalPlantGroup.position.set(1.55, 0.02, 1.85);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.36, 20), matGranite);
    pot.position.y = 0.18; pot.castShadow = true; tropicalPlantGroup.add(pot);

    const leafMat = new THREE.MeshPhysicalMaterial({ color: '#3f7628', roughness: 0.36, clearcoat: 0.25, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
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
  // BEAT 9: 3D-STRUT DIAMOND WIRE EDISON PENDANTS + WALL SCONCE + LIGHT CONES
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

    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#f5cb86', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.40, clearcoat: 0.9 });
    bulbGlassMats.push(glassMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 18), glassMat);
    bulb.scale.set(0.82, 1.25, 0.82); bulb.position.y = -dropLen - 0.12; g.add(bulb);

    const filMat = new THREE.MeshBasicMaterial({ color: '#4a3d30' });
    filamentMats.push(filMat);
    const filament = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.050, 8), filMat);
    filament.position.y = -dropLen - 0.125; g.add(filament);

    const spMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(spMat); sp.position.y = -dropLen - 0.12; sp.scale.set(0.32, 0.32, 1); g.add(sp);
    bulbGlowSprites.push(spMat);
    return g;
  }

  {
    pendantsGroup.add(buildDiamondPendant(0.84, 2.94, 0.94, 0.05));
    pendantsGroup.add(buildDiamondPendant(1.36, 2.94, 0.94, 0.05));

    const sconceBox = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.15, 0.095, 2, 0.008), matSteel);
    sconceBox.position.set(1.85, 1.88, 0.12); pendantsGroup.add(sconceBox);

    const coneMatDown = new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
    sconceConeDown = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.05), coneMatDown);
    sconceConeDown.position.set(1.872, 1.36, 0.12); sconceConeDown.rotation.y = -Math.PI / 2; pendantsGroup.add(sconceConeDown);

    sconceConeUp = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.82), coneMatDown.clone());
    sconceConeUp.position.set(1.872, 2.30, 0.12); sconceConeUp.rotation.y = -Math.PI / 2; sconceConeUp.rotation.z = Math.PI; pendantsGroup.add(sconceConeUp);

    shelfWashSprite = new THREE.Mesh(
      new THREE.PlaneGeometry(2.20, 0.54),
      new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
    );
    shelfWashSprite.position.set(0.42, 1.78, -2.665); pendantsGroup.add(shelfWashSprite);

    pendantsGroup.visible = false; scene.add(pendantsGroup);
  }

  // ============================================================================
  // DETERMINISTIC TIMELINE & 4-SHOT CAMERA CHOREOGRAPHY
  // ============================================================================
  const dummyBlade = new THREE.Object3D();
  const daySunCol = new THREE.Color('#fff5e4'), duskSunCol = new THREE.Color('#ffb574');
  const dayHemiSky = new THREE.Color('#d6e8ff'), duskHemiSky = new THREE.Color('#9ab8de');

  function updateScene(t) {
    // BEAT 1: Floor tiles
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

    // BEAT 2: Plaster Wave Wipe
    plasterWaveUniforms.uWaveY.value = lerp(-0.65, 5.6, smoothstep(1.35, 2.85, t));
    plasterWaveUniforms.uWavePhase.value = t * 2.1;

    // BEAT 3: Steel Pergola
    for (const b of steelBeams) {
      const p = clamp((t - b.tStart) / 0.08);
      if (p <= 0) b.mesh.visible = false;
      else {
        b.mesh.visible = true;
        b.mesh.scale.set(1, lerp(0.2, 1, easeOutBack(p)), 1);
        b.mesh.position.y = b.baseY + (1 - easeOutCubic(p)) * 0.14;
      }
    }

    // BEAT 4: Cedar Slats + Roof + Spots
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

    // BEAT 5: Churrasqueira + Charcoal Cabinets + Black Granite Counter & Sink
    const pBbq = clamp((t - 4.38) / 0.34);
    churrasqueiraGroup.visible = pBbq > 0;
    if (pBbq > 0) churrasqueiraGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pBbq)), 1);

    const pCab = clamp((t - 4.92) / 0.32);
    cabinetsGroup.visible = pCab > 0;
    if (pCab > 0) cabinetsGroup.scale.set(1, lerp(0.05, 1, easeOutCubic(pCab)), 1);

    const pCnt = clamp((t - 5.40) / 0.26);
    counterGroup.visible = pCnt > 0;
    if (pCnt > 0) counterGroup.position.y = (1 - easeOutCubic(pCnt)) * 0.14;

    // BEAT 6: Bar Table + 4 Stools Slide-In
    const pTable = clamp((t - 5.85) / 0.36);
    tableGroup.visible = pTable > 0;
    if (pTable > 0) tableGroup.position.x = lerp(2.65, 1.06, easeOutCubic(pTable));
    for (const st of stools) {
      const p = clamp((t - st.tStart) / 0.20);
      st.mesh.visible = p > 0;
      if (p > 0) {
        st.mesh.position.x = lerp(st.targetX + 0.85, st.targetX, easeOutCubic(p));
        st.mesh.position.y = 0.10 + Math.sin(p * Math.PI) * 0.12;
        st.mesh.scale.setScalar(lerp(0.75, 1, easeOutBack(p)));
      }
    }

    // BEAT 7: Unrolling Turf Rolls + Dense Short Esmeralda Grass
    const pGrass = smoothstep(6.82, 7.75, t);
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
      for (let i = 0; i < grassTuftsCount; i++) {
        const b = grassTuftsData[i];
        if (b.z <= zFront - 0.05) {
          const pop = clamp((zFront - 0.05 - b.z) * 6);
          dummyBlade.position.set(b.x, 0.008, b.z);
          dummyBlade.rotation.set(0, b.rotY, 0);
          dummyBlade.scale.set(b.s, b.s * pop, b.s);
        } else dummyBlade.scale.set(0, 0, 0);
        dummyBlade.updateMatrix();
        grassBladesMesh.setMatrixAt(i, dummyBlade.matrix);
      }
      grassBladesMesh.instanceMatrix.needsUpdate = true;
    } else {
      turfPlane.visible = false; grassRollLeft.visible = false; grassRollRight.visible = false; grassBladesMesh.visible = false;
    }

    // BEAT 8: Stepping Stones + 3D River Pebbles + Shelf + Foliage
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
    shelfGroup.visible = pShelf > 0; if (pShelf > 0) shelfGroup.scale.set(easeOutBack(pShelf), 1, 1);
    const pProps = clamp((t - 8.38) / 0.20);
    tabletopProps.visible = pProps > 0; if (pProps > 0) tabletopProps.scale.setScalar(easeOutBack(pProps));
    const pTrop = clamp((t - 8.46) / 0.22);
    tropicalPlantGroup.visible = pTrop > 0; if (pTrop > 0) tropicalPlantGroup.scale.setScalar(easeOutBack(pTrop));

    // BEAT 9: Pendants + Golden Dusk Lighting + BBQ Fire Ignition!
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
    const gFire = smoothstep(9.10, 9.45, t);
    const gSconce = smoothstep(9.30, 9.52, t);
    const gPendants = smoothstep(9.45, 9.70, t);

    spotLeftLight.intensity = gSpots * 1.9; spotRightLight.intensity = gSpots * 1.9;
    spotLensMats.forEach((m) => m.color.setRGB(lerp(0.2, 2.2, gSpots), lerp(0.16, 1.6, gSpots), lerp(0.12, 0.9, gSpots)));

    shelfLedLight.intensity = gShelf * 1.65;
    ledStripMat.color.setRGB(lerp(0.22, 2.0, gShelf), lerp(0.19, 1.45, gShelf), lerp(0.15, 0.78, gShelf));
    shelfWashSprite.material.opacity = gShelf * 0.34;

    // Churrasqueira Fire + Embers + Steaks + Rising Smoke!
    fireGroup.visible = t >= 9.05;
    const flicker = 0.86 + 0.14 * Math.sin(t * 19.0) * Math.cos(t * 11.3);
    embersMat.emissiveIntensity = gFire * 2.2 * flicker;
    bbqFireLight.intensity = gFire * 3.4 * flicker;
    fireUniforms.uTime.value = t;
    fireUniforms.uIntensity.value = gFire;
    smokePoints.material.opacity = gFire * 0.16;
    smokePoints.position.y = (t * 0.18) % 0.16;

    sconceLight.intensity = gSconce * 1.25;
    sconceConeDown.material.opacity = gSconce * 0.38;
    sconceConeUp.material.opacity = gSconce * 0.30;

    pendantLight1.intensity = gPendants * 1.65; pendantLight2.intensity = gPendants * 1.65;
    filamentMats.forEach((m) => m.color.setRGB(lerp(0.28, 2.8, gPendants), lerp(0.22, 2.0, gPendants), lerp(0.18, 0.95, gPendants)));
    bulbGlassMats.forEach((m) => { m.emissive.set(gPendants > 0.1 ? '#ff9d36' : '#000000'); m.emissiveIntensity = gPendants * 0.95; });
    bulbGlowSprites.forEach((m) => (m.opacity = gPendants * 0.60));
    plantUpLight.intensity = gSconce * 2.2;

    filmGradePass.uniforms.uTime.value = t;
    filmGradePass.uniforms.uDusk.value = dusk;

    // --- 4-SHOT CAMERA CHOREOGRAPHY (Exact 1:1 Reference Cuts!) ---
    if (t < 10.0) {
      // Shot 1: 100% Locked-Off Architectural Tripod
      camera.fov = 68;
      camera.position.set(0.04, 1.50, 4.45);
      camera.lookAt(-0.02, 1.24, -1.20);
    } else if (t < 12.97) {
      // Shot 2: Unobstructed Hero Close-Up of Sizzling Steaks & Glowing Embers -> Smooth Pan Right to Cutting Boards & Granite Counter!
      const u = clamp((t - 10.0) / 2.97);
      camera.fov = 44;
      camera.position.set(lerp(-1.32, -0.25, u), 1.32, lerp(-0.42, -0.62, u));
      camera.lookAt(lerp(-1.34, -0.32, u), lerp(1.22, 1.24, u), -2.25);
    } else if (t < 16.13) {
      // Shot 3: Intimate Slow Drift on Bar Table, 4 Stools, Ceramic Herb Bowl, Diamond Pendants & Wall Sconce
      const u = clamp((t - 12.97) / 3.16);
      camera.fov = 44;
      camera.position.set(lerp(-0.42, -0.28, u), lerp(1.44, 1.46, u), lerp(1.82, 1.66, u));
      camera.lookAt(lerp(1.06, 1.10, u), lerp(1.36, 1.38, u), lerp(0.08, 0.06, u));
    } else {
      // Shot 4: Hero Low-to-High Crane-Up Reveal over Natural Grass & 3 Stepping Stones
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
}

init().catch((err) => console.error('SCENE INIT ERROR:', err));
