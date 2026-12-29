// Looking for land with the sentence on the first page: what for, how many, and near where.
import { useEffect } from 'react';
import { create } from 'zustand';
import { searchLand } from '../../chat/find.ts';
import type { Found } from '../../chat/find.ts';
import type { UseType } from '../../rules/types.ts';
import { sizeOf } from '../../state/layout.ts';
import { setDrawer, setMarks, setWord, useStore } from '../../state/store.ts';

const SHOWN = 3;
const SETTLE_MS = 350;
interface Find { use: UseType; rooms: number; on: boolean; busy: boolean; enough: readonly Found[]; close: readonly Found[] }
export const useFind = create<Find>(() => ({ use: 'condo', rooms: 50, on: false, busy: false, enough: [], close: [] }));
export const ROOM_LIMITS = [10, 2000] as const;
export const seek = (patch: Partial<Pick<Find, 'use' | 'rooms'>> = {}) => useFind.setState({ ...patch, on: true });
/** Back to every plot there is. */
export const stopSeeking = () => useFind.setState({ on: false, busy: false, enough: [], close: [] });
/** Whether a use is counted in homes or rooms. Offices and shops are only measured in floor space. */
export const counted = (use: UseType) => use !== 'office' && use !== 'retail';

/** Keeps the plots on the map in step with the sentence. */
export function useFinding(): void {
  const { use, rooms, on } = useFind();
  const near = useStore((s) => s.near);
  const browsing = useStore((s) => s.mode === 'browse');
  useEffect(() => { if (near) { seek(); setWord(null); } }, [near]);
  useEffect(() => {
    if (!on || !browsing) return void setMarks([], on ? use : null);
    const stop = new AbortController();
    const id = setTimeout(() => {
      useFind.setState({ busy: true });
      void searchLand({ use, place: near, ...(counted(use) && { rooms }) }, stop.signal).then(({ enough, close }) => {
        if (stop.signal.aborted) return;
        useFind.setState({ enough, close, busy: false });
        setMarks((enough.length ? enough : close).slice(0, SHOWN).map((f) => ({ id: f.id, text: f.rooms ? `${f.rooms} ${use === 'hotel' ? 'rooms' : 'homes'}` : `${f.floors} floors` })), use);
        if (sizeOf(window.innerWidth) !== 'phone') setDrawer('lands');
      });
    }, SETTLE_MS);
    return () => { clearTimeout(id); stop.abort(); };
  }, [on, use, rooms, near, browsing]);
}
