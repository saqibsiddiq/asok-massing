// Turning the view with two fingers on a trackpad. Everything else is the map's own: a drag moves it, a pinch or a
// mouse wheel zooms, and a drag with the right button, or two fingers on a touch screen, turns it too.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { calm } from './motion.ts';

interface Options {
  /** Whether a swipe turns the view just now. If not, it zooms. */
  active: () => boolean;
  /** Runs before each turn. */
  onTurn: () => void;
  signal: AbortSignal;
}

const SWIPE_DEG = 0.25; // per pixel
const FOLLOW_MS = 55; // how quickly the view catches up with the fingers
const GLIDE_MS = 110; // how long it runs on after they lift
const GLIDE_DEG = 11; // and how far at most, so the view stays where it was put
const PAUSE_MS = 250; // a longer gap starts a new gesture
const NOTCH_PX = 30; // a wheel step is at least this far, also on a zoomed screen
const SMOOTH_PX = 7; // the same for an eighth of a step
const MAC_NOTCH = 4.000244140625; // what one slow mouse wheel step reports on a Mac

/** A mouse wheel moves in even steps straight up or down. Fingers on a trackpad do not. */
export function isMouseWheel(e: { deltaMode: number; deltaX: number; deltaY: number; wheelDeltaY?: number }): boolean {
  if (e.deltaMode === 1) return true; // read first: Firefox stops reporting lines once the distance has been read
  const { deltaX, deltaY } = e;
  if (deltaX !== 0 || deltaY === 0) return false;
  const steps = Math.abs(e.wheelDeltaY ?? 0);
  const px = Math.abs(deltaY);
  const whole = steps > 0 && steps % 120 === 0 && px >= NOTCH_PX;
  // A smooth wheel sends eighths of a step. Fingers rarely land on such round numbers, and on a Mac report three times the distance.
  const smooth = steps > 0 && steps % 15 === 0 && px >= SMOOTH_PX && steps / px < 2.5 && Number.isInteger(px * 8);
  return whole || smooth || px % MAC_NOTCH === 0;
}

export function addSwipe(map: MapLibreMap, { active, onTurn, signal }: Options): void {
  let last = -Infinity;
  let wheel = false;
  let want: { bearing: number; pitch: number } | null = null;
  let speed = { bearing: 0, pitch: 0 }; // degrees per millisecond, of the fingers
  let [id, drawn] = [0, 0];
  let glided = 0; // degrees run on in this gesture, however many pauses it has
  let own = false; // whether a movement is this one's
  const stop = () => { cancelAnimationFrame(id); id = 0; want = null; glided = 0; speed = { bearing: 0, pitch: 0 }; };
  const level = (pitch: number) => Math.min(map.getMaxPitch(), Math.max(0, pitch));
  const step = (now: number) => {
    if (!want) return;
    const ms = Math.min(50, Math.max(1, now - drawn));
    drawn = now;
    if (performance.now() - last > 40) { // the fingers are off, so it runs on and slows down
      const slower = Math.exp(-ms / GLIDE_MS);
      const far = Math.hypot(speed.bearing, speed.pitch) * GLIDE_MS * (1 - slower);
      const part = far > 0 ? Math.min(1, (GLIDE_DEG - glided) / (far / (1 - slower))) : 0; // what is left of the glide, shared out softly
      const run = GLIDE_MS * (1 - slower) * Math.max(0, part);
      glided += far * Math.max(0, part);
      want = { bearing: want.bearing + speed.bearing * run, pitch: level(want.pitch + speed.pitch * run) };
      speed = { bearing: speed.bearing * slower, pitch: speed.pitch * slower };
    }
    const [bearing, pitch] = [map.getBearing(), map.getPitch()];
    const [toBearing, toPitch] = [((want.bearing - bearing + 540) % 360 + 360) % 360 - 180, want.pitch - pitch];
    if (performance.now() - last > 80 && Math.hypot(toBearing, toPitch) < 0.05 && Math.hypot(speed.bearing, speed.pitch) < 0.004) return stop();
    const share = 1 - Math.exp(-ms / FOLLOW_MS);
    own = true;
    map.jumpTo({ bearing: bearing + toBearing * share, pitch: pitch + toPitch * share });
    own = false;
    id = requestAnimationFrame(step);
  };
  // Anything else that takes hold of the view ends the glide.
  for (const event of ['pointerdown', 'touchstart'] as const) map.getContainer().addEventListener(event, stop, { capture: true, signal });
  map.on('movestart', () => { if (!own) stop(); });
  signal.addEventListener('abort', stop, { once: true });
  map.getCanvasContainer().addEventListener('wheel', (e) => {
    if (!active() || e.ctrlKey || e.metaKey) return stop(); // a pinch arrives as a wheel with Ctrl held, and the map zooms on it
    if (e.timeStamp - last > PAUSE_MS) wheel = isMouseWheel(e);
    else if (e.deltaX !== 0) wheel = false;
    const gap = Math.max(8, Math.min(40, e.timeStamp - last));
    last = e.timeStamp;
    if (wheel) return stop();
    e.preventDefault(); // or a sideways swipe would leave the page
    e.stopPropagation();
    onTurn();
    // The near side follows the fingers, and pulling down looks from higher up.
    want ??= { bearing: map.getBearing(), pitch: map.getPitch() };
    want = { bearing: want.bearing - e.deltaX * SWIPE_DEG, pitch: level(want.pitch + e.deltaY * SWIPE_DEG) };
    if (!calm()) speed = { bearing: speed.bearing * 0.7 - (0.3 * e.deltaX * SWIPE_DEG) / gap, pitch: speed.pitch * 0.7 + (0.3 * e.deltaY * SWIPE_DEG) / gap };
    if (!id) {
      drawn = performance.now();
      id = requestAnimationFrame(step);
    }
  }, { capture: true, passive: false, signal });
}
