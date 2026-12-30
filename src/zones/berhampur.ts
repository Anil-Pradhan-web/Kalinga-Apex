import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Berhampur (Brahmapur), Ganjam district — NH-16 urban corridor near Lanjipalli.
// Real-world NH-16 passes through Berhampur; this ~1.85 km segment is a stylised
// gameplay-length slice, not a 1:1 scale road survey.
export const BERHAMPUR_ZONE: ZoneDefinition = {
  id: 'berhampur',
  order: 1,
  name: 'Berhampur NH-16 Urban Corridor',
  shortName: 'Berhampur NH-16',
  regionLabel: 'Silk City • Ganjam • Late Afternoon',
  timeOfDayLabel: 'Warm Late Afternoon',
  lengthM: 1850,
  roadHalfWidthM: 7.5,
  shoulderWidthM: 2.2,
  palette: {
    skyTopHex: 0x35689f,
    skyMidHex: 0x86add0,
    skyHorizonHex: 0xf2c592,
    fogHex: 0xd8b99c,
    fogDensity: 0.0012,
    sunDir: [0.55, 0.42, -0.72],
    sunColorHex: 0xffe3ba,
    sunIntensity: 2.55,
    hemiSkyHex: 0xa8c8e8,
    hemiGroundHex: 0x6b5a48,
    hemiIntensity: 0.95,
    groundHex: 0x6b6048,
    accentHex: 0xd98a2b,
    lampColorHex: 0xffd9a0,
    exposure: 1.0,
    starVisibility: 0.0,
  },
  gantries: [
    {
      offsetM: 120,
      title: 'BERHAMPUR  NH-16',
      subtitle: 'SILK CITY  •  GANJAM',
      odiaText: 'ବ୍ରହ୍ମପୁର',
      boardColor: 'green',
    },
    {
      offsetM: 680,
      title: 'LANJIPALLI  JUNCTION',
      subtitle: 'GOPALPUR ROAD  •  CITY CENTRE',
      boardColor: 'green',
    },
    {
      offsetM: 1320,
      title: 'NH-16  TO  GOPALPUR',
      subtitle: 'KEEP LEFT  •  HEAVY VEHICLES',
      odiaText: 'ଗୋପାଳପୁର',
      boardColor: 'blue',
    },
    {
      offsetM: 1810,
      title: 'GOPALPUR-ON-SEA',
      subtitle: 'BAY OF BENGAL  •  COASTAL ROAD',
      odiaText: 'ଗୋପାଳପୁର',
      boardColor: 'green',
    },
  ],
  hasWetPatches: true,
  hasBridgeJoints: true,
  mapCoords: [256, 286],
};
