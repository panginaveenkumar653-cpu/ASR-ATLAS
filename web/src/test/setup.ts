import { fakeSocket } from './fakeSocket'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fakeSocket.reset()
})

// jsdom cannot draw a map. The real one is tested in the browser, in e2e/atlas.spec.ts.
vi.mock('../features/atlas/MapView', () => ({ default: () => null }))
// No connections from unit tests. The real one is tested in e2e/dashboard.spec.ts.
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }))
