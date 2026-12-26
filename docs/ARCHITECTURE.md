# KALINGA APEX — Architecture Overview

**Developed by:** Anil Pradhan (Software Engineer)  
**Target:** Mobile-first 3D racing game built on Vite + TypeScript (strict) + Three.js, structured for Capacitor Android WebView packaging (`base: './'`, zero external CDN dependencies).

## 1. Runtime Invariants & Mobile Guardrails
- **Single `WebGLRenderer`:** Shared across both Race and 3D Garage scenes (`sceneMode: 'race' | 'garage'`) to prevent Android WebView context loss and keep RAM usage low.
- **Single startup PMREM bake:** Neutral environment cubemap baked once inside `src/world/skySystem.ts`; zone transitions smoothly lerp sky shader uniforms, fog, key/hemisphere lights, and exposure with zero mid-race stalls.
- **AgX Tone Mapping & Precision Depth:** `THREE.AgXToneMapping` with `camera.near = 0.42`, `camera.far = 1650`, `polygonOffset` on road decals/markings/AO strips, and anisotropy capped via `Math.min(4, maxAnisotropy)`.
- **Follow-cam shadow frustum:** Directional sun tracks the player car/explorer with texel snapping (`Low`: shadows off, `Medium`: `1024`, `High`: `2048`).
- **Fixed-timestep simulation:** `120 Hz` accumulator (`dt` clamped `<= 0.05 s`) decoupled from render framerate.
- **Disposal discipline:** `disposeObjectTree()` cleans replaced car geometries, materials, and per-car CanvasTextures while preserving shared textures (`carbonMap`, `carbonRoughness`, shared vehicle contact AO textures).
- **Audio hygiene:** Lazy `AudioContext` creation strictly on first user gesture; `setTargetAtTime` smoothing on continuous `AudioParam`s; single damped `ConvolverNode` impulse created once; clean suspend on `visibilitychange`.

## 2. Module Layout (`src/`)
| Folder | Responsibility |
|---|---|
| `src/core/` | `gameLoop.ts` (fixed timestep), `physics.ts` (hybrid arcade-sim, drift, suspension pitch/roll, shift kick, slipstream, surfaces), `qualityPresets.ts` (`low` / `medium` / `high`), `storage.ts` (versioned `localStorage` schema v3), `types.ts` |
| `src/zones/` | Extensible zone configs (`berhampur`, `gopalpur`, `chilika`, `bhubaneswar`, `puriKonark`, `hirakud`) wired via `registry.ts` (ready for a future `deomaliHills` zone) |
| `src/world/` | `splineTrack.ts` (~11.48 km continuous 6-zone spline), `roadBuilder.ts` (deck, kerbs, barriers, IRC:67 gantries, vertex-colored terrain), `zoneLandmarks.ts` (lighthouse beam, Chilika lagoon/boats/birds, Dhauli Shanti Stupa w/ 18-step stairs & 5 chhatris, 16-spoke Konark wheel arches, Hirakud spillway & mist), `skySystem.ts`, `textures.ts` (procedural PBR Canvas maps), `particles.ts` (single-draw-call `THREE.Points`) |
| `src/vehicles/` | `catalog.ts` (6 supercars + per-car camera overrides), `carProfile.ts` (exact extruded silhouettes + wheel-arch cutouts), `supercarBuilder.ts` (`MeshPhysicalMaterial`, active airbrake wing, heat-glowing discs, hollow rims, dual-layer Nitro/backfire flames), `cockpitBuilder.ts` (RHD digital dash CanvasTexture), `garageStage.ts` (single-renderer orbit turntable), `upgrades.ts` (6 categories × 5 tiers + deterministic `0–100` simulation) |
| `src/traffic/` | `trafficBuilder.ts` (low-call merged Odisha autos, CRUT-style buses, trucks, sedans, extruded AI rival & Ghost shells), `trafficPool.ts` (pooled left-hand traffic with lane clearance & culling), `aiRivals.ts` (5 rivals, overtaking, rubber-banding, radar dots) |
| `src/player/` | `explorer.ts` (on-foot capsule driver, smooth accel/decel, sprint lean, turn bank, guardrail vault, pointer/touch drag yaw + pitch camera control, per-zone roam bounds) |
| `src/cameras/` | `cameraRig.ts` (6 camera views + Look-Back snap, longitudinal accel pullback & brake-dive framing, shift FOV punch, chase roll bank, spherical explorer orbit) |
| `src/audio/` | `engineSynth.ts` (6 archetype profiles, warm firing-order harmonics + combustion jitter), `foley.ts` (shift cut, pops, turbo/BOV, surface tire screech, wind, expansion joints, pass-by Doppler, horn), `ambience.ts` (zone beds), `sampleLoader.ts` (optional CC0 pack loader via `public/audio/manifest.json`) |
| `src/modes/` | `modeConfig.ts` (Grand Tour, Quick Race, Time Trial medals, Drift Attack, Endless), `ghost.ts` (compact `localStorage` recorder & replay interpolation) |
| `src/ui/` | `splashScreen.ts` (2-stage branded logo → developer spotlight with `public/Anil_Profile.jpeg`), `overlays.ts` (Title, Settings mixer, Pause, Results telemetry), `mapScreen.ts` (interactive SVG Odisha map), `garageScreen.ts`, `hud.ts` (tachometer, zone progress, minimap, rear radar, popups), `controls.ts` (touch buttons, virtual wheel, tilt gyro, keyboard, blur/visibility reset) |
| `src/utils/` | `dispose.ts`, `geometry.ts`, `haptics.ts` (Capacitor Haptics wrapper + `navigator.vibrate` fallback), `math.ts`, `prng.ts` |

## 3. Data & Persistence (`localStorage` v3)
Stores camera mode, graphics preset, control layout, tilt sensitivity, desktop touch toggle, assists, audio mixer volumes, credits, unlocked cars, active car, per-car customizations and upgrade tiers, best times/splits, mode records, and compact Time Trial ghost recordings. All JSON reads/writes fail safely if quota is exceeded.

## 4. Capacitor Readiness
- `vite.config.ts` sets `base: './'`, `outDir: 'dist'`, `target: 'es2022'`, `sourcemap: false`, and splits Three.js into a `three-vendor` chunk.
- `index.html` enables `viewport-fit=cover`, safe-area CSS insets (`env(safe-area-inset-*)`), `touch-action: none`, `overscroll-behavior: none`, inline SVG favicon, and an opaque portrait-mode `"Rotate to Landscape"` guard.
- Relative asset paths (`./Anil_Profile.jpeg`) ensure offline asset loading inside Android WebView.
- `.gitignore` excludes `node_modules/`, `dist/`, `android/`, `ios/`, and local env/log files.
