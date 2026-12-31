import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.API_PROXY_TARGET || 'http://localhost:4000'
  const proxy = {
    '/socket.io': { target, ws: true }, // live updates
    '/api': {
      target,
      // If Express is not running, answer 503 so the page can say so clearly.
      configure(server) {
        server.on('error', (_error, _request, response) => {
          if (response.writeHead && !response.headersSent) {
            response.writeHead(503, { 'Content-Type': 'application/json' })
            response.end('{}')
          }
        })
      },
    },
  }
  return {
    plugins: [react()],
    worker: { format: 'es' }, // MapLibre's worker is an ES module
    server: { proxy },
    preview: { proxy },
    test: { environment: 'jsdom', setupFiles: './src/test/setup.js' },
  }
})
