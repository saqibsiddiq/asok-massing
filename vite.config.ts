import react from '@vitejs/plugin-react'
import { Readable } from 'node:stream'
import { loadEnv } from 'vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** While developing there is no hosting service to run api/chat.js, so the dev server does. The key comes from .env.local. */
const chat = (): Plugin => ({
  name: 'chat',
  configureServer(server) {
    // the server starts again by itself when the file changes
    Object.assign(process.env, loadEnv('development', server.config.root, ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY']))
    server.middlewares.use('/api/chat', (req, res, next) => {
      void (async () => {
        const { GET, POST } = await import('./api/chat.js')
        const post = req.method === 'POST'
        const answer = await (post ? POST(new Request(`http://${req.headers.host}/api/chat`, {
          method: 'POST', body: Readable.toWeb(req) as ReadableStream, headers: { host: req.headers.host ?? '', origin: req.headers.origin ?? '' }, duplex: 'half',
        } as RequestInit)) : GET())
        res.writeHead(answer.status, Object.fromEntries(answer.headers))
        if (answer.body) for await (const part of answer.body) res.write(part)
        res.end()
      })().catch(next)
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    chat(),
    // React's debugging wrappers cost more than the maths while a slider moves, so they stay off here too.
    { name: 'quick-jsx', config: () => ({ oxc: { jsx: { development: false } } }) },
  ],
  optimizeDeps: { include: ['react/jsx-runtime', 'three/examples/jsm/exporters/GLTFExporter.js'] }, // or the first save reloads the page while developing
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000 },
})
