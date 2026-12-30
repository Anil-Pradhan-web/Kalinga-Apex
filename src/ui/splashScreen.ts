export interface SplashScreenController {
  root: HTMLElement;
  skip(): void;
  dispose(): void;
}

export const SPLASH_TIMINGS = {
  logoStageMs: 1900,
  developerStageMs: 2700,
  exitFadeMs: 360,
  creditsAutoMs: 3600,
} as const;

function buildKalingaLogoSvg(): string {
  const spokes: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    const angle = (i * 360) / 16;
    const isPrimary = i % 2 === 0;
    const width = isPrimary ? 2.6 : 1.1;
    const opacity = isPrimary ? 0.9 : 0.4;
    const inner = isPrimary ? 34 : 38;
    const stroke = isPrimary ? '#ffb454' : '#f3c98b';
    spokes.push(
      `<line x1="60" y1="${60 - inner}" x2="60" y2="8" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}" transform="rotate(${angle} 60 60)" />`
    );
  }
  return `
    <svg class="splash-emblem-svg" viewBox="0 0 120 120" width="132" height="132" aria-hidden="true">
      <defs>
        <linearGradient id="kaApexGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffe3a3" />
          <stop offset="52%" stop-color="#ffb454" />
          <stop offset="100%" stop-color="#ff6b35" />
        </linearGradient>
        <radialGradient id="kaCoreGrad" cx="50%" cy="42%" r="62%">
          <stop offset="0%" stop-color="#1b2236" />
          <stop offset="100%" stop-color="#070b15" />
        </radialGradient>
        <filter id="kaGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g class="splash-wheel-spin">
        <circle cx="60" cy="60" r="53" fill="none" stroke="rgba(255,180,84,0.32)" stroke-width="1.6" />
        <circle cx="60" cy="60" r="47" fill="none" stroke="rgba(255,214,140,0.28)" stroke-width="1" stroke-dasharray="4 5" />
        ${spokes.join('')}
      </g>
      <circle cx="60" cy="60" r="35" fill="url(#kaCoreGrad)" stroke="rgba(255,186,96,0.62)" stroke-width="1.6" />
      <path d="M35 76 L60 30 L85 76 L72 76 L60 53 L48 76 Z" fill="url(#kaApexGrad)" filter="url(#kaGlow)" />
      <path d="M48 76 L60 66 L72 76 Z" fill="#0b1020" />
      <circle cx="60" cy="72.5" r="4.2" fill="#ffd27a" filter="url(#kaGlow)" />
    </svg>
  `;
}

const ROUTE_STRIP = 'BERHAMPUR · GOPALPUR · CHILIKA · BHUBANESWAR · PURI–KONARK · HIRAKUD';

export function createLaunchSplash(onComplete: () => void, mode: 'intro' | 'credits' = 'intro'): SplashScreenController {
  const root = document.createElement('div');
  root.className = 'splash-overlay';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute(
    'aria-label',
    mode === 'credits' ? 'Kalinga Apex developer credits' : 'Kalinga Apex launch screen'
  );

  const isCreditsOnly = mode === 'credits';
  let stage: 'logo' | 'developer' | 'done' = isCreditsOnly ? 'developer' : 'logo';
  let stageTimer: number | null = null;
  let exitTimer: number | null = null;

  // Only the credits replay (opened from the title screen) exposes a close control.
  // The launch intro is never skippable so the branding and creator card are always seen.
  const closeButtonMarkup = isCreditsOnly
    ? '<button type="button" class="splash-close-btn" data-act="close" aria-label="Close developer credits">CLOSE</button>'
    : '';

  root.innerHTML = `
    <div class="splash-ambient" aria-hidden="true"></div>
    <div class="splash-vignette" aria-hidden="true"></div>
    <div class="splash-stage splash-logo-stage ${isCreditsOnly ? 'is-hidden' : 'is-active'}" data-stage="logo">
      <div class="splash-emblem-wrap">
        ${buildKalingaLogoSvg()}
        <span class="splash-emblem-halo" aria-hidden="true"></span>
      </div>
      <div class="splash-brand-eyebrow">ODISHA GRAND TOUR</div>
      <div class="splash-brand-title">KALINGA <span>APEX</span></div>
      <div class="splash-brand-rule" aria-hidden="true"></div>
      <div class="splash-brand-tagline">MOBILE 3D MOTORSPORT</div>
      <div class="splash-route-strip">${ROUTE_STRIP}</div>
      <div class="splash-progress"><span class="splash-progress-fill logo-fill"></span></div>
      <div class="splash-brand-footer">ODISHA · INDIA</div>
    </div>

    <div class="splash-stage splash-dev-stage ${isCreditsOnly ? 'is-active' : 'is-hidden'}" data-stage="developer">
      <div class="splash-dev-card">
        <div class="splash-dev-photo-frame">
          <img
            src="./Anil_Profile.jpeg"
            alt="Anil Pradhan — Software Engineer"
            class="splash-dev-photo"
            loading="eager"
            decoding="async"
          />
          <span class="splash-photo-ring" aria-hidden="true"></span>
        </div>
        <div class="splash-dev-info">
          <div class="splash-dev-label">DEVELOPED BY</div>
          <h2 class="splash-dev-name">Anil Pradhan</h2>
          <div class="splash-dev-role">SOFTWARE ENGINEER</div>
          <p class="splash-dev-stack">3D Engine &bull; Physics &bull; Audio DSP &bull; UI/UX</p>
          <div class="splash-dev-meta">
            <span class="splash-meta-chip">KALINGA APEX</span>
            <span class="splash-meta-chip accent">ODISHA</span>
          </div>
          <div class="splash-progress dev-progress"><span class="splash-progress-fill dev-fill"></span></div>
        </div>
      </div>
      <div class="splash-dev-caption">A LOVING TRIBUTE TO THE ROADS OF ODISHA</div>
    </div>

    ${closeButtonMarkup}
  `;

  const logoStage = root.querySelector('[data-stage="logo"]') as HTMLElement;
  const devStage = root.querySelector('[data-stage="developer"]') as HTMLElement;
  const closeBtn = root.querySelector('[data-act="close"]') as HTMLButtonElement | null;

  const clearTimers = (): void => {
    if (stageTimer !== null) {
      window.clearTimeout(stageTimer);
      stageTimer = null;
    }
    if (exitTimer !== null) {
      window.clearTimeout(exitTimer);
      exitTimer = null;
    }
  };

  const finish = (): void => {
    if (stage === 'done') return;
    stage = 'done';
    clearTimers();
    root.classList.add('is-exiting');
    exitTimer = window.setTimeout(() => {
      root.remove();
      onComplete();
    }, SPLASH_TIMINGS.exitFadeMs);
  };

  const enterDeveloperStage = (): void => {
    if (stage !== 'logo') return;
    stage = 'developer';
    clearTimers();
    logoStage.classList.remove('is-active');
    logoStage.classList.add('is-hidden');
    devStage.classList.remove('is-hidden');
    void devStage.offsetWidth;
    devStage.classList.add('is-active');
    stageTimer = window.setTimeout(finish, SPLASH_TIMINGS.developerStageMs);
  };

  if (closeBtn) {
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      finish();
    });
  }

  if (!isCreditsOnly) {
    // Wait two painted frames so shader/PMREM startup work never eats the logo splash duration.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (stage === 'logo') {
          stageTimer = window.setTimeout(enterDeveloperStage, SPLASH_TIMINGS.logoStageMs);
        }
      });
    });
  } else {
    stageTimer = window.setTimeout(finish, SPLASH_TIMINGS.creditsAutoMs);
  }

  return {
    root,
    skip: finish,
    dispose() {
      clearTimers();
      root.remove();
    },
  };
}
