import * as THREE from 'three';
import type { RoadSurface, ZoneId } from '../core/types';
import type { ZoneDefinition } from '../zones/types';
import { clamp, lerp } from '../utils/math';

export interface ZoneBoundary {
  zone: ZoneDefinition;
  startS: number;
  endS: number;
  midS: number;
  halfLen: number;
}

export interface SplineSample {
  s: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  curvature: number;
  slope: number;
  bankRad: number;
  halfWidth: number;
  shoulderWidth: number;
  isFlyover: boolean;
  isExpansionJoint: boolean;
  zone: ZoneDefinition;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const LUT_STEP_M = 4.0;

export class SplineTrack {
  readonly totalLength: number;
  readonly zones: readonly ZoneDefinition[];
  readonly zoneBoundaries: readonly ZoneBoundary[];
  private readonly samples: SplineSample[] = [];
  private readonly curve: THREE.CatmullRomCurve3;

  constructor(zones: readonly ZoneDefinition[]) {
    this.zones = zones;
    const points = buildGrandTourControlPoints();
    this.curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.45);
    this.totalLength = this.curve.getLength();

    const totalDefined = zones.reduce((acc, z) => acc + z.lengthM, 0);
    const scaleRatio = this.totalLength / Math.max(1, totalDefined);

    let cursor = 0;
    const boundaries: ZoneBoundary[] = [];
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      const startS = cursor;
      const endS =
        i === zones.length - 1
          ? this.totalLength
          : Math.min(this.totalLength, cursor + zone.lengthM * scaleRatio);
      boundaries.push({
        zone,
        startS,
        endS,
        midS: (startS + endS) * 0.5,
        halfLen: (endS - startS) * 0.5,
      });
      cursor = endS;
    }
    this.zoneBoundaries = boundaries;

    const count = Math.ceil(this.totalLength / LUT_STEP_M) + 1;
    const rawPos: THREE.Vector3[] = [];
    const rawTan: THREE.Vector3[] = [];
    const rawRight: THREE.Vector3[] = [];

    for (let i = 0; i < count; i++) {
      const s = Math.min(i * LUT_STEP_M, this.totalLength);
      const u = clamp(s / this.totalLength, 0, 1);
      const p = this.curve.getPointAt(u);
      const t = this.curve.getTangentAt(u).normalize();
      // Right-handed rule: T x U gives +RIGHT (+d), -RIGHT (-d) is LEFT.
      const r = new THREE.Vector3().crossVectors(t, WORLD_UP).normalize();
      rawPos.push(p);
      rawTan.push(t);
      rawRight.push(r);
    }

    for (let i = 0; i < count; i++) {
      const s = Math.min(i * LUT_STEP_M, this.totalLength);
      const prevIdx = Math.max(0, i - 2);
      const nextIdx = Math.min(count - 1, i + 2);
      const ds = Math.max(LUT_STEP_M, (nextIdx - prevIdx) * LUT_STEP_M);

      const tanDelta = new THREE.Vector3().subVectors(rawTan[nextIdx], rawTan[prevIdx]);
      // Positive curvature = road bends RIGHT (+d)
      const curvature = tanDelta.dot(rawRight[i]) / ds;
      const slope = Math.asin(clamp(rawTan[i].y, -0.45, 0.45));
      const bankRad = clamp(curvature * 14.0, -0.095, 0.095);

      const up = new THREE.Vector3().crossVectors(rawRight[i], rawTan[i]).normalize();
      const bankedRight = rawRight[i].clone().applyAxisAngle(rawTan[i], -bankRad).normalize();
      const bankedUp = up.clone().applyAxisAngle(rawTan[i], -bankRad).normalize();

      const boundary = this.findBoundaryAt(s);
      const localS = s - boundary.startS;
      const zone = boundary.zone;

      const isFlyover =
        (zone.id === 'berhampur' && localS >= 500 && localS <= 1040) ||
        (zone.id === 'bhubaneswar' && localS >= 340 && localS <= 1320) ||
        (zone.id === 'hirakud' && localS >= 100);

      const jointSpacing = zone.id === 'hirakud' ? 36 : 48;
      const isExpansionJoint =
        zone.hasBridgeJoints && isFlyover && Math.abs((localS % jointSpacing) - jointSpacing * 0.5) < 2.2;

      this.samples.push({
        s,
        position: rawPos[i],
        tangent: rawTan[i],
        right: bankedRight,
        up: bankedUp,
        curvature,
        slope,
        bankRad,
        halfWidth: zone.roadHalfWidthM,
        shoulderWidth: zone.shoulderWidthM,
        isFlyover,
        isExpansionJoint,
        zone,
      });
    }
  }

  findBoundaryAt(s: number): ZoneBoundary {
    for (const b of this.zoneBoundaries) {
      if (s <= b.endS) return b;
    }
    return this.zoneBoundaries[this.zoneBoundaries.length - 1];
  }

  findZoneAt(s: number): ZoneDefinition {
    return this.findBoundaryAt(s).zone;
  }

  getBoundaryById(id: ZoneId): ZoneBoundary {
    return this.zoneBoundaries.find((b) => b.zone.id === id) ?? this.zoneBoundaries[0];
  }

  getZoneStartS(id: ZoneId): number {
    return this.getBoundaryById(id).startS;
  }

  getNextZone(id: ZoneId): ZoneDefinition | null {
    const idx = this.zoneBoundaries.findIndex((b) => b.zone.id === id);
    if (idx < 0 || idx >= this.zoneBoundaries.length - 1) return null;
    return this.zoneBoundaries[idx + 1].zone;
  }

  getSample(s: number, out?: SplineSample): SplineSample {
    const clampedS = clamp(s, 0, this.totalLength);
    const fIdx = clampedS / LUT_STEP_M;
    const idx = Math.floor(fIdx);
    const nextIdx = Math.min(this.samples.length - 1, idx + 1);
    const a = this.samples[Math.min(idx, this.samples.length - 1)];
    const b = this.samples[nextIdx];
    const t = fIdx - idx;

    const target: SplineSample =
      out ??
      {
        s: clampedS,
        position: new THREE.Vector3(),
        tangent: new THREE.Vector3(),
        right: new THREE.Vector3(),
        up: new THREE.Vector3(),
        curvature: 0,
        slope: 0,
        bankRad: 0,
        halfWidth: 0,
        shoulderWidth: 0,
        isFlyover: false,
        isExpansionJoint: false,
        zone: a.zone,
      };

    target.s = clampedS;
    target.position.lerpVectors(a.position, b.position, t);
    target.tangent.lerpVectors(a.tangent, b.tangent, t).normalize();
    target.right.lerpVectors(a.right, b.right, t).normalize();
    target.up.lerpVectors(a.up, b.up, t).normalize();
    target.curvature = lerp(a.curvature, b.curvature, t);
    target.slope = lerp(a.slope, b.slope, t);
    target.bankRad = lerp(a.bankRad, b.bankRad, t);
    target.halfWidth = lerp(a.halfWidth, b.halfWidth, t);
    target.shoulderWidth = lerp(a.shoulderWidth, b.shoulderWidth, t);
    target.isFlyover = a.isFlyover || b.isFlyover;
    target.isExpansionJoint = a.isExpansionJoint;
    target.zone = a.zone;
    return target;
  }

  getRoadFloorY(s: number): number {
    const clampedS = clamp(s, 0, this.totalLength);
    const fIdx = clampedS / LUT_STEP_M;
    const idx = Math.floor(fIdx);
    const nextIdx = Math.min(this.samples.length - 1, idx + 1);
    const a = this.samples[Math.min(idx, this.samples.length - 1)];
    const b = this.samples[nextIdx];
    return lerp(a.position.y, b.position.y, fIdx - idx);
  }

  getAllSamples(): readonly SplineSample[] {
    return this.samples;
  }

  roadToWorld(s: number, d: number, heightOffset = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const sample = this.getSample(s);
    return out
      .copy(sample.position)
      .addScaledVector(sample.right, d)
      .addScaledVector(sample.up, heightOffset);
  }

  evaluateSurface(s: number, d: number, sampleOverride?: SplineSample): RoadSurface {
    const sample = sampleOverride ?? this.getSample(s);
    const absD = Math.abs(d);
    if (absD > sample.halfWidth) return 'shoulder';
    if (absD >= sample.halfWidth - 0.62) return 'kerb';
    if (sample.zone.hasWetPatches) {
      const b = this.findBoundaryAt(s);
      const localS = s - b.startS;
      if (
        (sample.zone.id === 'berhampur' && ((localS > 340 && localS < 460 && d < -0.5) || (localS > 1340 && localS < 1490 && d > 0.2))) ||
        (sample.zone.id === 'bhubaneswar' && ((localS > 480 && localS < 760) || (localS > 1280 && localS < 1560))) ||
        (sample.zone.id === 'hirakud' && localS > 600 && localS < 1200 && d > 0.5)
      ) {
        return 'wet';
      }
    }
    return 'asphalt';
  }
}

function buildGrandTourControlPoints(): THREE.Vector3[] {
  // Continuous ~11.3 km sweeping Odisha highway heading generally -Z with iconic elevations & coastal curves.
  return [
    // Zone 1: Berhampur NH-16 (~0 - 1,850 m) — dusk expressway + Lanjipalli flyover (+11 m)
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -240),
    new THREE.Vector3(46, 2.0, -480),
    new THREE.Vector3(106, 10.6, -720),
    new THREE.Vector3(80, 10.8, -960),
    new THREE.Vector3(-12, 2.4, -1210),
    new THREE.Vector3(-82, 0.2, -1480),
    new THREE.Vector3(-42, 0.4, -1820),

    // Zone 2: Gopalpur-on-Sea Beach (~1,850 - 3,650 m) — gentle coastal curves, sea RIGHT (+X)
    new THREE.Vector3(12, 0.5, -2140),
    new THREE.Vector3(88, 1.0, -2460),
    new THREE.Vector3(120, 1.2, -2800),
    new THREE.Vector3(72, 0.8, -3140),
    new THREE.Vector3(10, 0.6, -3480),
    new THREE.Vector3(-24, 0.8, -3650),

    // Zone 3: Chilika Lakefront (~3,650 - 5,650 m) — sweeping lake curves, Eastern Ghats LEFT, lagoon RIGHT
    new THREE.Vector3(-46, 1.2, -3980),
    new THREE.Vector3(-12, 1.5, -4340),
    new THREE.Vector3(56, 1.4, -4700),
    new THREE.Vector3(102, 1.8, -5080),
    new THREE.Vector3(64, 1.5, -5440),
    new THREE.Vector3(14, 1.2, -5650),

    // Zone 4: Bhubaneswar Night Circuit (~5,650 - 7,650 m) — Janpath elevated flyover (+10 m), Dhauli RIGHT
    new THREE.Vector3(-34, 2.0, -5980),
    new THREE.Vector3(-86, 9.6, -6340),
    new THREE.Vector3(-48, 10.4, -6720),
    new THREE.Vector3(28, 9.2, -7080),
    new THREE.Vector3(78, 2.4, -7400),
    new THREE.Vector3(56, 0.8, -7650),

    // Zone 5: Puri–Konark Marine Drive (~7,650 - 9,550 m) — casuarina LEFT, starry ocean RIGHT
    new THREE.Vector3(8, 0.6, -7980),
    new THREE.Vector3(-64, 0.6, -8340),
    new THREE.Vector3(-92, 0.8, -8700),
    new THREE.Vector3(-38, 1.0, -9060),
    new THREE.Vector3(18, 1.4, -9380),
    new THREE.Vector3(44, 4.0, -9550),

    // Zone 6: Hirakud Dam Finale (~9,550 - 11,300 m) — elevated concrete dam crest (+12.5 m) fast sprint
    new THREE.Vector3(36, 11.8, -9880),
    new THREE.Vector3(16, 12.6, -10260),
    new THREE.Vector3(0, 12.6, -10660),
    new THREE.Vector3(0, 12.6, -11040),
    new THREE.Vector3(0, 12.6, -11340),
  ];
}
