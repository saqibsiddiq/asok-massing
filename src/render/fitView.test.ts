import { describe, expect, it } from 'vitest';
import { clearBearing, fitView, hiddenM } from './fitView.ts';

const plot = [[-25, -30], [25, -30], [25, 30], [-25, 30]] as const;
const room = { width: 1280, height: 820, left: 420, right: 70, top: 70, bottom: 150 };

describe('camera', () => {
  it('zooms out for taller buildings, in every view', () => {
    for (const pitch of [55, 78]) {
      const zooms = [10, 60, 130, 300].map((h) => fitView(plot, h, 20, pitch, room, 19).zoom);
      expect([...zooms].sort((a, b) => b - a)).toEqual(zooms);
      expect(zooms[3]).toBeLessThan(zooms[0] - 0.8);
    }
  });
  it('moves the view right, clear of the menu', () => {
    const { padding } = fitView(plot, 60, 0, 0, room, 19);
    expect(padding.left).toBeGreaterThan(300);
    expect(padding.right).toBe(0);
  });
  it('looks from the side with nothing in the way', () => {
    expect(clearBearing([], 30, 40)).toBe(40);
    const south = [{ at: [0, -60] as const, heightM: 80 }]; // looking north, this stands in front
    const turned = clearBearing(south, 30, 0);
    expect(turned).not.toBe(0);
    expect(clearBearing(south, 30, 180)).toBe(180);
  });
});

it('knows how much building stands in front, which is less from higher up', () => {
  const south = [{ at: [0, -50] as const, heightM: 60 }]; // the camera is south of the plot when it looks north
  expect(hiddenM(south, 20, 0)).toBeCloseTo(60 - 30 / Math.tan((55 * Math.PI) / 180), 5);
  expect(hiddenM(south, 20, 180)).toBe(0);
  expect(hiddenM(south, 20, 0, 0)).toBe(0);
  expect(hiddenM(south, 20, 0, 75)).toBeGreaterThan(hiddenM(south, 20, 0, 40));
});
