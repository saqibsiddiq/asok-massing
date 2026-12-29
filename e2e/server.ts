import { createServer } from 'vite';

/** A dev server of its own, so the one somebody is using stays untouched. */
export default async function setup() {
  const server = await createServer({ configFile: 'vite.config.ts', cacheDir: 'node_modules/.vite-e2e', server: { port: 5199, strictPort: true, hmr: false }, logLevel: 'error' });
  await server.listen();
  return () => server.close();
}
