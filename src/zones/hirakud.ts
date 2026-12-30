import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Hirakud Dam, Sambalpur district — Mahanadi river dam crest road with reservoir on
// one side and the spillway / downstream river on the other. Compressed into a
// gameplay-length finale slice (real Hirakud is far inland from the coast).
export const HIRAKUD_ZONE: ZoneDefinition = {
  id: 'hirakud',
  order: 6,
  name: 'Hirakud Dam Crest',
  shortName: 'Hirakud Dam',
  regionLabel: 'Mahanadi Reservoir • Spillway • Misty Morning',
  timeOfDayLabel: 'Misty Morning',
  lengthM: 1750,
  roadHalfWidthM: 6.9,
  shoulderWidthM: 1.9,
  palette: {
    skyTopHex: 0x4f78a8,
    skyMidHex: 0x9bb7cf,
    skyHorizonHex: 0xe6d7c2,
    fogHex: 0xc9d4da,
    fogDensity: 0.00145,
    sunDir: [0.8, 0.25, -0.55],
    sunColorHex: 0xfff3dc,
    sunIntensity: 2.4,
    hemiSkyHex: 0xc2d9ea,
    hemiGroundHex: 0x55666e,
    hemiIntensity: 1.0,
    groundHex: 0x5b6a66,
    accentHex: 0xd9b25c,
    lampColorHex: 0xffe3b8,
    exposure: 1.0,
    starVisibility: 0.0,
  },
  gantries: [
    {
      offsetM: 280,
      title: 'HIRAKUD  DAM  CREST',
      subtitle: 'RESERVOIR LEFT  •  SPILLWAY RIGHT',
      odiaText: 'ହୀରାକୁଦ',
      boardColor: 'blue',
    },
    {
      offsetM: 1680,
      title: 'GRAND TOUR  FINISH',
      subtitle: 'KALINGA APEX  •  ODISHA',
      boardColor: 'green',
      isFinish: true,
    },
  ],
  hasWetPatches: true,
  hasBridgeJoints: true,
  mapCoords: [192, 134],
};
