# Custom Engine Audio Packs (Optional CC0 Sample Crossfader)

By default, **KALINGA APEX** runs its built-in warm band-limited firing-order DSP synthesizer offline with zero external fetches (`"enabled": false` in `manifest.json`).

To upgrade any car to real recorded CC0/royalty-free seamless RPM loops with **zero code changes**:

1. Create a folder matching the car ID under `public/audio/`, for example:
   `public/audio/konark-v12/`
2. Drop seamlessly looped `.ogg` (preferred for Android APK size) or `.wav` recordings using these exact filenames:
   - `idle.ogg` — steady idle (~1,000–1,400 RPM)
   - `low.ogg` — steady light/low load (~2,800–3,600 RPM)
   - `mid.ogg` — steady mid-range load (~5,200–6,400 RPM)
   - `high.ogg` — full-song upper RPM (~7,800–8,800 RPM)
   - `off.ogg` — off-throttle deceleration overrun (~4,500–5,500 RPM)
3. Update `public/audio/manifest.json`:
   - Set `"enabled": true`.
   - Adjust each band's `baseRpm` to match the true RPM of your recording so pitch shifting aligns seamlessly.
4. Rebuild (`npm run build`). If any file is missing, `sampleLoader.ts` gracefully falls back to the built-in DSP synthesizer with zero crashes.

**Tips for clean Android playback:**
- Keep each loop `1.5–3.5 s`, mono, normalized to `-6 dBFS`, crossfaded at zero-crossings to prevent clicks.
- Verify the license of every downloaded clip (CC0 / Public Domain recommended).
