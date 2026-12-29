import type { Design } from '../design/index.ts';
import { BONUS_THAI, bonusOf, HIGH_RISE_FAR, HIGH_RISE_FAR_THAI } from '../rules/bonus.ts';
import { BONUS_PAGE, HIGH_RISE_FAR_PAGE } from '../rules/lawPages.ts';
import { LawPageLink } from './LawPage.tsx';
import type { Site } from '../rules/types.ts';
import { Chevron } from './Icons.tsx';

/** Two laws give two answers about extra floor space. Both are shown, with the one we use and why. */
export function Bonus({ design, site }: { design: Design; site: Site }) {
  const bonus = bonusOf(site, design);
  if (!bonus) return null;
  const { baseFar, planFar, clash, helps, ways } = bonus;
  return (
    <details className="fold bonus">
      <summary><span>Can you get bonus floor space?<small>{!helps ? 'It would not help this design' : clash ? 'Two laws disagree, so ask the city' : 'Maybe, if you earn it'}</small></span><Chevron /></summary>
      <div className="twolaws">
        <div>
          <b>{planFar}×</b><span>the land, says the city plan: 20% on top of {baseFar}, if you earn it.</span>
          <q lang="th">{BONUS_THAI}</q>
          <LawPageLink place={BONUS_PAGE} title="Plan 2556 cl. 57">Plan 2556 cl. 57, page 79</LawPageLink>
        </div>
        <div>
          <b>{HIGH_RISE_FAR}×</b><span>the land, says the high-rise law, and never more.</span>
          <q lang="th">{HIGH_RISE_FAR_THAI}</q>
          <LawPageLink place={HIGH_RISE_FAR_PAGE} title="MR 33 cl. 5">MR 33 cl. 5, page 2</LawPageLink>
        </div>
      </div>
      <p>{clash ? `We use ${baseFar}, the safer one. Only the city's permit office can say which law wins.`
        : `These two do not clash here, because ${planFar} is under ${HIGH_RISE_FAR}. We still count only ${baseFar}, because a bonus has to be earned and approved.`}</p>
      {!helps && <p>This design reaches {design.metrics.far.toFixed(1)}. Something else stops it first, so a bonus would add nothing.</p>}
      <h3>Ways to earn it</h3>
      <ul>{ways.map((w) => <li key={w.clause}><span>{w.what}</span><small>{w.gives} (cl. {w.clause})</small></li>)}</ul>
    </details>
  );
}
