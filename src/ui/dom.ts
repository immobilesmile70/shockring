import garageIcon from '@tabler/icons/outline/building-warehouse.svg?raw'
import flagIcon from '@tabler/icons/outline/flag-check.svg?raw'
import wheelIcon from '@tabler/icons/outline/steering-wheel.svg?raw'
import usersIcon from '@tabler/icons/outline/users.svg?raw'
import settingsIcon from '@tabler/icons/outline/settings.svg?raw'
import keyboardIcon from '@tabler/icons/outline/keyboard.svg?raw'
import soundIcon from '@tabler/icons/outline/volume.svg?raw'
import muteIcon from '@tabler/icons/outline/volume-off.svg?raw'
import coinsIcon from '@tabler/icons/outline/coins.svg?raw'
import rightIcon from '@tabler/icons/outline/chevron-right.svg?raw'
import leftIcon from '@tabler/icons/outline/chevron-left.svg?raw'
import downIcon from '@tabler/icons/outline/chevron-down.svg?raw'
import chevronsIcon from '@tabler/icons/outline/chevrons-right.svg?raw'
import arrowIcon from '@tabler/icons/outline/arrow-right.svg?raw'
import closeIcon from '@tabler/icons/outline/x.svg?raw'
import checkIcon from '@tabler/icons/outline/check.svg?raw'
import slidersIcon from '@tabler/icons/outline/adjustments-horizontal.svg?raw'
import rotateIcon from '@tabler/icons/outline/rotate-clockwise.svg?raw'
import orbitIcon from '@tabler/icons/outline/view-360.svg?raw'
import speedIcon from '@tabler/icons/outline/dashboard.svg?raw'
import lockIcon from '@tabler/icons/outline/lock.svg?raw'
import helmetIcon from '@tabler/icons/outline/helmet.svg?raw'
import pauseIcon from '@tabler/icons/outline/player-pause.svg?raw'
import cameraIcon from '@tabler/icons/outline/camera.svg?raw'
import circuitIcon from '@tabler/icons/outline/route.svg?raw'
import clockIcon from '@tabler/icons/outline/clock.svg?raw'
import copyIcon from '@tabler/icons/outline/copy.svg?raw'
import trophyIcon from '@tabler/icons/outline/trophy.svg?raw'
import gridIcon from '@tabler/icons/outline/layout-grid.svg?raw'
import raceIcon from '@tabler/icons/outline/flag-2.svg?raw'
const icons: Record<string, string> = {
  garage: garageIcon,
  flag: flagIcon,
  wheel: wheelIcon,
  users: usersIcon,
  settings: settingsIcon,
  keyboard: keyboardIcon,
  sound: soundIcon,
  mute: muteIcon,
  coins: coinsIcon,
  right: rightIcon,
  left: leftIcon,
  down: downIcon,
  chevrons: chevronsIcon,
  arrow: arrowIcon,
  close: closeIcon,
  check: checkIcon,
  sliders: slidersIcon,
  rotate: rotateIcon,
  orbit: orbitIcon,
  speed: speedIcon,
  lock: lockIcon,
  helmet: helmetIcon,
  pause: pauseIcon,
  camera: cameraIcon,
  circuit: circuitIcon,
  clock: clockIcon,
  copy: copyIcon,
  trophy: trophyIcon,
  grid: gridIcon,
  race: raceIcon,
}
export function icon(name: string, size = 20) {
  return (icons[name] ?? '')
    .replace('<svg', '<svg aria-hidden="true"')
    .replace('width="24"', `width="${size}"`)
    .replace('height="24"', `height="${size}"`)
    .replace('stroke-width="2"', 'stroke-width="1.65"')
}

export function esc(value: unknown) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        ch
      ]!,
  )
}
export function formatTime(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value <= 0) return '—'
  const ms = Math.round(value * 1000)
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
export type UIValue = string | number | boolean
export type ActionHandler = (action: string, value?: UIValue) => void
export function openDialog(
  title: string,
  body: string,
  onClose?: () => void,
  kind = '',
) {
  const host = document.querySelector<HTMLElement>('#overlay-root')!
  const previous = document.activeElement as HTMLElement | null
  host.querySelectorAll('dialog').forEach((d) => d.close())
  const dialog = document.createElement('dialog')
  dialog.className = 'pit-dialog ' + kind
  dialog.innerHTML = `<header class="dialog-head"><h2>${esc(title)}</h2><button class="tool" data-close aria-label="Close">${icon('close')}</button></header><div class="dialog-content">${body}</div>`
  host.append(dialog)
  dialog.showModal()
  dialog
    .querySelector('[data-close]')!
    .addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect()
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        dialog.close()
    }
  })
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove()
      if (previous?.isConnected) previous.focus()
      onClose?.()
    },
    { once: true },
  )
  return dialog
}
export function optionList(
  values: readonly (string | number)[],
  selected: string | number,
  labels?: readonly string[],
) {
  return values
    .map(
      (v, i) =>
        `<option value="${esc(v)}"${String(v) === String(selected) ? ' selected' : ''}>${esc(labels?.[i] ?? v)}</option>`,
    )
    .join('')
}
export function brand() {
  return '<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>'
}
