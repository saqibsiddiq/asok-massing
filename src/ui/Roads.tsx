import { useEffect, useRef } from 'react';
import { EDGE_COLOURS, edgeType } from '../render/plotMap.ts';
import type { PlotEdge, ProjectInput } from '../rules/types.ts';
import { ROAD_WIDTH_LIMITS, ROOM_LIMITS, UNIT_LIMITS } from '../solve/input.ts';
import { changeEdge, changeProject, changeRoad, chooseGoverning, select, setWord, useStore } from '../state/store.ts';
import { Steps } from './calm/bits.tsx';
import { NumberField } from './NumberField.tsx';

function EdgeRow({ edge, index, governing, choice }: { edge: PlotEdge; index: number; governing: boolean; choice: boolean }) {
  const selected = useStore((s) => s.selected === edge.id);
  const type = edgeType(edge.data);
  return (
    <li data-selected={selected} onFocus={() => select(edge.id)}>
      <label className="edge">
        <span><i style={{ background: EDGE_COLOURS[type] }} />Side {index + 1}</span>
        <select value={type} onChange={(e) => changeEdge(edge.id, e.target.value as typeof type)}>
          <option value="road">Road</option>
          <option value="openings">Neighbour, our wall has windows</option>
          <option value="blank">Neighbour, our wall has none</option>
        </select>
      </label>
      {edge.data.kind === 'road' && (
        <div className="road">
          <p>{edge.data.road.name ?? 'Unnamed road'}</p>
          <NumberField
            label="Road width (m)" value={edge.data.road.rowWidthM} limits={ROAD_WIDTH_LIMITS}
            onSave={(rowWidthM) => changeRoad(edge.id, { rowWidthM, widthSource: 'user' })}
          />
          {edge.data.road.widthSource === 'estimate' && (
            <p className="warn">
              This width is our guess.{' '}
              <button type="button" className="link" onClick={() => changeRoad(edge.id, { widthSource: 'user' })}>It is right</button>
            </p>
          )}
          <label className="check">
            <input
              type="checkbox" checked={edge.data.road.continuity === 'user-confirmed'}
              onChange={(e) => changeRoad(edge.id, { continuity: e.target.checked ? 'user-confirmed' : 'unverified' })}
            />
            Stays this wide until the next public road
          </label>
          {choice && (
            <label className="check">
              <input type="radio" name="governing" checked={governing} onChange={() => chooseGoverning(edge.id)} />
              Work out the height from this road
            </label>
          )}
        </div>
      )}
    </li>
  );
}

/** What lies along each side, and the sizes everything is counted with. */
export function Roads({ input }: { input: ProjectInput }) {
  const roads = input.edges.filter((e) => e.data.kind === 'road').length;
  return (
    <div className="roads">
      <p>Wider roads allow taller buildings. We guess each road's width, so correct it if you know better.</p>
      <ul>
        {input.edges.map((e, i) => (
          <EdgeRow key={e.id} edge={e} index={i} governing={e.id === input.governingRoadEdge} choice={roads > 1} />
        ))}
      </ul>
      {(input.use === 'condo' || input.use === 'mixed') && (
        <NumberField
          label="Size of an average home (m²)" value={input.condoUnitM2} limits={UNIT_LIMITS}
          onSave={(condoUnitM2) => changeProject({ condoUnitM2 })}
        />
      )}
      {input.use === 'hotel' && (
        <NumberField label="Size of an average hotel room (m²)" value={input.roomM2} limits={ROOM_LIMITS} onSave={(roomM2) => changeProject({ roomM2 })} />
      )}
      <label className="check">
        <input
          type="checkbox" checked={input.subdividedFromLarger}
          onChange={(e) => changeProject({ subdividedFromLarger: e.target.checked })}
        />
        This land was split off from a bigger plot
      </label>
    </div>
  );
}

/** The road the height is worked out from, because its width decides most of the answer. */
export function RoadLine({ input }: { input: ProjectInput }) {
  const others = useStore((s) => s.numbers?.allRoadsLimit);
  const root = useRef<HTMLDivElement>(null);
  const called = useStore((s) => s.word === 'road'); // its name was pressed on the map
  useEffect(() => {
    if (!called) return;
    setWord(null);
    root.current?.scrollIntoView({ block: 'center' });
    root.current?.querySelector('input')?.select();
  }, [called]);
  const edge = input.edges.find((e) => e.id === input.governingRoadEdge);
  if (edge?.data.kind !== 'road') return null;
  const { road } = edge.data;
  const guess = road.widthSource === 'estimate';
  return (
    <div className="roadline" ref={root}>
      <Steps name={road.name ?? 'Unnamed road'} unit="m" value={road.rowWidthM} limits={ROAD_WIDTH_LIMITS} step={1} onSave={(rowWidthM) => changeRoad(edge.id, { rowWidthM, widthSource: 'user' })} />
      <small>{guess ? <span className="warn">Width is our guess</span> : 'Wider roads allow more height'}{others && '. Your other roads limit the height too'}</small>
    </div>
  );
}
