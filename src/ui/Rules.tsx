import { useState } from 'react';
import type { Design } from '../design/index.ts';
import type { Check, RuleId, Site } from '../rules/types.ts';
import { showRule, useStore } from '../state/store.ts';
import { Meter } from './Bars.tsx';
import { Bonus } from './Bonus.tsx';
import { Checklist, LawText } from './Checklist.tsx';
import { STATUS_NAMES } from './checkText.ts';
import { gauge, whyNotBigger, zoneText } from './plainText.ts';
import { PlanCheck } from './PlanCheck.tsx';

/** The rules that shape the building most. Pressing one lights it up on the building and shows the law. */
function KeyRules({ design, site, open }: { design: Design; site: Site; open: boolean }) {
  const lit = useStore((s) => s.rule);
  const find = (id: RuleId) => design.checks.find((c) => c.id === id);
  const rows: [string, Check | undefined][] = [
    ['Height', find('HEIGHT_2H')],
    ['Floors', find('FAR')],
    ['Open space', find(design.metrics.openBinding === 'OSR' ? 'OSR' : 'OPEN_MIN')],
    ['Road gap', find('ROAD_SETBACK')],
    ['Neighbours', ['MR33_PERIMETER', 'SIDE_OPENINGS', 'SIDE_BLANK'].map((id) => find(id as RuleId)).find((c) => c && c.status !== 'not-applicable')],
  ];
  return (
    <ul className="keyrules" aria-label="Key rules">
      {rows.map(([name, check]) => {
        const g = check && gauge(check);
        return g && (
          <li key={name} data-status={check.status}>
            <button type="button" aria-expanded={open && lit === check.id} aria-label={`${name}: ${g.text}. ${STATUS_NAMES[check.status]}`} onClick={() => showRule(check.id)}>
              <span>{name}</span><em>{g.text}</em><b>{check.status === 'pass' ? '✓' : check.status === 'fail' ? 'Fails' : 'To confirm'}</b>
              {g.need === null && <Meter fill={g.fill} />}
            </button>
            {open && lit === check.id && <LawText check={check} site={site} design={design} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Which plan zone the land is in, because that sets how much floor space it may have. */
export function ZoneLine() {
  const zone = useStore((s) => s.site?.zone ?? null);
  const text = zone && zoneText(zone);
  return text ? <p className={zone.sure && zone.id !== 'state' ? 'zone' : 'zone warn'}>{text}</p> : null;
}

/** Every rule with its law. What still needs care is open from the start. */
export function RulesPage({ design, site }: { design: Design; site: Site }) {
  const [inList, setInList] = useState(false); // the law opens where it was asked for, not in both places
  return (
    <>
      <section aria-label="What limits it" onClickCapture={() => setInList(false)}>
        <h3>What limits it</h3>
        <p>{whyNotBigger(design.stoppedBy, site)}</p>
        <KeyRules design={design} site={site} open={!inList} />
        <ZoneLine />
      </section>
      <div className="every" onClickCapture={() => setInList(true)}>
        <h3>Every rule</h3>
        {design.note && <p>Why no tower? {design.note}</p>}
        <Checklist design={design} site={site} open={inList} confirm />
      </div>
      <Bonus design={design} site={site} />
      <PlanCheck site={site} />
    </>
  );
}
