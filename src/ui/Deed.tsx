import { useState } from 'react';
import { signedArea } from '../geom/ring.ts';
import { toLocal } from '../geom/projection.ts';
import type { ProjectInput } from '../rules/types.ts';
import { DEED_LIMITS } from '../solve/input.ts';
import { changeProject, frame } from '../state/store.ts';
import { areaText } from '../land/words.ts';
import { Chevron } from './Icons.tsx';

const UNITS = [['Rai', 1600], ['Ngan', 400], ['Square wah', 4]] as const; // in m²
const split = (m2: number): string[] => (m2 ? [Math.floor(m2 / 1600), Math.floor((m2 % 1600) / 400), Math.round(((m2 % 400) / 4) * 10) / 10].map(String) : ['', '', '']);

/** The size printed on the title deed. The law goes by it, and our outline is only an estimate. */
export function Deed({ input, open = false }: { input: ProjectInput; open?: boolean }) {
  const [typed, setTyped] = useState<string[] | null>(null);
  const drawnM2 = Math.abs(signedArea(input.edges.map((e) => toLocal(frame, e.a))));
  const shown = typed ?? split(input.deedM2);
  const m2 = shown.reduce((sum, v, i) => sum + Number(v || 0) * UNITS[i][1], 0);
  const valid = shown.every((v) => Number(v || 0) >= 0) && m2 <= DEED_LIMITS[1];
  const save = () => {
    setTyped(null);
    if (valid && Math.abs(m2 - input.deedM2) > 0.1) changeProject({ deedM2: m2 });
  };
  const off = input.deedM2 ? Math.round((100 * (input.deedM2 - drawnM2)) / drawnM2) : 0;
  return (
    <details className="fold deed" open={open || input.deedM2 > 0 || undefined}>
      <summary>Size on the title deed<Chevron /></summary>
      <div className="units" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) save(); }}>
        {UNITS.map(([name], i) => (
          <label key={name}>
            <input
              type="number" inputMode="decimal" min={0} value={shown[i]} placeholder="0" aria-invalid={!valid}
              onChange={(e) => setTyped(shown.map((v, j) => (j === i ? e.target.value : v)))} onKeyDown={(e) => e.key === 'Enter' && save()}
            />
            {name}
          </label>
        ))}
      </div>
      <p className="note" role="status">
        {!input.deedM2 ? `Our outline is ${areaText(drawnM2)}, an estimate. Type the size from the deed to be sure.`
          : `The deed says ${areaText(input.deedM2)}, ${Math.abs(off) < 1 ? 'the same as our outline' : `${Math.abs(off)}% ${off < 0 ? 'less' : 'more'} than our outline`}. We use the smaller one, to be safe.`}
      </p>
      {Math.abs(off) >= 10 && <p className="warn">That is a big difference. Check the outline on the map.</p>}
      {input.deedM2 > 0 && <button type="button" className="link" onClick={() => { setTyped(null); changeProject({ deedM2: 0 }); }}>Forget the deed</button>}
    </details>
  );
}
