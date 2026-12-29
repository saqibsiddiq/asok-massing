import { DESIGN_IDS } from '../design/index.ts';
import { showDesign, useStore } from '../state/store.ts';
import { RULE_NAMES } from './checkText.ts';
import { designNames } from './compare.ts';
import { floorsIn, keyFigures } from './plainText.ts';

/** The designs next to each other. Everything else is about the one that is picked. */
export function Designs() {
  const input = useStore((s) => s.input);
  const site = useStore((s) => s.site);
  const shown = useStore((s) => s.shown);
  const designs = useStore((s) => s.designs);
  const most = useStore((s) => s.mostM2);
  if (!input || !site || !designs[shown]) return null;
  const names = designNames(designs, input.openPct);
  return (
    <fieldset className="designs">
      <legend className="unseen">Three ways to build it</legend>
      {DESIGN_IDS.map((id) => {
        const r = designs[id];
        const many = r?.ok ? r.design.buildings.length : 0;
        const first = r?.ok ? keyFigures(r.design, input)[0] : null;
        return (
          <label key={id} data-off={!r?.ok}>
            <input type="radio" name="design" checked={shown === id} onChange={() => showDesign(id)} />
            <span className="kind">{names[id]}</span>
            <span className="facts">
              {r?.ok ? <><span>{floorsIn(r.design)} floors{many > 1 && <i title={`${many} buildings`}> ×{many}</i>}</span> <span>{first!.value}{first!.label === 'homes' ? ' homes' : first!.label === 'hotel rooms' && ' rooms'}</span></>
                : input.floorCapM2 && most?.[id] ? 'Too little money' : 'Does not fit'}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** Why the picked design is not there, and what to do about it. */
export function NoFit() {
  const shown = useStore((s) => s.shown);
  const result = useStore((s) => s.designs[s.shown]);
  if (!result || result.ok) return null;
  return (
    <p role="status" className="warn nofit">
      {shown === 'A' ? 'No building fits here.' : 'This kind does not fit here.'} {result.reason}
      {result.failed.length > 0 && ` Rules it breaks: ${result.failed.map((id) => RULE_NAMES[id]).join(', ')}.`} Add land next door, or try a new plot.
    </p>
  );
}
