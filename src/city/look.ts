// What a mapped building looks like from outside. OpenStreetMap knows its outline and sometimes its height, so colours
// and windows are made up from its type, the same way every time.
import { signedArea } from '../geom/ring.ts';
import type { Polygon } from '../geom/types.ts';

/** Numbers the shader knows each kind of wall by. */
export const WALL = { plain: 0, house: 1, flats: 2, glass: 3, shophouse: 4 } as const;
export interface Look { wall: number; bayM: number; storeyM: number; colour: string; roof: string; pitched: boolean; slab: boolean }

const CREAMS = ['#e6dfd1', '#ded8cc', '#e9e5dc', '#d9d2c4', '#e2d6c2', '#cfcac0', '#dcd9d2'];
const TOWERS = ['#dfdcd4', '#d5d0c6', '#e4ddd0', '#cdc8be', '#d8cfc0'];
const GLASSES = ['#9fb0ba', '#8fa3ae', '#a9b4b6', '#93a5a3', '#a3aeb8'];
const TILES = ['#a88a7a', '#9c8375', '#8f8177', '#868c84', '#b0978a', '#8a8580'];
const DECKS = ['#c9c5bc', '#bfbbb2', '#d0ccc3', '#b8b5ad'];

/** The same number between 0 and 1 for the same name. */
export function chanceOf(name: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const pick = <T>(list: readonly T[], at: number): T => list[Math.min(list.length - 1, Math.floor(at * list.length))];

const GLASSY = /^(office|commercial|retail|hospital)$/;
const LIVED_IN = /^(apartments|hotel|residential|dormitory|university|school)$/;
const SMALL = /^(house|semidetached_house|detached|terrace)$/;
const OPEN_BELOW = /^(roof|carport)$/;

export function lookOf(id: string, type: string, tallM: number, polygons: readonly Polygon[]): Look {
  const [a, b] = [chanceOf(id), chanceOf(id, 7)];
  const m2 = polygons.reduce((s, p) => s + Math.abs(signedArea(p.outer)), 0);
  const roof = pick(DECKS, b);
  if (OPEN_BELOW.test(type)) return { wall: WALL.plain, bayM: 4, storeyM: 4, colour: '#b9b6ae', roof: '#c4c0b7', pitched: false, slab: true };
  if (tallM >= 40 && (GLASSY.test(type) || (!LIVED_IN.test(type) && a < 0.55))) return { wall: WALL.glass, bayM: 1.8, storeyM: 3.8, colour: pick(GLASSES, b), roof, pitched: false, slab: false };
  if (tallM >= 18 && GLASSY.test(type) && a < 0.6) return { wall: WALL.glass, bayM: 2.2, storeyM: 3.8, colour: pick(GLASSES, b), roof, pitched: false, slab: false };
  if (tallM >= 18) return { wall: WALL.flats, bayM: 3.6, storeyM: 3.2, colour: pick(TOWERS, a), roof, pitched: false, slab: false };
  const pitched = tallM <= 11 && m2 < 420 && (SMALL.test(type) || (type === 'yes' && a < 0.7));
  if (SMALL.test(type) || (pitched && m2 < 260)) return { wall: WALL.house, bayM: 3.4, storeyM: 3.1, colour: pick(CREAMS, a), roof: pitched ? pick(TILES, b) : roof, pitched, slab: false };
  return { wall: WALL.shophouse, bayM: 3.9, storeyM: 3.4, colour: pick(CREAMS, b), roof: pitched ? pick(TILES, a) : roof, pitched, slab: false };
}
