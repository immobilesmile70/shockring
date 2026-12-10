import type { Sound } from '../config/audio'
export function noise(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate),
    s = buffer.getChannelData(0)
  for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1
  return buffer
}
export function engineWave(ctx: AudioContext, exhaust = false) {
  const real = new Float32Array(17), imag = new Float32Array(17)
  for (let h = 1; h < real.length; h++) {
    const amplitude = exhaust
      ? Math.exp(-h * 0.32) * (h % 2 ? 1 : 0.57) / Math.sqrt(h)
      : Math.exp(-h * 0.23) / Math.sqrt(h)
    const timing = Math.PI * (h % 4) * 0.07
    real[h] = Math.cos(timing) * amplitude
    imag[h] = Math.sin(timing) * amplitude
  }
  return ctx.createPeriodicWave(real, imag)
}

function burst(ctx: AudioContext, out: AudioNode, buffer: AudioBuffer, frequency: number,
               resonance: number, duration: number, volume: number, delay = 0) {
  const t = ctx.currentTime + delay
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
  source.buffer = buffer
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  filter.Q.value = resonance
  gain.gain.setValueAtTime(Math.max(0.002, volume), t)
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
  source.connect(filter).connect(gain).connect(out)
  source.onended = () => {
    source.disconnect()
    filter.disconnect()
    gain.disconnect()
  }
  source.start(t, Math.random() * 0.7, duration)
}
export function tone(
  ctx: AudioContext,
  out: AudioNode,
  freq: number,
  duration: number,
  type: OscillatorType,
  level: number,
  end = freq,
) {
  const osc = ctx.createOscillator(),
    gain = ctx.createGain(),
    t = ctx.currentTime
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, end), t + duration)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(gain).connect(out)
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
  }
  osc.start(t)
  osc.stop(t + duration + 0.01)
}
export function effect(
  ctx: AudioContext,
  out: AudioNode,
  id: Sound,
  volume: number,
  noiseBuffer?: AudioBuffer,
) {
  if (noiseBuffer && id === 'collisionImpact') {
    burst(ctx, out, noiseBuffer, 175, 0.9, 0.34, 0.67 * volume)
    burst(ctx, out, noiseBuffer, 960 + Math.random() * 280, 1.9, 0.24, 0.59 * volume, 0.012)
    burst(ctx, out, noiseBuffer, 3100, 1.7, 0.11, 0.27 * volume, 0.027)
    tone(ctx, out, 92, 0.22, 'triangle', 0.29 * volume, 34)
    return
  }
  if (noiseBuffer && id === 'gearShift') {
    burst(ctx, out, noiseBuffer, 420, 0.84, 0.13, 0.41 * volume)
    tone(ctx, out, 141, 0.08, 'triangle', 0.21 * volume, 70)
    return
  }
  const tunes: Partial<
    Record<Sound, [number, number, OscillatorType, number, number]>
  > = {
    uiClick: [620, 0.044, 'sine', 0.12, 370],
    countdownBeep: [550, 0.14, 'sine', 0.28, 550],
    countdownGo: [1000, 0.4, 'sine', 0.3, 1200],
    lapComplete: [740, 0.32, 'triangle', 0.22, 1480],
    collisionImpact: [105, 0.22, 'sawtooth', 0.42, 26],
  }
  const t = tunes[id]
  if (t) tone(ctx, out, t[0], t[1], t[2], t[3] * volume, t[4])
}
