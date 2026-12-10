import { esc, icon, openDialog, optionList, type ActionHandler } from './dom'
export interface LobbyModel {
  room?: string
  lanUrl?: string
  host?: boolean
  joined?: boolean
  name?: string
  online?: boolean
  backfill?: boolean
  ready?: boolean
  roster?: { name: string; car: string; ready: boolean; host?: boolean }[]
  chat?: string[]
  status?: string
  code?: string
  tracks?: { id: string; name: string }[]
  track?: string
  laps?: number
  cars?: { id: string; name: string }[]
  car?: string
}
export class LobbyUI {
  private dialog: HTMLDialogElement | null = null
  private model: LobbyModel = {}
  private mode = 'LAN room'
  private manualRole = 'host'
  private drafts: Record<string, string> = {}
  constructor(private action: ActionHandler) {}
  open() {
    if (this.dialog?.open) return
    const dlg = openDialog(
      'Multiplayer lobby',
      '',
      () => {
        if (this.dialog === dlg) {
          this.dialog = null
          this.action('close')
        }
      },
      'lobby-dialog',
    )
    this.dialog = dlg
    dlg.addEventListener('click', (e) => {
      const el = (e.target as Element).closest<HTMLButtonElement>('button')
      if (!el) return
      if (el.dataset.mode) {
        this.mode = el.dataset.mode
        this.render()
        return
      }
      if (el.dataset.role) {
        this.manualRole = el.dataset.role
        this.render()
        return
      }
      const act = el.dataset.lobby
      if (!act) return
      const val = (field: string) =>
        dlg
          .querySelector<HTMLInputElement>(`[data-draft="${field}"]`)
          ?.value.trim() ?? ''
      if (act === 'copy') {
        const area = dlg.querySelector<HTMLTextAreaElement>('[data-output]')!
        area.focus()
        area.select()
        if (navigator.clipboard?.writeText)
          void navigator.clipboard
            .writeText(area.value)
            .catch(() => document.execCommand('copy'))
        else document.execCommand('copy')
        return
      }
      if (act === 'join') {
        const input = dlg.querySelector<HTMLInputElement>(
          '[data-draft="room"]',
        )!
        if (!input.reportValidity()) return
        this.action('join', val('room').toUpperCase())
      } else if (act === 'answer' || act === 'accept') {
        const input =
          dlg.querySelector<HTMLTextAreaElement>('[data-draft="sdp"]')!
        if (!input.reportValidity()) return
        this.action(act, val('sdp'))
      } else if (act === 'chat') {
        const v = val('chat')
        if (v) {
          this.drafts.chat = ''
          const field =
            dlg.querySelector<HTMLInputElement>('[data-draft=chat]')!
          field.value = ''
          this.action(act, v)
        }
      } else if (act === 'ready') this.action('ready', !this.model.ready)
      else this.action(act)
    })
    dlg.addEventListener('input', (e) => {
      const field = e.target as HTMLInputElement
      if (field.dataset.draft) this.drafts[field.dataset.draft] = field.value
    })
    dlg.addEventListener('change', (e) => {
      const field = e.target as HTMLInputElement
      if (field.dataset.field)
        this.action(
          field.dataset.field,
          field.type === 'checkbox'
            ? field.checked
            : field.dataset.field === 'laps'
              ? Number(field.value)
              : field.value.trim(),
        )
    })
    dlg.addEventListener('keydown', (e) => {
      const field = e.target as HTMLElement
      if (
        e.key === 'Enter' &&
        ['room', 'chat'].includes(field.dataset.draft ?? '')
      ) {
        e.preventDefault()
        dlg
          .querySelector<HTMLButtonElement>(
            `[data-lobby="${field.dataset.draft === 'room' ? 'join' : 'chat'}"]`,
          )
          ?.click()
      }
    })
    this.render()
  }
  update(model: LobbyModel) {
    this.model = { ...this.model, ...model }
    this.render()
  }
  close() {
    const d = this.dialog
    this.dialog = null
    d?.close()
  }
  private render() {
    if (!this.dialog?.open) return
    const m = this.model,
      d = this.dialog,
      content = d.querySelector<HTMLElement>('.dialog-content')!,
      focus = document.activeElement as HTMLInputElement | null
    const attribute = focus?.dataset.draft
        ? 'data-draft'
        : focus?.dataset.field
          ? 'data-field'
          : '',
      key = attribute ? focus?.getAttribute(attribute) : '',
      cursor = focus?.selectionStart
    const b = (action: string, label: string, primary = false) =>
      `<button class="${primary ? 'primary' : 'secondary'}" data-lobby="${action}">${label}</button>`
    const drafts = this.drafts
    const modeChooser = `<div class="dialog-tabs">${['LAN room', 'Manual exchange'].map((v) => `<button data-mode="${v}" aria-pressed="${this.mode === v}">${v}</button>`).join('')}</div>`
    const manual = `<div class="manual-panel">${!m.joined ? `<div class="role-options"><button data-role="host" aria-pressed="${this.manualRole === 'host'}">Host a room</button><button data-role="join" aria-pressed="${this.manualRole === 'join'}">Join a room</button></div>` : ''}
 ${this.manualRole === 'host' || m.host ? `<p>Create an offer for one driver. Send them the offer, then paste their answer below.</p>${b('offer', 'Generate offer')}` : '<p>Paste the offer from your host to generate an answer.</p>'}
 ${m.code ? `<label class="stack-label">Your code<textarea data-output readonly>${esc(m.code)}</textarea></label>${b('copy', icon('copy', 15) + ' Copy code')}` : ''}
 <label class="stack-label">Paste ${this.manualRole === 'host' || m.host ? 'answer' : 'offer'}<textarea data-draft="sdp" required placeholder="Paste connection code">${esc(drafts.sdp ?? '')}</textarea></label>
 ${this.manualRole === 'host' || m.host ? b('accept', 'Connect driver', true) : b('answer', 'Generate answer', true)}</div>`
    const field = (
      key: string,
      items: { id: string; name: string }[],
      selected: string | undefined,
      disabled: boolean,
    ) =>
      `<select data-field="${key}" ${disabled ? 'disabled' : ''}>${optionList(
        items.map((x) => x.id),
        selected ?? '',
        items.map((x) => x.name),
      )}</select>`
    content.innerHTML = `<label class="setting-row"><span>Driver name</span><input data-field="name" maxlength="24" value="${esc(m.name ?? 'Driver')}" placeholder="Driver"></label>
 ${
   !m.joined
     ? `${modeChooser}<label class="setting-row"><span>Online STUN<small>Leave off on the same Wi-Fi.</small></span><input data-field="online" type="checkbox" role="switch" ${m.online ? 'checked' : ''}></label>
 ${this.mode === 'LAN room' ? `<div class="lobby-invite"><h3>Race on your LAN</h3>${b('create', 'Create room', true)}<label class="stack-label">Room code<div class="input-action"><input data-draft="room" required pattern="[A-Za-z]{4}" minlength="4" maxlength="4" placeholder="ABCD" value="${esc(drafts.room ?? '')}">${b('join', 'Join room')}</div></label></div>` : manual}`
     : `<div class="room-code"><span class="kicker">ROOM</span><strong>${esc(m.room || 'Manual exchange')}</strong><small>${esc(m.lanUrl ?? '')}</small></div>
 <div class="section-head"><h3>Starting grid</h3><span>${m.roster?.length ?? 1} / 8</span></div><ul class="roster">${(m.roster ?? []).map((r) => `<li><span>${esc(r.name)}<small>${esc(r.car)}</small></span><b>${r.host ? 'Host' : r.ready ? 'Ready' : 'Waiting'}</b></li>`).join('')}</ul>
 ${m.cars?.length ? `<label class="setting-row">Your vehicle${field('car', m.cars, m.car, false)}</label>` : ''}
 ${m.tracks?.length ? `<label class="setting-row">Circuit${field('track', m.tracks, m.track, !m.host)}</label>` : ''}
 <label class="setting-row">Laps<select data-field="laps" ${m.host ? '' : 'disabled'}>${optionList([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], m.laps ?? 3)}</select></label>
 <label class="setting-row">Fill open slots with AI<input data-field="backfill" type="checkbox" role="switch" ${m.backfill ? 'checked' : ''} ${m.host ? '' : 'disabled'}></label>
 <div class="chat-log" aria-label="Lobby chat">${(m.chat ?? [])
   .slice(-12)
   .map((s) => `<div>${esc(s)}</div>`)
   .join(
     '',
   )}</div><div class="input-action"><input data-draft="chat" aria-label="Chat message" placeholder="Message the lobby" maxlength="200" value="${esc(drafts.chat ?? '')}">${b('chat', 'Send')}</div>
 ${this.mode === 'Manual exchange' && m.host ? manual : this.mode === 'Manual exchange' && m.code && !m.roster?.length ? `<label class="stack-label">Your answer<textarea data-output readonly>${esc(m.code)}</textarea></label>${b('copy', icon('copy', 15) + ' Copy answer')}` : ''}<div class="dialog-actions">${b('leave', 'Leave room')}${m.host ? b('start', 'Start race', true) : b('ready', m.ready ? 'Cancel ready' : 'Ready up', true)}</div>`
 }${m.status ? `<p role="status">${esc(m.status)}</p>` : ''}`
    if (key) {
      const el = content.querySelector<HTMLInputElement>(
        `[${attribute}="${CSS.escape(key)}"]`,
      )
      if (el) {
        el.focus()
        if (
          cursor != null &&
          typeof el.setSelectionRange === 'function' &&
          ['text', 'textarea'].includes(el.type)
        )
          el.setSelectionRange(cursor, cursor)
      }
    }
  }
}
