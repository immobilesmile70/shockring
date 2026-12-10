import assert from 'node:assert/strict'
import test from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { PhysicsWorld } from '../src/physics/PhysicsWorld'
import { VehicleController } from '../src/physics/VehicleController'
import { Race, idleInput } from '../src/core/Race'
import { cars } from '../src/config/cars'
import { tracks } from '../src/config/tracks'
import { NetSync, packSnapshot, unpackSnapshot } from '../src/network/NetSync'

test('Manual drivetrain, reverse engagement, boost, reset ghosting and snapshot codec', async () => {
  const race = await Race.create(
    tracks[0],
    [{ id: 'player', name: 'Driver', carId: cars[0].id, color: '#aabbcc' }],
    { laps: 1, difficulty: 'Medium', manual: true },
  )
  try {
    const drive = (frames: number, change: Partial<typeof idleInput> = {}) => {
      for (let i = 0; i < frames; i++)
        race.step({ player: { ...idleInput, ...change } })
    }
    drive(90, { throttle: 1, nitro: true })
    const before = race.snapshot(),
      moving = before.cars[0]
    assert.ok(moving.speed > 20)
    assert.ok(moving.nitro < 0.9)
    assert.equal(moving.gear, 1)
    drive(1, { throttle: 1, shift: 1 })
    assert.equal(race.snapshot().cars[0].gear, 2)
    const packet = packSnapshot(before),
      decoded = unpackSnapshot(packet)!
    assert.equal(decoded.cars[0].boosting, moving.boosting)
    assert.equal(decoded.cars[0].finishTime, null)
    assert.ok(
      Math.abs(decoded.cars[0].position[2] - moving.position[2]) < 0.001,
    )
    assert.ok(JSON.stringify(packet).length < JSON.stringify(before).length / 2)
    const sync = new NetSync()
    sync.push(before, 100)
    drive(3, { throttle: 1 })
    const after = race.snapshot()
    sync.push(after, 150)
    const middle = sync.sample(205)!
    assert.ok(
      Math.abs(
        middle.cars[0].position[2] -
          (before.cars[0].position[2] + after.cars[0].position[2]) / 2,
      ) < 0.001,
    )
    race.reset('player')
    const reset = race.snapshot().cars[0]
    assert.equal(reset.ghost, true)
    assert.deepEqual(reset.velocity, [0, 0, 0])
    drive(125)
    assert.equal(race.snapshot().cars[0].ghost, false)
    drive(80, { brake: 1 })
    assert.equal(race.snapshot().cars[0].gear, -1)
    assert.ok(race.vehicles[0].vehicle.signedSpeed < -1)
  } finally {
    race.dispose()
  }
})

test('Player steering builds progressively, reverses and settles across the roster', async () => {
  const physics = await PhysicsWorld.create()
  const dt = 1 / 60
  physics.addBox(new Vector3(0, -1, 0), new Quaternion(), [300, 1, 300], false)
  try {
    for (const spec of cars) {
      const car = new VehicleController(physics, spec, spec.id)
      function drive(frames: number, input: Partial<typeof idleInput> = {}) {
        for (let i = 0; i < frames; i++) {
          car.update({ ...idleInput, ...input }, dt, tracks[0], 0, false, true)
          physics.step(dt)
          car.afterStep(dt)
        }
        return car.body.angvel().y
      }
      function start(speed: number) {
        car.place(new Vector3(), new Vector3(0, 0, -1), false)
        drive(60)
        car.body.setLinvel({ x: 0, y: 0, z: -speed }, true)
      }

      start(45)
      const tap = -drive(3, { steer: 1 })
      const full = -drive(42, { steer: 1 })
      assert.ok(tap > 0 && tap < full * 0.25, spec.name + ' steering tap')
      assert.ok(full > 0.3, spec.name + ' sustained turn')
      assert.ok(Math.abs(car.right.dot(car.body.linvel())) < 3.5, spec.name + ' cornering slip')
      assert.ok(drive(30, { steer: -1 }) > full * 0.5, spec.name + ' change of direction')
      assert.ok(Math.abs(drive(30)) < 0.04, spec.name + ' release')

      start(45)
      const partial = -drive(45, { steer: 0.25 })
      assert.ok(partial > full * 0.10 && partial < full * 0.35, spec.name + ' analog correction')

      start(8)
      assert.ok(-drive(35, { steer: 1 }) > 0.9, spec.name + ' tight turn')

      start(20)
      const position = car.body.translation()
      car.body.setTranslation({ ...position, y: position.y + 7 }, true)
      assert.ok(Math.abs(drive(10, { steer: 1 })) < 0.01, spec.name + ' airborne steering')
      physics.world.removeRigidBody(car.body)
    }
  } finally {
    physics.dispose()
  }
})

test('Player drift requires speed and sustained extreme steering or the handbrake', async () => {
  const race = await Race.create(
    tracks[0],
    [{ id: 'player', name: 'Driver', carId: cars[0].id, color: '#aabbcc' }],
    { laps: 1, difficulty: 'Medium' },
  )
  const { vehicle } = race.vehicles[0]
  try {
    function hold(steer: number, speed: number, frames = 15, handbrake = false) {
      const input = { ...idleInput, steer, handbrake }
      for (let i = 0; i < frames; i++) {
        // Control speed and supply enough lateral motion for drift detection.
        const velocity = vehicle.forward.clone().multiplyScalar(speed).add(vehicle.right)
        vehicle.body.setLinvel(velocity, true)
        vehicle.afterStep(0)
        race.step({ player: input })
      }
      return vehicle.drifting
    }

    assert.equal(hold(1, 14), false, 'full steering below drift speed')
    assert.equal(hold(1, 18, 1), false, 'low speed does not count toward the hold')
    assert.equal(hold(0.85, 18), false, 'partial steering')
    assert.equal(hold(1, 18, 3), false, 'short steering tap')
    assert.equal(hold(1, 18), true, 'sustained right turn')
    assert.equal(hold(-1, 18, 1), false, 'reversing direction releases drift')
    assert.equal(hold(-1, 18), true, 'sustained left turn')
    assert.equal(hold(-1, 14, 1), false, 'slowing down releases drift')
    assert.equal(hold(-1, 18), true, 'drift can engage again at speed')
    assert.equal(hold(0, 18, 1), false, 'centering steering releases drift')
    assert.equal(hold(0, 14, 1, true), false, 'manual handbrake below drift speed')
    assert.equal(hold(0, 18, 1, true), true, 'manual handbrake at speed')
  } finally {
    race.dispose()
  }
})
