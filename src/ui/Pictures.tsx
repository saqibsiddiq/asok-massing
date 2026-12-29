import { useMemo } from 'react';
import type { Ring } from '../geom/types.ts';

/** The outline of a piece of land, north up. */
export function Outline({ ring }: { ring: Ring }) {
  const points = useMemo(() => {
    const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = 28 / Math.max(x1 - x0, y1 - y0);
    return ring.map(([x, y]) => `${(18 + (x - (x0 + x1) / 2) * scale).toFixed(1)},${(18 - (y - (y0 + y1) / 2) * scale).toFixed(1)}`).join(' ');
  }, [ring]);
  return <svg className="outline" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><polygon points={points} /></svg>;
}
