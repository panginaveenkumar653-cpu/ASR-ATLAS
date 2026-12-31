import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// A stand-in for the live connection. Tests call liveSocket.receive() to act as the server.
vi.mock('socket.io-client', () => ({
  io: () => {
    const handlers = {}
    globalThis.liveSocket = {
      connected: false,
      sent: [],
      on: (name, handler) => { (handlers[name] ??= new Set()).add(handler) },
      off: (name, handler) => { handlers[name]?.delete(handler) },
      emit(name, data) { this.sent.push([name, data]) },
      disconnect() { this.connected = false; this.closed = true },
      receive(name, data) {
        if (name === 'connect') this.connected = true
        handlers[name]?.forEach((handler) => handler(data))
      },
    }
    return globalThis.liveSocket
  },
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
