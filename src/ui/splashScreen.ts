export interface SplashScreenController {
  root: HTMLElement;
  skip(): void;
  dispose(): void;
}

const STAGE_ONE_DURATION_MS = 1850;
const STAGE_TWO_DURATION_MS = 2550;
const EXIT_FADE_MS = 460;

function buildKalingaLogoSvg(): string {
  const spokes: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    const angle = (i * 360) / 16;
    const isPrimary = i % 2 === 0;
    const width = isPrimary ? 2.4 : 1.1;
    const opacity = isPrimary ? 0.85 : 0.42;
    const inner = isPrimary ? 34 : 38;
    spokes.push(
      `<line x1="60" y1="${60 - inner}" x2="60" y2="8" stroke="${isPrimary ? '#ff9c2a' : '#2de2ff'}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}" transform="rotate(${angle} 60 60)" />`
    );
  }
  return `
    <svg class="splash-emblem-svg" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      <defs>
        <linearGradient id="kaApexGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffd06b" />
          <stop offset="55%" stop-color="#ff9c2a" />
          <stop offset="100%" stop-color="#ff4d2a" />
        </linearGradient>
        <filter id="kaGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g class="splash-wheel-spin">
        <circle cx="60" cy="60" r="53" fill="none" stroke="rgba(255,156,42,0.28)" stroke-width="1.5" />
        <circle cx="60" cy="60" r="47" fill="none" stroke="rgba(45,226,255,0.24)" stroke-width="1" stroke-dasharray="5 4" />
        ${spokes.join('')}
      </g>
      <circle cx="60" cy="60" r="35" fill="#080d18" stroke="rgba(255,180,82,0.5)" stroke-width="1.5" />
      <path d="M35 76 L60 31 L85 76 L72 76 L60 53 L48 76 Z" fill="url(#kaApexGrad)" filter="url(#kaGlow)" />
      <path d="M48 76 L60 66 L72 76 Z" fill="#0e1626" />
      <circle cx="60" cy="72" r="4.6" fill="#2de2ff" filter="url(#kaGlow)" />
    </svg>
  `;
}

export function createLaunchSplash(onComplete: () => void, mode: 'intro' | 'credits' = 'intro'): SplashScreenController {
  const root = document.createElement('div');
  root.className = 'splash-overlay';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Kalinga Apex launch screen');

  const isCreditsOnly = mode === 'credits';
  let stage: 'logo' | 'developer' | 'done' = isCreditsOnly ? 'developer' : 'logo';
  let stageTimer: number | null = null;
  let exitTimer: number | null = null;

  root.innerHTML = `
    <div class="splash-ambient" aria-hidden="true"></div>
    <div class="splash-stage splash-logo-stage ${isCreditsOnly ? 'is-hidden' : 'is-active'}" data-stage="logo">
      <div class="splash-emblem-wrap">
        ${buildKalingaLogoSvg()}
      </div>
      <div class="splash-brand-eyebrow">ODISHA GRAND TOUR</div>
      <div class="splash-brand-title">KALINGA <span>APEX</span></div>
      <div class="splash-brand-tagline">MOBILE 3D MOTORSPORT</div>
      <div class="splash-progress"><span class="splash-progress-fill logo-fill"></span></div>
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
            <span class="splash-meta-chip cyan">ODISHA</span>
          </div>
          <div class="splash-progress dev-progress"><span class="splash-progress-fill dev-fill"></span></div>
        </div>
      </div>
    </div>

    <button type="button" class="splash-skip-btn" data-act="skip">${isCreditsOnly ? 'CLOSE' : 'TAP TO SKIP'}</button>
  `;

  const logoStage = root.querySelector('[data-stage="logo"]') as HTMLElement;
  const devStage = root.querySelector('[data-stage="developer"]') as HTMLElement;
  const skipBtn = root.querySelector('[data-act="skip"]') as HTMLButtonElement;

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
    window.removeEventListener('keydown', handleKey);
    root.classList.add('is-exiting');
    exitTimer = window.setTimeout(() => {
      root.remove();
      onComplete();
    }, EXIT_FADE_MS);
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
    stageTimer = window.setTimeout(finish, STAGE_TWO_DURATION_MS);
  };

  const advance = (): void => {
    if (stage === 'logo') enterDeveloperStage();
    else finish();
  };

  const handleKey = (event: KeyboardEvent): void => {
    if (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape') {
      event.preventDefault();
      advance();
    }
  };

  root.addEventListener('click', advance);
  skipBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    finish();
  });
  window.addEventListener('keydown', handleKey);

  if (!isCreditsOnly) {
    // Wait two painted frames so shader/PMREM startup work never eats the logo splash duration.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (stage === 'logo') {
          stageTimer = window.setTimeout(enterDeveloperStage, STAGE_ONE_DURATION_MS);
        }
      });
    });
  } else {
    stageTimer = window.setTimeout(finish, 6000);
  }

  return {
    root,
    skip: finish,
    dispose() {
      clearTimers();
      window.removeEventListener('keydown', handleKey);
      root.remove();
    },
  };
}
