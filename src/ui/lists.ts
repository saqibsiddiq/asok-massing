// Short lists that several components share.
import type { FloorUse, UseType } from '../rules/types.ts';
import type { Season } from '../render/sun.ts';
import { OPEN_LIMITS } from '../solve/input.ts';

export const USES: readonly [UseType, string][] = [
  ['condo', 'Homes'], ['office', 'Offices'], ['retail', 'Shops'], ['mixed', 'Shops + homes'], ['hotel', 'Hotel'],
];

export const FLOOR_ORDER: readonly FloorUse[] = ['residential', 'hotel', 'office', 'retail', 'lobby', 'parking'];
export const SEASONS: readonly [Season, string][] = [['mar', 'March'], ['jun', 'June'], ['dec', 'December']];

export const GARDEN_STEP = 5;
/** Whether the law leaves anything to choose between building and garden. */
export const gardenOpen = (least: number) => Math.floor((least * 100) / GARDEN_STEP) * GARDEN_STEP <= OPEN_LIMITS[1] - 2 * GARDEN_STEP;
