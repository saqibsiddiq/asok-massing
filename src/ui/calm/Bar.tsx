import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { ask, useChat } from '../../chat/chat.ts';
import { askable } from '../../chat/quick.ts';
import { baht, pricesFor } from '../../money/money.ts';
import { clock, SUN_HOURS } from '../../render/sun.ts';
import type { ProjectInput, UseType } from '../../rules/types.ts';
import { ROAD_WIDTH_LIMITS, ROOM_LIMITS as ROOM_SIZES, SHOP_FLOOR_LIMITS, UNIT_LIMITS } from '../../solve/input.ts';
import type { Size, Word } from '../../state/layout.ts';
import { changeProject, changeRoad, finishDrawing, look, mix, removeLastPoint, setBare, setHover, setNear, setSun, setWord, spin, setShaping, useStore } from '../../state/store.ts';
import { AskBox, Talk } from '../Ask.tsx';
import { designNames } from '../compare.ts';
import { gardenOpen, SEASONS, USES } from '../lists.ts';
import { Budget, GardenMix } from '../Mix.tsx';
import { floorsIn, keyFigures, landSplit } from '../plainText.ts';
import { Search } from '../Search.tsx';
import { Sign, Steps, WordButton } from './bits.tsx';
import { counted, ROOM_LIMITS, seek, useFind } from './find.ts';

const WORDS: Record<UseType, string> = { condo: 'homes', office: 'offices', retail: 'shops', mixed: 'homes', hotel: 'a hotel' };
const LAND_FOR: Record<UseType, string> = { condo: 'homes', office: 'offices', retail: 'shops', mixed: 'homes over shops', hotel: 'hotel rooms' };
const HOUR = (h: number) => clock(h);

const flip = (word: Word) => () => setWord(useStore.getState().word === word ? null : word);
const Pick = <T extends string>({ list, now, onPick }: { list: readonly (readonly [T, string])[]; now: T; onPick: (id: T) => void }) => (
  <div className="c-pick">{list.map(([id, name]) => <button key={id} type="button" aria-pressed={now === id} onClick={() => onPick(id)}>{name}</button>)}</div>
);
const SELLERS = [['department-store', 'Many sellers'], ['commercial', 'One shop']] as const;
const Sellers = ({ input }: { input: ProjectInput }) => (
  <div className="c-line"><span>Who sells there?<small>Many sellers need three times the parking</small></span><Pick list={SELLERS} now={input.retailKind} onPick={(retailKind) => changeProject({ retailKind })} /></div>
);

/** The control that belongs to the open word. */
function EditPop({ word, input }: { word: Word; input: ProjectInput }) {
  const shown = useStore((s) => s.shown);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const least = useStore((s) => s.least);
  const tower = useStore((s) => s.tower);
  const mostShops = useStore((s) => s.mostShops?.[s.shown]) ?? SHOP_FLOOR_LIMITS[1];
  const others = useStore((s) => s.numbers?.allRoadsLimit);
  const { use } = input;
  if (word === 'use') return (
    <>
      <Pick list={USES} now={use} onPick={(id) => changeProject({ use: id })} />
      {(use === 'condo' || use === 'mixed') && <Steps name="An average home" unit="m²" value={input.condoUnitM2} limits={UNIT_LIMITS} step={5} onSave={(condoUnitM2) => changeProject({ condoUnitM2 })} />}
      {use === 'hotel' && <Steps name="An average room" unit="m²" value={input.roomM2} limits={ROOM_SIZES} step={5} onSave={(roomM2) => changeProject({ roomM2 })} />}
      {use === 'retail' && <Sellers input={input} />}
    </>
  );
  if (word === 'garden') return design && least && gardenOpen(least[tower ? shown : 'B']) ? <GardenMix design={design} /> : <p>{design ? 'The law already decides how much of this land stays open.' : 'No building fits, so there is nothing to share out yet.'}</p>;
  if (word === 'budget') return <Budget />;
  if (word === 'shops') return (
    <>
      <Steps name="Floors of shops" value={Math.min(input.shopFloors, Math.max(1, mostShops))} limits={[SHOP_FLOOR_LIMITS[0], Math.max(1, mostShops)]} step={1} onSave={(shopFloors) => mix({ shopFloors: Math.round(shopFloors) }, shown)} />
      {mostShops < 2 && <p>A second floor of shops would need more parking than fits.</p>}
      <Sellers input={input} />
    </>
  );
  if (word !== 'road') return null;
  const edge = input.edges.find((e) => e.id === input.governingRoadEdge);
  if (edge?.data.kind !== 'road') return null;
  const { road } = edge.data;
  return (
    <>
      <Steps name={road.name ?? 'Unnamed road'} unit="m" value={road.rowWidthM} limits={ROAD_WIDTH_LIMITS} step={1} onSave={(rowWidthM) => changeRoad(edge.id, { rowWidthM, widthSource: 'user' })} />
      <Pick list={[['estimate', 'Our guess'], ['user', 'I measured it']] as const} now={road.widthSource === 'user' ? 'user' : 'estimate'} onPick={(widthSource) => changeRoad(edge.id, { widthSource })} />
      <p>A wider road lets you build higher.{others && ' Your other roads limit the height too.'}</p>
    </>
  );
}

function EditSentence({ input }: { input: ProjectInput }) {
  const word = useStore((s) => s.word);
  const now = useStore((s) => s.draft ?? s.input) ?? input;
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const site = useStore((s) => s.site);
  const prices = useStore((s) => s.prices);
  const cap = now.floorCapM2;
  const garden = design ? landSplit(design).garden : now.openPct;
  const say = (kind: Word, text: ReactNode) => <WordButton kind={kind} open={word === kind} onClick={flip(kind)}>{text}</WordButton>;
  return (
    <p>
      Build {say('use', WORDS[now.use])}{now.use === 'mixed' && <> over {say('shops', `${design ? design.buildings[0].floors.filter((f) => f.use === 'retail').length : now.shopFloors} ${now.shopFloors === 1 ? 'floor' : 'floors'} of shops`)}</>}
      {' '}with {say('garden', `${garden}% garden`)} and {say('budget', cap && site ? `${baht(cap * pricesFor(site, prices).build)} to spend` : 'no budget limit')}
    </p>
  );
}

function FindSentence() {
  const word = useStore((s) => s.word);
  const near = useStore((s) => s.near);
  const { use, rooms } = useFind();
  return (
    <p>
      Find land for <WordButton kind="use" open={word === 'wanted'} onClick={flip('wanted')}>{counted(use) ? `${rooms} ${LAND_FOR[use]}` : LAND_FOR[use]}</WordButton>
      {' '}near <WordButton kind="garden" open={word === 'place'} onClick={flip('place')}>{near?.name ?? 'anywhere'}</WordButton>
    </p>
  );
}

function FindPop({ word }: { word: Word }) {
  const { use, rooms } = useFind();
  const near = useStore((s) => s.near);
  if (word === 'place') return <><Search />{near && <button type="button" className="c-plain" onClick={() => { setNear(null); setWord(null); }}>Look anywhere</button>}</>;
  if (word !== 'wanted') return null;
  return (
    <>
      <Pick list={USES} now={use} onPick={(id) => seek({ use: id })} />
      {counted(use) && <Steps name={use === 'hotel' ? 'Rooms, at least' : 'Homes, at least'} value={rooms} limits={ROOM_LIMITS} step={10} onSave={(n) => seek({ rooms: Math.round(n) })} />}
      <button type="button" className="c-go" onClick={() => { seek(); setWord(null); }}>Show the plots</button>
    </>
  );
}

function SunPop({ word }: { word: Word }) {
  const sun = useStore((s) => s.sun);
  if (!sun) return null;
  if (word === 'month') return <Pick list={SEASONS} now={sun.season} onPick={(season) => setSun({ ...sun, season })} />;
  return word === 'hour' ? (
    <label className="c-hours sunbar"><span>Morning</span>
      <input type="range" aria-label="Time of day" min={SUN_HOURS[0]} max={SUN_HOURS[1]} step={0.25} value={sun.hour} aria-valuetext={HOUR(sun.hour)} onChange={(e) => setSun({ ...sun, hour: Number(e.target.value) })} />
      <span>Evening</span></label>
  ) : null;
}

/** The questions and answers, in place of the sentence. */
function AskCard({ size }: { size: Size }) {
  const said = useChat((s) => s.said.length > 0);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.querySelector('input')?.focus({ preventScroll: true }); }, []);
  return (
    <div className="c-askcard" ref={card} role="group" aria-label="Ask" onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setWord(null); } }}>
      <header><h2>{said ? 'Ask or change anything' : 'What would you like?'}</h2><button type="button" aria-label="Close" title="Close" onClick={() => setWord(null)}>✕</button></header>
      {said ? <Talk /> : <div className="c-chips">{askable().slice(0, 5).map((q) => <button type="button" key={q} onClick={() => void ask(q)}>{q}</button>)}</div>}
      <AskBox size={size} />
    </div>
  );
}

const AskButton = ({ small }: { small: boolean }) => (
  <button type="button" className="c-ask" aria-label="Ask" onClick={() => setWord('ask')}><Sign of="talk" />{!small && <span>Ask</span>}</button>
);
const Done = ({ onClick, children = 'Done' }: { onClick: () => void; children?: string }) => <button type="button" className="c-ask" onClick={onClick}>{children}</button>;

/** The one line at the bottom. It says what is being made, and every underlined word can be pressed. */
export function Bar({ size }: { size: Size }) {
  const mode = useStore((s) => s.mode);
  const input = useStore((s) => s.input);
  const noRoad = useStore((s) => s.site === null);
  const word = useStore((s) => s.word);
  const sun = useStore((s) => s.sun);
  const drawer = useStore((s) => s.drawer);
  const shaping = useStore((s) => s.shaping && !s.drawer);
  const points = useStore((s) => s.points.length);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { // a press on a menu or the drawer puts the control away; the map keeps it, so its effect can be looked at from all sides
    if (!word || word === 'ask') return;
    const away = (e: PointerEvent) => { const at = e.target as Element; if (!root.current?.contains(at) && at.closest('.c-top, .c-view, .c-drawer, .c-result')) setWord(null); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [word]);
  const small = size === 'phone';
  let [line, pop, end]: ReactNode[] = [null, null, null];
  if (word === 'ask' && mode !== 'draw') return <div className="c-foot" ref={root}><AskCard size={size} /></div>;
  if (mode === 'draw') {
    line = <p>{points < 3 ? points === 0 ? 'Press the first corner of your land' : 'Press the next corner' : 'Press Done, or add another corner'}</p>;
    end = <>{points > 0 && <button type="button" className="c-second" onClick={removeLastPoint}>Go back one</button>}<button type="button" className="c-ask" disabled={points < 3} onClick={finishDrawing}>Done</button></>;
  } else if (mode === 'browse') {
    line = <FindSentence />;
    pop = word && <FindPop word={word} />;
    end = <AskButton small={small} />;
  } else if (!input) return null;
  else if (shaping) {
    line = <p>Drag a corner. It stops at roads and other people’s land.</p>;
    end = <Done onClick={() => { setShaping(false); look('3d'); }} />;
  } else if (sun) {
    line = <p>Shade in <WordButton kind="use" open={word === 'month'} onClick={flip('month')}>{SEASONS.find(([id]) => id === sun.season)![1]}</WordButton> at <WordButton kind="use" open={word === 'hour'} onClick={flip('hour')}>{HOUR(sun.hour)}</WordButton></p>;
    pop = word && <SunPop word={word} />;
    end = <Done onClick={() => { setSun(null); setWord(null); }} />;
  } else if (noRoad) {
    line = <p>Which side of your land is a road? Pick it in the list.</p>;
  } else {
    line = <EditSentence input={input} />;
    pop = word && <EditPop word={word} input={input} />;
    end = <AskButton small={small} />;
  }
  return (
    <div className="c-foot" ref={root} data-drawer={!!drawer}>
      {pop && <div className="c-pop" key={word} role="group" aria-label="Change it" onKeyDown={(e) => { if (e.key === 'Escape') setWord(null); }}>{pop}</div>}
      <div className="c-bar">{line}<div className="c-end">{end}</div></div>
    </div>
  );
}

/** All that stays in the full view besides the compass. */
export function BareLine() {
  const input = useStore((s) => s.input);
  const designs = useStore((s) => s.designs);
  const shown = useStore((s) => s.shown);
  const spinning = useStore((s) => s.spinning);
  const r = designs[shown];
  const first = r?.ok && input ? keyFigures(r.design, input)[0] : null;
  return (
    <div className="c-foot"><div className="c-bar c-bare">
      <p>{input && <b>{designNames(designs, input.openPct)[shown]}</b>}{r?.ok && first && `, ${floorsIn(r.design)} floors, ${first.value} ${first.label}`}</p>
      <div className="c-end">{spinning && <button type="button" className="c-second" onClick={() => spin(false)}>Stop</button>}
        <button type="button" className="c-ask" title="Bring the buttons back (F or Esc)" onClick={() => { setHover(null); setBare(false); }}>Bring it back</button></div>
    </div></div>
  );
}
