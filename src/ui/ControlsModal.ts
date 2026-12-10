import { esc, openDialog } from './dom'
const labels: Record<string, string> = {
  accelerate: 'Accelerate',
  brakeReverse: 'Brake / reverse',
  steerLeft: 'Steer left',
  steerRight: 'Steer right',
  handbrake: 'Handbrake',
  nitro: 'Nitro boost',
  shiftUp: 'Shift up',
  shiftDown: 'Shift down',
  cameraCycle: 'Cycle camera',
  lookBack: 'Look back',
  resetCar: 'Reset car',
  pause: 'Pause',
}
function pretty(code: string) {
  return code
    .replace(/^Key|^Digit/, '')
    .replace('Arrow', '↑↓←→'.includes(code) ? '' : 'Arrow ')
    .replace(/(Left|Right)$/, ' $1')
    .trim()
}
export function showControls(
  bindings: Record<string, string[]>,
  gamepad: Record<string, number>,
  onKey: (action: string, code: string) => void,
  onPad: (action: string, button: number) => void,
  onReset: () => void,
) {
  const dialog = openDialog('Control mapping', '')
  const content = dialog.querySelector<HTMLElement>('.dialog-content')!
  let map = structuredClone(bindings),
    pads = { ...gamepad },
    active = '',
    device = 'Keyboard',
    raf = 0
  const draw = () => {
    content.innerHTML = `<div class="dialog-tabs">${['Keyboard', 'Gamepad'].map((t) => `<button data-device="${t}" aria-pressed="${device === t}">${t}</button>`).join('')}</div><div class="binding-rows">${Object.entries(
      labels,
    )
      .map(
        ([key, label]) =>
          `<div class="binding-row"><span>${label}</span><button data-action="${key}" class="key-binding${active === key ? ' waiting' : ''}">${active === key ? (device === 'Keyboard' ? 'Press a key…' : 'Press a button…') : device === 'Keyboard' ? esc((map[key] ?? []).map(pretty).join(' / ') || 'Unbound') : pads[key] !== undefined ? 'Button ' + pads[key] : 'Unbound'}</button></div>`,
      )
      .join(
        '',
      )}</div><button class="secondary mapping-button" data-reset>Reset to defaults</button>`
  }
  const cleanup = () => {
    window.removeEventListener('keydown', listen, true)
    cancelAnimationFrame(raf)
  }
  dialog.addEventListener('close', cleanup, { once: true })
  function listen(event: KeyboardEvent) {
    if (!active || !dialog.open) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (device === 'Keyboard') {
      const code = event.code,
        old = map[active]?.[0]
      for (const [a, keys] of Object.entries(map)) {
        if (a !== active && keys.includes(code))
          map[a] = keys.flatMap((k) => (k !== code ? [k] : old ? [old] : []))
      }
      map[active] = [code]
      onKey(active, code)
    } else if (event.code !== 'Escape') return
    active = ''
    draw()
  }
  window.addEventListener('keydown', listen, true)
  function poll() {
    if (!dialog.open) return
    if (device === 'Gamepad' && active) {
      const pad = Array.from(navigator.getGamepads?.() ?? []).find(
        (p) => p?.connected,
      )
      const index = pad?.buttons.findIndex((b) => b.pressed) ?? -1
      if (index >= 0) {
        const existing = Object.keys(pads).find(
          (k) => pads[k] === index && k !== active,
        )
        if (existing) {
          if (pads[active] !== undefined) pads[existing] = pads[active]
          else delete pads[existing]
        }
        pads[active] = index
        onPad(active, index)
        active = ''
        draw()
      }
    }
    raf = requestAnimationFrame(poll)
  }
  content.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button')
    if (!b) return
    if (b.dataset.device) {
      device = b.dataset.device
      active = ''
    } else if (b.dataset.action) {
      active = b.dataset.action
    } else if (b.hasAttribute('data-reset')) {
      onReset()
      dialog.close()
      return
    }
    draw()
  })
  draw()
  poll()
}
