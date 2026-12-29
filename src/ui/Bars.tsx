/** How much of a limit is used, from 0 to 1. */
export const Meter = ({ fill }: { fill: number }) => (
  <span className="meter" aria-hidden="true">
    <i style={{ width: `${Math.min(1, fill) * 100}%` }} />
  </span>
);

export interface Part { name: string; amount: number; text: string; colour: string }

/** One bar cut into its parts, with what each part is underneath. */
export const Parts = ({ parts }: { parts: readonly Part[] }) => (
  <>
    <span className="parts" aria-hidden="true">
      {parts.map((p) => <i key={p.name} style={{ flexGrow: p.amount, background: p.colour }} />)}
    </span>
    <dl>
      {parts.map((p) => <div key={p.name}><dt><i style={{ background: p.colour }} />{p.name}</dt><dd>{p.text}</dd></div>)}
    </dl>
  </>
);
