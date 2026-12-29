import { ANSWERS, areaText, likeSize, pieceFacts, pieceName } from '../land/words.ts';
import type { Ask } from '../land/words.ts';
import { addPiece, besides, closeFocus, land, setAsk, startWith, useStore, zoneAt } from '../state/store.ts';
import { zoneText } from './plainText.ts';

export function PieceCard({ id }: { id: string }) {
  const input = useStore((s) => s.input);
  const editing = useStore((s) => s.mode === 'edit');
  const ask = useStore((s) => s.asks[id] ?? 'none');
  const piece = land.get(id);
  if (!piece) return null;
  const mine = editing && !!input?.pieces?.includes(id);
  const owned = mine && !input!.bought?.includes(id);
  const beside = editing && !!input && !mine && besides(input).includes(piece);
  const back = <button type="button" className="link back" onClick={closeFocus}>Back</button>;
  if (piece.kind === 'protected') {
    return (
      <section aria-label="Piece of land">
        {back}
        <h2 className="title">{pieceName(piece)}</h2>
        <p><b className="tag stop">Off limits</b></p>
        <p>{pieceFacts(piece)} You cannot buy it or build on it, so your land has to stop at its edge.</p>
      </section>
    );
  }
  if (owned) return <section aria-label="Piece of land">{back}<h2 className="title">{pieceName(piece)}</h2><p>This is part of your own plot.</p></section>;
  return (
    <section aria-label="Piece of land">
      {back}
      <h2 className="title">{pieceName(piece)}</h2>
      <p>{areaText(piece.areaM2)}, {likeSize(piece.areaM2)}. {pieceFacts(piece)}</p>
      <p>{zoneText(zoneAt(piece))}</p>
      <p>{mine ? 'This is part of your plan. Somebody owns it, so you still have to buy it.'
        : beside ? 'This is right next to your land. Somebody owns it, so you would have to buy it.'
        : 'Somebody owns this, so you would have to buy it.'}</p>
      {ask === 'no' ? <p><b className="tag stop">The owner said no</b></p>
        : beside ? <button type="button" className="primary wide" onClick={() => addPiece(id)}>Add it to my plan</button>
        : !mine && <button type="button" className="primary wide" onClick={() => startWith(id)}>See what fits here</button>}
      <fieldset className="answers">
        <legend>What did the owner say?</legend>
        {(Object.keys(ANSWERS) as Ask[]).map((a) => (
          <label key={a}><input type="radio" name="ask" checked={ask === a} onChange={() => setAsk(id, a)} />{ANSWERS[a]}</label>
        ))}
      </fieldset>
      <p className="note">We do not know who owns it. The land office does. <a href="https://landsmaps.dol.go.th/" target="_blank" rel="noreferrer">See the official plot</a></p>
    </section>
  );
}
