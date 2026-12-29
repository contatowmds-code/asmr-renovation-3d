# ASMR Architectural Stop-Motion Renovation — 1:1 Style Replication Guide (Three.js + Pure Code)

> **Purpose:** Drop this `STYLE_GUIDE.md` and the accompanying `references/` folder into any coding agent, provide a **new topic** (e.g., *Small Rooftop Café*, *Mini Plunge Pool & Wood Deck*, *Minimalist Backyard Studio*, *Balcony Coffee Sanctuary*) and a **target duration** (default `20s`), and the agent will produce a **1:1 visual, rhythmic, camera, lighting, and ASMR audio replica** using **Three.js + pure code only** (zero stock video, zero external paid assets, zero voiceover).

---

## 1. Core DNA & Format Specification

| Parameter | Exact Reference Spec | Notes for Scaling |
| :--- | :--- | :--- |
| **Aspect Ratio** | `9:16` Vertical | Render at `720×1280` or `1080×1920` |
| **Frame Rate** | `30 fps` (or `60 fps` smooth) | Reference is `30 fps` (`600` frames for `20s`). Use deterministic frame stepping (`renderFrame(t)`), never real-time `requestAnimationFrame` drift. |
| **Duration** | `20.0s` baseline | Scale shot percentages proportionally for other durations (e.g., 30s, 45s). |
| **Narration / Text** | **NONE (0% voiceover, 0% text overlays, 0% UI/watermarks)** | Pure visual storytelling + tactile ASMR Foley sound design. Never put labels, titles, or handles on screen. |
| **Visual Aesthetic** | **Photorealistic Architectural Visualization (ArchViz)** | Grounded PBR materials (microcement, weathered concrete, warm cedar wood, matte black steel, natural grass, linen/stone, warm 2700K Edison lighting). Never cartoonish, never neon/cyberpunk, never flat untextured primitives. |
| **Lighting Arc** | **Overcast/Bright Daylight (`0–43%`) → Golden Dusk / Warm Interior Glow (`43–100%`)** | The emotional payoff of the video is the sudden transformation from cold raw concrete daylight to a cozy, warm 2700K dusk sanctuary. |

> **MANDATORY ANTI-REPETITION RULE (NEVER REUSE THE SAME SPACE):**
> Every new video MUST be built in a **brand-new architectural environment and floorplan** (different room geometry, wall layout, ceiling type, openings/windows, view, and lighting mood). **NEVER** reuse the narrow 3-wall backyard corridor across consecutive videos.
>
> **Approved Diverse Architectural Shells (rotate every video):**
> 1. **Indoor Minimalist Master Bedroom (`3×4m`)** — enclosed room, tall window with sheer curtains & sunlight shafts, wood herringbone floor, floating headboard + LED cove ceiling.
> 2. **Compact Apartment Kitchen (`2.5×4m`)** — L-shaped or peninsula layout, veined marble counter, fluted wood upper cabinets, under-cabinet LEDs, matte-black range hood.
> 3. **High-Rise Panoramic Balcony (`Varanda de Apartamento`)** — glass balustrade, open sunset sky/city horizon on one side, coffee bar & vertical garden.
> 4. **Luxury Spa Bathroom (`2×3m`)** — large-format stone slabs, glass walk-in rain shower, backlit oval mirror, recessed illuminated niche, slatted vanity.
> 5. **Minimalist Home Office / Creative Studio (`3×3m`)** — corner window, acoustic walnut-slat wall, floating desk, backlit shelves, warm ambient desk lamp.
> 6. **Industrial Loft Living Room (`4×5m`)** — double-height black-steel windows, modular bouclé sofa, travertine coffee table, arched floor lamp, warm rug.
> 7. **Open Rooftop Terrace & Outdoor Cinema** — low perimeter parapet, panoramic twilight skyline, outdoor lounge & projector wall, warm bistro string lights.
> 8. **Converted Garage → Private Wine Bar / Studio** — wide garage bay transforming into backlit wine shelving, stone bar counter, leather stools.
>
> Also combine this guide with [`CAMERA_AND_TRANSITIONS.md`](./CAMERA_AND_TRANSITIONS.md) for all 6 `Câmera.md` speed-ramp curves, 3D `CatmullRomCurve3` arc splines, `edit-labs-ai` optical `flash`/`push` transitions, and the Texture & Contour Clarity pass.
>
> ### Authentic Brazilian House Photorealism DNA (`references/casas_brasileiras/`)
> To make spaces look **genuinely Brazilian and photographic** (not generic 3D boxes):
> - **Real House Context:** Include authentic Brazilian architectural cues — **colonial clay roof eaves (`telhado de telha cerâmica` + exposed wood rafters)**, white stucco house facades with dark-framed sliding glass doors/windows, weathered neighborhood perimeter walls, and lush neighboring trees.
> - **Dappled Tree Canopy Shadows (`Sombra Filtrada de Árvore`):** Always project organic alpha-masked tree-leaf shadows diagonally across porcelain floors, gravel paths, and rugs — this single lighting cue immediately breaks flat CG appearance.
> - **Authentic Brazilian Materials & Palette:** Irregular natural stone cladding (**pedra moledo / canjiquinha**), **olive-green** handleless cabinetry, **terracotta / burnt-sienna** accent walls, **woven jute rugs**, **rattan chairs & hanging egg swing (`cadeira balanço`)**, **LED-underlit concrete steps**, **curved natural sandstone boulder garden edging** with white river gravel (`pedrisco branco`), and **warm garden bollard lights (`balizadores`)** at dusk.

---

## 2. Reference Frame Index (`references/`)

Inspect every file in `references/` before writing a single line of scene code:

- `00_contact_sheet_2fps.png` — Complete 40-frame overview (`2 fps`) of all 4 shots and every construction beat.
- `01_raw_concrete_start.png` (`0.00s`) — Starting "Before" state: narrow walled outdoor space, raw stained gray concrete walls, bare screed/dirt ground, bright daylight sky + real tree crown peeking over back wall.
- `02_floor_tiles_popin.png` (`0.80s`) — Large matte beige porcelain tiles popping into place one by one on a clean grid with hairline grout joints.
- `03_plaster_wave_wipe.png` (`2.10s`) — Signature transition: smooth warm cream plaster rising vertically up the raw weathered concrete walls in an **organic sinusoidal wave wipe**, cleanly masking the stained concrete underneath.
- `04_steel_pergola_frame.png` (`3.15s`) — Matte charcoal/black structural steel pergola frame (front I-beam/box girder + cross rafters) snapped cleanly overhead.
- `05_wood_slats_snapin.png` (`3.90s`) — Warm honey/cedar wood ceiling tongue-and-groove slats snapping in sequentially, creating rhythmic shadow lines and instant warmth.
- `06_builtin_grill_cabinets.png` (`5.20s`) — Primary built-in architectural anchor (e.g., microcement BBQ / plunge pool / coffee bar) + sleek matte gray handleless cabinetry and dark stone countertop.
- `07_furniture_slide_in.png` (`6.60s`) — Hero furniture (wood-and-black-steel table + stools / lounge chairs) sliding and hopping into place from screen-right.
- `08_grass_rolls_unroll.png` (`7.50s`) — Signature foreground detail: rolled cylindrical turf grass rolls physically unrolling across the foreground dirt patch!
- `09_stepping_stones_plants.png` (`8.30s`) — Square concrete stepping stones laid in the grass + overhead steel plant shelf packed with cascading greenery + tall tropical plant on the right + pebble border on the left.
- `10_dusk_lighting_ignite.png` (`9.60s`) — **Payoff beat:** Geometric black wire pendant lamps + warm Edison bulbs + wall sconce (with upward/downward light cone on wall) + hidden under-shelf warm LED strip + landscape uplights + live hero focal element (fire / illuminated water) ignite as ambient light shifts to cozy dusk.
- `11_shot2_detail_pan.png` (`11.20s`) — **Shot 2:** Tight eye-level horizontal tracking pan across the live focal centerpiece (glowing fire/water) into the tactile countertop and under-cabinet LED glow.
- `12_shot3_pendants_table_closeup.png` (`14.50s`) — **Shot 3:** Intimate medium close-up slowly drifting past the warm wood table, ceramic planter bowl, hanging diamond wire Edison pendants, and textured wall sconce glow.
- `13_shot4_reveal_low_start.png` (`16.50s`) — **Shot 4 (Start):** Low camera angle close to the textured turf grass and concrete stepping stones looking up into the glowing space.
- `14_shot4_reveal_hero_end.png` (`19.50s`) — **Shot 4 (End):** Smooth crane-up / pull-back settling into the final wide architectural hero frame.

---

## 3. Exact 4-Shot Structure & Choreography

### Shot 1 — Locked-Off Architectural Stop-Motion Build (`0% – 50%` | `0.00s – 10.00s`)
**Camera:** **100% LOCKED OFF** on a virtual tripod (`FOV ≈ 46–50°`, eye-level `y ≈ 1.55m`, looking straight down the corridor/courtyard axis with subtle one-point architectural perspective — left wall, back wall, right wall, foreground earth/grass strip, sky + tree crown visible above the back wall). **Zero camera movement** during Shot 1 so every stop-motion pop reads with maximum clarity.

Execute **9 distinct, non-overlapping (or tightly overlapping) construction beats**:

| Beat | Time (20s) | Visual Action & Easing | ASMR Foley Cue |
| :--- | :--- | :--- | :--- |
| **1. Floor Grid** | `0.00 – 1.35s` | 12–16 large matte porcelain/stone floor tiles pop in one-by-one (`scale 0.85→1.0` + `y +0.06→0` in `0.07s` snappy easeOutBack). | Rapid crisp ceramic `pop-pop-pop` (pitch slightly varied per tile). |
| **2. Plaster Wave** | `1.35 – 2.85s` | Custom shader or vertex-clipped overlay sweeps smooth warm cream plaster upward over the rough stained concrete walls with an **organic wavy top boundary** (`sin(x*freq + phase)`). | Soft continuous plaster trowel / brush `shhhh-whoosh`. |
| **3. Steel Pergola** | `2.85 – 3.30s` | Matte dark-charcoal steel perimeter beam + longitudinal/cross rafters snap into place (`scale/drop` in crisp stop-motion steps). | Crisp hollow metallic `clank-clack`. |
| **4. Wood Ceiling + Spots** | `3.30 – 4.35s` | 14–18 warm cedar wood slats snap in sequentially back-to-front (`0.05s` stagger each), followed by 2–3 recessed matte black LED spot cans popping in. | Rapid rhythmic wooden `clack-clack-clack-clack` + 2 soft `clicks`. |
| **5. Hero Built-In Anchor** | `4.35 – 5.80s` | The topic's primary built-in structure (e.g., BBQ + gray cabinets, OR raised plunge pool + teak deck + stone wall, OR espresso bar + shelving) assembles in 4–6 clean architectural layers (shell → coping/counter → fixtures/water/details). | Deep solid concrete `thud`, cabinetry `knock`, stone `clack`. |
| **6. Furniture Entry** | `5.80 – 6.80s` | Hero movable furniture (wood table + stools, or outdoor lounge daybed + side table) slides/hops in from the right edge in crisp stop-motion bursts. | Wood/metal `slide` + `thump-thump`. |
| **7. Turf Grass Rolls** | `6.80 – 7.80s` | 2–3 cylindrical green turf rolls unroll across the foreground dirt patch (cylinder shrinks in radius as it rolls forward while revealing the textured grass mat behind it!). | Tactile dry `grass rustle / unroll` sweep. |
| **8. Stepping Stones + Greenery** | `7.80 – 8.70s` | 3 square concrete stepping stones pop onto the grass (`0.12s` stagger); overhead steel shelf + lush potted/trailing plants + tall foreground-right tropical plant + left white-pebble border pop in. | 3 heavy `stone thuds` + crisp leafy `foliage rustles`. |
| **9. Dusk Lighting Ignition** | `8.70 – 10.00s` | Geometric black wire pendant lamps drop in; then warm 2700K lights ignite sequentially (ceiling spots → under-shelf LED strip → wall sconce cone → Edison pendants → landscape uplights → live focal glow: fire or pool underwater LEDs). Ambient daylight cools/dims by ~35% into golden dusk while emissive/point lights bloom warmly. | Crisp `switch click-pop-pop`, soft ignition `whoosh`, gentle evening `birdsong` fades in. |

### Shot 2 — Hero Focal Close-Up Pan (`50% – 65%` | `10.00s – 12.97s`)
- **Hard cut** from Shot 1 to an intimate close-up (`FOV ≈ 38–42°`) of the **live animated hero element** (e.g., glowing charcoal embers & sizzling grill, OR shimmering turquoise plunge pool water with animated caustic ripples & gentle waterfall stream).
- **Camera motion:** Smooth, steady, slow lateral pan right (`~0.45m` travel over `3.0s`), revealing adjacent tactile details (textured stone coping, wood grain, under-shelf warm LED strip washing down textured plaster).
- **Audio:** Intimate close-up foley of the live element (fire crackle / gentle water trickle) layered softly over distant dusk birds.

### Shot 3 — Cozy Warmth & Lighting Detail (`65% – 80.5%` | `12.97s – 16.13s`)
- **Hard cut** to a medium close-up (`FOV ≈ 36–40°`) framed tightly on the **wood furniture surface, tabletop botanical planter bowl, glowing geometric wire Edison pendants, and wall sconce** casting a warm triangular light cone on the textured plaster wall.
- **Camera motion:** Very slow, hypnotic push-in / subtle lateral drift (`~0.18m` travel over `3.15s`) so the warm light and wood grain breathe cinematically.
- **Audio:** Calm, peaceful dusk ambience with soft natural birds chirping.

### Shot 4 — Hero Low-to-High Reveal (`80.5% – 100%` | `16.13s – 20.00s`)
- **Hard cut** to a low-angle shot (`y ≈ 0.55m`) skimming close over the rich grass blades and concrete stepping stones on the left, angled slightly right toward the glowing sanctuary.
- **Camera motion:** Smooth, continuous **crane-up + pull-back + gentle pan-center** (`easeInOutCubic`) rising from `y ≈ 0.55m` to `y ≈ 1.65m` and pulling back to frame the entire finished space in a magazine-cover architectural composition by `19.2s`, holding gracefully to `20.0s`.
- **Audio:** Peaceful dusk birdsong + subtle warm ambient air, clean natural fade-out over the last `0.4s`.

---

## 4. Three.js + Pure Code Technical Requirements

To achieve **true ArchViz photorealism** (and avoid "plastic 3D game" look) using **Three.js and code only**:

1. **Renderer & Color Pipeline:**
   - `THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })`
   - `renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;`
   - `renderer.outputColorSpace = THREE.SRGBColorSpace;`
   - `renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;`
2. **Procedural PBR Textures (100% Canvas2D-generated, high-res 512–1024px):**
   - **Never use flat solid colors** for walls, wood, concrete, stone, soil, or grass!
   - Generate paired `map` (albedo), `bumpMap` (or `normalMap`), and `roughnessMap` canvases for:
     - **Weathered Raw Concrete** (multi-octave fBm noise, dark damp bottom stains, horizontal mortar seams, trowel streaks).
     - **Warm Cream Textured Plaster** (fine stucco grain + subtle tonal variation `#e8e1d5`).
     - **Matte Porcelain / Travertine Floor Tiles** (soft warm beige `#dcd4c6`, faint veining, crisp thin grout lines).
     - **Cedar / Teak Wood Grain** (rich warm honey/amber fibers `#a46a3c` with darker grain streaks and plank seams, roughness `0.55–0.72`).
     - **Matte Black Powder-Coated Steel** (`#202226`, metalness `0.65`, roughness `0.42`).
     - **Lush Turf Grass** (layered multi-tone green organic noise + hundreds of instanced 3D grass blade tufts for Shot 4 low-angle realism!).
     - **Dark Granite / Basalt Stone** (speckled mineral texture `#1c1e21`, roughness `0.25–0.38`).
3. **Custom Shader for Signature Plaster Wave Wipe:**
   - On the painted plaster wall layer (offset `0.008m` in front of the raw concrete wall), use `onBeforeCompile` or a custom `ShaderMaterial` / clipping alpha that reveals plaster where `worldPos.y < waveHeight(worldPos.x, worldPos.z, progress)`, where:
     `waveHeight = baseH + 0.38 * sin(u * 2.1 + progress * 3.0) + 0.16 * sin(u * 4.7 - progress * 2.0)`.
   - This reproduces the **exact iconic liquid-wave plaster wipe** from `03_plaster_wave_wipe.png`.
4. **Warm Architectural Lighting Architecture:**
   - **Daylight Rig (fades down at `8.7–9.6s`):** `HemisphereLight` (cool sky `#cce2ff` / warm ground `#7a6e5d`) + directional sun with `2048×2048` soft shadows (`shadow.bias = -0.0005`, `shadow.normalBias = 0.02`).
   - **Dusk Sanctuary Rig (ignites at `8.7–9.6s`):**
     - Warm `2700K` (`#ffae52` / `#ff9b3d`) `PointLight`s inside the geometric wire pendants, recessed pergola spots, and under-shelf LED strip.
     - **Visible Light Cones & Glow Halos:** Add subtle additive-blended soft gradient sprites/cones (`depthWrite: false`, `THREE.AdditiveBlending`) for the wall sconce upward/downward beam, Edison bulb filament glow, and under-shelf warm wall wash so the lighting reads immediately even in soft-rendered WebGL!
     - Sky dome smoothly transitions from bright afternoon blue (`#b8d4ee` → `#eef4fa`) to soft twilight dusk (`#7e9bbd` → `#f0c89c` near horizon).
5. **Organic Foliage (No Spheres on Sticks!):**
   - Build plants from **instanced curved leaf blades** (using custom curved `BufferGeometry` leaf quads with leaf-vein procedural texture, varied pitch/yaw/roll/scale, dark-to-vibrant green color variation) for trailing vines on the shelf, potted ferns, tabletop herb bowl, and tall foreground-right tropical bird-of-paradise / strelitzia leaves!
6. **Deterministic Rendering Pipeline:**
   - Expose `window.renderAtTime(tSeconds)` in the Three.js HTML page.
   - Drive headless Google Chrome via Playwright (`--use-gl=angle --use-angle=swiftshader --enable-webgl --ignore-gpu-blocklist`), stepping `frame = 0 .. totalFrames-1` at `t = frame / fps`, capturing PNG screenshots (or piping canvas PNGs directly) and encoding via `ffmpeg` (`libx264 -pix_fmt yuv420p -crf 17`) with the procedural WAV audio track (`aac -b:a 192k`).

---

## 5. Procedural ASMR Foley Audio Blueprint

Generate a `44.1 kHz` stereo WAV synchronously from the exact same beat timestamps used by the Three.js timeline:
- **Ceramic Tile Pops (`0.00–1.35s`):** Short pitched sine-drop + crisp bandpass click (`1.8–3.5 kHz`, `35ms` decay), randomized slightly per tile.
- **Plaster Wave Sweep (`1.35–2.85s`):** Smooth pink/brown noise through a sweeping resonant bandpass filter (`600 Hz → 1400 Hz`) with soft tactile grain.
- **Steel Pergola Snap (`2.85–3.30s`):** Metallic inharmonic ring (`420 Hz + 790 Hz + 1310 Hz`) + sharp transient impact.
- **Wood Ceiling Slats (`3.30–4.35s`):** Rapid sequence of hollow wooden marimba/block knocks (`280–520 Hz` + crisp wood click transient) synced 1:1 to every slat snap!
- **Built-In Anchor & Stone (`4.35–5.80s`):** Low sub-thud (`70–110 Hz`) + stone clack (`1.2 kHz`) + water/fixture click.
- **Furniture Slide & Settle (`5.80–6.80s`):** Filtered friction swoosh + double wooden leg thumps.
- **Grass Unroll (`6.80–7.80s`):** Crisp high-frequency filtered noise (`2.5–6 kHz`) modulated with rhythmic rustling envelope.
- **Stepping Stones & Plants (`7.80–8.70s`):** 3 heavy muted low-mid stone thuds + bright leafy rustles.
- **Light Ignition & Dusk Ambience (`8.70–20.00s`):** Crisp switch pops (`8.8–9.5s`), gentle focal ASMR (soft water trickle / fire crackle peaking during Shot 2 `10.0–12.97s`), and delicate multi-voice FM-synthesized distant dusk birdsong (`9.2–20.0s`) with warm stereo room air.

---

## 6. Mandatory Visual Critique & 1:1 Fidelity Gate

Before delivering any video built with this guide, run a **Critique Agent** comparing extracted frames of the rendered video (`0s, 1s, 2.2s, 3.2s, 4s, 5.5s, 7.5s, 9.6s, 11.2s, 14.5s, 16.5s, 19.5s`) side-by-side against `references/01..14`:

- [ ] **Composition Match:** Narrow architectural 3-wall perspective, foreground earth/grass strip, real tree crown + sky visible above back wall?
- [ ] **Before/After Contrast:** Does `0.00s` look genuinely raw, weathered, and unrenovated, and does `9.6s` feel dramatically warmer and transformed?
- [ ] **Signature Transitions Present:** Individual tile pops, wavy plaster wipe, sequential wood slat snap-in, unrolling turf cylinders, and dusk lighting ignition?
- [ ] **Material Realism:** Zero flat untextured plastic surfaces? Visible concrete weathering, wood grain, grout lines, grass blades, and metallic sheen?
- [ ] **Lighting Quality:** Warm 2700K glow cones on walls, glowing Edison filaments, rich shadows, no blown-out highlights or muddy black crushed shadows?
- [ ] **Camera Discipline:** Shot 1 100% locked? Shot 2 tight slow pan on live focal element? Shot 3 cozy close-up drift on wood/pendants? Shot 4 low-to-high crane reveal?
- [ ] **Clean Frame:** Zero text overlays, zero clipping/z-fighting, zero floating geometry, zero artifacts?
