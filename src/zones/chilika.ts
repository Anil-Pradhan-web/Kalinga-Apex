import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Chilika Lake lagoon corridor near Rambha / Barkul / Balugaon (Ganjam–Khordha).
// The lake is a brackish coastal lagoon; Kalijai island temple and Barkul jetty are real places.
export const CHILIKA_ZONE: ZoneDefinition = {
  id: 'chilika',
  order: 3,
  name: 'Chilika Lakefront',
  shortName: 'Chilika Lagoon',
  regionLabel: 'Brackish Lagoon • Rambha–Barkul • Afternoon Haze',
  timeOfDayLabel: 'Coastal Afternoon',
  lengthM: 2000,
  roadHalfWidthM: 7.4,
  shoulderWidthM: 2.2,
  palette: {
    skyTopHex: 0x3d73ad,
    skyMidHex: 0x86b6d6,
    skyHorizonHex: 0xd9e2d2,
    fogHex: 0xb8cdd0,
    fogDensity: 0.00105,
    sunDir: [0.6, 0.45, -0.66],
    sunColorHex: 0xfff0d2,
    sunIntensity: 2.7,
    hemiSkyHex: 0xb8d7ee,
    hemiGroundHex: 0x556b4e,
    hemiIntensity: 0.98,
    groundHex: 0x55704e,
    accentHex: 0x4fa38a,
    lampColorHex: 0xffe6bd,
    exposure: 1.0,
    starVisibility: 0.0,
  },
  gantries: [
    {
      offsetM: 460,
      title: 'CHILIKA  LAKEFRONT',
      subtitle: 'RAMBHA  •  BARKUL  •  BALUGAON',
      odiaText: 'ଚିଲିକା',
      boardColor: 'blue',
    },
    {
      offsetM: 1940,
      title: 'BHUBANESWAR',
      subtitle: 'KHANDAGIRI  •  JANPATH  ROAD',
      odiaText: 'ଭୁବନେଶ୍ୱର',
      boardColor: 'green',
    },
  ],
  hasWetPatches: false,
  hasBridgeJoints: false,
  mapCoords: [322, 258],
};
