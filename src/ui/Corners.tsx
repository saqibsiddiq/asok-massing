import { useState } from 'react';
import { readCorners } from '../land/corners.ts';
import { startWithCorners } from '../state/store.ts';
import { Chevron } from './Icons.tsx';

/** For somebody with a survey: paste its corners, or open its file, and skip the drawing. */
export function Corners({ open }: { open?: boolean }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const start = (from: string) => {
    const points = readCorners(from);
    setBad(!points);
    if (points) startWithCorners(points);
  };
  return (
    <details className="fold corners" open={open}>
      <summary>I have the corner coordinates<Chevron /></summary>
      <textarea aria-label="Corner coordinates" rows={4} placeholder={'13.73712, 100.56031\n13.73712, 100.56064\n…'} value={text} aria-invalid={bad} onChange={(e) => { setText(e.target.value); setBad(false); }} />
      {bad && <p role="alert">We need at least 3 corners, one on each line.</p>}
      <div className="row">
        <button type="button" disabled={!text.trim()} onClick={() => start(text)}>Use these corners</button>
        <label className="button file">Open a file<input type="file" accept=".kml,.geojson,.json,.csv,.txt" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void file.text().then(start); }} /></label>
      </div>
      <p className="note">Latitude and longitude, or UTM zone 47N, both in WGS 84. Numbers in the older Indian 1975 system land hundreds of metres off.</p>
    </details>
  );
}
