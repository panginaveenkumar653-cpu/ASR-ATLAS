import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv, type ProxyOptions } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.API_PROXY_TARGET || 'http://localhost:4000'
  const proxy: Record<string, ProxyOptions> = {
    '/socket.io': { target, ws: true },
    '/api': {
      target,
      // If the API is off, answer 503 so the page says "Cannot reach the server".
      configure: (server) => {
        server.on('error', (_error, _request, response) => {
          if ('writeHead' in response && !response.headersSent) response.writeHead(503, { 'Content-Type': 'application/json' }).end('{}')
        })
      },
    },
  }
  return {
    plugins: [react(), tailwindcss()],
    server: { proxy },
    preview: { proxy },
    test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], setupFiles: './src/test/setup.ts' },
  }
})
