export function surfaceAt(lane: number, width: number, rallyFactor: number) {
  const edge = Math.abs(lane) - width / 2
  if (edge > 0.3)
    return {
      offTrack: true,
      grip: Math.min(0.95, 0.65 * rallyFactor),
      drag: 0.14 / rallyFactor,
      curb: false,
    }
  if (edge > -0.48)
    return { offTrack: false, grip: 0.92, drag: 0.024, curb: true }
  return { offTrack: false, grip: 1, drag: 0.012, curb: false }
}
