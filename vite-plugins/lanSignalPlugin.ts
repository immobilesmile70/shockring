import { randomInt, randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import type { IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'
import { WebSocketServer, WebSocket } from 'ws'
import type { HttpServer, Plugin } from 'vite'

type Room = { host: string; sockets: Map<string, WebSocket>; racing: boolean }
function attach(server: HttpServer | null) {
  if (!server) return
  const rooms = new Map<string, Room>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 })
  server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
    if (req.url?.split('?')[0] !== '/ws-signal') return
    wss.handleUpgrade(req, socket, head, (ws) =>
      wss.emit('connection', ws, req),
    )
  })
  wss.on('connection', (socket) => {
    const id = randomUUID()
    let joined = ''
    const send = (value: unknown) =>
      socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(value))
    socket.on('error', () => socket.close())
    socket.on('message', (raw) => {
      try {
        const m = JSON.parse(raw.toString())
        if (!m || typeof m !== 'object') return
        if (!joined && (m.type === 'create' || m.type === 'join')) {
          let code = String(m.code ?? '').toUpperCase()
          if (m.type === 'create') {
            do {
              code = Array.from({ length: 4 }, () =>
                String.fromCharCode(65 + randomInt(26)),
              ).join('')
            } while (rooms.has(code))
            rooms.set(code, { host: id, sockets: new Map(), racing: false })
          }
          const room = rooms.get(code)
          if (!room || room.racing || room.sockets.size >= 8)
            return send({
              type: 'error',
              message: 'Room unavailable, full, or already racing.',
            })
          joined = code
          room.sockets.set(id, socket)
          const port = server.address()
          const address = Object.values(networkInterfaces())
            .flat()
            .find((n) => n?.family === 'IPv4' && !n.internal)?.address
          send({
            type: 'joined',
            code,
            id,
            host: room.host,
            lanUrl:
              typeof port === 'object' && port && address
                ? 'http://' + address + ':' + port.port
                : '',
          })
          if (room.host !== id)
            room.sockets
              .get(room.host)
              ?.send(JSON.stringify({ type: 'peer', id }))
        } else {
          const room = rooms.get(joined)
          if (!room) return
          if (m.type === 'lock' && id === room.host)
            room.racing = Boolean(m.value)
          if (m.type === 'signal' && (id === room.host || m.to === room.host))
            room.sockets
              .get(m.to)
              ?.send(
                JSON.stringify({
                  type: 'signal',
                  from: id,
                  description: m.description,
                  candidate: m.candidate,
                }),
              )
        }
      } catch {
        send({ type: 'error', message: 'Invalid signaling message.' })
      }
    })
    socket.on('close', () => {
      const room = rooms.get(joined)
      if (!room) return
      room.sockets.delete(id)
      if (room.host === id) {
        rooms.delete(joined)
        for (const peer of room.sockets.values()) peer.close(1000, 'Host left')
      } else
        room.sockets.get(room.host)?.send(JSON.stringify({ type: 'left', id }))
    })
  })
  server.on('close', () => {
    for (const ws of wss.clients) ws.terminate()
    wss.close()
  })
}
export function lanSignalPlugin(): Plugin {
  return {
    name: 'gridline-lan-signaling',
    configureServer(s) {
      attach(s.httpServer)
    },
    configurePreviewServer(s) {
      attach(s.httpServer)
    },
  }
}
