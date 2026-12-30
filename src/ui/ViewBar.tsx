import { Menu, Sign, Switch } from './calm/bits.tsx';
import { designNames } from './compare.ts';
import { floorsIn, keyFigures } from './plainText.ts';
import { look, setPopup, setBare, setSun, setView, spin, turn, useStore } from '../state/store.ts';
import type { Look } from '../state/store.ts';

const VIEWS: readonly [Look, string, string][] = [['3d', '3D', 'Look at it from the side'], ['above', 'Above', 'Look straight down'], ['street', 'Street', 'Stand in the street']];

/** Where to look from. What to show waits behind the dots. */
export function ViewBar() {
  const at = useStore((s) => s.camera.look);
  const spinning = useStore((s) => s.spinning && !s.cinema);
  const view = useStore((s) => s.view);
  const sun = useStore((s) => s.sun);
  const works = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const street = at === 'street';
  return (
    <div className="viewbar" role="group" aria-label="View">
      {VIEWS.map(([id, name, title]) => <button key={id} type="button" title={title} aria-pressed={at === id} onClick={() => look(id)}>{name}</button>)}
      <button type="button" className="sunny" title="Sun and shade by the hour" aria-pressed={!!sun} onClick={() => setSun(sun ? null : { season: 'dec', hour: 15 })}>Sun</button>
      {spinning ? <button type="button" className="stop" onClick={() => spin(false)}>Stop</button> : (
        <Menu name="What to show" className="more" face={<Sign of="dots" />}>
          {(close) => {
            const go = (act: () => void) => () => { close(); act(); };
            return (
              <>
                <button type="button" aria-pressed={at === 'area'} onClick={go(() => look('area'))}>Whole area</button>
                {!street && !sun && <button type="button" onClick={go(() => setView({ evening: !view.evening }))}>{view.evening ? 'Daylight' : 'Evening light'}</button>}
                {works && <button type="button" onClick={go(() => setPopup('heights'))}>Compare heights</button>}
                {!street && <>
                  <button type="button" onClick={go(() => spin(true))}>Turn round slowly</button>
                  <hr />
                  <Switch name="Legal limit" on={view.envelope} onClick={() => setView({ envelope: !view.envelope })}><i className="c-blue" /></Switch>
                  <Switch name="City" on={view.context} onClick={() => setView({ context: !view.context })} />
                  <Switch name="City in full colour" on={view.colour} onClick={() => setView({ colour: !view.colour })} />
                  <Switch name="Sizes" on={view.sizes} onClick={() => setView({ sizes: !view.sizes })} />
                  <hr />
                  <div className="c-pair"><span>Turn</span><button type="button" aria-label="Turn left" onClick={() => turn(45)}>↺</button><button type="button" aria-label="Turn right" onClick={() => turn(-45)}>↻</button></div>
                </>}
              </>
            );
          }}
        </Menu>
      )}
    </div>
  );
}

/** All that stays in the full view besides the compass: what is on show, and the way back. */
export function BareBar() {
  const input = useStore((s) => s.input);
  const designs = useStore((s) => s.designs);
  const shown = useStore((s) => s.shown);
  const spinning = useStore((s) => s.spinning && !s.cinema);
  const r = designs[shown];
  const first = r?.ok && input ? keyFigures(r.design, input)[0] : null;
  return (
    <div className="barebar" role="group" aria-label="Full view">
      <b>{input ? designNames(designs, input.openPct)[shown] : ''}</b>
      {r?.ok && first && <span>{floorsIn(r.design)} floors, {first.value} {first.label}</span>}
      {spinning && <button type="button" onClick={() => spin(false)}>Stop</button>}
      <button type="button" className="back" title="Show panels (F or Esc)" onClick={() => setBare(false)}>Show panels</button>
    </div>
  );
}
