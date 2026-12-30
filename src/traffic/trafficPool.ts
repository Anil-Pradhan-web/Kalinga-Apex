import * as THREE from 'three';
import type { CarSpec, VehiclePhysicsState } from '../core/types';
import type { SplineSample, SplineTrack } from '../world/splineTrack';
import { computeLateralLimit, resolveTrafficPush } from '../core/collision';
import {
  animateTrafficVehicle,
  buildTrafficProxy,
  getSharedVehicleAoTextures,
  getTrafficDimensions,
  type TrafficDimensions,
  type TrafficKind,
} from './trafficBuilder';
import { createRng } from '../utils/prng';
import { clamp, damp, mpsToKmh } from '../utils/math';
import { disposeObjectTree } from '../utils/dispose';

export interface TrafficSlot {
  active: boolean;
  mesh: THREE.Group;
  kind: TrafficKind;
  dims: TrafficDimensions;
  s: number;
  d: number;
  targetD: number;
  lane: number;
  targetLane: number;
  laneChangeCooldownSec: number;
  speedMps: number;
  nearMissAwarded: boolean;
  passByAwarded: boolean;
  cooldownSec: number;
}

export interface TrafficInteractionEvents {
  nearMissCount: number;
  nearMissCombo: number;
  hitImpulse: number;
  passByIntensity: number;
  triggerHorn: boolean;
  inSlipstream: boolean;
}

const LANE_OFFSETS = [-5.25, -1.75, 1.75, 5.25] as const;

// Weighted Indian highway traffic mix. The first 11 entries cover ALL kinds so the Medium pool
// (11 slots) always shows autos, two-wheelers, cars, SUV, bus, private bus and cargo trucks.
const TRAFFIC_MIX: readonly TrafficKind[] = [
  'hatchback',
  'autoClassic',
  'motorcycle',
  'sedan',
  'bus',
  'scooter',
  'suv',
  'miniTruck',
  'truck',
  'autoEv',
  'privateBus',
  'hatchback',
  'sedan',
  'motorcycle',
  'scooter',
  'autoClassic',
  'suv',
  'hatchback',
  'truck',
  'miniTruck',
  'sedan',
  'motorcycle',
  'bus',
  'hatchback',
  'suv',
];

function allowedLanesForKind(kind: TrafficKind): readonly number[] {
  if (kind === 'autoClassic' || kind === 'autoEv') return [0];
  if (kind === 'motorcycle' || kind === 'scooter') return [0, 1];
  if (kind === 'truck' || kind === 'miniTruck' || kind === 'bus' || kind === 'privateBus') return [0, 1];
  return [1, 2, 3];
}

const CAR_COLORS = [0xe8edf5, 0xb8bfc8, 0x6d737b, 0xc73832, 0x355c7d, 0x54683f, 0xd8d2c2];
const TWO_WHEELER_COLORS = [0xb02a2a, 0x2b4f81, 0x1d1f24, 0xc9cdd2, 0x2f6b4f, 0x7a5a35];
const TRUCK_COLORS = [0xd97324, 0x2a69b8, 0xb8382c, 0x2d8a68, 0xc9a227];
const BUS_COLORS = [0xb8382c, 0x2a69b8, 0x2e7d4f, 0xd28a1f];
const AUTO_COLORS = [0xe2ac1f, 0x2b2f36, 0xd9a91c];

function paletteForKind(kind: TrafficKind): readonly number[] {
  switch (kind) {
    case 'truck':
      return TRUCK_COLORS;
    case 'miniTruck':
      return TRUCK_COLORS;
    case 'bus':
      return BUS_COLORS;
    case 'privateBus':
      return BUS_COLORS;
    case 'autoClassic':
    case 'autoEv':
      return AUTO_COLORS;
    case 'motorcycle':
    case 'scooter':
      return TWO_WHEELER_COLORS;
    default:
      return CAR_COLORS;
  }
}

export class OdishaTrafficPool {
  readonly group = new THREE.Group();
  private readonly slots: TrafficSlot[] = [];
  private readonly rng = createRng(2026);
  private readonly maxPoolSize: number;
  private activeTargetCount = 0;
  private comboCount = 0;
  private comboDecayTimer = 0;
  private playerHitCooldownSec = 0;
  private playerSampleScratch: SplineSample | null = null;
  private slotSampleScratch: SplineSample | null = null;
  private readonly basisMat = new THREE.Matrix4();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly events: TrafficInteractionEvents = {
    nearMissCount: 0,
    nearMissCombo: 0,
    hitImpulse: 0,
    passByIntensity: 0,
    triggerHorn: false,
    inSlipstream: false,
  };

  constructor(maxPoolSize: number) {
    this.maxPoolSize = maxPoolSize;

    for (let i = 0; i < maxPoolSize; i++) {
      // Weighted authentic Indian highway traffic distribution across 11 vehicle types
      const kind: TrafficKind = TRAFFIC_MIX[i % TRAFFIC_MIX.length];
      const color = this.rng.pick(paletteForKind(kind));
      const mesh = buildTrafficProxy(kind, color);
      mesh.visible = false;
      this.group.add(mesh);

      this.slots.push({
        active: false,
        mesh,
        kind,
        dims: getTrafficDimensions(kind),
        s: 0,
        d: LANE_OFFSETS[0],
        targetD: LANE_OFFSETS[0],
        lane: 0,
        targetLane: 0,
        laneChangeCooldownSec: 0,
        speedMps: 18,
        nearMissAwarded: false,
        passByAwarded: false,
        cooldownSec: 0,
      });
    }
  }

  getActiveSlots(): readonly TrafficSlot[] {
    return this.slots;
  }

  getActiveCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n += 1;
    return n;
  }

  getComboCount(): number {
    return this.comboCount;
  }

  reset(playerS: number, track: SplineTrack, densityScale: number): void {
    this.comboCount = 0;
    this.comboDecayTimer = 0;
    this.playerHitCooldownSec = 0;
    this.activeTargetCount = Math.round(this.maxPoolSize * clamp(densityScale, 0, 1));
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (i < this.activeTargetCount) {
        // Spread traffic over ~1 km ahead of the player instead of packing it into the first 800 m.
        const rawS = (playerS + 150 + i * 95 + this.rng.range(-12, 18)) % track.totalLength;
        this.assignLaneAndSpeed(slot, rawS);
        slot.s = this.ensureLaneClearance(slot, rawS, track.totalLength, false);
        slot.active = true;
        slot.mesh.visible = true;
      } else {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }
  }

  update(
    dt: number,
    player: VehiclePhysicsState,
    playerSpec: CarSpec,
    track: SplineTrack,
    isEndless: boolean
  ): TrafficInteractionEvents {
    const events = this.events;
    events.nearMissCount = 0;
    events.nearMissCombo = this.comboCount;
    events.hitImpulse = 0;
    events.passByIntensity = 0;
    events.triggerHorn = false;
    events.inSlipstream = false;

    if (this.comboDecayTimer > 0) {
      this.comboDecayTimer = Math.max(0, this.comboDecayTimer - dt);
      if (this.comboDecayTimer === 0) this.comboCount = 0;
    }
    if (this.playerHitCooldownSec > 0) {
      this.playerHitCooldownSec = Math.max(0, this.playerHitCooldownSec - dt);
    }

    const playerSpeedKmh = mpsToKmh(Math.max(0, player.vLong));
    const playerHalfW = playerSpec.widthM * 0.5;
    const playerHalfL = playerSpec.lengthM * 0.5;
    const nitroGainRate =
      Number.isFinite(playerSpec.nitroGainRate) && playerSpec.nitroGainRate > 0
        ? playerSpec.nitroGainRate
        : 1.0;
    const playerSample = track.getSample(
      player.s,
      this.playerSampleScratch ?? (this.playerSampleScratch = track.getSample(0))
    );
    const playerMaxLateral = computeLateralLimit(
      playerSample.halfWidth,
      playerSample.shoulderWidth,
      playerSpec.widthM
    );

    for (const slot of this.slots) {
      if (!slot.active) continue;
      if (slot.cooldownSec > 0) slot.cooldownSec = Math.max(0, slot.cooldownSec - dt);

      slot.s += slot.speedMps * dt;
      const maxS = track.totalLength;
      if (slot.s >= maxS - 30) {
        if (isEndless) slot.s -= maxS - 60;
        else {
          slot.s = Math.max(20, player.s + this.rng.range(260, 560));
          this.assignLaneAndSpeed(slot, slot.s);
        }
      }

      let ds = slot.s - player.s;
      if (isEndless) {
        if (ds < -maxS * 0.5) ds += maxS;
        if (ds > maxS * 0.5) ds -= maxS;
      }

      // Recycle vehicles cleanly out of rear or far forward window with generous lane gaps
      if (ds < -95 || ds > 820) {
        const rawNext = player.s + this.rng.range(380, 720);
        const clampedNext = isEndless ? rawNext % (maxS - 40) : Math.min(maxS - 100, rawNext);
        this.assignLaneAndSpeed(slot, clampedNext);
        slot.s = this.ensureLaneClearance(slot, clampedNext, maxS, isEndless);
        ds = slot.s - player.s;
      }

      // Distance-cull distant unseen traffic so fogged vehicles cost 0 draw calls
      const inViewRange = ds >= -45 && ds <= 320;
      slot.mesh.visible = inViewRange;
      if (!inViewRange) continue;

      const sample = track.getSample(
        slot.s,
        this.slotSampleScratch ?? (this.slotSampleScratch = track.getSample(0))
      );
      const slotLaneLimit = Math.max(0.5, sample.halfWidth - slot.dims.width * 0.6);
      if (slot.laneChangeCooldownSec > 0) {
        slot.laneChangeCooldownSec = Math.max(0, slot.laneChangeCooldownSec - dt);
      }
      this.maybeStartLaneChange(slot, player.s, player.d, maxS, isEndless);
      const clampedTargetD = clamp(slot.targetD, -slotLaneLimit, slotLaneLimit);
      const prevD = slot.d;
      const lateralRate = Math.abs(clampedTargetD - slot.d) > 0.06 ? 1.35 : 6.0;
      slot.d = damp(slot.d, clampedTargetD, lateralRate, dt);
      const lateralVel = dt > 0 ? (slot.d - prevD) / dt : 0;

      slot.mesh.position
        .copy(sample.position)
        .addScaledVector(sample.right, slot.d)
        .addScaledVector(sample.up, 0.02);
      this.tmpFwd.copy(sample.tangent).negate();
      this.basisMat.makeBasis(sample.right, sample.up, this.tmpFwd);
      slot.mesh.quaternion.setFromRotationMatrix(this.basisMat);
      animateTrafficVehicle(slot.mesh, dt, slot.speedMps, sample.curvature, lateralVel);

      // Slipstream behind buses & cargo trucks
      const absD = Math.abs(slot.d - player.d);
      if (slot.dims.isLargeDraftSource && ds > 5.5 && ds < 36 && absD < 1.85 && player.vLong > 22) {
        events.inSlipstream = true;
      }

      // Doppler pass-by whoosh cue when flying past close vehicle
      if (!slot.passByAwarded && ds < 2.0 && ds > -4.0 && absD < 4.5 && playerSpeedKmh > 110) {
        slot.passByAwarded = true;
        events.passByIntensity = Math.max(events.passByIntensity, clamp(playerSpeedKmh / 280, 0.3, 1.0));
      }

      const minLat = playerHalfW + slot.dims.width * 0.5;
      const minLong = playerHalfL + slot.dims.length * 0.5;

      // Soft-elastic collision deflection preserves thrilling arcade flow while staying inside barriers
      if (
        slot.cooldownSec === 0 &&
        this.playerHitCooldownSec === 0 &&
        Math.abs(ds) < minLong - 0.15 &&
        absD < minLat - 0.08
      ) {
        const pushSign = player.d >= slot.d ? 1 : -1;
        const overlap = minLat - absD + 0.25;
        const resolved = resolveTrafficPush(player.d, pushSign, overlap, playerMaxLateral);
        const appliedPush = resolved.d - player.d;
        const wallSqueezed = resolved.wallBlocked || Math.abs(appliedPush) < overlap * 0.35;
        player.d = resolved.d;
        if (wallSqueezed) {
          // Squeezed against the barrier: shove traffic away and scrub more speed instead of clipping.
          slot.d = clamp(slot.d - pushSign * 0.55, -slotLaneLimit, slotLaneLimit);
          slot.targetD = slot.d;
          slot.laneChangeCooldownSec = Math.max(slot.laneChangeCooldownSec, 2.4);
          player.vLat += pushSign * 1.5;
          player.vLong = Math.max(player.vLong * 0.64, slot.speedMps * 0.55);
          player.wallHitImpulse = Math.max(player.wallHitImpulse, 0.92);
          events.hitImpulse = Math.max(events.hitImpulse, 0.92);
        } else {
          slot.targetD = slot.d;
          slot.laneChangeCooldownSec = Math.max(slot.laneChangeCooldownSec, 2.4);
          player.vLat += pushSign * 4.5;
          player.vLong = Math.max(player.vLong * 0.72, slot.speedMps * 0.65);
          player.wallHitImpulse = Math.max(player.wallHitImpulse, 0.78);
          events.hitImpulse = Math.max(events.hitImpulse, 0.85);
        }
        slot.cooldownSec = 0.7;
        this.playerHitCooldownSec = 0.35;
        slot.nearMissAwarded = true;
        this.comboCount = 0;
        continue;
      }

      // Near-Miss Combo (< 0.95 m lateral gap at > 90 km/h)
      if (
        !slot.nearMissAwarded &&
        playerSpeedKmh > 90 &&
        Math.abs(ds) < minLong + 1.4 &&
        absD >= minLat - 0.06 &&
        absD <= minLat + 0.95
      ) {
        slot.nearMissAwarded = true;
        this.comboCount = Math.min(5, this.comboCount + 1);
        this.comboDecayTimer = 4.2;
        events.nearMissCount += 1;
        events.nearMissCombo = this.comboCount;
        player.nearMissCount += 1;
        player.nitro = clamp(
          player.nitro + 0.065 * (1 + this.comboCount * 0.12) * nitroGainRate,
          0,
          1
        );
        if (
          slot.kind === 'autoClassic' ||
          slot.kind === 'autoEv' ||
          slot.kind === 'bus' ||
          slot.kind === 'privateBus' ||
          slot.kind === 'truck' ||
          slot.kind === 'miniTruck'
        ) {
          events.triggerHorn = true;
        }
      }
    }

    return events;
  }

  private maybeStartLaneChange(
    slot: TrafficSlot,
    playerS: number,
    playerD: number,
    maxS: number,
    isEndless: boolean
  ): void {
    if (slot.laneChangeCooldownSec > 0) return;
    const lookAhead = Math.max(24, slot.speedMps * 1.55);
    let blockedBySlower = false;
    for (const other of this.slots) {
      if (other === slot || !other.active || other.lane !== slot.lane) continue;
      let gap = other.s - slot.s;
      if (isEndless) {
        if (gap < -maxS * 0.5) gap += maxS;
        if (gap > maxS * 0.5) gap -= maxS;
      }
      const centreGap = (slot.dims.length + other.dims.length) * 0.5;
      if (gap > 0 && gap < lookAhead + centreGap && other.speedMps < slot.speedMps - 0.7) {
        blockedBySlower = true;
        break;
      }
    }
    if (!blockedBySlower) {
      slot.laneChangeCooldownSec = 0.45;
      return;
    }

    // Prefer moving toward the faster (right) lanes, then one lane back; heavy vehicles stay in 0-1.
    const allowed = allowedLanesForKind(slot.kind);
    const candidates = [slot.lane + 1, slot.lane - 1];
    for (const cand of candidates) {
      if (cand < 0 || cand >= LANE_OFFSETS.length || !allowed.includes(cand)) continue;
      if (!this.isLaneClearForChange(slot, cand, playerS, playerD, maxS, isEndless)) continue;
      slot.lane = cand;
      slot.targetLane = cand;
      slot.targetD = LANE_OFFSETS[cand] + this.rng.range(-0.26, 0.26);
      slot.laneChangeCooldownSec = this.rng.range(3.4, 6.2);
      return;
    }
    slot.laneChangeCooldownSec = this.rng.range(0.9, 1.8);
  }

  private isLaneClearForChange(
    slot: TrafficSlot,
    candidateLane: number,
    playerS: number,
    playerD: number,
    maxS: number,
    isEndless: boolean
  ): boolean {
    const candD = LANE_OFFSETS[candidateLane];
    let playerGap = slot.s - playerS;
    if (isEndless) {
      if (playerGap < -maxS * 0.5) playerGap += maxS;
      if (playerGap > maxS * 0.5) playerGap -= maxS;
    }
    // Never cut across the player's nose or slide into the player's lane right beside them.
    if (Math.abs(playerGap) < (slot.dims.length + 4.6) * 0.5 + 7 && Math.abs(playerD - candD) < 2.9) {
      return false;
    }
    for (const other of this.slots) {
      if (other === slot || !other.active) continue;
      if (other.lane !== candidateLane && other.targetLane !== candidateLane) continue;
      let gap = Math.abs(other.s - slot.s);
      if (isEndless) gap = Math.min(gap, maxS - gap);
      const minGap = Math.max(18, (slot.dims.length + other.dims.length) * 0.5 + 13);
      if (gap < minGap) return false;
    }
    return true;
  }

  private ensureLaneClearance(
    target: TrafficSlot,
    startS: number,
    maxS: number,
    isEndless: boolean
  ): number {
    let candidateS = startS;
    for (let attempt = 0; attempt < 8; attempt++) {
      let conflict = false;
      for (const other of this.slots) {
        if (other === target || !other.active) continue;
        let gap = Math.abs(candidateS - other.s);
        if (isEndless) gap = Math.min(gap, maxS - gap);
        const sameLane = other.lane === target.lane || other.targetLane === target.lane;
        // Same-lane gap keeps cruising room; cross-lane gap avoids spawning a side-by-side wall.
        const minGap = sameLane ? Math.max(55, (target.dims.length + other.dims.length) * 0.5 + 34) : 26;
        if (gap < minGap) {
          conflict = true;
          break;
        }
      }
      if (!conflict) break;
      const step = 48;
      candidateS = isEndless ? (candidateS + step) % (maxS - 40) : Math.min(maxS - 80, candidateS + step);
    }
    return candidateS;
  }

  private assignLaneAndSpeed(slot: TrafficSlot, s: number): void {
    slot.s = s;
    slot.nearMissAwarded = false;
    slot.passByAwarded = false;
    slot.cooldownSec = 0;

    // Strict Indian LEFT-hand lane convention (-d slow/heavy, +d sparse fast cars)
    if (slot.kind === 'autoClassic' || slot.kind === 'autoEv') {
      slot.lane = 0;
      slot.d = LANE_OFFSETS[0] + this.rng.range(-0.3, 0.3);
      slot.speedMps = this.rng.range(40, 56) / 3.6;
    } else if (slot.kind === 'motorcycle' || slot.kind === 'scooter') {
      const roll = this.rng.next();
      slot.lane = roll < 0.72 ? 0 : 1;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.42, 0.42);
      slot.speedMps = this.rng.range(42, 68) / 3.6;
    } else if (slot.kind === 'truck' || slot.kind === 'miniTruck') {
      slot.lane = this.rng.next() < 0.78 ? 0 : 1;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.22, 0.22);
      slot.speedMps =
        slot.kind === 'truck' ? this.rng.range(52, 72) / 3.6 : this.rng.range(50, 68) / 3.6;
    } else if (slot.kind === 'bus' || slot.kind === 'privateBus') {
      slot.lane = this.rng.next() < 0.72 ? 1 : 0;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.2, 0.2);
      slot.speedMps = this.rng.range(62, 86) / 3.6;
    } else {
      const roll = this.rng.next();
      slot.lane = roll < 0.45 ? 1 : roll < 0.88 ? 2 : 3;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.28, 0.28);
      slot.speedMps =
        slot.kind === 'hatchback'
          ? this.rng.range(70, 96) / 3.6
          : slot.lane === 1
            ? this.rng.range(78, 98) / 3.6
            : this.rng.range(92, 118) / 3.6;
    }
    slot.targetLane = slot.lane;
    slot.targetD = slot.d;
    slot.laneChangeCooldownSec = this.rng.range(0.8, 3.4);
  }

  dispose(): void {
    disposeObjectTree(this.group, getSharedVehicleAoTextures());
  }
}
