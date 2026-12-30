import type { ZoneDefinition } from './types';

// Odisha geography note (compressed Grand Tour segment):
// Gopalpur-on-Sea, Ganjam district — beach road and old port area east of Berhampur.
// The real beach is ~15 km from Berhampur city; compressed here into a gameplay slice.
export const GOPALPUR_ZONE: ZoneDefinition = {
  id: 'gopalpur',
  order: 2,
  name: 'Gopalpur-on-Sea Beach Road',
  shortName: 'Gopalpur Coast',
  regionLabel: 'Lighthouse • Bay of Bengal • Golden Hour',
  timeOfDayLabel: 'Golden Hour',
  lengthM: 1800,
  roadHalfWidthM: 7.4,
  shoulderWidthM: 2.3,
  palette: {
    skyTopHex: 0x35598c,
    skyMidHex: 0xc27a5c,
    skyHorizonHex: 0xffce8c,
    fogHex: 0xdda77a,
    fogDensity: 0.0011,
    sunDir: [0.78, 0.16, -0.6],
    sunColorHex: 0xffc37a,
    sunIntensity: 2.95,
    hemiSkyHex: 0xf0b98d,
    hemiGroundHex: 0x6c533a,
    hemiIntensity: 1.02,
    groundHex: 0xc9a26a,
    accentHex: 0xe89a3c,
    lampColorHex: 0xffe1b0,
    exposure: 1.02,
    starVisibility: 0.04,
  },
  gantries: [
    {
      offsetM: 560,
      title: 'GOPALPUR-ON-SEA',
      subtitle: 'LIGHTHOUSE  &  BAY OF BENGAL',
      odiaText: 'ଗୋପାଳପୁର',
      boardColor: 'blue',
    },
    {
      offsetM: 1750,
      title: 'CHILIKA  LAKEFRONT',
      subtitle: 'RAMBHA  •  BARKUL  •  LAGOON ROAD',
      odiaText: 'ଚିଲିକା',
      boardColor: 'green',
    },
  ],
  hasWetPatches: false,
  hasBridgeJoints: false,
  mapCoords: [284, 294],
};
