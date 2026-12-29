import { GARDEN_STEP as STEP, gardenOpen } from './lists.ts';
import { useEffect, useRef, useState } from 'react';
import type { Design } from '../design/index.ts';
import { changeProject, mix, endSlide, useStore } from '../state/store.ts';
import { USE_COLOURS } from '../render/colours.ts';
import type { ProjectInput } from '../rules/types.ts';
import { baht, pricesFor } from '../money/money.ts';
import { moneyScale, outcome } from './outcome.ts';
import { areasOf, floorsIn, landSplit } from './plainText.ts';
import { OPEN_LIMITS, SHOP_FLOOR_LIMITS } from '../solve/input.ts';

const TIP_MS = 3500;


/**
 * A slider between two ends. The handle follows the hand at once and the building once a frame.
 * The scale never changes under the hand. What cannot be used of it now is hatched: `from` and `to` are the ends of the rest.
 */
function Slider({ name, ends, min, max, step, value, from = min, to = max, stop = '', note = '', says: said, kind, head, tip, shares, onMove }: {
  name: string; ends: readonly [string, string]; min: number; max: number; step: number; value: number; note?: string; says?: string;
  from?: number; to?: number; stop?: string; // `stop` says why the handle goes no lower than `from`
  head: readonly [string, string]; tip?: string; // what stands over it beside the panels, and what a slide gives
  kind: 'garden' | 'shops' | 'budget'; shares: readonly (readonly [number, string, string])[]; // per cent, name, colour
  onMove: (value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const waiting = useRef<{ id: number; go: () => void } | null>(null);
  const [held, setHeld] = useState<number | null>(null); // where the hand is, while it is moving
  const calm = useStore((s) => s.calm);
  const [lately, setLately] = useState(0); // what a slide gives is said while it moves, and a moment longer
  useEffect(() => {
    if (!lately || held !== null) return;
    const id = setTimeout(() => setLately(0), TIP_MS);
    return () => clearTimeout(id);
  }, [lately, held]);
  const letGo = () => {
    if (waiting.current) {
      cancelAnimationFrame(waiting.current.id);
      waiting.current.go();
    }
    endSlide(); // the whole slide becomes one step to undo
    setHeld(null);
  };
  useEffect(() => { // React has no event for the end of a slide
    const el = input.current!;
    el.addEventListener('change', letGo);
    return () => el.removeEventListener('change', letGo);
  });
  useEffect(() => () => { if (waiting.current) cancelAnimationFrame(waiting.current.id); }, []);
  const [against, setAgainst] = useState(false);
  const move = (asked: number) => {
    const v = Math.max(from, asked);
    setAgainst(asked < from);
    setHeld(v);
    setLately((n) => n + 1);
    if (waiting.current) cancelAnimationFrame(waiting.current.id);
    const go = () => { waiting.current = null; onMove(v); };
    waiting.current = { id: requestAnimationFrame(go), go };
  };
  const at = held ?? value;
  const says = said ?? shares.filter(([share]) => share > 0).map(([share, what]) => `${share}% ${what}`).join(', ') + note;
  const place = (v: number) => `calc(9px + (100% - 18px) * ${Math.max(0, Math.min(1, (v - min) / (max - min))).toFixed(4)})`; // the middle of the handle
  const [lost, spare] = [from > min, to < max - step / 2];
  const told = calm || lately > 0;
  const words = calm ? ends : head;
  return (
    <div className="mix" data-kind={kind}>
      <div className="ends" aria-hidden="true"><span>{words[0]}</span><span>{words[1]}</span></div>
      <span className="track" style={{ '--at': place(Math.max(from, Math.min(at, to))), '--from': lost ? place(from) : '0%', '--to': spare ? place(to) : '100%' } as React.CSSProperties}>
      {lost && <i className="off low" />}{spare && <i className="off high" />}
      <input
        ref={input} type="range" aria-label={name} aria-valuetext={says} min={min} max={max} step={step} value={at}
        onChange={(e) => move(Number(e.target.value))} onPointerUp={letGo} onPointerCancel={letGo} onBlur={letGo}
      />
      </span>
      {calm && shares.length > 0 && <span className="parts" aria-hidden="true">{shares.map(([share, what, colour]) => <i key={what} style={{ flexGrow: share, background: colour }} />)}</span>}
      {told && <div className={calm ? 'told' : 'tip'}>
      {shares.length > 0 && <p>{shares.map(([share, what, colour]) => share > 0 && <span key={what}><i style={{ background: colour }} />{share}% {what}</span>)}{note}</p>}
      {tip && !calm && <p>{tip}</p>}
      {against && lost && <p role="status">{stop}</p>}
      </div>}
    </div>
  );
}


/** How much of the land to build on. Only the garden decides that; money decides the floors. */
export function GardenMix({ design }: { design: Design }) {
  const open = useStore((s) => (s.draft ?? s.input)!.openPct);
  const shown = useStore((s) => s.shown);
  const least = useStore((s) => s.least);
  const low = useStore((s) => !s.tower);
  if (!least) return null;
  const floor = (share: number) => Math.floor((share * 100) / STEP) * STEP;
  const from = floor(least[low ? 'B' : shown]);
  if (!gardenOpen(least[low ? 'B' : shown])) return null; // the law already leaves nothing to choose
  // One scale for all designs, so the handle stays where it is when another one is picked.
  const min = Math.min(...Object.values(least).filter((v) => v > 0).map(floor));
  const value = low && shown === 'A' ? from : Math.max(from, open || (low ? Math.round(design.openWish * 100) : 0));
  const { built, garden, other } = landSplit(design);
  // At the building end, a plot without a tower shows the design with the most floor space.
  const move = (v: number) => mix({ openPct: v <= from ? 0 : v }, low && shown !== 'C' ? (v <= from ? 'A' : 'B') : shown);
  return (
    <Slider
      name="Building or garden" ends={['More building', 'More garden']} head={['Garden', `${garden}% of the land`]} min={min} max={OPEN_LIMITS[1]} step={STEP} value={value} from={from} onMove={move}
      kind="garden" stop="This design has to leave that much open."
      shares={[[built, 'building', USE_COLOURS.residential], [garden, 'garden', '#9fb28a'], [other, 'paved', '#cfcabf']]}
      note={value - (100 - built) > STEP ? '. That is the most open land that fits here' : ''}
    />
  );
}

/** The law asks three times the parking of shops split between sellers. */
export function ShopKind() {
  const kind = useStore((s) => s.input!.retailKind);
  return (
    <label className="shopkind">
      Shop parking
      <select value={kind} onChange={(e) => changeProject({ retailKind: e.target.value as ProjectInput['retailKind'] })}>
        <option value="department-store">Many sellers: 1 car per 20 m²</option>
        <option value="commercial">One shop: 1 car per 60 m²</option>
      </select>
    </label>
  );
}

/** How many floors of shops go below the homes. */
export function ShopMix({ design }: { design: Design }) {
  const floors = useStore((s) => (s.draft ?? s.input)!.shopFloors);
  const shown = useStore((s) => s.shown);
  const most = useStore((s) => s.mostShops?.[s.shown]) ?? SHOP_FLOOR_LIMITS[1];
  if (most < 2) return <p className="mixnote">A second floor of shops would need more parking than fits.</p>;
  const { retail = 0, residential = 0 } = areasOf(design);
  const share = Math.round((100 * retail) / (retail + residential));
  const n = design.buildings[0].floors.filter((f) => f.use === 'retail').length;
  return (
    <Slider
      name="Homes or shops" ends={['More homes', 'More shops']} head={['Shops under the homes', n === 1 ? '1 floor' : `${n} floors`]} min={1} max={most} step={1} value={Math.min(floors, most)}
      kind="shops"
      onMove={(shopFloors) => mix({ shopFloors }, shown)} 
      shares={[[100 - share, 'homes', USE_COLOURS.residential], [share, 'shops', USE_COLOURS.retail]]} note={` (${n} of ${floorsIn(design)} floors)`}
    />
  );
}

/**
 * What there is to spend on building, on a fixed scale up to the most this land could use.
 * More garden leaves room for less of it. That part is hatched, and the handle stays where it was put.
 */
export function Budget() {
  const cap = useStore((s) => (s.draft ?? s.input)!.floorCapM2);
  const most = useStore((s) => s.mostM2?.[s.shown] ?? 0);
  const plain = useStore((s) => s.plainM2);
  const shown = useStore((s) => s.shown);
  const site = useStore((s) => s.site);
  const typed = useStore((s) => s.prices);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const calm = useStore((s) => s.calm);
  const top = plain ? Math.max(...Object.values(plain)) : 0;
  if (!site || !top) return null;
  const { build } = pricesFor(site, typed);
  const { min, max, step } = moneyScale(top * build);
  const money = cap ? baht(cap * build) : 'No limit';
  const gives = design ? outcome(design, { build, capM2: cap }, most, plain![shown]) : cap && most ? 'Too little money for a building of this kind.' : 'This kind of building does not fit here.';
  return (
    <>
      <Slider
        name="Budget to build" ends={['Budget to build', money]} head={['Budget to build', money]} tip={gives} min={min} max={max} step={step} value={cap ? Math.max(min, Math.min(max, cap * build)) : max}
        to={most ? Math.max(min, most * build) : max} kind="budget" shares={[]} says={money}
        onMove={(v) => mix({ floorCapM2: v >= max ? 0 : Math.round(v / build) }, shown)}
      />
      {calm && <p className="outcome">{gives}</p>}
    </>
  );
}
