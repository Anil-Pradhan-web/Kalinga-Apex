import type { GameModeId, ZoneId } from '../core/types';
import type { ZoneBoundary } from '../world/splineTrack';
import { GAME_MODES, getTimeTrialMedals } from '../modes/modeConfig';
import { formatRaceTime } from '../utils/math';

export interface MapScreenCallbacks {
  onLaunch(mode: GameModeId, zoneId: ZoneId): void;
  onOpenGarage(): void;
  onClose(): void;
}

const ODISHA_SILHOUETTE_PATH =
  'M138,318 L156,282 L176,262 L182,226 L160,188 L150,152 L174,118 L208,96 L248,68 L302,60 L358,48 L412,68 L442,110 L460,150 L452,188 L434,214 L412,240 L382,256 L354,264 L334,282 L298,302 L262,312 L222,308 L184,322 Z';

// Adjusted visual pin coordinates so adjacent coastal pins (Berhampur / Gopalpur / Chilika / Puri-Konark) never crowd
const MAP_PIN_DISPLAY: Record<ZoneId, { cx: number; cy: number; lx: number; ly: number; anchor: 'start' | 'middle' | 'end' }> = {
  berhampur: { cx: 238, cy: 282, lx: 224, ly: 298, anchor: 'end' },
  gopalpur: { cx: 282, cy: 300, lx: 286, ly: 320, anchor: 'middle' },
  chilika: { cx: 326, cy: 262, lx: 312, ly: 248, anchor: 'end' },
  bhubaneswar: { cx: 358, cy: 198, lx: 344, ly: 184, anchor: 'end' },
  puriKonark: { cx: 404, cy: 234, lx: 416, ly: 254, anchor: 'start' },
  hirakud: { cx: 194, cy: 132, lx: 194, ly: 112, anchor: 'middle' },
};

export function createOdishaMapOverlay(
  boundaries: readonly ZoneBoundary[],
  totalRaceableM: number,
  bestTimes: Record<string, number>,
  modeRecords: Record<string, number>,
  initialMode: GameModeId,
  initialZoneId: ZoneId,
  callbacks: MapScreenCallbacks
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop map-backdrop';

  let selectedId: ZoneId = initialZoneId;
  let selectedMode: GameModeId = initialMode;
  const totalKmStr = (totalRaceableM / 1000).toFixed(2);
  const grandTourGoldSec = boundaries.reduce(
    (sum, b) => sum + getTimeTrialMedals(b.zone.id, b.endS - b.startS).goldSec,
    0
  );

  const routePath = boundaries
    .map((b, idx) => {
      const p = MAP_PIN_DISPLAY[b.zone.id];
      return `${idx === 0 ? 'M' : 'L'}${p.cx},${p.cy}`;
    })
    .join(' ');

  const render = (): void => {
    const selectedBoundary = boundaries.find((b) => b.zone.id === selectedId) ?? boundaries[0];
    const selected = selectedBoundary.zone;
    const zoneLenM = Math.max(200, selectedBoundary.endS - selectedBoundary.startS);
    const modeMeta = GAME_MODES.find((m) => m.id === selectedMode) ?? GAME_MODES[0];

    const bestKey = selectedMode === 'grandTour' ? 'grand_tour' : `${selectedMode}_${selected.id}`;
    const bestTime = bestTimes[bestKey];
    const medals = getTimeTrialMedals(selected.id, zoneLenM);
    const driftBest = modeRecords[`drift_${selected.id}`];
    const endlessBest = modeRecords['endless'];

    let distLabel = `${(zoneLenM / 1000).toFixed(2)} KM`;
    let bestLabel = typeof bestTime === 'number' ? formatRaceTime(bestTime) : '--:--.--';
    let targetTitle = 'Gold Target';
    let targetVal = formatRaceTime(medals.goldSec);

    if (selectedMode === 'grandTour') {
      distLabel = `${totalKmStr} KM`;
      targetVal = formatRaceTime(grandTourGoldSec);
    } else if (selectedMode === 'driftAttack') {
      bestLabel = typeof driftBest === 'number' ? `${driftBest.toLocaleString('en-US')} PT` : '0 PT';
      targetTitle = 'Gold Drift';
      targetVal = `${Math.round(zoneLenM * 1.4).toLocaleString('en-US')} PT`;
    } else if (selectedMode === 'endless') {
      distLabel = '∞ LOOP';
      bestLabel = typeof endlessBest === 'number' ? `${endlessBest.toLocaleString('en-US')} PT` : '0 PT';
      targetTitle = 'Format';
      targetVal = 'HIGH SCORE';
    }

    backdrop.innerHTML = `
      <div class="map-card">
        <div class="modal-header">
          <div>
            <h2>Odisha Modes &amp; Map</h2>
            <p class="map-sub">${modeMeta.description}</p>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn-secondary" data-act="garage">GARAGE</button>
            <button type="button" class="btn-secondary" data-act="close">BACK</button>
          </div>
        </div>

        <div class="mode-strip">
          ${GAME_MODES.map(
            (m) =>
              `<button type="button" class="pill-btn ${m.id === selectedMode ? 'active' : ''}" data-mode="${m.id}">${m.label.toUpperCase()}</button>`
          ).join('')}
        </div>

        <div class="map-layout">
          <div class="map-svg-wrap">
            <svg viewBox="96 24 440 326" class="odisha-svg" role="img" aria-label="Interactive Odisha 6-zone racing map">
              <defs>
                <linearGradient id="odishaLand" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#17243e" />
                  <stop offset="100%" stop-color="#0d1527" />
                </linearGradient>
                <filter id="pinGlow" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <path d="${ODISHA_SILHOUETTE_PATH}" fill="url(#odishaLand)" stroke="rgba(45, 226, 255, 0.42)" stroke-width="2.5" pointer-events="none" />
              <text x="412" y="316" fill="rgba(45,226,255,0.48)" font-size="11.5" font-weight="700" letter-spacing="1.6" pointer-events="none">BAY OF BENGAL</text>
              <path d="${routePath}" fill="none" stroke="rgba(255,156,42,0.26)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" pointer-events="none" />
              <path d="${routePath}" fill="none" stroke="#ff9c2a" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" class="route-pulse" filter="url(#pinGlow)" pointer-events="none" />

              ${boundaries
                .map((b) => {
                  const z = b.zone;
                  const isSel = z.id === selected.id;
                  const p = MAP_PIN_DISPLAY[z.id];
                  return `
                    <g class="map-pin ${isSel ? 'selected' : ''}" data-zone="${z.id}" tabindex="0" role="button" aria-label="Zone ${z.order}: ${z.name}">
                      <circle cx="${p.cx}" cy="${p.cy}" r="18" fill="transparent" />
                      ${isSel ? `<circle cx="${p.cx}" cy="${p.cy}" r="14" fill="none" stroke="#2de2ff" stroke-width="2" class="pin-ring" pointer-events="none" />` : ''}
                      <circle cx="${p.cx}" cy="${p.cy}" r="${isSel ? 8.5 : 7}" fill="${isSel ? '#2de2ff' : '#ff9c2a'}" stroke="#0b0f18" stroke-width="2" filter="url(#pinGlow)" pointer-events="none" />
                      <text x="${p.cx}" y="${p.cy + 3}" text-anchor="middle" fill="#070b14" font-size="8.5" font-weight="900" pointer-events="none">${z.order}</text>
                    </g>
                  `;
                })
                .join('')}
              <g pointer-events="none">
                ${boundaries
                  .map((b) => {
                    const z = b.zone;
                    const isSel = z.id === selected.id;
                    const p = MAP_PIN_DISPLAY[z.id];
                    return `<text x="${p.lx}" y="${p.ly}" text-anchor="${p.anchor}" fill="${isSel ? '#2de2ff' : '#e8eef7'}" font-size="9.5" font-weight="800">${z.shortName.toUpperCase()}</text>`;
                  })
                  .join('')}
              </g>
            </svg>
          </div>

          <div class="map-detail">
            <div class="title-badge">ZONE ${selected.order} / ${boundaries.length} • ${selected.timeOfDayLabel.toUpperCase()}</div>
            <h3>${selectedMode === 'grandTour' ? `Grand Tour (${totalKmStr} km)` : selected.name}</h3>
            <p class="map-region">${selected.regionLabel}</p>

            <div class="map-stats">
              <div><span>Distance</span><strong>${distLabel}</strong></div>
              <div><span>Best</span><strong>${bestLabel}</strong></div>
              <div><span>${targetTitle}</span><strong>${targetVal}</strong></div>
            </div>

            <div class="map-zone-list">
              ${boundaries
                .map(
                  (b) => `
                  <button type="button" class="pill-btn map-chip ${b.zone.id === selected.id ? 'active' : ''}" data-chip="${b.zone.id}">
                    ${b.zone.order}. ${b.zone.shortName}
                  </button>`
                )
                .join('')}
            </div>

            <div class="map-actions">
              <button type="button" class="btn-primary" data-act="launch">
                ${selectedMode === 'endless' ? `START FROM ${selected.shortName.toUpperCase()}` : `START ${modeMeta.label.toUpperCase()}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('[data-act="close"]')?.addEventListener('click', callbacks.onClose);
    backdrop.querySelector('[data-act="garage"]')?.addEventListener('click', callbacks.onOpenGarage);
    backdrop.querySelector('[data-act="launch"]')?.addEventListener('click', () => {
      const startZone = selectedMode === 'grandTour' ? boundaries[0].zone.id : selected.id;
      callbacks.onLaunch(selectedMode, startZone);
    });
    backdrop.querySelectorAll('[data-mode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        selectedMode = (btn as HTMLElement).dataset.mode as GameModeId;
        render();
      })
    );
    backdrop.querySelectorAll('[data-zone]').forEach((node) =>
      node.addEventListener('click', () => {
        selectedId = (node as HTMLElement).dataset.zone as ZoneId;
        render();
      })
    );
    backdrop.querySelectorAll('[data-chip]').forEach((btn) =>
      btn.addEventListener('click', () => {
        selectedId = (btn as HTMLElement).dataset.chip as ZoneId;
        render();
      })
    );
  };

  render();
  return backdrop;
}
