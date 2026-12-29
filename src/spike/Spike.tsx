import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { runGateOneChecks } from './checks.ts';
import type { GateOneReport } from './checks.ts';
import { createSpike } from './scene.ts';
import type { ContextMode, SpikeScene } from './scene.ts';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function Report({ report: r }: { report: GateOneReport }) {
  return (
    <>
      <table>
        <thead><tr><th>Alignment</th><th>Corrected</th><th>No rotation</th></tr></thead>
        <tbody>
          <tr>
            <td>Worst corner</td>
            <td>{r.cornersRotated.worstPx.toFixed(2)} px</td>
            <td>{r.cornersUnrotated.worstPx.toFixed(2)} px ({r.cornersUnrotated.worstM.toFixed(2)} m)</td>
          </tr>
          <tr>
            <td>Outline overlap</td>
            <td>{pct(r.silhouette.overlap)}</td>
            <td>{pct(r.silhouetteUnrotated.overlap)}</td>
          </tr>
          <tr>
            <td>Stray px</td>
            <td>{r.silhouette.strayPixels}</td>
            <td>{r.silhouetteUnrotated.strayPixels}</td>
          </tr>
        </tbody>
      </table>
      <p>
        Box fits the mapped footprint to {(r.boxFitM * 100).toFixed(1)} cm.
        Control: {r.controlPixels} pixels changed between two empty frames.
      </p>
      <table>
        <thead><tr><th>Occlusion</th><th>Visible</th><th>Match</th><th>Stray px</th></tr></thead>
        <tbody>
          {r.occlusion.map((o) => (
            <tr key={o.bearing}>
              <td>Bearing {o.bearing}°</td>
              <td>{pct(o.visibleShare)}</td>
              <td>{pct(o.overlap)}</td>
              <td>{o.strayPixels}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function Spike() {
  const container = useRef<HTMLDivElement>(null);
  const [spike, setSpike] = useState<SpikeScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<ContextMode>('fill-extrusion');
  const [rotation, setRotation] = useState(true);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<GateOneReport | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    createSpike(container.current!, abort.signal)
      .then((s) => {
        if (!s) return;
        setSpike(s);
        if (import.meta.env.DEV) Object.assign(window, { spike: s });
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) setError(String(e));
      });
    return () => abort.abort();
  }, []);

  useEffect(() => spike?.setContext(context), [spike, context]);
  useEffect(() => spike?.setRotation(rotation), [spike, rotation]);

  const run = async () => {
    if (!spike) return;
    setRunning(true);
    setError(null);
    setContext('fill-extrusion');
    setRotation(true);
    try {
      setReport(await runGateOneChecks(spike));
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <main>
      <div ref={container} className="map" />
      <aside>
        <h1>Gate 1: alignment and occlusion</h1>
        <p>
          The pink box is Three.js, placed on {spike?.target.properties.name ?? 'the target building'}.
          Paler buildings have estimated heights.
        </p>
        <label>
          Surrounding buildings
          <select value={context} disabled={!spike || running} onChange={(e) => setContext(e.target.value as ContextMode)}>
            <option value="fill-extrusion">MapLibre fill-extrusion</option>
            <option value="three">Three.js mesh</option>
            <option value="none">Hidden</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={rotation} disabled={!spike || running} onChange={(e) => setRotation(e.target.checked)} />
          Apply the 0.371° grid rotation
        </label>
        <button type="button" disabled={!spike || running} onClick={run}>
          {running ? 'Measuring…' : 'Run checks'}
        </button>
        {spike && !spike.online && <p role="status">Basemap unavailable. Showing bundled data only.</p>}
        {error && <p role="alert">{error}</p>}
        {report && <Report report={report} />}
      </aside>
    </main>
  );
}
