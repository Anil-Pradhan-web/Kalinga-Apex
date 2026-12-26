# KALINGA APEX: Odisha Grand Tour

A flagship mobile-first 3D racing game celebrating the highways and coastlines of Odisha — built with **TypeScript (strict)**, **Three.js**, and **Vite**, and structured to be packaged cleanly as a Capacitor Android APK via GitHub Actions.

**Developed by:** **Anil Pradhan** — Software Engineer

---

## Key Features
- **2-Stage Branded Launch Splash:** Opens with an animated Konark-inspired Kalinga Apex emblem, crossfades to the developer spotlight card featuring Anil Pradhan (`public/Anil_Profile.jpeg`), and transitions seamlessly to the live 3D Title screen (tap/click/Space to skip, or tap **`by Anil Pradhan`** on the Title screen to replay anytime).
- **6-Zone Connected Odisha Grand Map (~11.48 km, zero loading screens):**
  1. **Berhampur NH-16** — warm dusk expressway, Silk City overhead gantries, flyover corridor
  2. **Gopalpur-on-Sea Beach** — golden sunset coast, Bay of Bengal surf, rotating lighthouse beam
  3. **Chilika Lakefront** — pink-violet horizon, Eastern Ghats foothills, brackish lagoon, *nauka* boats, gliding birds
  4. **Bhubaneswar Night Circuit** — neon urban elevated highway, wet specular asphalt, grounded **Dhauli Shanti Stupa** (flat-topped hill, 4 Buddha niches, 5 *chhatri* discs, 18-step staircase, 8 guarding lions)
  5. **Puri–Konark Marine Drive** — starry casuarina corridor, 16-spoke Konark Sun Wheel checkpoint arches
  6. **Hirakud Dam Finale** — electric-blue misty dawn deck, calm reservoir, foaming spillway spray, expansion-joint audio bumps
- **6 Sculpted Supercars & Live 3D Garage:** *Konark V12*, *SilkCity GT-R*, *Gopalpur Spyder* (open-top), *Chilika RS*, *BayStorm Hybrid*, and *Utkal Apex EV* — each with distinct extruded bodywork, RHD cockpit + live digital dash, active airbrake wing, glowing carbon-ceramic discs, customization (paint/finish/calipers/rims/stripe/underglow), and 6×5 performance upgrades saved in `localStorage`.
- **5 Game Modes:** Grand Tour, Zone Quick Race, Time Trial (with Bronze/Silver/Gold medals & cyan Ghost replay), Drift Attack, and Endless Highway Cut-Up.
- **On-Foot Explorer Mode:** Slow down below 42 km/h and press **`F`** (or tap **`EXIT`**) to step out onto the road, beach, or hill — **drag/swipe directly on the screen** (mouse or mobile touch) to orbit 360° and tilt up/down, or use `Q`/`E`.
- **6 Racing Cameras + Look-Back:** Chase Near, Chase Far, Hood, Bumper, Cockpit (RHD), and Orbit Cam (`C`), plus instant Rear View (`B` / `REAR`), dynamic FOV, acceleration pullback, brake dive, and corner roll banking.
- **Dual-Mode Hybrid Racing Audio:** 6 distinct engine profiles synthesized with firing-order harmonics, combustion jitter, turbo spool/BOV, exhaust pops, surface-mapped tire screech, wind, Doppler pass-bys, zone ambience beds, and cabin vs chase spatial mix — plus optional CC0 real loop loading via `public/audio/manifest.json`.
- **Odisha Left-Hand Traffic & AI Rivals:** Pooled yellow-black/EV auto-rickshaws, CRUT-style urban buses, cargo trucks, sedans, and 5 competitive AI supercar rivals with slipstream drafting and near-miss combos.

---

## Controls
- **Mobile Landscape:**
  - 3 selectable layouts in Settings: **Touch Buttons** (`◀` `▶` + `BRK` `DRF` `NOS` `GAS`), **Virtual Wheel**, and **Tilt / Gyroscope** (with `ZERO` calibration and permission fallback notice).
  - **On-foot mode:** Reuse `GAS`/`BRK`/`◀`/`▶` to walk, `DRF` to sprint, and **swipe/drag anywhere on the 3D scene** to rotate & tilt the camera.
- **PC Keyboard:** `WASD` / `Arrows` Drive · `Shift` Drift/Sprint · `Space` Nitro · `C` Cycle Camera · `B` Rear View · `Q`/`E` Manual Gear (or Look on foot) · `F` Exit/Enter Car · `P`/`Esc` Pause · `R` Restart.

---

## Local Development
```bash
npm install
npm run dev
```

### Production Build & Typecheck
```bash
npm run build
npm run preview
```
Outputs to `dist/` with `base: './'` and a split `three-vendor` chunk.

### Verified Toolchain
- `three`: `0.188.0` (`@types/three`: `0.188.0`)
- `vite`: `8.4.6`
- `typescript`: `7.1.2`

---

## Capacitor Android Packaging (GitHub Actions Cloud Build)
This repo includes `capacitor.config.ts`, `scripts/configure-android.mjs`, pre-generated Konark-inspired launcher icons (`resources/android/`), and `.github/workflows/build-android.yml` (`android/` stays excluded via `.gitignore` and is generated fresh in CI).

- **Verified Capacitor toolchain:** `@capacitor/core@9.2.1`, `@capacitor/android@9.2.1`, `@capacitor/cli@9.2.1` (Node 24, Java 21, Gradle 9.8.2, `compileSdkVersion = 37`, `minSdkVersion = 26`).
- Every push to `main` (or manual **Actions → Build Android APK → Run workflow**) builds `dist/`, generates & patches Android (`sensorLandscape`, `#070b14` dark splash/icon background, launcher icons), compiles `app-debug.apk`, and uploads it as the **`Kalinga-Apex-debug-apk`** artifact.

### Local Packaging (Optional)
```bash
npm run build
npx cap add android
node scripts/configure-android.mjs
npx cap sync android
```

---

## Architecture & Docs
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — module map, invariants, persistence schema, and Capacitor readiness.
- [docs/RESEARCH_AND_DESIGN.md](docs/RESEARCH_AND_DESIGN.md) — Odisha geography, road conventions, rendering budget, physics, and audio DSP design.

---

## Honest Limitations & Notes
- Audio defaults to the built-in procedural hybrid DSP synthesizer (`public/audio/manifest.json` disabled by default) so offline builds have zero missing-asset errors; real CC0 engine loops can be dropped in later without code changes.
- Automated verification runs in headless Chromium (Playwright), so subjective real-time listening across all 6 audio profiles, tactile suspension/backfire feel, real gyroscope tilt steering, and physical mid-range Android WebView FPS still require on-device testing after Capacitor packaging.
