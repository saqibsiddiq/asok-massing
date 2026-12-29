import { SEASONS } from './lists.ts';
import { clock, SUN_HOURS } from '../render/sun.ts';
import { DAY } from '../render/sunHours.ts';
import type { SunLoss } from '../render/sunHours.ts';
import { SUN_ROWS } from './sunRows.ts';
import { setSun, useStore } from '../state/store.ts';


/** The sun each neighbour loses over a whole day. The numbers are also on the map. */
export function Lost({ list, open }: { list: readonly SunLoss[]; open?: boolean }) {
  if (!list.length) return <p>No neighbour loses sun on this day.</p>;
  const worst = list[0].now - list[0].after;
  const guesses = list.slice(0, SUN_ROWS).filter((l) => l.guessed).length;
  return (
    <details className="sunlost" open={open}>
      <summary>{list.length === 1 ? '1 neighbour loses' : `${list.length} neighbours lose`} sun, up to {worst.toFixed(1)} hours a day</summary>
      <ol>
        {list.slice(0, SUN_ROWS).map((l) => (
          <li key={l.id}><span>{l.name ?? `${Math.round(l.heightM)} m tall`}<small>{Math.round(l.awayM / 10) * 10} m {l.way}</small></span><em>{l.now.toFixed(1)} h → {l.after.toFixed(1)} h</em></li>
        ))}
      </ol>
      <p>Average over all its walls on a clear day, {clock(DAY[0])} to {clock(DAY[1])}.{guesses > 0 && ` ${guesses === 1 ? 'One of these heights is' : `${guesses} of these heights are`} our guess.`}</p>
    </details>
  );
}

/** Picks the time of day and year the shade is drawn for. */
export function SunBar() {
  const sun = useStore((s) => s.sun);
  const shaded = useStore((s) => s.shaded);
  const lost = useStore((s) => s.sunLost);
  if (!sun) return null;
  return (
    <section className="sunbar" aria-label="Sun and shade">
      <div className="seasons">
        {SEASONS.map(([id, name]) => <button key={id} type="button" aria-pressed={sun.season === id} onClick={() => setSun({ ...sun, season: id })}>{name}</button>)}
        <output>{clock(sun.hour)}</output>
      </div>
      <input
        type="range" aria-label="Time of day" min={SUN_HOURS[0]} max={SUN_HOURS[1]} step={0.25} value={sun.hour} aria-valuetext={clock(sun.hour)}
        onChange={(e) => setSun({ ...sun, hour: Number(e.target.value) })}
      />
      <p role="status">{!shaded ? 'Your shade reaches no other building.' : `Your shade reaches ${shaded === 1 ? 'one other building' : `${shaded} other buildings`}.`}</p>
      {lost ? <Lost list={lost.list} /> : <p>Counting the sun each neighbour loses…</p>}
    </section>
  );
}
