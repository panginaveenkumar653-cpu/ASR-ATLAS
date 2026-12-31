import { createContext, useContext, useEffect, useState } from 'react'
import { io } from 'socket.io-client'

const LiveContext = createContext({ socket: null, connected: false })

// One Socket.IO connection per signed-in user. It closes at sign-out or change of user,
// because AuthProvider rebuilds everything inside it.
export default function LiveProvider({ children }) {
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    const next = io({ path: '/socket.io' }) // same address, so the session cookie is used
    next.on('connect', () => setConnected(true))
    next.on('disconnect', () => setConnected(false))
    setSocket(next)
    return () => { next.disconnect() }
  }, [])

  return <LiveContext.Provider value={{ socket, connected }}>{children}</LiveContext.Provider>
}

// A message only says WHAT changed. The page then asks the API again, so the
// server's role and area checks always apply and no data comes through the socket.
export function useLive(kind, id, onChange) {
  const { socket, connected } = useContext(LiveContext)
  useEffect(() => {
    if (!socket || !id) return undefined
    let timer
    const changedSoon = () => { clearTimeout(timer); timer = setTimeout(onChange, 300) } // joins bursts
    const onMessage = (message) => { if (message?.kind === kind && message.id === id) changedSoon() }
    const watch = () => socket.emit('watch', { kind, id })
    const onReconnect = () => { watch(); changedSoon() } // something may have been missed while offline
    if (socket.connected) watch()
    socket.on('connect', onReconnect)
    socket.on('changed', onMessage)
    return () => {
      clearTimeout(timer)
      socket.off('connect', onReconnect)
      socket.off('changed', onMessage)
      socket.emit('unwatch', { kind, id })
    }
  }, [socket, kind, id, onChange])
  return connected
}

export function LiveStatus({ connected, failed, onRefresh }) {
  return (
    <p className="live" role="status">
      {connected ? '● Live updates on' : '○ Live updates off'}
      {failed && ' · The last update did not arrive, so this may be out of date'}
      {(!connected || failed) && <> <button type="button" onClick={onRefresh}>Check for changes</button></>}
    </p>
  )
}
