import type { ZoneId } from '../core/types';
import { BERHAMPUR_ZONE } from './berhampur';
import { BHUBANESWAR_ZONE } from './bhubaneswar';
import { CHILIKA_ZONE } from './chilika';
import { GOPALPUR_ZONE } from './gopalpur';
import { HIRAKUD_ZONE } from './hirakud';
import { PURI_KONARK_ZONE } from './puriKonark';
import type { ZoneDefinition } from './types';

const REGISTERED_ZONES: ZoneDefinition[] = [
  BERHAMPUR_ZONE,
  GOPALPUR_ZONE,
  CHILIKA_ZONE,
  BHUBANESWAR_ZONE,
  PURI_KONARK_ZONE,
  HIRAKUD_ZONE,
];

const ZONE_MAP = new Map<ZoneId, ZoneDefinition>(REGISTERED_ZONES.map((z) => [z.id, z]));

export function getGrandTourZones(): readonly ZoneDefinition[] {
  return REGISTERED_ZONES;
}

export function getZoneDefinition(id: ZoneId): ZoneDefinition {
  const zone = ZONE_MAP.get(id);
  if (!zone) {
    throw new Error(`Zone "${id}" is not registered.`);
  }
  return zone;
}

/**
 * Extension seam for future zones (e.g., `deomaliHills` Koraput mountain hairpins)
 * without refactoring spline, physics, HUD, or map selector modules.
 */
export function registerExtraZone(zone: ZoneDefinition): void {
  if (ZONE_MAP.has(zone.id)) return;
  REGISTERED_ZONES.push(zone);
  REGISTERED_ZONES.sort((a, b) => a.order - b.order);
  ZONE_MAP.set(zone.id, zone);
}
