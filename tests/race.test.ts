import assert from 'node:assert/strict'
import test from 'node:test'
import { Race } from '../src/core/Race'
import { cars } from '../src/config/cars'
import { tracks } from '../src/config/tracks'

for (const track of tracks) {
  test(
    'Eight AI drivers complete an ordered lap of ' + track.name,
    async () => {
      const entrants = Array.from({ length: 8 }, (_, i) => ({
        id: String(i),
        name: 'Driver ' + i,
        carId: cars[i % cars.length].id,
        color: '#ffffff',
        ai: true,
      }))
      const race = await Race.create(track, entrants, {
        laps: 1,
        difficulty: 'Medium',
      })
      try {
        let ticks = 0
        const gates = entrants.map(() => new Set<number>())
        for (; ticks < 60 * 210; ticks++) {
          race.step({})
          for (const [i, driver] of race.vehicles.entries())
            gates[i].add(driver.nextGate)
          if (race.vehicles.every((d) => d.finishTime !== null)) break
        }
        const state = race.snapshot()
        for (const [i, car] of state.cars.entries()) {
          assert.ok(
            car.finishTime !== null,
            JSON.stringify({
              track: track.name,
              car,
              field: state.cars.map((c) => [c.id, c.progress, c.finishTime]),
            }),
          )
          assert.ok(car.finishTime > track.length / 80)
          assert.equal(gates[i].size, track.checkpoints)
        }
        assert.deepEqual(
          state.cars.map((c) => c.rank).sort(),
          [1, 2, 3, 4, 5, 6, 7, 8],
        )
      } finally {
        race.dispose()
      }
    },
  )
}
