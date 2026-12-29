import { expect, it } from 'vitest';
import { wayOf } from '../render/compass.ts';
import { placeCard } from './tourPlace.ts';
import type { Box } from './tourPlace.ts';

const card = { w: 300, h: 170 };
const apart = (p: { x: number; y: number }, b: Box) => p.x + card.w <= b.left || p.x >= b.right || p.y + card.h <= b.top || p.y >= b.bottom;

it('puts the card on the screen, between the panels, and never over what it explains', () => {
  for (const [screen, free] of [[{ w: 1920, h: 1080 }, { left: 324, right: 324 }], [{ w: 1280, h: 820 }, { left: 324, right: 324 }], [{ w: 1440, h: 700 }, { left: 58, right: 324 }], [{ w: 900, h: 900 }, { left: 324, right: 0 }]] as const) {
    const middle = (free.left + screen.w - free.right) / 2;
    const targets: Box[] = [
      { left: 28, top: 140, right: 296, bottom: 230 }, { left: 90, top: screen.h - 70, right: 180, bottom: screen.h - 40 }, // in the left panel and below it
      { left: middle - 250, top: screen.h - 86, right: middle + 250, bottom: screen.h - 32 }, { left: middle - 200, top: 16, right: middle + 200, bottom: 70 }, // the ask box and the designs
      ...(free.right ? [{ left: screen.w - 296, top: 340, right: screen.w - 28, bottom: 560 }] : []),
    ];
    for (const t of targets) {
      const p = placeCard(t, card, screen, free);
      expect(apart(p, t), JSON.stringify([screen, t, p])).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(free.left);
      expect(p.x + card.w).toBeLessThanOrEqual(screen.w - free.right);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + card.h).toBeLessThanOrEqual(screen.h);
    }
  }
});
it('names the way a view faces', () => {
  expect([0, 44, 91, 180, -90, -10, 359].map(wayOf)).toEqual(['north', 'north-east', 'east', 'south', 'west', 'north', 'north']);
});
