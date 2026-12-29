import { describe, expect, it } from 'vitest';
import type { Piece } from './land.ts';
import { likeSize, NO_GO, pieceFacts, pieceName } from './words.ts';

const piece = (p: Partial<Piece>): Piece => ({ id: 'x', kind: 'taken', name: null, areaM2: 800, ring: [], holes: [], at: [100.56, 13.74], ...p });

describe('words for land', () => {
  it('names a piece by its name, or by what and where it is', () => {
    expect(pieceName(piece({ name: 'Exchange Tower' }))).toBe('Exchange Tower');
    expect(pieceName(piece({ kind: 'empty', look: 'cleared', road: 'Soi 3' }))).toBe('Cleared land, Soi 3');
    expect(pieceName(piece({ buildings: 1 }))).toBe('Building');
    for (const why of Object.keys(NO_GO) as (keyof typeof NO_GO)[]) expect(pieceName(piece({ kind: 'protected', why }))).toBeTruthy();
  });
  it('says what stands there without claiming more than the map knows', () => {
    expect(pieceFacts(piece({ kind: 'empty', look: 'green' }))).toBe('The map shows nothing built here.');
    expect(pieceFacts(piece({ buildings: 2, tallestM: 31.6 }))).toBe('2 buildings stand here now, up to 32 m tall.');
    expect(pieceFacts(piece({ buildings: 1 }))).toBe('One building stands here now.');
    expect(pieceFacts(piece({ kind: 'protected', why: 'public' }))).toContain('probably');
  });
  it('compares sizes to things people know', () => {
    expect(likeSize(300)).toBe('about one tennis court');
    expect(likeSize(7000)).toBe('about a football pitch');
    expect(likeSize(3500)).toBe('about half a football pitch');
  });
});
