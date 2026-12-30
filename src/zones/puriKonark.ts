import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Puri–Konark Marine Drive (~35 km real) runs along the Bay of Bengal through the
// Balukhand-Konark coastal casuarina belt past Chandrabhaga towards Konark Sun Temple.
// Compressed here into a single gameplay-length coastal slice.
export const PURI_KONARK_ZONE: ZoneDefinition = {
  id: 'puriKonark',
  order: 5,
  name: 'Puri–Konark Marine Drive',
  shortName: 'Puri-Konark',
  regionLabel: 'Balukhand Casuarina • Chandrabhaga • Moonlit Coast',
  timeOfDayLabel: 'Clear Moonlit Night',
  lengthM: 1900,
  roadHalfWidthM: 7.4,
  shoulderWidthM: 2.2,
  palette: {
    skyTopHex: 0x071226,
    skyMidHex: 0x142a4c,
    skyHorizonHex: 0x34527a,
    fogHex: 0x223a58,
    fogDensity: 0.0011,
    sunDir: [0.55, 0.3, -0.7],
    sunColorHex: 0xcfe0ff,
    sunIntensity: 1.2,
    hemiSkyHex: 0x4f6fa8,
    hemiGroundHex: 0x1c1c20,
    hemiIntensity: 0.85,
    groundHex: 0x4a4438,
    accentHex: 0xffb35c,
    lampColorHex: 0xffd9a0,
    exposure: 1.15,
    starVisibility: 0.95,
  },
  gantries: [
    {
      offsetM: 380,
      title: 'PURI-KONARK  MARINE DR',
      subtitle: 'BALUKHAND  CASUARINA  CORRIDOR',
      odiaText: 'ପୁରୀ-କୋଣାର୍କ',
      boardColor: 'blue',
      isKonarkArch: true,
    },
    {
      offsetM: 1020,
      title: 'CHANDRABHAGA  COAST',
      subtitle: 'KONARK  SUN  TEMPLE  ROAD',
      boardColor: 'blue',
      isKonarkArch: true,
    },
    {
      offsetM: 1840,
      title: 'HIRAKUD  DAM',
      subtitle: 'GRAND TOUR FINALE  •  EXPRESS LINK',
      odiaText: 'ହୀରାକୁଦ',
      boardColor: 'green',
      isKonarkArch: true,
    },
  ],
  hasWetPatches: false,
  hasBridgeJoints: false,
  mapCoords: [396, 232],
};
