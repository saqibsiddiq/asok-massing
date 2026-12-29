import type { FloorUse } from '../rules/types.ts';

export const USE_COLOURS: Record<FloorUse, string> = {
  residential: '#d3b28a', office: '#7f94a8', retail: '#b9694c', parking: '#a19d95', lobby: '#eadfc6', hotel: '#a98496',
};
export const GROUND_COLOURS = { planted: '#b4c3a0', fireRoad: '#dad6cd', drive: '#cfcabf', rearPassage: '#e4e0d8' };
export const BUILDING_COLOURS = { known: '#e9e6df', guessed: '#f2f0ea', platform: '#c9c3b6', flat: '#e4e1d9' };
export const LAND_COLOURS = { empty: '#1e7f3a', protected: '#b4574d', mine: '#1d4ed8', beside: '#cf8a2c' };
export const ZONE_COLOUR = '#6b645a';
export const USE_NAMES: Record<FloorUse, string> = {
  residential: 'Homes', office: 'Offices', retail: 'Shops', parking: 'Parking', lobby: 'Lobby', hotel: 'Hotel',
};
