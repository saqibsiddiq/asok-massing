import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Design } from '../design/index.ts';
import { axesOf } from '../design/shape.ts';
import type { Vec2 } from '../geom/types.ts';
import { USE_COLOURS } from '../render/colours.ts';
import type { Site } from '../rules/types.ts';
import { buildingsAround, useStore } from '../state/store.ts';

const [WIDE_M, DEEP_M] = [230, 170]; // how far to each side, and how far in front and behind
const W = 920;
const NAMED = 4;

/** Everything round the plot seen flat from the road, so heights can be compared. */
export function Skyline({ design, site, onClose }: { design: Design; site: Site; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const hidden = useStore((s) => s.replaced);
  useEffect(() => { box.current?.showModal(); }, []);
  const { others, ours, tallM, taller } = useMemo(() => {
    const axes = axesOf(site);
    const flat = (p: Vec2): Vec2 => [p[0] * axes.u[0] + p[1] * axes.u[1], p[0] * axes.v[0] + p[1] * axes.v[1]];
    const plot = site.ring.map(flat);
    const mid = (i: 0 | 1) => (Math.min(...plot.map((p) => p[i])) + Math.max(...plot.map((p) => p[i]))) / 2;
    const [cx, cy] = [mid(0), mid(1)];
    const gone = new Set(hidden);
    const others = buildingsAround().filter((b) => !gone.has(b.id)).flatMap((b) => {
      const at = b.ring.map(flat);
      const [x0, x1] = [Math.min(...at.map((p) => p[0])) - cx, Math.max(...at.map((p) => p[0])) - cx];
      const y = at.reduce((s, p) => s + p[1], 0) / at.length - cy;
      return x1 < -WIDE_M || x0 > WIDE_M || Math.abs(y) > DEEP_M ? [] : [{ ...b, x0: Math.max(x0, -WIDE_M), x1: Math.min(x1, WIDE_M), y }];
    }).sort((a, b) => b.y - a.y);
    const ours = design.buildings.map((b) => ({ topM: b.topM, floors: b.floors.map((f) => {
      const xs = f.plate.flatMap((p) => p.outer.map((q) => flat(q)[0] - cx));
      return { x0: Math.min(...xs), x1: Math.max(...xs), z0: f.z0, z1: f.z0 + f.heightM, colour: USE_COLOURS[f.use] };
    }) }));
    const topM = Math.max(...ours.map((b) => b.topM));
    return { others, ours, tallM: Math.max(topM, ...others.map((o) => o.topM)), taller: others.filter((o) => o.topM > topM).length };
  }, [design, site, hidden]);
  const topM = Math.max(...ours.map((b) => b.topM));
  const scale = Math.min(W / (2 * WIDE_M), 296 / tallM);
  const BASE = Math.ceil(tallM * scale) + 34;
  const [x, y] = [(m: number) => W / 2 + m * scale, (m: number) => BASE - m * scale];
  const labels: typeof others = [];
  for (const o of others.filter((b) => b.name && !b.guessed).sort((a, b) => b.topM - a.topM)) {
    if (labels.length < NAMED && labels.every((l) => Math.abs(l.x0 + l.x1 - o.x0 - o.x1) / 2 * scale > 150) && Math.abs((o.x0 + o.x1) / 2) * scale > 130) labels.push(o);
  }
  const label = (o: (typeof others)[number]) => {
    const text = `${o.name!.length > 22 ? `${o.name!.slice(0, 21)}…` : o.name}, ${Math.round(o.topM)} m`;
    const half = text.length * 3.4;
    return <text key={o.id} x={Math.min(x(WIDE_M) - half, Math.max(x(-WIDE_M) + half, x((o.x0 + o.x1) / 2)))} y={y(o.topM) - 7} textAnchor="middle">{text}</text>;
  };
  return createPortal(
    <dialog className="about skyline" ref={box} aria-labelledby="skyline-title" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <div>
        <header><h2 id="skyline-title">Next to its neighbours</h2><button type="button" aria-label="Close" onClick={() => box.current?.close()}>✕</button></header>
        <p>{taller === 0 ? `At ${Math.round(topM)} m, it would be the tallest building in this view.` : `At ${Math.round(topM)} m, it would be lower than ${taller === 1 ? 'one building' : `${taller} buildings`} in this view.`}</p>
        <svg viewBox={`${W / 2 - WIDE_M * scale} 0 ${2 * WIDE_M * scale} ${BASE + 16}`} role="img" aria-label="Heights of the buildings nearby, seen from the road">
          {others.map((o) => <rect key={o.id} x={x(o.x0)} width={(o.x1 - o.x0) * scale} y={y(o.topM)} height={o.topM * scale} fill={o.y > 0 ? '#ddd8cd' : '#c9c3b6'} fillOpacity={o.guessed ? 0.45 : 0.9} stroke="#fbfaf6" strokeWidth=".7" />)}
          <line x1={x(-WIDE_M)} x2={x(WIDE_M)} y1={y(topM)} y2={y(topM)} stroke="#1f55d0" strokeWidth="1" strokeDasharray="4 4" />
          {ours.map((b, i) => <g key={i}>{b.floors.map((f, k) => <rect key={k} x={x(f.x0)} width={(f.x1 - f.x0) * scale} y={y(f.z1)} height={(f.z1 - f.z0) * scale} fill={f.colour} stroke="#fff" strokeWidth=".5" strokeOpacity=".5" />)}</g>)}
          <line x1={x(-WIDE_M)} x2={x(WIDE_M)} y1={BASE} y2={BASE} stroke="#8b8375" />
          <text className="own" x={x(0)} y={y(topM) - 9} textAnchor="middle">Yours, {Math.round(topM)} m</text>
          {labels.map(label)}
        </svg>
        <p className="fine">Seen flat from the road, {WIDE_M} m to each side. The paler ones have heights we guessed.</p>
      </div>
    </dialog>, document.body,
  );
}
