import { defineConfig } from '@playwright/test'

// Uses the Microsoft Edge that is already on Windows, so no browser download is needed.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: 'http://localhost:5199', channel: 'msedge' },
  webServer: [
    { command: 'node e2e/dashboardServer.ts', url: 'http://localhost:5197/ready' }, // a small API with Socket.IO, for dashboard.spec.ts
    {
      command: 'npx vite build && npx vite preview --port 5199 --strictPort', // the real website
      url: 'http://localhost:5199',
      env: { VITE_API_URL: '', API_PROXY_TARGET: 'http://localhost:5197', VITE_MAP_STYLE_URL: 'https://basemap.invalid/style.json', VITE_TERRAIN_URL: 'https://terrain.invalid/tiles.json' },
    },
    { command: 'npx vite --port 5198 --strictPort', url: 'http://localhost:5198' }, // the component test page
  ],
})
