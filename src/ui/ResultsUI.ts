import { esc, formatTime, icon, openDialog } from './dom'
export interface ResultRow {
  name: string
  car: string
  total: number | null
  best: number | null
  credits: number
}
export function showResults(
  rows: ResultRow[],
  onRematch: () => void,
  onGarage: () => void,
) {
  const first = rows[0]?.total
  let decided = false
  const d = openDialog(
    'Race results',
    `<div class="section-head"><h3>${icon('flag', 18)} Classification</h3><span>${rows.length} DRIVERS</span></div><div class="results-scroll"><table class="results-table"><thead><tr><th>Pos</th><th>Driver</th><th>Total</th><th>Best lap</th><th>Gap</th><th>Credits</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td>${String(i + 1).padStart(2, '0')}</td><td>${esc(r.name)}<small>${esc(r.car)}</small></td><td>${r.total == null ? 'DNF' : formatTime(r.total)}</td><td>${formatTime(r.best)}</td><td>${i > 0 && first != null && r.total != null ? '+' + Math.max(0, r.total - first).toFixed(3) : '—'}</td><td>${Math.round(r.credits)} CR</td></tr>`).join('')}</tbody></table></div><div class="dialog-actions"><button class="secondary" data-garage>Garage</button><button class="primary" data-rematch>${icon('rotate', 16)} Rematch</button></div>`,
    () => {
      if (!decided) onGarage()
    },
    'results-dialog',
  )
  for (const [attr, action] of [
    ['garage', onGarage],
    ['rematch', onRematch],
  ] as const)
    d.querySelector('[data-' + attr + ']')!.addEventListener('click', () => {
      decided = true
      d.close()
      action()
    })
}
