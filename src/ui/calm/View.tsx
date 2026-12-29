import { look, setPopup, setSun, setView, setWord, spin, turn, useStore, zoomBy } from '../../state/store.ts';
import type { Look } from '../../state/store.ts';
import { Menu, Sign, Switch } from './bits.tsx';

const LOOKS: readonly [Look, string, string][] = [['3d', '3D', '3D'], ['above', 'From above', 'Above'], ['street', 'From the street', 'Street'], ['area', 'Whole area', 'Area']];

/** Where to look from, and what to show. */
export function View() {
  const editing = useStore((s) => s.mode === 'edit');
  const at = useStore((s) => s.camera.look);
  const view = useStore((s) => s.view);
  const sun = useStore((s) => s.sun);
  const spinning = useStore((s) => s.spinning);
  const works = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const street = editing && at === 'street';
  if (spinning) return <div className="c-pill c-view"><button type="button" onClick={() => spin(false)}>Stop turning</button></div>;
  const face = !editing ? 'Map' : sun ? 'Sun' : LOOKS.find(([id]) => id === at)![2];
  return (
    <>
      <Menu name="View" className="c-pill c-view" face={<><b>{face}</b><Sign of="down" size={16} /></>}>
        {(close) => {
          const go = (act: () => void) => () => { close(); act(); };
          return <>
            {editing && <>
              {LOOKS.map(([id, name]) => <button key={id} type="button" aria-pressed={at === id} onClick={go(() => look(id))}>{name}</button>)}
              <hr />
              <button type="button" aria-pressed={!!sun} onClick={go(() => { setSun(sun ? null : { season: 'dec', hour: 15 }); setWord(sun ? null : 'hour'); })}>{sun ? 'Put the sun away' : 'Sun and shade'}</button>
              {!street && !sun && <button type="button" onClick={go(() => setView({ evening: !view.evening }))}>{view.evening ? 'Daylight' : 'Evening light'}</button>}
              {works && <button type="button" onClick={go(() => setPopup('heights'))}>Compare heights</button>}
              {!street && <button type="button" onClick={go(() => spin(true))}>Turn round slowly</button>}
              <hr />
            </>}
            {!street && <>
              {editing && <Switch name="Legal limit" on={view.envelope} onClick={() => setView({ envelope: !view.envelope })}><i className="c-blue" /></Switch>}
              {editing && <Switch name="City" on={view.context} onClick={() => setView({ context: !view.context })} />}
              <Switch name="City in full colour" on={view.colour} onClick={() => setView({ colour: !view.colour })} />
              {editing && <Switch name="Sizes" on={view.sizes} onClick={() => setView({ sizes: !view.sizes })} />}
              <hr />
              {editing && <div className="c-pair"><span>Turn</span><button type="button" aria-label="Turn left" onClick={() => turn(45)}>↺</button><button type="button" aria-label="Turn right" onClick={() => turn(-45)}>↻</button></div>}
              <div className="c-pair"><span>Zoom</span><button type="button" aria-label="Zoom out" onClick={() => zoomBy(-0.7)}>−</button><button type="button" aria-label="Zoom in" onClick={() => zoomBy(0.7)}>+</button></div>
            </>}
          </>;
        }}
      </Menu>
    </>
  );
}
