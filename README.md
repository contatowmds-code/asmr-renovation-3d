# ASMR Architectural Stop-Motion Renovation — Photorealistic Three.js Style Pack

A 100% pure-code **Three.js + WebGL ArchViz + Procedural ASMR Foley** pipeline for replicating vertical (`9:16`) architectural stop-motion renovation videos 1-of-1 on any new topic and duration.

## Repository Contents

- [`STYLE_GUIDE.md`](./STYLE_GUIDE.md) — Complete 1:1 style blueprint covering the 4-shot structure, 9 stop-motion construction beats, custom GLSL plaster wave wipe, daylight-to-dusk lighting arc, ASMR Foley sound map, and visual critique gate.
- [`references/`](./references/) — 14 curated milestone reference frames (`01_raw_concrete_start.png` … `14_shot4_reveal_hero_end.png`) + `00_contact_sheet_2fps.png`.
- [`demo/`](./demo/) — Complete 20-second photorealistic demo (**Raw Concrete Courtyard → Modern Mini Plunge Pool & Teak Sun-Deck Sanctuary**):
  - `scene.js` — Photorealistic Three.js ArchViz scene featuring:
    - Physically-based atmospheric scattering sky (`Sky`) + `PMREMGenerator` (`RoomEnvironment`) HDRI reflections
    - High-res procedural PBR textures with Sobel-computed **Normal Maps**, **Roughness Maps**, and `MeshPhysicalMaterial` satin clearcoat
    - Custom GLSL **sinusoidal plaster wave wipe** & **Fresnel + animated caustic plunge pool water** + splash mist
    - Beveled architectural geometry (`RoundedBoxGeometry`), **31,000 tapered curved 3D grass blades**, **340 3D river pebbles**, curved 3D alpha-masked botanical leaves, and 3D-strut geometric diamond Edison pendants
    - Post-processing via `EffectComposer` + `UnrealBloomPass` + filmic split-tone grading, lens vignette, and fine sensor grain
  - `generate_audio.mjs` — Zero-dependency Node.js procedural ASMR Foley synthesizer (44.1 kHz stereo WAV) synced 1:1 to every visual beat
  - `render.py` — Deterministic 4-worker parallel headless Chrome (Playwright + WebGL) frame renderer & FFmpeg H.264/AAC muxer
  - `demo_20s_plunge_pool.mp4` — Final rendered 20s 9:16 photorealistic demo video

## Quick Start

```bash
cd demo
npm install
node generate_audio.mjs
python3 render.py --keyframes   # Fast 14-frame milestone preview
python3 render.py               # Full 20s (600 frames @ 30fps) MP4 render
```
