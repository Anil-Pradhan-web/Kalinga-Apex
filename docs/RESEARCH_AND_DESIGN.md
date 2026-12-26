# KALINGA APEX: Odisha Grand Tour — Research & Design Specification (Phase 0)

> **Status:** Phase 0 complete — awaiting approval before Gate 1 scaffolding & package installation.  
> **Target:** Mobile-first Android WebView (Capacitor-ready, APK packaging deferred to GitHub Actions later) + desktop keyboard fallback.  
> **Dev Hardware Envelope:** 8 GB RAM / RTX 2050 → lightweight tooling, procedural textures, strict draw-call & disposal discipline, locked 60 FPS target on mid-range Android.

---

## 1. Local Environment & Verified Toolchain Research

### 1.1 Local Truth
- **Workspace:** `c:\Users\ANIL\Desktop\Kalinga Apex` (currently empty; no existing `package.json`, lockfile, or source files).
- **Detected Runtime:** Node.js `v24.12.0`, npm `11.6.2`, Windows PowerShell 5.1.
- **No-bloat choice:** Built-in browser APIs (DOM, Canvas 2D, Web Audio API, `localStorage`, `navigator.vibrate`, `DeviceOrientationEvent`) eliminate unnecessary third-party dependencies for UI, textures, audio, storage, and haptics.

### 1.2 External Dependency Plan (`source-driven-development`)
| Package | Verified Latest (search_web) | Role | Notes / Key Gotchas |
| --- | --- | --- | --- |
| `three` | `0.188.0` ([npmjs.com/package/three](https://www.npmjs.com/package/three)) | WebGL2 PBR 3D engine | Use `outputColorSpace = THREE.SRGBColorSpace` (not deprecated `outputEncoding`), `PMREMGenerator` uses `HalfFloatType`, `ACESFilmicToneMapping` (note `AgXToneMapping` is also available if high-saturation hue shifting needs adjustment), `envMapIntensity` requires `scene.environment` or explicit `envMap`. Verify exact resolved version in `package-lock.json` after install. |
| `@types/three` | `0.188.0` ([npmjs.com/package/@types/three](https://www.npmjs.com/package/@types/three)) | TypeScript declarations | Dev dependency matching `three` version; note some `three` builds bundle partial types, so verify no duplicate type conflicts during `tsc --noEmit`. |
| `vite` | `8.4.6` ([npmjs.com/package/vite](https://www.npmjs.com/package/vite)) | Dev server & bundler | Node 20.19+/22.12+ required (Node 24.12 satisfies). Vite 8 uses Rolldown + Oxc (`build.rolldownOptions` replaces `build.rollupOptions`; `base: './'` required for Capacitor WebView relative asset loading). |
| `typescript` | `7.1.2` ([npmjs.com/package/typescript](https://www.npmjs.com/package/typescript)) | Strict static type checking | **Compatibility check flagged:** verify Vite 8 + TypeScript 7 (`tsgo`/native compiler) CLI flag & `tsc --noEmit` compatibility during Gate 1 install; fall back to `typescript@5.x` only if any incompatibility appears with `@types/three` or Vite plugins. |

**Capacitor Readiness (NOT installed yet):**
- Compatible with Capacitor 7 (Node 20+) and Capacitor 8 (Node 22+, native edge-to-edge System Bars) ([capacitorjs.com](https://capacitorjs.com/docs/updating/7-0)).
- Repo stays strictly Capacitor-ready via `base: './'`, `outDir: 'dist'`, safe-area CSS (`env(safe-area-inset-*)`), `touch-action: none`, lifecycle pause hooks (`visibilitychange` ready to pair with `App.addListener('appStateChange')`), and a haptics abstraction ready for `@capacitor/haptics` with `navigator.vibrate` fallback.
- **Zero-install command held for Tier 3 approval (`IMPLEMENT`):**  
  `npm install three` and `npm install --save-dev vite typescript @types/three` (with exact resolved versions verified in `package-lock.json` immediately after).

---

## 2. Odisha Geography, Cardinal Orientation & Coordinate Mapping

### 2.1 Right-Handed World Sign Convention (Zero Mirroring Guarantee)
In Three.js right-handed space, at any spline point with forward unit tangent **T** (default heading `-Z` along the road) and world up **U** = `(0, 1, 0)`:

- **RIGHT** = `normalize(T × U)` → **+d (`x > 0`)**
- **LEFT** = `-normalize(T × U)` → **-d (`x < 0`)**

This single convention drives both **Indian LEFT-hand traffic** AND **real-world geographic placement**:

| Zone | Travel Direction (Real World) | **LEFT (`-d`)** | **RIGHT (`+d`)** | Time of Day / Atmosphere | Length |
| --- | --- | --- | --- | --- | --- |
| **1. Berhampur NH-16** | SW → NE expressway corridor | Urban commercial blocks, amber street masts, service slip road | Silk City flyover ramps, expressway retaining wall, green NH-16 gantries | Warm Dusk Twilight | ~1,800 m |
| **2. Gopalpur-on-Sea Beach** | SW → NE along coastline | Casuarina grove belt, coastal dunes, beach villas | Sandy shore, animated Bay of Bengal surf, **red-and-white striped lighthouse (~42 m tower)** with rotating beam | Golden Sunset | ~1,800 m |
| **3. Chilika Lakefront** | SW → NE on NH-16 past Rambha / Barkul / Balugaon | **Eastern Ghats forested hills & rocky foothills** | **Chilika brackish lagoon** (wide reflective water, wooden Nolia/nauka country boats, migratory bird flocks) | Pink–Violet Horizon | ~2,000 m |
| **4. Bhubaneswar Night Circuit** | SW → NE urban approach (Khandagiri / Janpath style) | Modern glass towers, elevated flyover piers, neon blue/magenta signage | Skyline towers + **Dhauli Shanti Stupa white dome** glowing on distant southeast hill (built 1972, ~8 km south of Bhubaneswar) | Cyberpunk-Realistic Neon Night | ~2,000 m |
| **5. Puri–Konark Marine Drive** | SW/W → NE/E (~35 km real route) | **Balukhand–Konark casuarina forest corridor** | **Bay of Bengal surf under deep starry sky** | Deep Starry Night Coast | ~1,900 m |
| **6. Hirakud Dam Finale** | Inland jump across Mahanadi dam crest (styled West-side reservoir / East-side spillway) | **Calm Hirakud Reservoir** (upstream, West) | **Roaring spillway gates & foaming mist plume** (downstream, East) | Electric Blue Misty Dawn | ~1,800 m |

**Total Continuous Grand Tour Length:** ~11.3 km (zero loading screens; seamless zone morphing through illuminated checkpoint gantries).

### 2.2 Key Landmark Proportions Verified
- **Gopalpur-on-Sea Lighthouse:** Cylindrical masonry tower, ~40–45 m tall (~48 m focal height), horizontal alternating **red and white stripes**, gallery rail, lantern room, rotating volumetric beam ([marineradar.com](https://marineradar.com), [yovotrip.com](https://yovotrip.com)).
- **Chilika Lagoon & Craft:** Asia's largest brackish lagoon; shallow turquoise-emerald shifting to silver/pink-violet at sunset; handcrafted timber country boats (*nauka* / Nolia community vessels, some painted blue/red/green accents); winter migratory birds (flamingos, pelicans, storks) gliding in V/cluster flocks ([odisha.gov.in](https://odisha.gov.in), [chilika.com](https://chilika.com)).
- **Dhauli Shanti Stupa:** Iconic bright white hemispherical peace pagoda dome with stepped terrace, finial spire, and soft warm-white architectural uplighting silhouetted on a hill to the southeast on approach to Bhubaneswar ([wikipedia.org](https://en.wikipedia.org/wiki/Dhauli), [dhauli.net](https://dhauli.net)).
- **Konark Sun Temple Chariot Wheel Arches:** Real Konark temple features 24 stone wheels (12 pairs), each **~3 m (9 ft 9 in) diameter** with **16 total spokes: 8 thicker primary spokes** (*prahars*, 3-hour intervals) alternating with **8 thinner secondary spokes** ([thekonark.in](https://thekonark.in), [rauias.com](https://rauias.com)). Monumental highway checkpoint arches in Zone 5 will scale this motif faithfully with illuminated carved sandstone rims and the authentic **8 primary + 8 secondary spoke** radial hierarchy (16 spokes total, *not* generic random spokes).
- **Hirakud Dam:** Composite earth/concrete/masonry dam across the Mahanadi River (~25.8 km total with dykes) between Laxmidungri and Chandlidungri hill abutments; crest road runs high between calm upstream reservoir water and downstream concrete spillway/sluice gates ([wikipedia.org](https://en.wikipedia.org/wiki/Hirakud_Dam), [ohpc.co.in](https://ohpc.co.in)).
- **Extensible 7th Zone (`deomaliHills`):** Koraput Eastern Ghats mountain hairpins plug into the `ZoneDefinition` registry without touching core spline, physics, audio, or HUD systems.

### 2.3 Honest Geographic Transition Note (Assumption)
Zones 1–5 follow Odisha's true coastal SW → NE corridor (Berhampur → Gopalpur → Chilika → Bhubaneswar → Puri–Konark). Real-world Hirakud Dam lies inland in western Odisha near Sambalpur (~300+ km northwest of Konark). The continuous Grand Tour links Konark to Hirakud via an elevated highway transition gantry framed as an arcade Grand Tour warp/expressway finale while keeping **exact real-world local orientation** atop Hirakud Dam (calm reservoir LEFT / upstream, foaming spillway RIGHT / downstream).

---

## 3. Regional Road & Traffic Authenticity

### 3.1 Indian Highway Standards (IRC:35 & IRC:67)
- **Traffic Direction:** Strict **LEFT-hand driving (`-d` lanes)**. Default 4-lane expressway layout (`14.0 m` paved deck + `2.0 m` shoulders each side, widening to `16.0 m` on Berhampur drag corridor and narrowing slightly to `12.5 m` on Hirakud crest bridge):
  - Lane 0 (`d = -5.25 m`, far left): slow trucks & yellow-black auto-rickshaws.
  - Lane 1 (`d = -1.75 m`, mid left): city buses, sedans, cruising traffic.
  - Lane 2 (`d = +1.75 m`, mid right): fast overtake lane / AI rivals.
  - Lane 3 (`d = +5.25 m`, far right): high-speed overtake corridor (with guardrails/parapets).
  - *Single-direction high-speed Grand Tour expressway flow* prevents unrecoverable head-on blind-crest frustration while preserving authentic left-lane slow traffic bias & right-side overtaking.
- **Road Markings (IRC:35):** White dashed lane dividers, solid white outer shoulder lines, yellow barrier/median lines at bridges/tight bends, zebra chevrons at zone transitions.
- **Kerbs:** Alternating **yellow-black painted concrete kerbs** on curves, flyovers, and bridge approaches; physical rumble vibration + grip dip.
- **Signage (IRC:67):**
  - **Green** overhead highway gantries with crisp white text for NH-16 directional guidance (`BERHAMPUR NH-16`, `GOPALPUR EXIT 2 KM`, `CHILIKA / BALUGAON`, `KONARK MARINE DR`).
  - **Blue** informatory boards for urban zones/facilities/tourist points.
- **Odia Script Safe Fallback:** Canvas text boards render crisp system sans-serif English first. Optional Odia subtitle probing tests whether a canvas draws visible non-tofu glyph pixels (comparing glyph bounding ink / `measureText` against a sentinel missing codepoint `\uFFFF`); if no Odia font exists on the Android WebView, the board cleanly omits Odia rather than rendering blank boxes. Zero external font CDNs.

### 3.2 Authentic Odisha Traffic Fleet (Proportions & Colors)
| Vehicle | Dimensions (L × W × H) | Visual Identity | Cruising Speed |
| --- | --- | --- | --- |
| **Auto-Rickshaw** | `2.6 × 1.3 × 1.7 m` | Classic **yellow-black** body (plus occasional green/blue *Ama E-Ride* EV variant), angled windscreen, twin small headlights, single front wheel | 45–60 km/h |
| **Urban City Bus** | `11.0 × 2.5 × 3.2 m` | Sleek **blue/teal** AC transit livery inspired by Bhubaneswar CRUT *Mo Bus / Ama Bus*, wide tinted glass band, LED destination bar | 65–82 km/h |
| **Highway Cargo Truck** | `8.5 × 2.5 × 3.6 m` | Vibrant painted cab (ochre/red/blue), framed cargo box/tarpaulin, amber roof clearance lights, reflective chevron rear bumper | 55–72 km/h |
| **Compact Sedan / Hatch** | `4.2 × 1.75 × 1.5 m` | White/silver/crimson metallic commuter profile, glowing brake/tail lights | 80–105 km/h |

---

## 4. Stylized PBR Rendering Strategy & Mobile Performance Budget

- **Renderer Setup:** `THREE.WebGLRenderer({ antialias: preset !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: false })`, `outputColorSpace = THREE.SRGBColorSpace`, `toneMapping = THREE.ACESFilmicToneMapping`, dynamic `toneMappingExposure` per zone (dusk ~1.05, sunset ~1.08, neon night ~1.25, dawn ~1.12).
- **Procedural Environment Lighting:** Single compact studio/sky hemisphere scene baked into a `PMREMGenerator` environment texture (`HalfFloatType`) at startup and refreshed softly per zone palette (or dual-tint hemisphere + directional key + sky dome shader gradient for zero per-frame GPU bake spikes!). This gives supercar `MeshPhysicalMaterial` (`clearcoat: 1.0`, `clearcoatRoughness: 0.05–0.12`) convincing sky/horizon specular ribbons with zero external `.hdr` downloads.
- **Procedural Canvas PBR Maps (256–512 px, mipmapped, anisotropic on Med/High):**
  - Asphalt: aggregate speckle albedo, subtle oil/tire wear bands, height-derived Sobel normal map, roughness map (dry `0.78–0.90`, wet patch `0.15–0.32`).
  - Concrete / Dam parapet: seam joints, weathering streaks, expansion-joint dark bands.
  - Sand / Gravel: wind-rippled ochre dunes & warm roughness variation.
  - Carbon Fiber: crisp 2×2 diagonal twill weave albedo/normal/roughness for splitters, diffusers, wings, cockpit trim.
  - Konark Stone Arch: carved sandstone relief + emissive radial spoke trim.
  - Signage / Gantries: dynamic `CanvasTexture` per gantry atlas (batched where possible).
- **Geometry & Instancing:**
  - Road deck built as a single continuous ribbon `BufferGeometry` chunked per zone (or seamless 6-segment stitched mesh) with vertex colors / UV tiling & curve-banked Frenet frames.
  - All repeated props (`casuarina` trees, street poles, bollards, buildings, birds, boats, spillway spray puffs) use `THREE.InstancedMesh` with recycled transforms or distance-culled zone visibility.
  - **Object Pooling:** Fixed pools for traffic cars, tire smoke/dust/nitro/spark particles, and asphalt skid-mark quads (ring buffer).
- **Quality Presets & Draw-Call Budgets:**
  | Preset | Target Draw Calls | DPR Cap | Shadows | Particles | Traffic Pool | Reflections |
  | --- | --- | --- | --- | --- | --- | --- |
  | **Low** | `< 70` | `1.0` | Off | Minimal (30%) | 12 | PMREM static, no wet patch shine |
  | **Medium (Default)** | `< 120` | `1.5` | Soft PCF single directional (1024²) | Moderate (65%) | 22 | PMREM + wet specular roughness |
  | **High** | `< 200` | `2.0` | Crisp PCFSoft (2048²) | Full (100% + spillway mist) | 32 | PMREM + wet sheen + underglow bounce |
- **Memory & Lifecycle Hygiene:** Central disposal helper frees geometries, materials, textures, and render targets on garage exit / hard resets; `requestAnimationFrame` pauses automatically on `document.hidden` / WebView backgrounding.

---

## 5. Arcade-Sim Racing Physics Math

### 5.1 Fixed Timestep & Curvilinear Coordinates
- Accumulator: `FIXED_DT = 1 / 120` s (120 Hz physics for crisp drift/slip stability), max clamped frame `dt = 0.05` s (prevents spiral of death on Android GC pauses).
- Road-space state per vehicle: `(s, d, yawRel, vLong, vLat, angularVel, steerAngle, rpm, gear, nitro, driftCharge)`.
  - `s` = arc-length meters along continuous spline `[0, totalLength]`.
  - `d` = lateral offset from centerline (`-d` LEFT, `+d` RIGHT).
  - Spline lookup table (LUT) pre-sampled every `2 m` gives `position(s)`, `tangent(s)`, `right(s)`, `up(s)`, `curvature κ(s)`, `slope(s)`, `bank(s)`, `zoneId(s)`, `surface(s, d)` in O(1) via direct index interpolation.

### 5.2 Forces & Hybrid Pacejka Lateral Slip
- **Normal Loads with Weight Transfer:**
  - Static axle load `Fz_f0 = m * g * (1 - frontBias)`, `Fz_r0 = m * g * frontBias`.
  - Aerodynamic downforce: `F_down = 0.5 * rho * Cl * A * v^2` (distributed by aero balance; active rear wing boosts rear `Cl` at speed & braking).
  - Longitudinal transfer: `ΔFz_long = (m * a_long * h_cg) / wheelbase` (squat on accel shifts load rear; dive on braking loads front for sharper turn-in).
  - Lateral load transfer drives body roll angle via critically damped spring-damper (`k_roll`, `c_roll`) and cockpit apex lean.
- **Pacejka-Inspired Lateral Slip Curve:**
  - Slip angles: `α_f = atan2(vLat + L_f * ω, max(|vLong|, 2.0)) - steerAngle`, `α_r = atan2(vLat - L_r * ω, max(|vLong|, 2.0))`.
  - Simplified Magic Formula: `F_y(α) = -μ_surface * F_z * D * sin(C * atan(B * α - E * (B * α - atan(B * α))))`.
  - Grip defaults (tuned per car): `B ≈ 8–11`, `C ≈ 1.45`, `D ≈ 1.0–1.22`, `E ≈ 0.45`.
- **Drift Transition & Assist:**
  - Triggered by holding Drift/Brake while steering above speed threshold (`> 55 km/h`) or high rear slip `|α_r| > 12°`.
  - Lowers rear `D` smoothly (`× 0.64–0.74` while maintaining forward propulsion bias), adds subtle counter-steer stabilization torque so mobile touch players can hold buttery power-slides, boosts drift score & nitro charge proportionally to `|α_r| * vLong`.
- **Aerodynamic Drag & Slipstream Drafting:**
  - `F_drag = 0.5 * rho * Cd_eff * A * vLong * |vLong|`.
  - If behind another car within `5 m < Δs < 38 m` and `|Δd| < 1.9 m`, `Cd_eff` drops smoothly up to `−28%` with drafting wind overlay & gentle nitro trickle.
- **Surface Friction Multipliers:**
  - Dry Asphalt: `μ = 1.00`, rolling drag `1.0×`.
  - Painted Kerb (`|d| ∈ [halfWidth - 0.55, halfWidth]`): `μ = 0.90`, periodic vertical rumble + haptic pulse.
  - Wet Night / Dam Patches: `μ = 0.80`, specular sheen boost, water spray particles.
  - Sand / Gravel Shoulder (`|d| > halfWidth`): `μ = 0.62`, rolling drag `3.5×`, dust plume particles.
- **Drivetrain & Gears:**
  - Normalized torque curve per engine archetype (e.g., NA V12 screaming peak near 8,800 RPM; Quad EV near-instant flat torque wall from 0 RPM).
  - 6–8 speed ratios (1-speed reduction for EV), `~90 ms` ignition cut on upshift (audio cut + brief visual squat release), optional Manual (`Q/E`) vs Auto with hysteresis, Nitro/Overdrive multiplier (`+26–38%` torque + raised drag-limited top speed + afterburner flame + FOV kick).
- **Near-Miss Combo & Collisions:**
  - Passing within `0.9 m` lateral clearance of traffic at `> 90 km/h` triggers `NEAR MISS x2/x3/x5`, micro camera shake, ping audio, haptic tick, and nitro recharge.
  - Soft elastic wall/traffic deflection preserves arcade flow (never stops dead into a frozen corner!).

---

## 6. Realistic Dual-Mode Audio Engine Architecture

### 6.1 Sample-Ready Loader (`public/audio/manifest.json`)
- Verified CC0 research note: OpenGameArt and Freesound host scattered individual engine loops under mixed licenses (CC0, CC-BY, GPL — e.g., Freesound `qubodup` car engine loops require verifying exact per-file license), and there is **no single verified public-domain CC0 pack** covering all 6 distinct supercar layouts (V12, Flat-Plane V8, I6, Flat-6, V6 Hybrid, Quad EV) with multi-RPM on/off-throttle bands.
- Therefore, `public/audio/manifest.json` ships with `"packs": {}` / `"enabled": false` and a clean **Multi-Band Sample Crossfader** ready to load CC0 `.wav`/`.ogg` files (`idle`, `low`, `mid`, `high`, `offThrottle`) if added later — producing **zero broken HTTP fetches or missing-file errors** offline in Capacitor!

### 6.2 Built-in Hybrid Firing-Order DSP Synthesizer
Each of the 6 supercars owns an explicit acoustic profile:
- **Fundamental Firing Frequency:** `f_fire = (RPM / 60) * (cylinders / 2)` (4-stroke: V12 = `6×`, Flat-Plane V8 = `4×`, I6/F6/V6 = `3×` rev frequency; EV = dual-inverter PWM harmonic sweep scaled by vehicle speed).
- **Multi-Layer Signal Chain:**
  1. Crank/firing-order oscillator bank (phase-offset sawtooth/pulse harmonics + sub-octave block rumble + intake turbulence noise).
  2. **On-Throttle vs Off-Throttle Envelope Split:** smooth crossfade between open aggressive bark (higher harmonics, bright formant cutoff) and muffled overrun deceleration growl.
  3. **`WaveShaperNode`** soft-clipping exhaust saturation curve for warm analog bite (not harsh buzzing!).
  4. **2–3 Resonant `BiquadFilterNode`** exhaust pipe formants (shifted gently with RPM & engine archetype).
- **Racing Foley & Zone Ambience:**
  - Gear-shift `~90 ms` ignition cut + car-specific randomized exhaust pops/burbles on lift-off & downshift.
  - Turbo spool whistle (sine/bandpass tracking boost pressure) + BOV flutter on throttle lift (SilkCity GT-R, Gopalpur Spyder, BayStorm Hybrid).
  - Dual-band bandpass noise tire scrub/screech mapped to slip angle & surface texture (asphalt squeal, sand hiss, wet spray).
  - Speed-scaled wind rush + rhythmic **Hirakud/flyover expansion-joint *ba-dum* thumps** + kerb rumble pulse.
  - Doppler-shifted pass-by whoosh & subtle distant Indian auto/bus horn cue on near-miss danger.
  - Procedural zone ambience beds (ocean surf, lakeside breeze, urban night hum, Hirakud roaring spillway).
- **Per-Camera Spatial Mix & Reverb:**
  - Cockpit / Hood: cabin low-pass muffling (`~1.5–2.2 kHz`), gentle sub-bass & transmission whine boost.
  - Chase Near / Far: open bright exhaust + subtle procedural `ConvolverNode` impulse reverb dynamically raised near flyovers/walls/dam.
- **Mixer Controls:** Separate `Master`, `Engine`, `SFX / Traffic`, and `Ambience / Music` sliders + HUD mute button, unlocked cleanly on first user gesture.

---

## 7. Architecture Decisions (ADRs)

1. **ADR-01: Modular Monolith in Vanilla TypeScript + Three.js** (no React/Vue/Redux).
   - *Driver:* 60 FPS mobile WebView budget, 8 GB RAM dev laptop, tiny Capacitor bundle, zero framework reconciler overhead.
   - *Rejected:* React UI overlay (extra bundle & re-render churn for a 60 Hz HUD telemetry bar); Unity/Godot (heavy toolchain, user asked for Vite + TS + Three.js Capacitor repo).
   - *Negative consequence:* UI components write clean DOM/SVG templates directly (mitigated by strict per-screen modules under `src/ui/`).
2. **ADR-02: Arc-Length Spline `(s, d)` Physics & Streaming World** instead of full 3D rigid-body engine (`cannon-es`/`rapier`).
   - *Driver:* Locked 60 FPS mobile WebView, zero floating-point tunneling over 11 km, exact AI racing lines, deterministic Time Trial ghost replay, clean left-hand lane traffic.
   - *Rejected:* `cannon-es` / `rapier` WASM (extra bundle weight, GC/sync complexity, unstable kerb bouncing at 330+ km/h).
   - *Negative consequence:* Vehicles stay constrained to road/shoulder envelope rather than flipping off cliffs into free terrain.
3. **ADR-03: 100% Procedural PBR Assets & Canvas Textures** (zero CDN hotlinks / external HDRIs).
   - *Driver:* Offline reliability inside Capacitor Android WebView, instant build, tiny repo footprint.
   - *Rejected:* Large external GLTF supercar packs & HDRIs (bloats APK, license risk, slow loading).
   - *Negative consequence:* Stylized-realism geometry silhouette ceiling versus artist-sculpted 200k-poly scans; mitigated via multi-part sculpted wedge/fastback hypercar geometry, `clearcoat: 1.0`, cockpit interiors, active aero, and dynamic lighting.
4. **ADR-04: Dual-Mode Audio (Sample-Ready Crossfader + Firing-Order DSP)** over single-loop pitch shifting.
   - *Driver:* Authentic non-fake engine character across 6 distinct engine layouts offline with zero broken fetches.
   - *Rejected:* Single looping oscillator buzz (unacceptable quality); mandatory bundled external MP3/WAV packs (unverified CC0 multi-car availability + large APK).
   - *Negative consequence:* DSP synthesis cannot match studio-recorded real Ferrari/Porsche mics 1:1; sample manifest allows instant upgrade later when user supplies CC0 recordings.
5. **ADR-05: Strict Capacitor-Ready Boundary (No Premature Native Build).**
   - *Driver:* User explicitly deferred APK packaging to GitHub Actions later.
   - *Decision:* `base: './'`, safe-area CSS, `touch-action: none`, `haptics.ts` wrapper dynamically probing optional `window.Capacitor?.Plugins?.Haptics` fallback to `navigator.vibrate`, clean `.gitignore` covering `android/`, `ios/`, `dist/`.

---

## 8. Planned Repository Architecture

```text
src/
  core/        gameLoop.ts, stateMachine.ts, physics.ts, qualityPresets.ts, storage.ts, types.ts
  world/       splineTrack.ts, roadBuilder.ts, biomeManager.ts, skySystem.ts, textures.ts, propInstancer.ts
  zones/       types.ts, registry.ts, berhampur.ts, gopalpur.ts, chilika.ts, bhubaneswar.ts, puriKonark.ts, hirakud.ts
  vehicles/    catalog.ts, supercarBuilder.ts, cockpitBuilder.ts, garageStage.ts, upgrades.ts
  traffic/     aiRivals.ts, trafficPool.ts, trafficBuilder.ts
  cameras/     cameraRig.ts (6 modes + look-back + dynamic FOV + spring-damper shake)
  audio/       audioEngine.ts, sampleLoader.ts, engineSynth.ts, foley.ts, ambience.ts
  modes/       raceManager.ts, grandTour.ts, quickRace.ts, timeTrial.ts, driftAttack.ts, endless.ts
  ui/          titleScreen.ts, mapScreen.ts (interactive Odisha SVG), garageScreen.ts, hud.ts, settingsScreen.ts, resultsScreen.ts, controls.ts
  utils/       math.ts, prng.ts, pool.ts, haptics.ts, dispose.ts
public/
  audio/       manifest.json (CC0 sample pack scaffold, disabled by default)
docs/
  RESEARCH_AND_DESIGN.md
  ARCHITECTURE.md (created during Gate 2–5 as modules solidify)
```

---

## 9. Assumptions Requiring Your Awareness

1. **Hirakud Geographic Continuity:** Zones 1–5 follow real SW → NE coastal Odisha; Zone 6 (Hirakud Dam) uses an arcade Grand Tour transition gantry from Konark to inland Sambalpur while strictly honoring Hirakud's real upstream/downstream dam orientation.
2. **Traffic Flow:** One-way multi-lane expressway traffic biased heavily to the **LEFT** (`-d`) per Indian driving rules, with overtaking on the **RIGHT** (`+d`), maximizing thrilling 300+ km/h flow over frustrating blind head-on crashes.
3. **Odia Text on Boards:** Rendered only if the runtime device actually supports Odia glyphs (verified via canvas pixel check); otherwise cleanly omitted to prevent missing-box tofu artifacts.
4. **Audio Samples:** Built-in firing-order DSP runs out of the box with zero external fetches; `public/audio/manifest.json` stays ready for optional user-supplied CC0 loops later.
5. **Toolchain Check on Install:** Gate 1 installs `three`, `vite`, `typescript`, `@types/three` and verifies compatibility between Vite 8 and TypeScript 7 (or pins TS 5.x if any conflict arises). No Capacitor native packages are installed yet.

---

## 10. Gate 1–5 Execution Roadmap

- **Gate 1 (Next — requires approval):** Scaffold Vite + TS (strict) + Three.js + `base: './'`, core loop/physics accumulator, spline road generator + procedural PBR asphalt/kerb/signage textures, **Zone 1 (Berhampur NH-16)**, **Konark V12** (multi-part PBR + cockpit), 6-camera switcher + look-back, motorsport HUD & touch/keyboard controls. Verify `tsc --noEmit` + `npm run build` + playable race & zero console errors.
- **Gate 2:** All 6 Odisha zones with seamless gantry morphing, signature procedural landmarks (lighthouse rotating beam, Chilika lagoon/boats/birds, Dhauli dome, 16-spoke Konark wheel arches, Hirakud spillway foaming mist), plus interactive Odisha SVG Map screen.
- **Gate 3:** All 6 supercars with distinct sculpted silhouettes, cockpit interiors, active wings, glowing carbon-ceramic brakes, live 3D rotating Garage, paints/calipers/rims/underglow/livery, 6 × 5-level tuning upgrades saved in `localStorage`.
- **Gate 4:** Full AI rival pack + pooled Odisha traffic (autos, city buses, trucks, sedans), all 5 game modes (including Time Trial Ghost replay), dual-mode realistic racing audio engine + mixer.
- **Gate 5:** Mobile touch/wheel/tilt controls polish, Low/Med/High preset verification, memory disposal audit across restarts, grounded `README.md` + `docs/ARCHITECTURE.md` + Capacitor-ready `.gitignore`.
