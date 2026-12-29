import { USES } from './lists.ts';
import { memo, useEffect } from 'react';
import type { ProjectInput, UseType } from '../rules/types.ts';
import { changeProject, setPanels, setShaping, useStore } from '../state/store.ts';
import { Deed } from './Deed.tsx';
import { Chevron, UseIcon } from './Icons.tsx';
import { Budget, GardenMix, ShopKind, ShopMix } from './Mix.tsx';
import { Ideas, MyLand } from './MyLand.tsx';
import { PieceCard } from './PieceCard.tsx';
import { RoadLine, Roads } from './Roads.tsx';


const UseSwitch = memo(function UseSwitch({ use }: { use: UseType }) {
  return (
    <fieldset className="uses">
      <legend>What to build</legend>
      {USES.map(([id, name]) => (
        <label key={id}>
          <input type="radio" name="use" checked={use === id} onChange={() => changeProject({ use: id })} />
          <UseIcon use={id} />{name}
        </label>
      ))}
    </fieldset>
  );
});

/** The land itself: who has to sell, what lies next door, and what runs along each side. */
function LandPage({ input, noRoad }: { input: ProjectInput; noRoad: boolean }) {
  useEffect(() => { setShaping(true); return () => setShaping(false); }, []); // the sides are named on the map
  return (
    <>
      {!noRoad && <Back to="Your choices" onClick={() => setPanels({ choose: 'main' })} />}
      {!noRoad && <MyLand input={input} />}
      <section className="sides"><h3>Roads and walls</h3><Roads input={input} /></section>
      <Deed input={input} />
    </>
  );
}

export const Back = ({ to, onClick }: { to: string; onClick: () => void }) => <button type="button" className="link back" onClick={onClick}>{to}</button>;

/** Everything there is to choose, in the order people think of it. */
export function Choose({ input }: { input: ProjectInput }) {
  const focus = useStore((s) => s.focus);
  const page = useStore((s) => s.panels.choose);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const noRoad = !input.edges.some((e) => e.data.kind === 'road'); // nothing can be worked out until one side is a road
  if (focus) return <PieceCard key={focus} id={focus} />;
  if (noRoad || page === 'land') return <LandPage input={input} noRoad={noRoad} />;
  const { use } = input;
  return (
    <>
      <UseSwitch use={use} />
      <Budget />
      {design && <GardenMix design={design} />}
      {design && use === 'mixed' && <ShopMix design={design} />}
      {(use === 'mixed' || use === 'retail') && <ShopKind />}
      <RoadLine input={input} />
      <Ideas input={input} />
      <button type="button" className="next" onClick={() => setPanels({ choose: 'land' })}><span>Land, roads and deed</span><Chevron /></button>
    </>
  );
}
