import { SignalingClient, type Signal } from './SignalingClient'
interface Link {
  pc: RTCPeerConnection
  state?: RTCDataChannel
  events?: RTCDataChannel
  opened: boolean
  candidates: RTCIceCandidateInit[]
}
type Lane = 'state' | 'events'
export interface NetworkHooks {
  room: (host: boolean, room: string, lanUrl: string) => void
  open: (id: string) => void
  left: (id: string) => void
  receive: (id: string, lane: Lane, data: any) => void
  error: (message: string) => void
}
const token = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(3)), (v) =>
    v.toString(36),
  ).join('')
export class PeerManager {
  id = token()
  hostId = ''
  room = ''
  online = false
  busy = false
  private signal?: SignalingClient
  private links = new Map<string, Link>()
  private manualPeer = ''
  constructor(private hooks: NetworkHooks) {}
  get isHost() {
    return this.hostId === this.id
  }
  lan(code?: string) {
    this.close()
    this.signal = new SignalingClient(
      code ? { type: 'join', code } : { type: 'create' },
      (m) => {
        this.handle(m).catch((e) => this.hooks.error(String(e)))
      },
      () => {
        if (!this.links.size) this.hooks.error('Signaling connection closed.')
      },
    )
  }
  lock(value: boolean) {
    this.busy = value
    this.signal?.send({ type: 'lock', value })
  }
  private async handle(m: Signal) {
    if (m.type === 'error') {
      this.hooks.error(m.message || 'Signaling failed.')
      return
    }
    if (m.type === 'joined') {
      this.id = m.id!
      this.hostId = m.host!
      this.room = m.code!
      this.hooks.room(this.isHost, this.room, m.lanUrl || '')
      return
    }
    if (m.type === 'left') {
      this.drop(m.id!)
      return
    }
    if (m.type === 'peer') {
      if (this.busy) return
      const l = this.link(m.id!, true, true)
      await l.pc.setLocalDescription(await l.pc.createOffer())
      this.signal?.send({
        type: 'signal',
        to: m.id,
        description: l.pc.localDescription,
      })
    }
    if (m.type === 'signal') {
      const id = m.from!
      const l = this.links.get(id) ?? this.link(id, false, true)
      if (m.description) {
        await l.pc.setRemoteDescription(m.description)
        for (const c of l.candidates.splice(0)) await l.pc.addIceCandidate(c)
        if (m.description.type === 'offer') {
          await l.pc.setLocalDescription(await l.pc.createAnswer())
          this.signal?.send({
            type: 'signal',
            to: id,
            description: l.pc.localDescription,
          })
        }
      } else if (m.candidate) {
        if (l.pc.remoteDescription) await l.pc.addIceCandidate(m.candidate)
        else l.candidates.push(m.candidate)
      }
    }
  }
  private link(id: string, offer: boolean, trickle: boolean) {
    if (this.links.size >= 7) throw Error('All seven guest slots are occupied.')
    const pc = new RTCPeerConnection({
      iceServers: this.online ? [{ urls: 'stun:stun.l.google.com:19302' }] : [],
    })
    const link: Link = { pc, opened: false, candidates: [] }
    this.links.set(id, link)
    const bind = (ch: RTCDataChannel) => {
      if (ch.label !== 'state' && ch.label !== 'events') {
        ch.close()
        return
      }
      const lane: Lane = ch.label
      link[lane] = ch
      ch.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data)
          if (m && typeof m === 'object') this.hooks.receive(id, lane, m)
        } catch {
          /* ignore invalid payload */
        }
      }
      ch.onopen = () => {
        if (
          !link.opened &&
          link.events?.readyState === 'open' &&
          link.state?.readyState === 'open'
        ) {
          link.opened = true
          this.hooks.open(id)
        }
      }
      ch.onclose = () => this.drop(id)
    }
    pc.ondatachannel = (e) => bind(e.channel)
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed')
        this.drop(id)
    }
    if (trickle)
      pc.onicecandidate = (e) => {
        if (e.candidate)
          this.signal?.send({
            type: 'signal',
            to: id,
            candidate: e.candidate.toJSON(),
          })
      }
    if (offer) {
      bind(pc.createDataChannel('events', { ordered: true }))
      bind(pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }))
    }
    return link
  }
  private async packed(pc: RTCPeerConnection, id: string) {
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          clearTimeout(timer)
          pc.removeEventListener('icegatheringstatechange', check)
        }
        const check = () => {
          if (pc.iceGatheringState === 'complete') {
            done()
            resolve()
          }
        }
        const timer = setTimeout(() => {
          done()
          reject(
            Error('ICE gathering timed out. Disable Online STUN or retry.'),
          )
        }, 20000)
        pc.addEventListener('icegatheringstatechange', check)
        check()
      })
    return btoa(
      JSON.stringify({
        version: 1,
        host: this.hostId,
        id,
        description: pc.localDescription,
      }),
    )
  }
  private unpack(text: string, type: RTCSdpType) {
    const m = JSON.parse(atob(text.trim()))
    if (
      m.version !== 1 ||
      typeof m.host !== 'string' ||
      typeof m.id !== 'string' ||
      m.description?.type !== type
    )
      throw Error('Invalid ' + type + ' code.')
    return m
  }
  async offer() {
    if (this.hostId && !this.isHost)
      throw Error('Leave the current room first.')
    if (this.busy) throw Error('Race in progress.')
    if (!this.hostId) {
      this.hostId = this.id
      this.room = 'Manual'
      this.hooks.room(true, this.room, '')
    }
    if (this.manualPeer && !this.links.get(this.manualPeer)?.opened)
      this.drop(this.manualPeer)
    const id = token()
    this.manualPeer = id
    const l = this.link(id, true, false)
    await l.pc.setLocalDescription(await l.pc.createOffer())
    return this.packed(l.pc, id)
  }
  async answer(text: string) {
    const m = this.unpack(text, 'offer')
    this.close()
    this.id = m.id
    this.hostId = m.host
    this.room = 'Manual'
    const l = this.link(this.hostId, false, false)
    await l.pc.setRemoteDescription(m.description)
    await l.pc.setLocalDescription(await l.pc.createAnswer())
    this.hooks.room(false, this.room, '')
    return this.packed(l.pc, this.id)
  }
  async accept(text: string) {
    const m = this.unpack(text, 'answer'),
      l = this.links.get(m.id)
    if (!l || m.host !== this.id)
      throw Error('This answer belongs to a different offer.')
    await l.pc.setRemoteDescription(m.description)
  }
  send(lane: Lane, data: unknown, id?: string) {
    const encoded = JSON.stringify(data)
    for (const [peer, l] of this.links) {
      const ch = l[lane]
      if (
        (!id || peer === id) &&
        ch?.readyState === 'open' &&
        (lane === 'events' || ch.bufferedAmount < 64000)
      )
        ch.send(encoded)
    }
  }
  private drop(id: string) {
    const l = this.links.get(id)
    if (!l) return
    this.links.delete(id)
    l.pc.close()
    if (l.opened) this.hooks.left(id)
  }
  close() {
    this.signal?.close()
    this.signal = undefined
    for (const [id, l] of this.links) {
      this.links.delete(id)
      l.pc.close()
    }
    this.hostId = ''
    this.room = ''
    this.busy = false
  }
}
