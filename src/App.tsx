import { lazy, Suspense } from 'react';
import { Splash } from './ui/Brand.tsx';

const Tool = lazy(() => import('./ui/Tool.tsx').then((m) => ({ default: m.Tool })));
// The Gate 1 harness stays reachable at /?debug=gate1, in production builds too.
const GateOne = lazy(() => import('./spike/Spike.tsx').then((m) => ({ default: m.Spike })));

const debug = new URLSearchParams(window.location.search).get('debug');

export default function App() {
  return <Suspense fallback={<Splash />}>{debug === 'gate1' ? <GateOne /> : <Tool />}</Suspense>;
}
