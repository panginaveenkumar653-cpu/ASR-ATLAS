type Handler = () => void
const handlers = new Map<string, Handler>()
/** Stands in for the Socket.IO connection in unit tests. `fire` plays the server. */
export const fakeSocket = {
  connected: false,
  active: true,
  connectCalls: 0,
  on(name: string, handler: Handler) { handlers.set(name, handler) },
  connect() { this.connectCalls += 1 },
  disconnect() { handlers.clear(); this.connected = false },
  fire(name: string) {
    if (name === 'connect') this.connected = true
    if (name === 'disconnect') this.connected = false
    handlers.get(name)?.()
  },
  reset() { handlers.clear(); this.connected = false; this.active = true; this.connectCalls = 0 },
}
