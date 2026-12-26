import type { ZoneId } from '../core/types';

export interface ZonePalette {
  skyTopHex: number;
  skyMidHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  sunDir: readonly [number, number, number];
  sunColorHex: number;
  sunIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  groundHex: number;
  accentHex: number;
  lampColorHex: number;
  exposure: number;
  starVisibility: number;
}

export interface ZoneGantrySpec {
  offsetM: number;
  title: string;
  subtitle: string;
  odiaText?: string;
  boardColor: 'green' | 'blue';
  isFinish?: boolean;
  isKonarkArch?: boolean;
}

export interface ZoneDefinition {
  id: ZoneId;
  order: number;
  name: string;
  shortName: string;
  regionLabel: string;
  timeOfDayLabel: string;
  lengthM: number;
  roadHalfWidthM: number;
  shoulderWidthM: number;
  palette: ZonePalette;
  gantries: readonly ZoneGantrySpec[];
  hasWetPatches: boolean;
  hasBridgeJoints: boolean;
  mapCoords: readonly [number, number];
}
