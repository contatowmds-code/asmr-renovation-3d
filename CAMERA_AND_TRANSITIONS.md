# Câmera.md + edit-labs-ai Transitions & Texture/Contour Clarity Spec

Reusable motion, transition, and visual-clarity specification integrated into `asmr-renovation-3d`.

## 1. Six Cinematic Velocity Curves (`Câmera.md`)
All camera moves and focal-length transitions map normalized time `u ∈ [0, 1]` through one of 6 calibrated velocity profiles (never raw linear `lerp`):

| Curve | Profile | Best Use |
| :--- | :--- | :--- |
| **`pico`** | Sharp mid-move velocity spike | Fast 3D arc swoops between areas (e.g. fire pit → pendants) |
| **`freioLongo`** | Fast launch into a long silky deceleration settle | Hero reveals, orbit settles on cushions/textures, crane-up finale |
| **`suave`** | Symmetric bell-curve ease-in-out | Gentle architectural drifts |
| **`picoSuave`** | Gentle ramp to a punchy mid-crest, then float | Medium close-ups across pendants, sconce, and ripado |
| **`arranqueTardio`** | Holds in suspense, then accelerates sharply into the cut | `push` transitions into twilight/close-ups |
| **`avancaERespira`** | Double-pulse glide → breathe/slow → glide | Multi-focal close-ups (e.g. waterfall → steaming water → cedar staves) |

## 2. 3D Spline Camera Paths (`Desça em arco` / `Sobe em arco`)
- Every camera move travels along a `THREE.CatmullRomCurve3` 3D spline with a paired `CatmullRomCurve3` target curve and animated lens focal length (`30mm` wide `68°` ↔ `50mm` portrait `42°`).

## 3. Scene Transitions (`paullabs/edit-labs-ai` `transicoes.md`)
- **`flash` (Optical Gradual Defocus + Soft Warm-White Bloom, `0.43s`, `t^2.4` curve):** Symmetric blur + soft glow peak hiding the angle switch cleanly — never a harsh 1-frame strobe.
- **`push` (`arranqueTardio` acceleration):** Camera accelerates forward into the subject and resolves seamlessly into the next 3D arc.
- **Continuous 3D Arc Swoop (`pico`):** Physically flies through 3D space between zones with zero cut.

## 4. Texture & Contour Enhancement (`ClarityContourPass`)
- **3×3 Unsharp-Mask Micro-Texture Clarity:** Enhances real photographic wood fibers, granite crystals, woven linen bouclé, stucco grain, and grass blades.
- **Subtle Sobel Architectural Edge/Contour Accentuation:** Softly deepens structural bevel creases and lifts rim contours for crisp ArchViz definition without cartoon outlines.
