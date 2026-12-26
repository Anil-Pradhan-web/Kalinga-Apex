# KALINGA APEX — Comprehensive Live Audit Report

> **Audit Method:** Automated headless Chrome Playwright run against `http://127.0.0.1:4173/` (`dist/` build after Gate 4), **37 screenshots** + structured telemetry JSON (`scratch/audit/audit_results.json`) + targeted source-code inspection.  
> **Runtime Stability:** `0` console errors, `0` console warnings, `0` page errors, `0` failed requests (`70–144 FPS` on RTX 2050 headless Chrome).  
> **Note:** No fixes have been applied yet — this report lists every verified bug so we can plan and fix them cleanly in priority order.

---

## P0 — Critical Bugs (Broken Visuals / Input / Usability)

### 1. ALL 6 Supercar Wheels Appear as Solid Flat Discs (Rims, Spokes, Discs & Calipers Hidden)
- **Evidence:** `04_garage_konark_v12.png` through `11_garage_tuning.png`, `18_cam_cinematic.png`.
- **Root Cause:** In [supercarBuilder.ts](file:///c:/Users/ANIL/Desktop/Kalinga%20Apex/src/vehicles/supercarBuilder.ts#L166-L185), `tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24)` is a **solid closed cylinder** whose outer rubber cap sits at `outSign * width * 0.50`, while the merged forged rims (`outerTorus`, spokes) sit at `outSign * width * 0.40–0.43` and brake discs/calipers sit at `outSign * width * 0.22–0.24` **completely inside the opaque tire cap**. Only the tiny lock-nut tip pokes through!
- **Fix Direction:** Build hollow tire ring via `LatheGeometry` (proper sidewall profile + tread + open center hub) OR recess solid inner cylinder only inside inner rim radius, leaving spokes, painted calipers, and glowing carbon-ceramic discs completely visible!

### 2. Floating/Clipped Boxy Car Body Parts (`frontHoodAccent`, `canopy`, `rearHaunch`, `rearArchLip`, `rearButtress`, `intakeScoop`)
- **Evidence:** `01_title.png`, `04`–`10`, `12`–`15`, `19_cam_lookback.png`, `31_spyder_open_top_chase.png`, `33_silkcity_gtr_chase.png`.
- **Root Causes in [supercarBuilder.ts](file:///c:/Users/ANIL/Desktop/Kalinga%20Apex/src/vehicles/supercarBuilder.ts):**
  - **`frontHoodAccent` tilted backwards into the sky** (`rotation.x = +0.24` at line 380 lifts the `-Z` front edge **UP** into mid-air above the nose instead of hugging the sloped hood!). This also causes a huge flat carbon ramp blocking **`15_cam_hood.png`**.
  - **`canopy` (`BoxGeometry`)** at lines 340–350 protrudes forward/upward as a sharp dark brick through the sloped windshield profile across all 5 roofed cars.
  - **`rearHaunch`, `rearArchLip`, `intakeScoop`, `rearButtress`** are un-beveled rectangular planks pasted onto the extruded side profile, reading as blocky armor slabs instead of cohesive hypercar curves.
  - **`liveryStripe`** (`10_garage_customize_spyder.png`) and **`underglow`** (`10`) are mostly buried inside the body / washed out by the bright cyan turntable glow.
  - **AI Rival proxies** (`12_countdown.png`) look like extremely flat rectangular LEGO blocks.
- **Fix Direction:** Rebuild each car body cleanly using smooth multi-station lofted / beveled `ExtrudeGeometry` shapes (or compound `Lathe`/curved wedge shapes with sloped flush glass canopy inset + angled recessed hood vent matching exact profile tangent + curved fender flares + hollow wheel arches).

### 3. Cockpit Camera Broken Across All Cars (`17_cam_cockpit.png`, `32_spyder_cockpit.png`)
- **Evidence:** `17_cam_cockpit.png`, `32_spyder_cockpit.png`.
- **Root Causes in [cockpitBuilder.ts](file:///c:/Users/ANIL/Desktop/Kalinga%20Apex/src/vehicles/cockpitBuilder.ts):**
  - **Steering wheel blocks ~75% of the live digital dash** (`"102"` and `"059"` sliced right behind the rim/hub).
  - **Rear-view mirror floats detached** as an inverted black `T` off to the left (`x = 0`, no upper windshield header!).
  - **Right A-pillar** cuts vertically like a jagged black triangle blade into the sky; **left A-pillar** is missing from view.
  - **Exterior wing mirror** floats disconnected on the right side outside the cabin.
  - On **Gopalpur Spyder** (`32_spyder_cockpit.png`), the flat translucent `windscreen` sheet cuts horizontally across eye height creating a washed-out band.

### 4. 4 of 6 Interactive Odisha SVG Map Pins Are Unclickable
- **Evidence:** `audit_results.json` → `checks.map_pin_clicks`:
  - `berhampur`: **TIMEOUT** — `<path fill="url(#odishaLand)">` intercepts pointer events.
  - `chilika`: **TIMEOUT** — `<path fill="url(#odishaLand)">` intercepts pointer events.
  - `bhubaneswar`: **TIMEOUT** — `<path fill="url(#odishaLand)">` intercepts pointer events.
  - `hirakud`: **TIMEOUT** — `<path fill="url(#odishaLand)">` intercepts pointer events.
  - Only `gopalpur` and `puriKonark` succeeded!
- **Visual Defects in `03_map_modes.png`:**
  - `CHILIKA LAGOON` and `PURI-KONARK` SVG labels collide & overlap.
  - `BAY OF BENGAL` label clips off the right edge (`"BAY OF BEI"`).
  - `BERHAMPUR` and `GOPALPUR` sit crammed closely together.
- **Root Cause:** [mapScreen.ts](file:///c:/Users/ANIL/Desktop/Kalinga%20Apex/src/ui/mapScreen.ts#L74-L93) lacks `pointer-events="none"` on the land/route `<path>` elements and lacks a generous invisible `<circle r="18" fill="transparent" />` hit target inside each `<g class="map-pin">`.

### 5. Severe Mobile Landscape (`844×390`) HUD & Garage Overlaps
- **Evidence:** `34_mobile_landscape_hud.png`, `35_mobile_landscape_garage.png`.
- **HUD (`34`):**
  - Top-center progress pill (`BERHAMPUR NH-16 • ENDLESS 0.05 KM`) **collides underneath the `REAR` button**, clipping `"KM"` in half.
  - Touch buttons (`BRK`, `DRF`, `NOS`, `GAS`) render tiny in desktop-compact size when tested with a fine-pointer window even at phone size (`844×390`), and `BRK` sits right on top of the right car taillight.
- **Garage (`35`):**
  - Right-hand drawer (`top: 56px`) **overlaps directly on top of the green `CREDITS 110,500 CR` pill**.
  - Inside `SPECS`, `0–100 KM/H` bar clips in half above the `MAP` / `RACE NOW` footer (`Handling`/`Drift`/`Nitro` hidden without obvious scroll affordance).
- **Portrait Overlay (`36`):**
  - Semi-transparent background (`rgba(20,30,50,0.96)`) faintly bleeds bright Garage UI underneath — make opaque `#060910`.

---

## P1 — Visual, Environment & Gameplay Defects

### 6. Draw Calls Exceed Medium Preset Budget (`185`) Across All 6 Zones
| View / Zone | `drawCalls` | `triangles` | Budget | Status |
| --- | :---: | :---: | :---: | :---: |
| Title Screen (`01`) | `113` | `102,362` | `185` | OK |
| Garage (`04–09`, 6 cars) | `74–100` | `6,738–7,792` | `185` | OK |
| **Grand Tour Berhampur (`13`, `14`)** | **`250`** | `113,572` | `185` | **OVER (+65)** |
| **Quick Race Berhampur (`22`)** | **`255`** | `113,800` | `185` | **OVER (+70)** |
| **Quick Race Gopalpur (`23`)** | **`245`** | `116,472` | `185` | **OVER (+60)** |
| **Quick Race Chilika (`24`)** | **`244`** | `111,934` | `185` | **OVER (+59)** |
| **Quick Race Bhubaneswar (`25`)** | **`247`** | `109,246` | `185` | **OVER (+62)** |
| **Quick Race Puri–Konark (`26`)** | **`275`** | `121,580` | `185` | **OVER (+90)** |
| **Quick Race Hirakud (`27`)** | **`247`** | `112,056` | `185` | **OVER (+62)** |
| **Endless Berhampur (`30`)** | **`239`** | `112,644` | `185` | **OVER (+54)** |
| Time Trial Gopalpur (`28`) | `135` | `109,680` | `185` | OK |
| Drift Attack Chilika (`29`) | `174` | `107,610` | `185` | OK |

- **Why:** Traffic cars (`4–5` calls × ~18 visible = `~80–90`), AI rivals (`4 × 5 = 20`), Konark arches (`20 × 3 = 60` unmerged!), player car (`~40`), plus road ribbons/poles/landmarks (`~55`).
- **Fix Direction:** Tighten active traffic visible frustum/distance culling (`< 320 m`), merge Konark Sun Wheel arch meshes by material (`20 → 2` draw calls per arch = **-54 calls**!), reduce traffic proxy materials to `2–3` per vehicle, and batch/merge player static body parts by material (`~40 → ~12` draw calls!). This brings **ALL 6 zones under `130–160` draw calls!**

### 7. Hard-Edged Geometric Particles, Square Pixel Stars & Landmark Polish
- **Tire Smoke (`20_race_drift_nitro.png`):** `IcosahedronGeometry(0.28, 0)` renders flat grey octagonal paper confetti instead of soft billowing smoke!
- **Hirakud Spillway Mist (`27_zone_hirakud.png`):** `IcosahedronGeometry(3.2, 0)` renders flat translucent glass hexagons floating above the spillway!
- **Stars (`22`–`26`):** `PointsMaterial` with no circular radial texture renders **giant square white pixels**, AND stars stay visible in bright warm dusk (`22`, `23`) and sunset (`24`)!
- **Gopalpur Lighthouse (`23_zone_gopalpur.png`):** volumetric beam looks like a tiny orange bow-tie/propeller on a skinny pole; needs taller closer tower framing, tapered soft beam gradient, animated wave foam shoreline, and palms.
- **Chilika Lakefront (`24_zone_chilika.png`, `29_mode_driftattack.png`):** Eastern Ghats hills on LEFT look like smooth dark olive bean-blobs; in **`29_mode_driftattack.png`**, a wooden *nauka* boat sits clipped right against the right concrete barrier edge!
- **Bhubaneswar Night (`25_zone_bhubaneswar.png`):** Dhauli Shanti Stupa white dome barely peeks behind right skyline blocks — push closer/higher or clear obstructing building slot + add soft uplight glow cone.
- **Puri–Konark (`26_zone_puri_konark.png`):** Konark Sun Wheel arch silhouette reads AWESOME already! Fix square stars + add moonlit ocean wave foam edge & fuller casuarina depth on left.
- **Flat Horizon Skirts (`01`, `13`, `22–26`):** Empty flat brown/grey terrain strip between road barriers and buildings/trees looks barren.

### 8. HUD Layout, Minimap Distortion & Title Framing
- **Top-center zone progress bar (`12`–`29`):** Wraps awkwardly onto 2 lines (`"COAST"` / `"KM"`). Needs wider flex/min-width + `white-space: nowrap`.
- **Minimap (`12`–`34`):** Non-uniform X vs Z scaling distorts the 11.48 km track into a tight vertical accordion zigzag! Switch to uniform aspect-ratio scaling (or local rolling track-ahead radar centered on player car!).
- **Title Screen (`01_title.png`):** Camera orbits around the front/rear flipped car pointing away from the gorgeous Berhampur gantry/skyline/trees, showing mostly empty orange dusk sky and barrier wall! Frame front-3/4 facing the skyline/gantry!
- **Garage Framing (`04`–`09`):** Car's front nose is clipped behind the right-hand side drawer (`lookAt` offset `+0.55` needs shift to `+1.15` or slightly wider camera distance `6.9`!).
- **Garage `RACE NOW` clarity (`31`):** Entering Garage from Endless Pause keeps mode silently set to `endless` without labeling the button (`RACE NOW` vs `RESUME ENDLESS`).

### 9. Broken Garage `0–100 KM/H` Stat Bar Formula & Minor Debug Bug
- **Evidence:** `04`–`09`:
  - `Konark V12` shows `1.97 s`
  - `SilkCity GT-R`, `Gopalpur Spyder`, `Chilika RS`, `BayStorm Hybrid` **ALL clamp to `1.75 s`** (making GT-R look faster than flagship hypercars!)
  - Meanwhile real in-game acceleration (`13_cam_chase_near_berhampur.png`, `2.6 s` holding W) reached `96 km/h` (~`2.8 s` realistic 0–100!).
- **Debug Handle Bug:** `window.__KALINGA_DEBUG__()` reported static `CAMERA_PRESETS[mode].offset` (`"0.00,2.38,5.55"`) even on `Gopalpur Spyder` / `SilkCity GT-R` instead of `activeSpec.cameraOverrides`!
- **Bumper Camera Clearance (`16_cam_bumper.png`):** `camY: 0.47` when `s: 185` (valid if road slopes slightly below `0` at that point; needs double-check that `camY - roadFloorY >= 0.56` always).
- **Time Trial First-Run Clarity (`28_mode_timetrial.png`):** Ghost car is invisible when no personal best exists yet — show a clear `"RECORDING GHOST"` indicator or ship a target pace ghost!

### 10. Verified Working Systems ✅
- **Zero console errors / zero warnings / zero 404s / zero page errors.**
- **Steering polarity confirmed:** holding `ArrowRight` moved `d` from `-3.82 → -2.73` (RIGHT / `+d`!).
- **Credits, Unlock & Tuning persistence:** `180,000 → 115,000` (unlock Spyder `65k`) → `110,500` (Engine Lv 1 `4.5k`). `localStorage` footprint = `2,376 bytes`!
- **Swap stability:** 7 rapid Garage car swaps caused zero crashes and steady `drawCalls: 98` / `triangles: 6,738` (no geometry pileup!).
- **All 6 zone transitions, mode HUD switches (`6/6`, `TT`, `DRFx1 55.8s`, `x1 24 PT`), Pause, Settings, 4-slider mixer, `REV TEST` button, Portrait overlay** function cleanly.
- **Audio listening note:** Automated headless audit cannot judge speaker fidelity subjectively; user audio feedback should be paired during our next fix pass (`evQuad`, `v12`, `i6Turbo`, `v8FlatPlane`, `flat6`, `v6Hybrid`).

---

## Recommended Fix Plan (Step-by-Step)
1. **Fix Pass 1 (Car Geometry & Cockpits — P0):** Rebuild all 6 supercars with hollow tires + visible forged rims/calipers/discs, smooth flush sloped canopies, corrected hood-vent pitch, sculpted non-boxy haunches/intakes, visible livery stripe & underglow, polished AI proxies, and completely fix RHD Cockpit framing (clear digital dash, anchored A-pillars/mirror, clean Spyder windscreen).
2. **Fix Pass 2 (Map Pins, Mobile UI & HUD — P0):** Fix SVG pin pointer-events + hit circles + overlapping labels + clipped Bay of Bengal; fix `844×390` mobile landscape HUD & Garage overlaps; widen top-center zone bar; fix uniform/rolling minimap; fix Title framing & Garage camera framing; fix opaque portrait overlay.
3. **Fix Pass 3 (Particles, Stars, Zone Landmarks & Physics Stats — P1):** Replace polygonal smoke/mist with soft radial alpha sprites; make stars circular & night-only; fix Gopalpur lighthouse beam + waves, Chilika mountain ridges + boat clearance, Bhubaneswar Dhauli sightline, Puri–Konark ocean surf; fix `computeDisplayStats()` real `0–100` math + Time Trial ghost indicator + `cameraRig.getDebugInfo()` overrides.
4. **Fix Pass 4 (Performance & Draw-Call Budget — P1):** Merge Konark Sun Wheel arches (`60 → 6` calls), merge player static body parts by material (`~40 → ~12`), tighten traffic render distance (`< 320 m`), split `three` chunk via `rolldownOptions`, verify **ALL 6 zones `< 160` draw calls** in a fresh Playwright rerun!

---

## Additional Findings from Live `/browser` Chrome DevTools Audit

1. **Title & Settings Polish:**
   - Dev labels exposed (`"GATE 4 • 5 MODES, AI RIVALS & AUDIO"`, `"Capacitor-Ready • Offline Procedural PBR"`).
   - `GARAGE` button orphans onto a second row; `ENDLESS` overlaps the car's left rear fender at `1280×720`; route subtitle wraps mid-arrow; bottom key hints lose contrast over white start line.
   - Settings sliders use unstyled native Chrome blue with no percentage values and an unwanted white native scrollbar.
2. **Map Metadata & Distance Bugs:**
   - **Grand Tour** shows Zone 1 Berhampur's `GOLD TARGET: 00:25.00` for an 11.3 km race!
   - **Drift Attack** shows a time target (`00:27.60`) instead of a drift-point target.
   - **Endless Highway** shows `GOLD TARGET: 00:27.60` alongside `∞ LOOP`.
   - Distance mismatch: Map card = `11.3 km`, HUD = `11.39 KM`, `debug.trackKm` = `11.48 km`.
   - Clicking pin centers works on desktop mouse, **but** hit-test circles are only `14px` diameter (`r="6.5"` — too small for mobile touch) and Playwright hit interception confirms `ODISHA_SILHOUETTE_PATH` needs `pointer-events="none"` + larger `r="18"` transparent hit circles.
   - `BAY OF BENGAL` clipped (`"BAY OF BEN"`) and `CHILIKA LAGOON` overlaps `PURI-KONARK` (`2×8px` overlap).
3. **Additional Car & Garage Findings:**
   - *SilkCity GT-R*: front wheel clips boxy fender top; badge reads `I6TURBO`.
   - *Gopalpur Spyder*: missing visible headlights/grille/windshield glass; badge reads `V8FLATPLANE`.
   - *Chilika RS*: taillights nearly buried inside extrusion.
   - *Utkal Apex EV* (`160,000 CR` flagship!): `0–100: 2.39 s` — slower than every gas car (`1.75–1.97 s` clamped)!
   - No purchase confirmation for 65k–160k CR unlocks, no `+delta` preview on tuning buttons, no visible `"LOCKED"` badge, no `"Drag to rotate"` hint.
   - `Garage` entered from Endless Pause silently stays on Endless with generic `"RACE NOW"` label.
4. **Gameplay, Camera, Collision & VFX Findings:**
   - **Guardrail clipping:** player car visibly slices inside concrete barriers at `d = ±8.89` (physics wall offset slightly too wide vs barrier mesh!).
   - **Road seam/z-fighting:** dark horizontal seam ticks across asphalt & orange z-fighting flicker along asphalt/sand seam in Bumper cam.
   - **Nitro flames:** 4 rigid pale-blue/grey low-poly cones sticking out like icicles instead of glowing plasma jets.
   - **Smoke triggered straight-line:** hexagonal drift/dust puffs occasionally emit driving straight at 74 km/h on Puri–Konark.
   - **Traffic polish:** trucks spawn bunched in convoys; auto-rickshaws have floating flat roof planks without A-pillars; AI rivals look like 2-box bricks.
   - **Cinematic Orbit:** zero collision avoidance (clips straight through traffic truck box & outside concrete barrier wall).
   - **Look-Back (`B`):** ignored inside `cinematic` mode; `REAR` button lacks active visual highlight when held; synthetic `pointerdown` without active pointer ID threw `NotFoundError` on `setPointerCapture` (add `try/catch` guard!).
   - **Desktop touch buttons:** always visible on non-touch `1280×720` desktop (add optional toggle / auto-hide cleanly on fine-pointer desktop!).
   - **Endless selected zone ignored:** picking a zone on the Map in Endless mode still spawns in `berhampur` (`s = 18`).
   - **Drift Attack HUD:** no persistent total drift score readout between combos.
   - **Time Trial HUD:** no target medal time/live delta indicator on first run.
   - **Real FPS under load (Chrome DevTools live):** **`24–46 FPS`** (dipped to `24–28 FPS` during drift/traffic/Hirakud) with **`243–279` draw calls** (Puri–Konark peak **`279`**, +51% over `185` budget!).
   - **Mobile `844×390` DPR-2 resize quirk:** Title screen briefly zoomed/clipped before settling.
