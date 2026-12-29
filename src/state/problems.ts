import { MAX_PLOT_M2 } from '../geom/plot.ts';
import type { InputProblem } from '../solve/solve.ts';

export const PROBLEMS: Record<InputProblem, string> = {
  SELF_INTERSECTING: 'The sides cross each other. Move or remove a corner.',
  TOO_SMALL: 'Two corners are too close together.',
  TOO_LARGE: `This land is over ${MAX_PLOT_M2.toLocaleString('en-GB')} m². Draw a smaller one, or just one part of it.`,
  OUTSIDE_AREA: 'Part of this land is outside the Asok area, the only part of Bangkok this map knows.',
  NO_ROAD_EDGE: 'No side of this land touches a road, and buildings need one. Choose the road side below.',
};
