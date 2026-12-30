import * as THREE from 'three';
import type { CarSpec, VehiclePhysicsState } from '../core/types';
import type { SplineSample, SplineTrack } from '../world/splineTrack';
import { buildAiRivalProxy, getSharedVehicleAoTextures } from './trafficBuilder';
import type { TrafficSlot } from './trafficPool';
import { clamp, damp, mpsToKmh } from '../utils/math';
import { disposeObjectTree } from '../utils/dispose';

export interface AiRival {
  spec: CarSpec;
  mesh: THREE.Group;
  s: number;
  d: number;
  targetD: number;
  speedMps: number;
  basePace: number;
  preferredLaneD: number;
  hitCooldown: number;
}

export interface RadarDot {
  lateralNorm: number;
  proximity: number;
}

export interface AiUpdateResult {
  position: number;
  totalRacers: number;
  inSlipstream: boolean;
  hitImpulse: number;
  passByIntensity: number;
  rearRadarDots: RadarDot[];
}

const RACING_LANES = [-4.5, -1.75, 1.75, 4.5] as const;

export class AiRivalManager {
  readonly group = new THREE.Group();
  private rivals: AiRival[] = [];
  private sampleScratch: SplineSample | null = null;
  private readonly basisMat = new THREE.Matrix4();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly radarDotPool: RadarDot[] = [];
  private readonly rearRadarDots: RadarDot[] = [];
  private readonly updateResult: AiUpdateResult = {
    position: 1,
    totalRacers: 1,
    inSlipstream: false,
    hitImpulse: 0,
    passByIntensity: 0,
    rearRadarDots: this.rearRadarDots,
  };

  spawn(catalog: readonly CarSpec[], playerCarId: string, startS: number, active: boolean): void {
    this.clear();
    if (!active) return;

    const others = catalog.filter((c) => c.id !== playerCarId).slice(0, 5);
    const gridOffsets = [
      { ds: 10, d: 1.75, pace: 1.03 },
      { ds: 17, d: -1.75, pace: 0.99 },
      { ds: 24, d: 1.75, pace: 0.96 },
      { ds: 31, d: -4.2, pace: 0.93 },
      { ds: 38, d: 4.1, pace: 0.9 },
    ];

    for (let i = 0; i < others.length; i++) {
      const spec = others[i];
      const grid = gridOffsets[i] ?? { ds: 14 + i * 7, d: RACING_LANES[i % 4], pace: 0.95 };
      const mesh = buildAiRivalProxy(spec);
      this.group.add(mesh);
      this.rivals.push({
        spec,
        mesh,
        s: startS + grid.ds,
        d: grid.d,
        targetD: grid.d,
        speedMps: 0,
        basePace: grid.pace,
        preferredLaneD: grid.d,
        hitCooldown: 0,
      });
    }
  }

  clear(): void {
    disposeObjectTree(this.group, getSharedVehicleAoTextures());
    this.group.clear();
    this.rivals = [];
  }

  getActiveCount(): number {
    return this.rivals.length;
  }

  getRivalPositions(): readonly { s: number }[] {
    return this.rivals;
  }

  update(
    dt: number,
    player: VehiclePhysicsState,
    playerSpec: CarSpec,
    track: SplineTrack,
    traffic: readonly TrafficSlot[],
    allowMovement: boolean
  ): AiUpdateResult {
    let racersAhead = 0;
    let inSlipstream = false;
    let hitImpulse = 0;
    let passByIntensity = 0;
    const rearRadarDots = this.rearRadarDots;
    let radarCount = 0;
    const sampleScratch = this.sampleScratch ?? (this.sampleScratch = track.getSample(0));

    for (const r of this.rivals) {
      if (r.hitCooldown > 0) r.hitCooldown = Math.max(0, r.hitCooldown - dt);

      const sample = track.getSample(r.s, sampleScratch);
      if (allowMovement) {
        // Curve-speed anticipation + mild rubber-banding keeps packs exciting without teleporting
        const curveLimitMps = clamp(102 - Math.abs(sample.curvature) * 18500, 44, 98);
        const gapToPlayer = r.s - player.s;
        const rubberBand = gapToPlayer > 140 ? 0.88 : gapToPlayer < -110 ? 1.11 : 1.0;
        const carCapMps = (r.spec.maxSpeedKmh / 3.6) * 0.82;
        const targetSpeed = Math.min(curveLimitMps, carCapMps) * r.basePace * rubberBand;

        // Overtake slower Odisha traffic smoothly
        let blocked = false;
        for (const t of traffic) {
          if (!t.active) continue;
          const ds = t.s - r.s;
          if (ds > 2 && ds < 46 && Math.abs(t.d - r.d) < 2.2) {
            blocked = true;
            const shiftRight = t.d < 1.2 ? 3.5 : -3.5;
            r.targetD = clamp(t.d + shiftRight, -sample.halfWidth + 1.5, sample.halfWidth - 1.5);
            break;
          }
        }
        if (!blocked) {
          r.targetD = r.preferredLaneD;
        }

        const accelRate = r.speedMps < targetSpeed ? 14.5 : 22.0;
        r.speedMps = damp(r.speedMps, blocked ? Math.min(targetSpeed, 42) : targetSpeed, accelRate * 0.14, dt);
        r.s = clamp(r.s + r.speedMps * dt, 0, track.totalLength - 10);
        r.d = damp(r.d, r.targetD, 3.8, dt);
      }

      r.mesh.position
        .copy(sample.position)
        .addScaledVector(sample.right, r.d)
        .addScaledVector(sample.up, 0.015);
      this.tmpFwd.copy(sample.tangent).negate();
      this.basisMat.makeBasis(sample.right, sample.up, this.tmpFwd);
      r.mesh.quaternion.setFromRotationMatrix(this.basisMat);

      if (r.s > player.s) racersAhead += 1;

      const ds = r.s - player.s;
      const absD = Math.abs(r.d - player.d);

      // Slipstream draft cone behind rival supercars
      if (ds > 5.0 && ds < 38.0 && absD < 1.9 && player.vLong > 22) {
        inSlipstream = true;
      }

      // Rear-view radar indicator dots for approaching rivals behind player (pooled objects)
      if (ds < -2.0 && ds > -65.0) {
        const dot =
          this.radarDotPool[radarCount] ??
          (this.radarDotPool[radarCount] = { lateralNorm: 0, proximity: 0 });
        dot.lateralNorm = clamp((r.d - player.d) / 8.0, -1, 1);
        dot.proximity = clamp(1 + ds / 65.0, 0.15, 1.0);
        rearRadarDots[radarCount] = dot;
        radarCount += 1;
      }

      // Doppler pass-by when overtaking rival closely
      if (Math.abs(ds) < 3.0 && absD < 4.2 && mpsToKmh(Math.abs(player.vLong - r.speedMps)) > 35) {
        passByIntensity = Math.max(passByIntensity, 0.65);
      }

      // Soft rival-to-player bump deflection
      const minLat = playerSpec.widthM * 0.5 + r.spec.widthM * 0.5;
      const minLong = playerSpec.lengthM * 0.5 + r.spec.lengthM * 0.5;
      if (allowMovement && r.hitCooldown === 0 && Math.abs(ds) < minLong - 0.15 && absD < minLat - 0.1) {
        const pushSign = player.d >= r.d ? 1 : -1;
        player.d += pushSign * (minLat - absD + 0.15);
        player.vLat += pushSign * 3.0;
        r.d -= pushSign * 0.35;
        player.wallHitImpulse = Math.max(player.wallHitImpulse, 0.55);
        r.hitCooldown = 0.5;
        hitImpulse = Math.max(hitImpulse, 0.6);
      }
    }

    rearRadarDots.length = radarCount;
    const result = this.updateResult;
    result.position = racersAhead + 1;
    result.totalRacers = this.rivals.length + 1;
    result.inSlipstream = inSlipstream;
    result.hitImpulse = hitImpulse;
    result.passByIntensity = passByIntensity;
    result.rearRadarDots = rearRadarDots;
    return result;
  }

  dispose(): void {
    this.clear();
  }
}
