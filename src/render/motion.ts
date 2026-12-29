/** People who ask their computer for less motion get changes at once. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Starts and stops gently, for the camera. */
export const glide = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

export interface Moving { at: number; speed: number }
/** One moment of a spring that pulls towards `to`. A new target carries on from here, so nothing jumps. */
export function pull({ at, speed }: Moving, to: number, seconds: number, stiffness: number): Moving {
  const damping = 2 * Math.sqrt(stiffness); // just enough to stop without swinging past
  const steps = Math.max(1, Math.ceil(seconds / 0.004));
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    speed += ((to - at) * stiffness - speed * damping) * dt;
    at += speed * dt;
  }
  return { at, speed };
}

const [BY_HAND, BY_CHOICE] = [900, 130]; // stiff enough to stay under the hand, or slow enough to watch

/** A number that follows its target. `draw` gets it once a frame until it has arrived. */
export function makeFollower(draw: (at: number) => void) {
  let now: Moving = { at: 0, speed: 0 };
  let [to, stiffness, id] = [0, BY_CHOICE, 0];
  const stop = () => { cancelAnimationFrame(id); id = 0; };
  const jump = (target = to) => {
    stop();
    to = target;
    now = { at: to, speed: 0 };
    draw(to);
  };
  const run = (last: number) => {
    id = requestAnimationFrame((time) => {
      now = pull(now, to, Math.min(0.25, Math.max(0, (time - last) / 1000)), stiffness);
      if (Math.abs(now.at - to) < 0.02 && Math.abs(now.speed) < 0.2) return jump();
      draw(now.at);
      run(time);
    });
  };
  return {
    jump,
    stop,
    reset: () => { stop(); now = { at: 0, speed: 0 }; },
    follow(target: number, byHand: boolean) {
      [to, stiffness] = [target, byHand ? BY_HAND : BY_CHOICE];
      if (calm() || Math.abs(now.at - to) < 0.02) return jump();
      draw(now.at);
      if (!id) run(performance.now());
    },
  };
}
