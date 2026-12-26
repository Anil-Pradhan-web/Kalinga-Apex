import type {
  CarCustomization,
  CarSpec,
  PaintFinish,
  RimStyle,
  StoredSettings,
  UpgradeCategory,
} from '../core/types';
import { getCarCustomization, getCarUpgrades, getTotalUpgradeTier } from '../core/storage';
import {
  applyUpgradesToSpec,
  computeDisplayStats,
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  UPGRADE_CATEGORIES,
} from '../vehicles/upgrades';

const PAINT_SWATCHES: readonly { hex: number; name: string }[] = [
  { hex: 0xd93829, name: 'Kalinga Red' },
  { hex: 0x1e63d6, name: 'Bayside Blue' },
  { hex: 0xf09a1e, name: 'Sunset Gold' },
  { hex: 0x1cb89a, name: 'Chilika Teal' },
  { hex: 0xcbd6e8, name: 'Pearl Silver' },
  { hex: 0x202736, name: 'Stealth Obsidian' },
  { hex: 0x7c3aed, name: 'Night Violet' },
  { hex: 0xf4f7fb, name: 'Arctic White' },
];

const CALIPER_SWATCHES: readonly number[] = [0xffb300, 0xff3b5c, 0x2de2ff, 0x2fe085, 0x1e2430, 0xf4f7fb];

const UNDERGLOW_SWATCHES: readonly number[] = [0x2de2ff, 0xff9c2a, 0xff3dc8, 0x2fe085, 0xff3b5c];

const SOUND_BADGE_LABELS: Record<CarSpec['soundProfile'], string> = {
  v12: 'V12 NA',
  i6Turbo: 'I6 TURBO',
  v8FlatPlane: 'V8 FLAT-PLANE',
  flat6: 'FLAT-6',
  v6Hybrid: 'V6 HYBRID',
  evQuad: 'QUAD EV',
};

const COMPACT_NAMES: Record<string, string> = {
  'konark-v12': 'Konark',
  'silkcity-gtr': 'GT-R',
  'gopalpur-spyder': 'Spyder',
  'chilika-rs': 'Chilika',
  'baystorm-hybrid': 'BayStorm',
  'utkal-ev': 'Apex EV',
};

export interface GarageCallbacks {
  onPreviewCar(spec: CarSpec, customization: CarCustomization): void;
  onUnlockCar(carId: string, price: number): boolean;
  onSelectActiveCar(carId: string): void;
  onSaveSettings(): void;
  onRaceNow(): void;
  onOpenMap(): void;
  onClose(): void;
}

export function createGarageOverlay(
  catalog: readonly CarSpec[],
  settings: StoredSettings,
  raceCtaLabel: string,
  callbacks: GarageCallbacks
): { root: HTMLElement; dragZone: HTMLElement } {
  const root = document.createElement('div');
  root.className = 'garage-overlay';

  const dragZone = document.createElement('div');
  dragZone.className = 'garage-drag-zone';
  dragZone.setAttribute('aria-label', 'Drag to rotate 3D car');

  const dragHint = document.createElement('div');
  dragHint.className = 'garage-drag-hint';
  dragHint.textContent = 'Drag to rotate • Scroll / Pinch to zoom';

  const panel = document.createElement('aside');
  panel.className = 'garage-panel';

  const topBar = document.createElement('div');
  topBar.className = 'garage-top-bar';

  let viewedCarId = settings.activeCarId;
  let activeTab: 'specs' | 'customize' | 'tuning' = 'specs';
  let pendingUnlockId: string | null = null;

  const getViewedSpec = (): CarSpec => catalog.find((c) => c.id === viewedCarId) ?? catalog[0];

  const notifyPreview = (): void => {
    const spec = getViewedSpec();
    callbacks.onPreviewCar(spec, getCarCustomization(settings, spec));
  };

  const formatCr = (amount: number): string => `${amount.toLocaleString('en-US')} CR`;

  const renderTopBar = (): void => {
    topBar.innerHTML = `
      <div class="garage-brand">
        <button type="button" class="btn-secondary" data-act="back">BACK</button>
        <div class="garage-title">
          <span class="title-badge">3D SHOWROOM</span>
          <strong>GARAGE</strong>
        </div>
      </div>
      <div class="garage-credits-pill">
        <span>CREDITS</span>
        <strong>${formatCr(settings.credits)}</strong>
      </div>
    `;
    topBar.querySelector('[data-act="back"]')?.addEventListener('click', callbacks.onClose);
  };

  const renderPanel = (): void => {
    const baseSpec = getViewedSpec();
    const isUnlocked = settings.unlockedCarIds.includes(baseSpec.id);
    const isActive = settings.activeCarId === baseSpec.id;
    const custom = getCarCustomization(settings, baseSpec);
    const upgrades = getCarUpgrades(settings, baseSpec.id);
    const tunedSpec = applyUpgradesToSpec(baseSpec, upgrades);
    const stats = computeDisplayStats(tunedSpec);
    const totalTier = getTotalUpgradeTier(upgrades);

    const carChips = catalog
      .map((c) => {
        const unlocked = settings.unlockedCarIds.includes(c.id);
        const sel = c.id === baseSpec.id;
        const eq = c.id === settings.activeCarId;
        const shortLabel = COMPACT_NAMES[c.id] ?? c.name;
        return `
          <button type="button" class="garage-car-chip ${sel ? 'selected' : ''} ${eq ? 'equipped' : ''}" data-car="${c.id}">
            <span class="chip-name"><span class="name-full">${c.name}</span><span class="name-short">${shortLabel}</span></span>
            <small>${eq ? 'ACTIVE' : unlocked ? SOUND_BADGE_LABELS[c.soundProfile] : `LOCKED • ${Math.round(c.unlockPrice / 1000)}K`}</small>
          </button>
        `;
      })
      .join('');

    let tabBody = '';
    if (activeTab === 'specs') {
      tabBody = `
        <div class="garage-car-header">
          <div>
            <h3>${baseSpec.name}</h3>
            <p>${baseSpec.tagline}</p>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <span class="title-badge">${baseSpec.engineLayout}</span>
            ${!isUnlocked ? '<span class="title-badge locked-badge">LOCKED</span>' : ''}
          </div>
        </div>
        <div class="garage-stat-list">
          ${renderStatBar('Top Speed', stats.topSpeed, `${Math.round(tunedSpec.maxSpeedKmh)} KM/H`)}
          ${renderStatBar('0–100 KM/H', stats.acceleration, `${stats.zeroToHundredSec.toFixed(2)} s`)}
          ${renderStatBar('Handling', stats.handling, `${stats.handling}`)}
          ${renderStatBar('Drift', stats.drift, `${stats.drift}`)}
          ${renderStatBar('Nitro', stats.nitro, `${stats.nitro}`)}
        </div>
        <div class="garage-meta-row">
          <span>Mass: <strong>${tunedSpec.massKg} kg</strong></span>
          <span>Gears: <strong>${baseSpec.isElectric ? '1-Spd EV' : `${tunedSpec.gearRatios.length}-Spd`}</strong></span>
          <span>Tier: <strong>+${totalTier}/30</strong></span>
        </div>
      `;
    } else if (activeTab === 'customize') {
      tabBody = `
        <div class="custom-section">
          <span class="custom-label">Paint Color</span>
          <div class="swatch-row">
            ${PAINT_SWATCHES.map(
              (sw) =>
                `<button type="button" class="color-swatch ${custom.paintHex === sw.hex ? 'active' : ''}" style="background:#${sw.hex.toString(16).padStart(6, '0')}" title="${sw.name}" data-paint="${sw.hex}"></button>`
            ).join('')}
          </div>
        </div>
        <div class="custom-section">
          <span class="custom-label">Finish</span>
          <div class="setting-pills">
            ${(['gloss', 'satin', 'matte'] as PaintFinish[])
              .map(
                (f) =>
                  `<button type="button" class="pill-btn ${custom.finish === f ? 'active' : ''}" data-finish="${f}">${f.toUpperCase()}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="custom-section">
          <span class="custom-label">Forged Rims</span>
          <div class="setting-pills">
            ${([
              ['forged10', '10-SPOKE'],
              ['meshY', 'Y-MESH'],
              ['aeroBlade', 'AERO'],
            ] as const)
              .map(
                ([id, label]) =>
                  `<button type="button" class="pill-btn ${custom.rimStyle === id ? 'active' : ''}" data-rim="${id}">${label}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="custom-section">
          <span class="custom-label">Brake Calipers</span>
          <div class="swatch-row">
            ${CALIPER_SWATCHES.map(
              (hex) =>
                `<button type="button" class="color-swatch sm ${custom.caliperHex === hex ? 'active' : ''}" style="background:#${hex.toString(16).padStart(6, '0')}" data-caliper="${hex}"></button>`
            ).join('')}
          </div>
        </div>
        <div class="custom-section row-inline">
          <button type="button" class="pill-btn ${custom.liveryStripe ? 'active' : ''}" data-toggle="stripe">STRIPE ${custom.liveryStripe ? 'ON' : 'OFF'}</button>
          <button type="button" class="pill-btn ${custom.underglow ? 'active' : ''}" data-toggle="underglow">GLOW ${custom.underglow ? 'ON' : 'OFF'}</button>
        </div>
        ${
          custom.underglow
            ? `<div class="swatch-row">${UNDERGLOW_SWATCHES.map(
                (hex) =>
                  `<button type="button" class="color-swatch sm ${custom.underglowHex === hex ? 'active' : ''}" style="background:#${hex.toString(16).padStart(6, '0')}" data-glow="${hex}"></button>`
              ).join('')}</div>`
            : ''
        }
      `;
    } else {
      tabBody = `
        <div class="upgrade-list">
          ${UPGRADE_CATEGORIES.map((cat) => {
            const level = upgrades[cat.id];
            const cost = getUpgradeCost(cat.id, level);
            const canBuy = isUnlocked && cost !== null && settings.credits >= cost;
            const label = baseSpec.isElectric && cat.evLabel ? cat.evLabel : cat.label;
            let deltaHint = '';
            if (cost !== null) {
              const nextUp = { ...upgrades, [cat.id]: level + 1 };
              const nextStats = computeDisplayStats(applyUpgradesToSpec(baseSpec, nextUp));
              const dSpd = Math.round(
                applyUpgradesToSpec(baseSpec, nextUp).maxSpeedKmh - tunedSpec.maxSpeedKmh
              );
              const dAcc = Number((stats.zeroToHundredSec - nextStats.zeroToHundredSec).toFixed(2));
              const dHnd = nextStats.handling - stats.handling;
              const dNit = nextStats.nitro - stats.nitro;
              if (dSpd > 0) deltaHint = `+${dSpd} KM/H`;
              else if (dAcc >= 0.01) deltaHint = `-${dAcc.toFixed(2)}s 0–100`;
              else if (dHnd > 0) deltaHint = `+${dHnd} HND`;
              else if (dNit > 0) deltaHint = `+${dNit} NOS`;
            }
            const pips = Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) =>
              `<span class="upg-pip ${i < level ? 'filled' : ''}"></span>`
            ).join('');
            return `
              <div class="upgrade-row">
                <div>
                  <strong>${label} ${deltaHint ? `<em class="upg-delta">${deltaHint}</em>` : ''}</strong>
                  <small>${cat.desc}</small>
                  <div class="upg-pips">${pips}</div>
                </div>
                <button type="button" class="pill-btn ${canBuy ? 'active' : ''}" data-upgrade="${cat.id}" ${!canBuy ? 'disabled' : ''}>
                  ${cost === null ? 'MAX' : formatCr(cost)}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    const isConfirming = pendingUnlockId === baseSpec.id;
    const actionHtml = !isUnlocked
      ? `<button type="button" class="btn-primary garage-cta ${isConfirming ? 'confirm-pulse' : ''}" data-act="unlock" ${settings.credits < baseSpec.unlockPrice ? 'disabled' : ''}>
          ${settings.credits < baseSpec.unlockPrice ? `NEED ${formatCr(baseSpec.unlockPrice)}` : isConfirming ? `CONFIRM • ${formatCr(baseSpec.unlockPrice)}` : `UNLOCK • ${formatCr(baseSpec.unlockPrice)}`}
        </button>`
      : isActive
        ? `<button type="button" class="btn-primary garage-cta" data-act="race">${raceCtaLabel}</button>`
        : `<button type="button" class="btn-primary garage-cta" data-act="equip">EQUIP CAR</button>`;

    panel.innerHTML = `
      <div class="garage-drawer-credits">
        <span>CREDITS</span>
        <strong>${formatCr(settings.credits)}</strong>
      </div>
      <div class="garage-car-strip">${carChips}</div>
      <div class="garage-tabs">
        <button type="button" class="tab-btn ${activeTab === 'specs' ? 'active' : ''}" data-tab="specs">SPECS</button>
        <button type="button" class="tab-btn ${activeTab === 'customize' ? 'active' : ''}" data-tab="customize">CUSTOMIZE</button>
        <button type="button" class="tab-btn ${activeTab === 'tuning' ? 'active' : ''}" data-tab="tuning">TUNING</button>
      </div>
      <div class="garage-tab-body">${tabBody}</div>
      <div class="garage-footer">
        <button type="button" class="btn-secondary" data-act="map">MAP</button>
        ${actionHtml}
      </div>
    `;

    panel.querySelectorAll('[data-car]').forEach((btn) =>
      btn.addEventListener('click', () => {
        viewedCarId = (btn as HTMLElement).dataset.car ?? viewedCarId;
        pendingUnlockId = null;
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        activeTab = (btn as HTMLElement).dataset.tab as 'specs' | 'customize' | 'tuning';
        pendingUnlockId = null;
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-paint]').forEach((btn) =>
      btn.addEventListener('click', () => {
        custom.paintHex = Number((btn as HTMLElement).dataset.paint);
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-finish]').forEach((btn) =>
      btn.addEventListener('click', () => {
        custom.finish = (btn as HTMLElement).dataset.finish as PaintFinish;
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-rim]').forEach((btn) =>
      btn.addEventListener('click', () => {
        custom.rimStyle = (btn as HTMLElement).dataset.rim as RimStyle;
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-caliper]').forEach((btn) =>
      btn.addEventListener('click', () => {
        custom.caliperHex = Number((btn as HTMLElement).dataset.caliper);
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-glow]').forEach((btn) =>
      btn.addEventListener('click', () => {
        custom.underglowHex = Number((btn as HTMLElement).dataset.glow);
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-toggle]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.toggle;
        if (key === 'stripe') custom.liveryStripe = !custom.liveryStripe;
        if (key === 'underglow') custom.underglow = !custom.underglow;
        settings.customizations[baseSpec.id] = custom;
        callbacks.onSaveSettings();
        notifyPreview();
        renderPanel();
      })
    );
    panel.querySelectorAll('[data-upgrade]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const cat = (btn as HTMLElement).dataset.upgrade as UpgradeCategory;
        const level = upgrades[cat];
        const cost = getUpgradeCost(cat, level);
        if (!isUnlocked || cost === null || settings.credits < cost) return;
        settings.credits -= cost;
        upgrades[cat] = level + 1;
        settings.upgrades[baseSpec.id] = upgrades;
        callbacks.onSaveSettings();
        renderTopBar();
        renderPanel();
      })
    );

    panel.querySelector('[data-act="unlock"]')?.addEventListener('click', () => {
      if (pendingUnlockId !== baseSpec.id) {
        pendingUnlockId = baseSpec.id;
        renderPanel();
        return;
      }
      pendingUnlockId = null;
      if (callbacks.onUnlockCar(baseSpec.id, baseSpec.unlockPrice)) {
        renderTopBar();
        renderPanel();
      }
    });
    panel.querySelector('[data-act="equip"]')?.addEventListener('click', () => {
      callbacks.onSelectActiveCar(baseSpec.id);
      renderPanel();
    });
    panel.querySelector('[data-act="race"]')?.addEventListener('click', callbacks.onRaceNow);
    panel.querySelector('[data-act="map"]')?.addEventListener('click', callbacks.onOpenMap);
  };

  root.appendChild(dragZone);
  root.appendChild(dragHint);
  root.appendChild(topBar);
  root.appendChild(panel);
  renderTopBar();
  renderPanel();
  notifyPreview();

  return { root, dragZone };
}

function renderStatBar(label: string, value: number, display: string): string {
  return `
    <div class="stat-bar-row">
      <div class="stat-bar-label">
        <span>${label}</span>
        <strong>${display}</strong>
      </div>
      <div class="stat-bar-track">
        <div class="stat-bar-fill" style="width:${value}%"></div>
      </div>
    </div>
  `;
}
