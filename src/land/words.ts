// Everyday wording for pieces of land. Kept apart from the components so it can be tested.
import type { Look, NoGo, Piece } from './land.ts';

export const LOOKS: Record<Look, string> = { cleared: 'Cleared land', green: 'Overgrown land', carpark: 'Open car park' };
export const NO_GO: Record<NoGo, string> = {
  school: 'a school', university: 'a university', hospital: 'a hospital', worship: 'a place of worship', embassy: 'an embassy',
  government: 'a government building', military: 'military land', park: 'a public park', heritage: 'a museum or historic place',
  utility: 'used for public services', public: 'probably public land',
};

const n = (v: number) => Math.round(v).toLocaleString('en-GB');
export const areaText = (m2: number) => `${n(m2)} m²`;

/** A size somebody can picture. */
export function likeSize(m2: number): string {
  const pitch = m2 / 7140;
  if (pitch >= 1.5) return `about ${Math.round(pitch)} football pitches`;
  if (pitch >= 0.85) return 'about a football pitch';
  if (pitch >= 0.6) return 'about two thirds of a football pitch';
  if (pitch >= 0.42) return 'about half a football pitch';
  if (pitch >= 0.29) return 'about a third of a football pitch';
  const courts = Math.max(1, Math.round(m2 / 261));
  return `about ${courts === 1 ? 'one tennis court' : `${courts} tennis courts`}`;
}

/** Short name for a piece: what it is called, or what it is and where. */
export function pieceName(p: Piece): string {
  if (p.name) return p.name;
  const what = p.kind === 'protected' ? { school: 'School', university: 'University', hospital: 'Hospital', worship: 'Place of worship', embassy: 'Embassy', government: 'Government building', military: 'Military land', park: 'Park', heritage: 'Historic place', utility: 'Public services', public: 'Public land' }[p.why!]
    : p.look ? LOOKS[p.look] : p.site ? 'Building site' : p.open ? 'Yard' : (p.buildings ?? 0) > 1 ? `${p.buildings} buildings` : 'Building';
  return p.road ? `${what}, ${p.road}` : what;
}

/** What is on it now, in one sentence. */
export function pieceFacts(p: Piece): string {
  if (p.kind === 'protected') return p.why === 'public' ? 'This is probably public land.' : `This is ${NO_GO[p.why!]}.`;
  if (p.look) return p.look === 'carpark' ? 'The map shows only parked cars here.' : 'The map shows nothing built here.';
  if (p.site) return 'Something is already being built here.';
  if (p.open || !p.buildings) return 'A yard or strip with no large building on it.';
  const tall = p.tallestM ? `, up to ${Math.round(p.tallestM)} m tall` : '';
  return `${p.buildings === 1 ? 'One building stands' : `${p.buildings} buildings stand`} here now${tall}.`;
}

/** Where talks with an owner stand. Kept on this device only. */
export type Ask = 'none' | 'asked' | 'yes' | 'no';
export const ANSWERS: Record<Ask, string> = { none: 'Not asked yet', asked: 'Asked', yes: 'Said yes', no: 'Said no' };
