import type { Design } from '../design/index.ts';
import { lawOf } from '../rules/law.ts';
import { laterChecks } from '../rules/later.ts';
import { placeOf } from '../rules/lawPages.ts';
import { EIA_SOURCE } from '../rules/permits.ts';
import { LawPageLink } from './LawPage.tsx';
import { reportFor } from './plainText.ts';
import type { Check, CheckStatus, Site } from '../rules/types.ts';
import { showRule, useStore } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES, STATUS_ORDER } from './checkText.ts';

const MARKS: Record<CheckStatus, string> = { fail: '✕', 'needs-verification': '?', pass: '✓', 'not-applicable': '–' };

/** The law in plain words, then in its own. */
export function LawText({ check, site, design }: { check: Check; site: Site; design: Design }) {
  const { plain, thai } = lawOf(check, site, design);
  const place = placeOf(check.id, site);
  const text = checkText(check);
  return (
    <div className="law">
      <p>{plain}</p>
      {text && <p><strong>Here: {text}</strong></p>}
      {check.note && <p>{check.note}</p>}
      {thai && <q lang="th">{thai}</q>}
      <small>{check.source}{thai ? ', shortened' : ''}{check.basis === 'call' && ' · our reading of an unclear rule'}</small>
      {place && <LawPageLink place={place} title={check.source} />}
    </div>
  );
}

export function Row({ check, binding, site, design, mayOpen }: { check: Check; binding: boolean; site: Site; design: Design; mayOpen: boolean }) {
  const text = checkText(check);
  const open = useStore((s) => s.rule === check.id) && mayOpen;
  return (
    <li data-status={check.status}>
      <b aria-hidden="true">{MARKS[check.status]}</b>
      <div>
        {check.status === 'not-applicable' ? <strong>{RULE_NAMES[check.id]}</strong>
          : <button type="button" className="link" aria-expanded={open} onClick={() => showRule(check.id)}>{RULE_NAMES[check.id]}</button>}
        {open && <LawText check={check} site={site} design={design} />}
        {!open && text && <span>{text}</span>}
        {!open && check.note && <span className="why">{check.note}</span>}
        {binding && <span>This one decides how much open space is needed.</span>}
        {!open && <small>{check.source}{check.basis === 'call' && check.status !== 'not-applicable' && ' · our reading of an unclear rule'}</small>}
      </div>
    </li>
  );
}

export function Checklist({ design, site, open, confirm }: { design: Design; site: Site; open: boolean; confirm: boolean }) {
  const { checks, metrics } = design;
  const permit = reportFor(design, site);
  const groups = STATUS_ORDER.map((status) => ({ status, list: checks.filter((c) => c.status === status) }))
    .filter((g) => g.list.length > 0);
  const later = laterChecks(site, metrics, design.regime === 'high');
  const binding = metrics.openBinding === 'OSR' ? 'OSR' : 'OPEN_MIN';
  return (
    <section className="checks">
      {permit && (
        <div className="extra">
          <strong>Environmental report (EIA): {permit.needed ? 'needed' : 'ask the city'}</strong>
          <span>{permit.why} It is approved separately, before the building permit.</span>
          <small>{EIA_SOURCE}</small>
        </div>
      )}
      {groups.map(({ status, list }) => (
        <details key={status} open={status === 'fail' || (confirm && status === 'needs-verification')} data-status={status}>
          <summary>{STATUS_NAMES[status]}<b>{list.length}</b></summary>
          <ul>{list.map((c) => <Row key={c.id} check={c} binding={c.id === binding} site={site} design={design} mayOpen={open} />)}</ul>
        </details>
      ))}
      <Beyond later={later} />
    </section>
  );
}

/** What comes later, and what this tool does not look at. */
export function Beyond({ later }: { later: ReturnType<typeof laterChecks> }) {
  return (
    <>
      <details className="later">
        <summary>For the drawings stage<b>{later.length}</b></summary>
        <ul>{later.map((l) => <li key={l.name}><b aria-hidden="true">○</b><div><strong>{l.name}</strong><span>{l.why}</span><small>{l.source}</small></div></li>)}</ul>
      </details>
      <details>
        <summary>Not checked by this tool</summary>
        <ul className="plain">
          <li>The exact zone line. We traced it from the printed map, good to about 40 m</li>
          <li>The exact plot. Outlines come from OpenStreetMap, not from title deeds</li>
          <li>Rules for building close to the MRT tunnel. Ask the MRTA before you dig</li>
          <li>Airport height limits and other special areas</li>
          <li>Turning circles for fire engines</li>
          <li>Every later amendment to MR 33 and MR 55</li>
          <li>The new Bangkok city plan now being drafted. The rules here are the 2556 plan</li>
        </ul>
      </details>
      <details>
        <summary>What the sources mean</summary>
        <dl className="sources">
          <dt>Plan 2556</dt><dd>Bangkok Comprehensive Plan regulation, B.E. 2556</dd>
          <dt>BMA 2544</dt><dd>Bangkok building control ordinance, B.E. 2544</dd>
          <dt>BMA 2530</dt><dd>Bangkok ordinance for buildings along Ratchadaphisek Road</dd>
          <dt>MR 7, 33, 55, 61</dt><dd>Ministerial regulations under the Building Control Act</dd>
        </dl>
      </details>
    </>
  );
}
