import type { Triple } from '../config/cars'

export interface Entrant {
  id: string
  name: string
  carId: string
  color: string
  ai?: boolean
}
export type Difficulty = 'Easy' | 'Medium' | 'Hard'
export interface RaceOptions {
  laps: number
  difficulty: Difficulty
  manual?: boolean
  rubberBand?: boolean
}
export interface DriveInput {
  throttle: number
  brake: number
  steer: number
  handbrake: boolean
  nitro: boolean
  shift?: -1 | 0 | 1
}
export const idleInput: DriveInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  nitro: false,
}
export interface CarState {
  id: string
  position: Triple
  rotation: [number, number, number, number]
  velocity: Triple
  speed: number
  rpm: number
  gear: number
  nitro: number
  steer: number
  wheelSpin: number
  suspension: number[]
  throttle: number
  brake: number
  boosting: boolean
  drifting: boolean
  driftScore: number
  impact: number
  offTrack: boolean
  wrongWay: boolean
  ghost: boolean
  lap: number
  checkpoint: number
  progress: number
  rank: number
  lapTime: number
  bestLap: number
  finishTime: number | null
  split: number
}
export interface RaceSnapshot {
  elapsed: number
  cars: CarState[]
}
