// A compass big enough to read at a glance. The rose turns with the view, and its letters stay upright.
import type { IControl, Map as MapLibreMap } from 'maplibre-gl';

const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
/** The nearest of the eight directions, in words. */
export const wayOf = (bearing: number) => WAYS[((Math.round(bearing / 45) % 8) + 8) % 8];

const AT = { N: [50, 17], E: [83, 50], S: [50, 83], W: [17, 50] } as const;

export function makeCompass(faceNorth: () => void) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'compass';
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><g class="rose">
    ${[45, 135, 225, 315].map((a) => `<path class="tick" d="M50 9v7" transform="rotate(${a} 50 50)"/>`).join('')}
    <path class="up" d="M50 27 59 50H41z"/><path class="down" d="M50 73 41 50h18z"/>
    ${Object.entries(AT).map(([l, [x, y]]) => `<text class="${l}" data-x="${x}" data-y="${y}" x="${x}" y="${y}">${l}</text>`).join('')}</g></svg>`;
  el.addEventListener('click', faceNorth);
  const rose = el.querySelector('g')!;
  const letters = [...el.querySelectorAll('text')];
  let was = NaN;
  const show = (bearing: number) => {
    const now = Math.round(bearing * 2) / 2;
    if (now === was) return;
    was = now;
    rose.setAttribute('transform', `rotate(${-now} 50 50)`);
    for (const t of letters) t.setAttribute('transform', `rotate(${now} ${t.dataset.x} ${t.dataset.y})`);
    el.dataset.bearing = String(now);
    const text = `Facing ${wayOf(now)}${now ? '. Press to face north' : ''}`;
    if (el.title !== text) { el.title = text; el.setAttribute('aria-label', text); }
  };
  show(0);
  return { el, show };
}

/** The compass on the map, above the zoom buttons. */
export function compassControl(calm: () => boolean): IControl {
  let stop = () => {};
  const box = document.createElement('div');
  box.className = 'maplibregl-ctrl compassbox';
  return {
    onAdd(map: MapLibreMap) {
      const { el, show } = makeCompass(() => map.easeTo({ bearing: 0, duration: calm() ? 0 : 500 }));
      const turned = () => show(map.getBearing());
      map.on('rotate', turned);
      stop = () => map.off('rotate', turned);
      turned();
      box.append(el);
      return box;
    },
    onRemove() { stop(); box.remove(); },
  };
}
