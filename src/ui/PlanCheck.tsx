import { useState } from 'react';
import { checkPlan } from '../rules/planCheck.ts';
import type { PlanNumbers } from '../rules/planCheck.ts';
import type { Site } from '../rules/types.ts';
import { Chevron } from './Icons.tsx';

const FIELDS: readonly [keyof PlanNumbers, string][] = [
  ['floorM2', 'All floors together (m²)'], ['buildings', 'Number of buildings'], ['heightM', 'Height to the roof (m)'], ['roadGapM', 'Smallest gap to the road (m)'], ['sideGapM', 'Smallest gap to a neighbour (m)'],
  ['openM2', 'Open land (m²)'], ['plantedM2', 'Planted land (m²)'], ['cars', 'Parking spaces'],
];
const show = (v: number, unit: string) => `${v.toLocaleString('en-GB', { maximumFractionDigits: unit === ' m' ? 2 : 0 })}${unit}`;

/** Type the main numbers off an architect's drawings and see them against the same limits. */
export function PlanCheck({ site }: { site: Site }) {
  const [typed, setTyped] = useState<Partial<Record<keyof PlanNumbers, string>>>({});
  const given = Object.fromEntries(FIELDS.flatMap(([id]) => { const v = Number(typed[id]); return typed[id]?.trim() && Number.isFinite(v) && v >= 0 ? [[id, v]] : []; })) as Partial<PlanNumbers>;
  const lines = Object.keys(given).some((id) => id !== 'buildings') ? checkPlan(site, given) : [];
  const broken = lines.filter((l) => l.ok === false).length;
  return (
    <details className="fold plancheck">
      <summary>Check an architect's plan<Chevron /></summary>
      <p className="note">Type what you know from the drawings. Empty boxes are skipped.</p>
      {FIELDS.map(([id, name]) => (
        <label className="number" key={id}>{name}
          <input type="number" inputMode="decimal" min={0} step="any" value={typed[id] ?? ''} onChange={(e) => setTyped({ ...typed, [id]: e.target.value })} />
        </label>
      ))}
      {lines.length > 0 && (
        <div className="found" role="status">
          <strong data-ok={!broken}>{broken ? `${broken === 1 ? '1 limit is' : `${broken} limits are`} broken` : `${lines.length === 1 ? 'This keeps' : 'These keep'} within the limits`}</strong>
          <ul>
            {lines.map((l) => (
              <li key={l.name} data-ok={l.ok ?? 'ask'}><b aria-label={l.ok ? 'Passes' : l.ok === null ? 'Depends' : 'Fails'}>{l.ok ? '✓' : l.ok === null ? '?' : '✕'}</b><span>{l.name}<small>{show(l.has, l.unit)}, {l.most ? 'allowed up to' : 'needs'} {show(l.limit, l.unit)}{l.ok === null && ' beside the narrower road, more if it stands further from it'}</small></span></li>
            ))}
          </ul>
          <p className="note">A first look at the main limits only. Shape, fire access and shared borders need the drawings themselves.</p>
        </div>
      )}
    </details>
  );
}
