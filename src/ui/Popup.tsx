import { setPopup, useStore } from '../state/store.ts';
import { Compare } from './Compare.tsx';
import { Skyline } from './Skyline.tsx';

const close = () => setPopup(null);

/** The windows that both the buttons and the chat can open. */
export function Popup() {
  const popup = useStore((s) => s.popup);
  const input = useStore((s) => s.input);
  const site = useStore((s) => s.site);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  if (!popup || !input || !site) return null;
  if (popup === 'compare') return <Compare input={input} site={site} onClose={close} />;
  return design && <Skyline design={design} site={site} onClose={close} />;
}
