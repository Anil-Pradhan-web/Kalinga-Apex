import * as THREE from 'three';
import type { CarSpec } from '../core/types';
import { getProfileSlopeAngle, getProfileTopY } from './carProfile';
import { segmentBoxBetween } from '../utils/geometry';

export interface CockpitRig {
  group: THREE.Group;
  openInteriorGroup: THREE.Group;
  steeringWheel: THREE.Group;
  driverEyeLocal: THREE.Vector3;
  update(steerAngle: number, speedKmh: number, rpmRatio: number, gear: number, nitro: number, nowMs: number): void;
  dispose(): void;
}

export function buildCockpitInterior(
  spec: CarSpec,
  carbonMat: THREE.MeshPhysicalMaterial,
  paintMat: THREE.MeshPhysicalMaterial,
  accentHex: number
): CockpitRig {
  const group = new THREE.Group();
  const openInteriorGroup = new THREE.Group();

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    roughness: 0.72,
    metalness: 0.12,
  });
  const alcantaraMat = new THREE.MeshStandardMaterial({
    color: 0x1d2028,
    roughness: 0.94,
    metalness: 0.04,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.42,
    metalness: 0.45,
  });

  const driverEyeLocal = new THREE.Vector3(...spec.cameraOverrides.cockpitEye);
  const eyeX = driverEyeLocal.x;
  const eyeY = driverEyeLocal.y;
  const eyeZ = driverEyeLocal.z;
  const isOpenTop = !spec.hasRoof;
  const isEv = spec.isElectric;

  // Anchor every cabin frame piece directly to driverEyeLocal so camera.near = 0.42 never clips
  const dashBase = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 0.46), alcantaraMat);
  dashBase.position.set(0, eyeY - 0.3, eyeZ - 0.78);
  group.add(dashBase);

  const dashLip = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.045, 0.28), carbonMat);
  dashLip.position.set(0, eyeY - 0.17, eyeZ - 0.74);
  group.add(dashLip);

  // Digital dash binnacle lifted clearly above steering wheel rim sightline with screen proud of bezel
  const binnacleZ = eyeZ - 0.64;
  const binnacleY = eyeY - 0.088;
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(isEv ? 0.56 : 0.44, 0.175, 0.2), trimMat);
  binnacle.position.set(eyeX, binnacleY, binnacleZ - 0.13);
  group.add(binnacle);

  // High-contrast crisp live digital instrument cluster CanvasTexture (vertical & proud so ZERO z-clipping!)
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 384;
  dashCanvas.height = 160;
  const dashCtx = dashCanvas.getContext('2d');
  const dashTexture = new THREE.CanvasTexture(dashCanvas);
  dashTexture.colorSpace = THREE.SRGBColorSpace;

  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(isEv ? 0.48 : 0.38, 0.136),
    new THREE.MeshBasicMaterial({ map: dashTexture })
  );
  screenMesh.position.set(eyeX, binnacleY, binnacleZ + 0.004);
  group.add(screenMesh);

  // Steering wheel lowered below dash readout so 100% of speed, gear & RPM strip stays unobstructed!
  const wheelY = eyeY - 0.285;
  const wheelZ = eyeZ - 0.48;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.22, 10), trimMat);
  column.position.set(eyeX, wheelY - 0.01, wheelZ - 0.09);
  column.rotation.x = Math.PI / 2 - 0.18;
  group.add(column);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(eyeX, wheelY, wheelZ);
  steeringWheel.rotation.x = -0.16;

  const rimMat = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.78, metalness: 0.1 });
  if (isEv) {
    const leftGrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.16, 0.028), rimMat);
    leftGrip.position.set(-0.145, -0.02, 0);
    const rightGrip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.16, 0.028), rimMat);
    rightGrip.position.set(0.145, -0.02, 0);
    const bottomBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.034, 0.028), carbonMat);
    bottomBar.position.set(0, -0.092, 0);
    const cyanTip = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.022, 0.032),
      new THREE.MeshBasicMaterial({ color: 0x2de2ff })
    );
    cyanTip.position.set(0, -0.092, 0);
    steeringWheel.add(leftGrip, rightGrip, bottomBar, cyanTip);
  } else {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.016, 10, 28), rimMat);
    const topMarker = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.034, 0.034),
      new THREE.MeshBasicMaterial({ color: accentHex })
    );
    topMarker.position.set(0, 0.132, 0);
    steeringWheel.add(rim, topMarker);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.045, 0.03, 12), carbonMat);
  hub.rotation.x = Math.PI / 2;
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.026, 0.018), carbonMat);
  spokeH.position.set(0, -0.008, -0.004);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.12, 0.018), carbonMat);
  spokeV.position.set(0, -0.062, -0.004);
  steeringWheel.add(hub, spokeH, spokeV);
  group.add(steeringWheel);

  // Center console bridge
  const consoleBridge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.85), carbonMat);
  consoleBridge.position.set(0, eyeY - 0.41, eyeZ - 0.42);
  group.add(consoleBridge);

  // Symmetric left & right A-pillars joining dash corners cleanly to visible windshield header bar
  const headerY = isOpenTop ? eyeY + 0.19 : eyeY + 0.22;
  const headerZ = eyeZ - 0.72;
  const dashCornerY = eyeY - 0.16;
  const dashCornerZ = eyeZ - 0.92;
  for (const side of [-1, 1]) {
    const a = new THREE.Vector3(side * 0.72, dashCornerY, dashCornerZ);
    const b = new THREE.Vector3(side * 0.58, headerY, headerZ);
    const pillar = new THREE.Mesh(segmentBoxBetween(a, b, 0.055, 0.062), alcantaraMat);
    group.add(pillar);
  }

  // Top windshield header bar framing upper edge + attaching rear-view mirror cleanly (zero floating T!)
  const headerBar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 0.07), alcantaraMat);
  headerBar.position.set(0, headerY, headerZ);
  group.add(headerBar);

  if (!isOpenTop) {
    const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.04, 0.42), alcantaraMat);
    roofEdge.position.set(0, headerY + 0.025, headerZ + 0.22);
    group.add(roofEdge);
  } else {
    // Low opacity subtle framed windshield glass on open-top Spyder
    const windGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.22, 0.44),
      new THREE.MeshBasicMaterial({
        color: 0x8cc8ff,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    windGlass.position.set(0, (dashCornerY + headerY) * 0.5, (dashCornerZ + headerZ) * 0.5);
    windGlass.rotation.x = Math.atan2(headerZ - dashCornerZ, headerY - dashCornerY);
    group.add(windGlass);
  }

  // Rear-view mirror physically anchored straight down from the windshield header bar
  const mirrorStem = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.062, 0.022), trimMat);
  mirrorStem.position.set(0.02, headerY - 0.036, headerZ + 0.01);
  const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.048, 0.028), trimMat);
  mirrorHead.position.set(0.02, headerY - 0.068, headerZ + 0.022);
  const mirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.034),
    new THREE.MeshBasicMaterial({ color: 0x1a2638 })
  );
  mirrorGlass.position.set(0.02, headerY - 0.068, headerZ + 0.038);
  group.add(mirrorStem, mirrorHead, mirrorGlass);

  // Exterior hood deck & vent visible forward out the windshield — exact profile slope (slopes DOWN forward!)
  const style = spec.bodyStyle;
  const hFront = -(spec.lengthM * 0.45);
  const hBack = eyeZ - 0.9;
  const hMidZ = (hFront + hBack) * 0.5;
  const hY = (getProfileTopY(style, hFront) + getProfileTopY(style, hBack)) * 0.5;
  const hSlope = getProfileSlopeAngle(style, hFront, hBack);
  const hoodDeck = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, hBack - hFront), paintMat);
  hoodDeck.position.set(0, hY - 0.02, hMidZ);
  hoodDeck.rotation.x = hSlope;
  group.add(hoodDeck);

  if (!isEv) {
    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.03, 0.72), carbonMat);
    hoodVent.position.set(0, hY + 0.02, hMidZ + 0.06);
    hoodVent.rotation.x = hSlope;
    group.add(hoodVent);
  }

  // Sculpted twin bucket seats, headrests & roll hoops (visible externally on open-top Spyder!)
  const hoopMat = new THREE.MeshStandardMaterial({ color: 0xbac2cf, roughness: 0.25, metalness: 0.88 });
  for (const side of [-1, 1]) {
    const seatX = side * 0.34;
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.44), alcantaraMat);
    seatBase.position.set(seatX, 0.42, 0.14);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.54, 0.1), alcantaraMat);
    seatBack.position.set(seatX, 0.66, 0.32);
    seatBack.rotation.x = -0.18;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.09), accentMat);
    headrest.position.set(seatX, 0.94, 0.37);
    openInteriorGroup.add(seatBase, seatBack, headrest);

    if (isOpenTop) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 8, 18, Math.PI), hoopMat);
      hoop.position.set(seatX, 0.96, 0.46);
      openInteriorGroup.add(hoop);
    }
  }
  if (spec.bodyStyle === 'chilikaTrack') {
    const harnessBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.18, 10), accentMat);
    harnessBar.rotation.z = Math.PI / 2;
    harnessBar.position.set(0, 0.82, 0.48);
    openInteriorGroup.add(harnessBar);
  }

  let lastDrawMs = -1000;
  let lastSpeedLabel = '';
  let lastGearLabel = '';
  let lastFilledBars = -1;
  let lastNitroPct = -1;
  let dashDirty = true;

  const drawDash = (speedKmh: number, rpmRatio: number, gear: number, nitro: number): void => {
    if (!dashCtx) return;
    const bars = 12;
    const filled = Math.round(Math.max(0, Math.min(1, rpmRatio)) * bars);
    const speedLabel = String(Math.round(speedKmh)).padStart(3, '0');
    const gearLabel = isEv ? 'D' : String(gear);
    const nitroPct = Math.round(Math.max(0, Math.min(1, nitro)) * 100);
    if (
      !dashDirty &&
      speedLabel === lastSpeedLabel &&
      gearLabel === lastGearLabel &&
      filled === lastFilledBars &&
      nitroPct === lastNitroPct
    ) {
      return;
    }
    dashDirty = false;
    lastSpeedLabel = speedLabel;
    lastGearLabel = gearLabel;
    lastFilledBars = filled;
    lastNitroPct = nitroPct;

    dashCtx.fillStyle = isEv ? '#06111c' : '#090d14';
    dashCtx.fillRect(0, 0, 384, 160);
    for (let i = 0; i < bars; i++) {
      dashCtx.fillStyle =
        i < filled
          ? isEv
            ? i >= 9
              ? '#ffffff'
              : '#2de2ff'
            : i >= 9
              ? '#ff3b5c'
              : i >= 6
                ? '#ff9c2a'
                : '#2fe085'
          : '#1c2432';
      dashCtx.fillRect(16 + i * 30, 14, 24, 22);
    }

    dashCtx.fillStyle = '#f4f7fb';
    dashCtx.font = 'bold 76px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(speedLabel, 18, 118);
    dashCtx.fillStyle = '#8fa0b5';
    dashCtx.font = 'bold 18px sans-serif';
    dashCtx.fillText('KM/H', 22, 144);

    dashCtx.fillStyle = isEv ? '#2de2ff' : '#ff9c2a';
    dashCtx.font = 'bold 82px monospace';
    dashCtx.textAlign = 'right';
    dashCtx.fillText(gearLabel, 360, 116);

    dashCtx.fillStyle = '#1f2836';
    dashCtx.fillRect(200, 130, 162, 14);
    dashCtx.fillStyle = '#2de2ff';
    dashCtx.fillRect(200, 130, Math.round((nitroPct / 100) * 162), 14);

    dashTexture.needsUpdate = true;
  };

  drawDash(0, 0.12, 1, 0.65);

  return {
    group,
    openInteriorGroup,
    steeringWheel,
    driverEyeLocal,
    update(steerAngle, speedKmh, rpmRatio, gear, nitro, nowMs) {
      steeringWheel.rotation.z = -steerAngle * 3.8;
      // ~12 Hz texture budget; drawDash itself skips identical frames.
      if (nowMs - lastDrawMs >= 85) {
        lastDrawMs = nowMs;
        drawDash(speedKmh, rpmRatio, gear, nitro);
      }
    },
    dispose() {
      dashTexture.dispose();
    },
  };
}
