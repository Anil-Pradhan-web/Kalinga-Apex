import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Bhubaneswar — Janpath / NH-16 city corridor with flyover and the Dhauli hill
// (Dhauli Shanti Stupa lies south of the city near the Daya river; Janpath is central).
// Compressed into a single gameplay-length slice; not a literal road alignment.
export const BHUBANESWAR_ZONE: ZoneDefinition = {
  id: 'bhubaneswar',
  order: 4,
  name: 'Bhubaneswar City Circuit',
  shortName: 'Bhubaneswar',
  regionLabel: 'Janpath • Khandagiri • Dhauli • Blue Hour',
  timeOfDayLabel: 'Blue Hour',
  lengthM: 2000,
  roadHalfWidthM: 7.8,
  shoulderWidthM: 2.1,
  palette: {
    skyTopHex: 0x18284a,
    skyMidHex: 0x3f5782,
    skyHorizonHex: 0xc98c6a,
    fogHex: 0x726c7e,
    fogDensity: 0.0013,
    sunDir: [-0.35, 0.3, -0.88],
    sunColorHex: 0xffb07a,
    sunIntensity: 1.55,
    hemiSkyHex: 0x6d86b8,
    hemiGroundHex: 0x2c2c34,
    hemiIntensity: 0.9,
    groundHex: 0x343a3c,
    accentHex: 0xffb35c,
    lampColorHex: 0xffe0b0,
    exposure: 1.12,
    starVisibility: 0.22,
  },
  gantries: [
    {
      offsetM: 420,
      title: 'BHUBANESWAR  NH-16',
      subtitle: 'KHANDAGIRI  •  JANPATH',
      odiaText: 'ଭୁବନେଶ୍ୱର',
      boardColor: 'green',
    },
    {
      offsetM: 1220,
      title: 'DHAULI  SHANTI  STUPA',
      subtitle: 'PEACE PAGODA  •  RIGHT RIDGE',
      boardColor: 'blue',
    },
    {
      offsetM: 1940,
      title: 'PURI-KONARK  MARINE DR',
      subtitle: 'BALUKHAND  •  CASUARINA COAST',
      odiaText: 'ପୁରୀ-କୋଣାର୍କ',
      boardColor: 'green',
    },
  ],
  hasWetPatches: true,
  hasBridgeJoints: true,
  mapCoords: [358, 206],
};
