// Draws light while anything moves and fine once it rests, so a small graphics chip keeps up with the hand.
import type { Map as MapLibreMap } from 'maplibre-gl';

const REST_MS = 320; // long enough that a string of small moves counts as one
const SLOW_MS = 18.4; // more than this a frame is felt as stutter
const LOWEST = 0.75; // of the most it may use while moving
const [MOVING_PX, RESTING_PX] = [1_100_000, 3_400_000]; // dots drawn at once. More of them would make every stop a hitch

/** The sharpness for a window of this size that keeps to a number of dots. */
export const within = (width: number, height: number, dots: number) => Math.sqrt(dots / Math.max(1, width * height));

/** The sharpness to move with next time, from how long the frames of this movement took. */
export function nextSharpness(now: number, frames: readonly number[], best: number): number {
  if (frames.length < 12) return now;
  const usual = frames.reduce((s, f) => s + Math.min(f, 60), 0) / frames.length; // a screen shows whole frames only, so the average tells more than the middle
  if (usual > SLOW_MS) return Math.max(best * LOWEST, now * 0.88);
  if (usual < SLOW_MS - 1.4) return Math.min(best, now * 1.05);
  return now;
}

export function keepSmooth(map: MapLibreMap, { fine, signal }: { fine: () => boolean; signal: AbortSignal }) {
  // Changing the size this way fires no events and stops no gesture, which the public way would do.
  const inner = map as unknown as { _overridePixelRatio?: number; _resizeInternal?: (constrain: boolean) => void };
  const own = () => window.devicePixelRatio || 1;
  const room = (dots: number) => { const { clientWidth: w, clientHeight: h } = map.getContainer(); return within(w, h, dots); };
  const best = () => Math.min(own(), room(MOVING_PX));
  const finestNow = () => Math.max(best(), Math.min(Math.max(2, own()), room(RESTING_PX)));
  let moving = best();
  let current = own();
  let timer = 0;
  let inMotion = false;
  let last = 0;
  let frames: number[] = [];
  const set = (ratio: number) => {
    if (Math.abs(ratio - current) < 0.01 || !inner._resizeInternal) return false;
    current = ratio;
    inner._overridePixelRatio = ratio;
    inner._resizeInternal(false);
    return true;
  };
  const rest = () => {
    if (map.isMoving()) return busy();
    inMotion = false;
    moving = nextSharpness(moving, frames, best());
    [frames, last] = [[], 0];
    if (set(fine() ? finestNow() : Math.min(own(), finestNow()))) map.redraw(); // in the same breath, or the screen would blink
  };
  /** Call whenever the picture changes. */
  function busy() {
    inMotion = true;
    clearTimeout(timer);
    timer = window.setTimeout(rest, REST_MS);
    if (set(moving)) map.triggerRepaint();
  }
  map.on('move', busy);
  map.on('render', () => {
    const now = performance.now();
    if (!inMotion) return void (last = 0); // single pictures at full sharpness say nothing about moving
    if (last && now - last < 200) frames.push(now - last);
    if (frames.length > 90) frames.shift();
    last = now;
  });
  map.on('resize', () => { current = -1; busy(); });
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  busy();
  return { busy, finest: () => { busy(); set(Math.max(2, own())); } };
}
