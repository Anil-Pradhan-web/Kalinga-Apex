import * as THREE from 'three';
import type { CarSpec, VehiclePhysicsState } from '../core/types';
import type { SplineTrack } from '../world/splineTrack';
import {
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
  lane: number;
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
const SEDAN_COLORS = [0xe8edf5, 0x9aa4b4, 0xc73832, 0x355c7d, 0x5c7258];
const TRUCK_COLORS = [0xd97324, 0x2a69b8, 0xb8382c, 0x2d8a68];

export class OdishaTrafficPool {
  readonly group = new THREE.Group();
  private readonly slots: TrafficSlot[] = [];
  private readonly rng = createRng(2026);
  private readonly maxPoolSize: number;
  private activeTargetCount = 0;
  private comboCount = 0;
  private comboDecayTimer = 0;
  private readonly basisMat = new THREE.Matrix4();
  private readonly tmpFwd = new THREE.Vector3();

  constructor(maxPoolSize: number) {
    this.maxPoolSize = maxPoolSize;

    for (let i = 0; i < maxPoolSize; i++) {
      // Weighted authentic Indian highway traffic distribution
      const roll = i % 10;
      const kind: TrafficKind =
        roll === 0 || roll === 5
          ? 'autoClassic'
          : roll === 8
            ? 'autoEv'
            : roll === 2 || roll === 7
              ? 'bus'
              : roll === 4 || roll === 9
                ? 'truck'
                : 'sedan';

      const color = kind === 'truck' ? this.rng.pick(TRUCK_COLORS) : this.rng.pick(SEDAN_COLORS);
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
        lane: 0,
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
    this.activeTargetCount = Math.round(this.maxPoolSize * clamp(densityScale, 0, 1));
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (i < this.activeTargetCount) {
        const rawS = (playerS + 95 + i * 48 + this.rng.range(-10, 14)) % track.totalLength;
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
    const events: TrafficInteractionEvents = {
      nearMissCount: 0,
      nearMissCombo: this.comboCount,
      hitImpulse: 0,
      passByIntensity: 0,
      triggerHorn: false,
      inSlipstream: false,
    };

    if (this.comboDecayTimer > 0) {
      this.comboDecayTimer = Math.max(0, this.comboDecayTimer - dt);
      if (this.comboDecayTimer === 0) this.comboCount = 0;
    }

    const playerSpeedKmh = mpsToKmh(Math.max(0, player.vLong));
    const playerHalfW = playerSpec.widthM * 0.5;
    const playerHalfL = playerSpec.lengthM * 0.5;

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

      // Recycle vehicles cleanly out of rear or far forward window with >= 32m inter-vehicle lane gap
      if (ds < -95 || ds > 620) {
        const rawNext = player.s + this.rng.range(240, 560);
        const clampedNext = isEndless ? rawNext % (maxS - 40) : Math.min(maxS - 80, rawNext);
        this.assignLaneAndSpeed(slot, clampedNext);
        slot.s = this.ensureLaneClearance(slot, clampedNext, maxS, isEndless);
        ds = slot.s - player.s;
      }

      // Distance-cull distant unseen traffic so fogged vehicles cost 0 draw calls
      const inViewRange = ds >= -45 && ds <= 320;
      slot.mesh.visible = inViewRange;
      if (!inViewRange) continue;

      const sample = track.getSample(slot.s);
      const laneOffset = clamp(slot.d, -sample.halfWidth + slot.dims.width * 0.6, sample.halfWidth - slot.dims.width * 0.6);
      slot.d = damp(slot.d, laneOffset, 6, dt);

      slot.mesh.position
        .copy(sample.position)
        .addScaledVector(sample.right, slot.d)
        .addScaledVector(sample.up, 0.02);
      this.tmpFwd.copy(sample.tangent).negate();
      this.basisMat.makeBasis(sample.right, sample.up, this.tmpFwd);
      slot.mesh.quaternion.setFromRotationMatrix(this.basisMat);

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

      // Soft-elastic collision deflection preserves thrilling arcade flow
      if (slot.cooldownSec === 0 && Math.abs(ds) < minLong - 0.15 && absD < minLat - 0.08) {
        const pushSign = player.d >= slot.d ? 1 : -1;
        player.d += pushSign * (minLat - absD + 0.25);
        player.vLat += pushSign * 4.5;
        player.vLong = Math.max(player.vLong * 0.72, slot.speedMps * 0.65);
        player.wallHitImpulse = Math.max(player.wallHitImpulse, 0.78);
        slot.cooldownSec = 0.7;
        slot.nearMissAwarded = true;
        this.comboCount = 0;
        events.hitImpulse = Math.max(events.hitImpulse, 0.85);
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
        player.nitro = clamp(player.nitro + 0.065 * (1 + this.comboCount * 0.12), 0, 1);
        if (slot.kind === 'autoClassic' || slot.kind === 'autoEv' || slot.kind === 'bus' || slot.kind === 'truck') {
          events.triggerHorn = true;
        }
      }
    }

    return events;
  }

  private ensureLaneClearance(
    target: TrafficSlot,
    startS: number,
    maxS: number,
    isEndless: boolean
  ): number {
    let candidateS = startS;
    for (let attempt = 0; attempt < 5; attempt++) {
      let conflict = false;
      for (const other of this.slots) {
        if (other === target || !other.active || other.lane !== target.lane) continue;
        let gap = Math.abs(candidateS - other.s);
        if (isEndless) gap = Math.min(gap, maxS - gap);
        const minGap = Math.max(32, (target.dims.length + other.dims.length) * 0.5 + 22);
        if (gap < minGap) {
          conflict = true;
          break;
        }
      }
      if (!conflict) break;
      candidateS = isEndless ? (candidateS + 38) % (maxS - 40) : Math.min(maxS - 60, candidateS + 38);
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
      slot.d = LANE_OFFSETS[0] + this.rng.range(-0.35, 0.35);
      slot.speedMps = this.rng.range(46, 62) / 3.6;
    } else if (slot.kind === 'truck') {
      slot.lane = this.rng.next() < 0.78 ? 0 : 1;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.25, 0.25);
      slot.speedMps = this.rng.range(56, 74) / 3.6;
    } else if (slot.kind === 'bus') {
      slot.lane = 1;
      slot.d = LANE_OFFSETS[1] + this.rng.range(-0.2, 0.2);
      slot.speedMps = this.rng.range(66, 86) / 3.6;
    } else {
      const roll = this.rng.next();
      slot.lane = roll < 0.48 ? 1 : roll < 0.88 ? 2 : 3;
      slot.d = LANE_OFFSETS[slot.lane] + this.rng.range(-0.3, 0.3);
      slot.speedMps =
        slot.lane === 1
          ? this.rng.range(78, 96) / 3.6
          : this.rng.range(95, 118) / 3.6;
    }
  }

  dispose(): void {
    disposeObjectTree(this.group, getSharedVehicleAoTextures());
  }
}
