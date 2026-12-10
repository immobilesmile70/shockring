export interface Signal {
  type: string
  id?: string
  host?: string
  code?: string
  lanUrl?: string
  message?: string
  from?: string
  description?: RTCSessionDescriptionInit
  candidate?: RTCIceCandidateInit
}
export class SignalingClient {
  private socket: WebSocket
  constructor(
    request: { type: 'create' | 'join'; code?: string },
    receive: (msg: Signal) => void,
    closed: () => void,
  ) {
    const url = new URL('/ws-signal', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    this.socket = new WebSocket(url)
    this.socket.onopen = () => this.send(request)
    this.socket.onmessage = (e) => {
      try {
        receive(JSON.parse(e.data))
      } catch {
        /* ignore malformed signaling */
      }
    }
    this.socket.onerror = () =>
      receive({
        type: 'error',
        message: 'LAN signaling unavailable. Try manual exchange.',
      })
    this.socket.onclose = closed
  }
  send(value: unknown) {
    if (this.socket.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify(value))
  }
  close() {
    this.socket.onclose = null
    this.socket.close()
  }
}
