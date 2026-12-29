import type { Design } from '../design/index.ts';
import { addUp, baht, bahtRange, buildRange, COST_PARTS, landWorth, MARGIN, PRICE_SPREAD, pricesFor } from '../money/money.ts';
import type { Prices, Quality } from '../money/money.ts';
import { Parts } from './Bars.tsx';
import type { Site } from '../rules/types.ts';
import { setPrices, setQuality, useStore } from '../state/store.ts';
import { Chevron } from './Icons.tsx';
import { NumberField } from './NumberField.tsx';

const QUALITIES: readonly [Quality, string][] = [['simple', 'Simple'], ['good', 'Good'], ['luxury', 'Luxury']];
const PART_COLOURS = ['#8c8375', '#d3b28a', '#7f94a8', '#b9694c'];

/** What the design might cost, the price that would cover it, and what that leaves for the land. */
export function Money({ design, site }: { design: Design; site: Site }) {
  const typed = useStore((s) => s.prices);
  const prices = pricesFor(site, typed);
  const sum = addUp(site, design, prices);
  const worth = landWorth(sum, site.use, prices);
  return (
    <section aria-label="Money" className="money">
      <h3>Money <b>{baht(sum.total)} in all</b></h3>
      <Parts parts={[
        { name: 'Land', amount: sum.land, text: baht(sum.land), colour: '#8fa67c' },
        { name: 'Building', amount: sum.build, text: bahtRange(...buildRange(sum)), colour: '#d3b28a' },
        { name: 'Design, fees and loans', amount: sum.other, text: baht(sum.other), colour: '#a19d95' },
      ]} />
      <Finish quality={prices.quality} />
      <p className="big">Sell at <strong>{baht(sum.breakEven)}</strong> a square metre to cover the cost.</p>
      <NumberField label="Your selling price, per m²" value={prices.sale} limits={[1000, 5_000_000]} onSave={(sale) => setPrices({ sale })} />
      {sum.sales === null ? <p className="note">Add a selling price, in baht, to see the profit.</p> : <dl>
        <div><dt>Sales at your price</dt><dd>{baht(sum.sales)}</dd></div>
        {sum.profit !== null && <div className={sum.profit < 0 ? 'loss' : 'gain'}><dt>{sum.profit < 0 ? 'Loss' : 'Profit'}</dt><dd>{baht(Math.abs(sum.profit))}</dd></div>}
      </dl>}
      {worth && (
        <p className="worth">
          The land could be worth <strong>{bahtRange(...worth)}</strong> to a builder.
          <small>{prices.sale === null ? 'If homes sell at 150,000 to 240,000 a m²' : 'At your selling price'}, after the building, the other costs and {MARGIN * 100}% of the sales as profit.</small>
        </p>
      )}
      <Guesses site={site} prices={prices} build={sum.build} />
    </section>
  );
}

/** How good the building should be, which decides what it costs. */
export const Finish = ({ quality }: { quality: Quality }) => (
  <fieldset className="quality">
    <legend>Finish</legend>
    {QUALITIES.map(([id, name]) => <button key={id} type="button" aria-pressed={quality === id} onClick={() => setQuality(id)}>{name}</button>)}
  </fieldset>
);

/** Where the money goes, and every price we guessed. */
export function Guesses({ site, prices, build }: { site: Site; prices: Prices; build: number }) {
  return (
    <>
      <details className="fold">
        <summary>Where the building money goes<Chevron /></summary>
        <Parts parts={COST_PARTS.map(([name, share], i) => ({ name, amount: share, text: baht(build * share), colour: PART_COLOURS[i] }))} />
        <p className="note">A usual split for an early budget, and our guess.</p>
      </details>
      <details className="fold">
      <summary>Our price guesses, in baht<Chevron /></summary>
      <NumberField label="Land, per square wah" value={prices.landWah} limits={[1000, 10_000_000]} onSave={(landWah) => setPrices({ landWah })} />
      <NumberField label="Building, per m² of floor" value={prices.build} limits={[1000, 500_000]} onSave={(build) => setPrices({ build })} />
      <NumberField label="Other costs, % of building" value={prices.otherPct} limits={[0, 200]} onSave={(otherPct) => setPrices({ otherPct })} />
      <p className="note">
        These prices are rough guesses, not a valuation. Land: about 2.9 million on Asok and Sukhumvit in a 2026 survey, about 600,000 in adverts
        for side streets. Building: one 2026 guide starts high-rise homes at 45,000, and the Board of Investment puts good offices at 30,000 to 35,000.
        The rest are our own steps up and down from those, and {PRICE_SPREAD * 100}% either way is our guess at how far off they are.
        {site.use === 'condo' || site.use === 'mixed' ? ' Homes near Asok are advertised at about 150,000 to 240,000.' : ' We found no selling price we trust for this use.'}
      </p>
      </details>
    </>
  );
}
