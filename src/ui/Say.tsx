import { useEffect } from 'react';
import { PROBLEMS } from '../state/problems.ts';
import { useStore } from '../state/store.ts';
import { Pill } from './Pill.tsx';

const LONG_MS = 12_000;

/** Everything the app has to say, in one place under the top bar. */
export function Say({ online, quiet }: { online: boolean; quiet: boolean }) {
  const notice = useStore((s) => s.notice);
  const problem = useStore((s) => s.mode === 'edit' && s.draft === null && s.numbers?.problem);
  const known = useStore((s) => (s.numbers?.landM2 ?? 0) > 0);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => { if (useStore.getState().notice === notice) useStore.setState({ notice: null }); }, LONG_MS);
    return () => clearTimeout(id);
  }, [notice]);
  return (
    <div className="say">
      {problem && <p role="alert" className="card">{PROBLEMS[problem]}{known && ' Showing the last land that worked.'}</p>}
      {notice && <p role="alert" className="card">{notice}<button type="button" aria-label="Close" onClick={() => useStore.setState({ notice: null })}>✕</button></p>}
      {!online && !quiet && <p role="status" className="card">Street map unavailable. Showing land and buildings only.</p>}
      <Pill />
    </div>
  );
}
