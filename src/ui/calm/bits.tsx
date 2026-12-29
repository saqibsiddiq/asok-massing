import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { setWord } from '../../state/store.ts';

const SHAPES = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', talk: 'M4 5h16v11H11l-5 4v-4H4z', down: 'm7 10 5 5 5-5', on: 'm9 6 6 6-6 6', back: 'm15 6-6 6 6 6', dots: 'M5 12h.01M12 12h.01M19 12h.01',
} as const;
export const Sign = ({ of, size = 18 }: { of: keyof typeof SHAPES; size?: number }) => <svg className={`sign sign-${of}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={SHAPES[of]} /></svg>;

/** A button with a short list under or over it. A press beside it, or Esc, closes it. */
export function Menu({ name, className, face, children }: { name: string; className: string; face: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // it would close the drawer too
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className={`c-has-menu ${className}`} ref={root}>
      <button type="button" aria-label={name} title={name} aria-expanded={open} onClick={() => { setWord(null); setOpen(!open); }}>{face}</button>
      {open && <div className="c-menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export const Switch = ({ name, on, onClick, children }: { name: string; on: boolean; onClick: () => void; children?: ReactNode }) => (
  <button type="button" className="c-switch" role="switch" aria-checked={on} onClick={onClick}><span>{children}{name}</span><i /></button>
);

/** One word of the sentence. Pressing it opens its control. */
export const WordButton = ({ kind, open, onClick, children }: { kind: string; open: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" className="c-word" data-kind={kind} aria-expanded={open} onClick={onClick}>{children}</button>
);

/** A number with a button at each side. */
export function Steps({ name, value, unit = '', limits, step, onSave }: { name: string; value: number; unit?: string; limits: readonly [number, number]; step: number; onSave: (v: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const hold = (v: number) => Math.min(limits[1], Math.max(limits[0], v));
  const save = () => { if (typed?.trim() && Number.isFinite(Number(typed)) && Number(typed) !== value) onSave(hold(Number(typed))); setTyped(null); };
  return (
    <div className="c-steps" role="group" aria-label={name}>
      <span>{name}</span>
      <button type="button" aria-label={`${name}: less`} disabled={value <= limits[0]} onClick={() => onSave(hold(value - step))}>−</button>
      <label><input type="text" inputMode="decimal" aria-label={name} value={typed ?? value} size={Math.max(2, String(typed ?? value).length)} onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />{unit && <i>{unit}</i>}</label>
      <button type="button" aria-label={`${name}: more`} disabled={value >= limits[1]} onClick={() => onSave(hold(value + step))}>+</button>
    </div>
  );
}
