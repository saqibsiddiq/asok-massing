import './calm.css';
import type { Size } from '../../state/layout.ts';
import { useStore } from '../../state/store.ts';
import { Say } from '../Say.tsx';
import { Tour } from '../Tour.tsx';
import { Bar, BareLine } from './Bar.tsx';
import { Details } from './Details.tsx';
import { useFinding } from './find.ts';
import { Result } from './Result.tsx';
import { Top } from './Top.tsx';
import { View } from './View.tsx';

/** The second look: the building, one sentence that changes it, and everything else a press away. */
export function Calm({ size, online, error, street }: { size: Size; online: boolean; error: string | null; street: boolean }) {
  const ready = useStore((s) => s.ready && s.drawn);
  const bare = useStore((s) => s.bare);
  const mode = useStore((s) => s.mode);
  useFinding();
  if (error) return <div className="c-error" role="alert">{error}</div>;
  if (!ready) return null;
  return (
    <>
      {!street && <Say online={online} quiet={bare} />}
      {bare ? <BareLine /> : <>
        {!street && <div className="c-veil" />}
        {!street && size !== 'phone' && <Result />}
        {!street && (size === 'phone' ? <div className="c-sheet"><Result /><Bar size={size} /></div> : <Bar size={size} />)}
        {mode !== 'draw' && <View />}
        <Details />
        <Top size={size} />
        <Tour />
      </>}
    </>
  );
}
