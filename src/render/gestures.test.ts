import { expect, it } from 'vitest';
import { isMouseWheel } from './gestures.ts';

const event = (deltaX: number, deltaY: number, wheelDeltaY: number, deltaMode = 0) => ({ deltaX, deltaY, wheelDeltaY, deltaMode });

it('tells a mouse wheel from two fingers on a trackpad', () => {
  expect(isMouseWheel(event(0, 120, -120))).toBe(true); // Linux
  expect(isMouseWheel(event(0, -100, 120))).toBe(true); // Windows
  expect(isMouseWheel(event(0, 4.000244140625, -12))).toBe(true); // Mac
  expect(isMouseWheel(event(0, 3, 0, 1))).toBe(true); // Firefox, in lines
  expect(isMouseWheel(event(0, 15, -15))).toBe(true); // a smooth wheel on Linux
  expect(isMouseWheel(event(0, 7.5, -15))).toBe(true); // and on a sharp screen
  expect(isMouseWheel(event(0, -12.5, 15))).toBe(true); // and on Windows
  expect(isMouseWheel(event(0, 5, -15))).toBe(false); // fingers on a Mac
  expect(isMouseWheel(event(0, 15.3, -15))).toBe(false); // fingers on Linux
  expect(isMouseWheel(event(0, 0, 0))).toBe(false);
  expect(isMouseWheel(event(0, 2, -6))).toBe(false);
  expect(isMouseWheel(event(0, 7.5, -7))).toBe(false);
  expect(isMouseWheel(event(0, -7, 120))).toBe(false); // some report whole steps for any movement
  expect(isMouseWheel(event(-14, 0, 0))).toBe(false);
  expect(isMouseWheel(event(3, 120, -120))).toBe(false);
});
