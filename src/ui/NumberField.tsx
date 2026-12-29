import { useState } from 'react';

/** A number that is saved when typing ends. An entry outside the limits goes back to what it was. */
export function NumberField({ label, value, limits, onSave, steps }: {
  label: string; value: number | null; limits: readonly [number, number]; onSave: (value: number) => void;
  steps?: readonly [string, string]; // names for a button that takes one off and one that adds one
}) {
  const [typed, setTyped] = useState<string | null>(null); // null while nobody is typing
  const text = typed ?? String(value ?? '');
  const [min, max] = limits;
  const next = Number(text);
  const valid = text.trim() !== '' && next >= min && next <= max;
  const save = () => {
    setTyped(null); // an invalid entry goes back to the saved number
    if (valid && next !== value) onSave(next);
  };
  const step = (by: number) => value !== null && onSave(Math.min(max, Math.max(min, value + by)));
  const field = (
    <label className="number">
      {label}
      <input
        type="number" inputMode="decimal" min={min} max={max} step="any" value={text} aria-invalid={!valid && typed !== null}
        onChange={(e) => setTyped(e.target.value)} onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </label>
  );
  return !steps ? field : (
    <div className="stepper">
      {field}
      <button type="button" aria-label={steps[0]} disabled={value === null || value <= min} onClick={() => step(-1)}>−</button>
      <button type="button" aria-label={steps[1]} disabled={value === null || value >= max} onClick={() => step(1)}>+</button>
    </div>
  );
}
