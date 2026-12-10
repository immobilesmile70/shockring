export type Phase =
  'Garage' | 'Lobby' | 'Loading' | 'Countdown' | 'Racing' | 'Paused' | 'Results'
export class StateMachine {
  phase: Phase = 'Garage'
  set(next: Phase) {
    this.phase = next
  }
  get onTrack() {
    return ['Loading', 'Countdown', 'Racing', 'Paused', 'Results'].includes(
      this.phase,
    )
  }
}
