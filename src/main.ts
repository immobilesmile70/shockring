import * as T from 'three'
import { cars } from './config/cars'
import { tracks, type TrackSpec } from './config/tracks'
import { AssetRegistry } from './assets/AssetRegistry'
import { readProfile, persist } from './core/Storage'
import { EventBus } from './core/EventBus'
import { Engine } from './core/Engine'
import { StateMachine } from './core/StateMachine'
import type { Race } from './core/Race'
import { idleInput, type RaceSnapshot } from './core/RaceTypes'
import type { RacePostProcessing } from './core/RacePostProcessing'
import { initializePhysics } from './physics/PhysicsWorld'
import { InputManager, defaultPad, defaultKeys } from './input/InputManager'
import { AudioManager } from './audio/AudioManager'
import { CameraRig } from './camera/CameraRig'
import type { CarEntity } from './entities/CarEntity'
import type { Particles } from './entities/Particles'
import type { CarReflectionProbe } from './entities/CarReflectionProbe'
import type { TrackBuilder } from './entities/TrackBuilder'
import { Party, gridWithAI, type Grid } from './network/Party'
import { NetSync, interpolate } from './network/NetSync'
import { MenuUI, type MenuModel } from './ui/MenuUI'
import { GarageScene } from './ui/GarageScene'
import { HUD } from './ui/HUD'
import { MobileControls } from './ui/MobileControls'
import { showSettings } from './ui/SettingsModal'
import { showControls } from './ui/ControlsModal'
import { showResults } from './ui/ResultsUI'
import { openDialog, esc } from './ui/dom'

const profile = readProfile(),
  machine = new StateMachine(),
  assets = new AssetRegistry(),
  sound = new AudioManager(profile.settings)
const input = new InputManager(
  profile.keys,
  profile.pad,
  profile.settings.deadzone,
)
const netBuffer = new NetSync(),
  changes = new EventBus<void>()
const save = () => {
  persist(profile)
  changes.emit()
}
const route = (t: TrackSpec): [number, number][] =>
  t.points.map((p) => [p.x, p.z])
const garageCars = cars.map((c) => ({ ...c, stats: Object.values(c.stats) }))
const garageTracks = tracks.map((t) => ({
  id: t.id,
  name: t.name,
  category: t.type,
  length: t.length,
  points: route(t),
}))
const model = (): MenuModel => ({
  ...profile,
  cars: garageCars,
  tracks: garageTracks,
  muted: profile.settings.mute,
  devUnlock: profile.settings.devUnlock,
})
const app = document.querySelector<HTMLElement>('#app')!,
  raceMount = document.querySelector<HTMLElement>('#race-view')!
const menu = new MenuUI(app, model(), menuAction)
const garageMount = document.querySelector<HTMLElement>('#garage-view')!
const showroomStatus = document.querySelector<HTMLElement>('#showroom-status')!
const mobile = new MobileControls((a, v) => input.virtual(a, v)),
  hud = new HUD(raceAction)
const progress = document.createElement('div')
progress.className = 'load-status'
progress.setAttribute('role', 'status')
progress.hidden = true
document.body.append(progress)
let renderer: T.WebGLRenderer | undefined, garage: GarageScene | undefined
let PostProcessing: typeof RacePostProcessing | undefined
let scene: T.Scene | undefined,
  raceEffects: RacePostProcessing | undefined,
  sim: Race | undefined,
  remoteCourse: TrackBuilder | undefined,
  particles: Particles | undefined,
  reflectionProbe: CarReflectionProbe | undefined,
  cam = new CameraRig()
let latest: RaceSnapshot | undefined, previous: RaceSnapshot | undefined
const entities = new Map<string, CarEntity>()
let grid: Grid | undefined,
  track = tracks[0],
  localId = 'local',
  multiplayer = false,
  generation = 0,
  countdownAt = 0
let tickCount = 0,
  hudAt = 0,
  firstHumanFinish = 0,
  lastLap = 1,
  lastBeep = '',
  pausedMenu = false
let resultsTimer: number | undefined
const party = new Party(profile, {
  prepare: (g) => loadGrid(g, true),
  go: beginCountdown,
  state: (s) => netBuffer.push(s),
  results: finish,
  reset: (id) => sim?.reset(id),
  save,
  onClose: () => machine.set('Garage'),
  abort: (reason) => {
    toGarage()
    message('Race ended', reason)
  },
})
changes.on(() => menu.update(model()))
function message(title: string, body: string) {
  openDialog(title, '<p>' + esc(body) + '</p>')
}
function selected() {
  return cars.find((c) => c.id === profile.car) ?? cars[0]
}
let previewRequest = 0
function paint() {
  if (!garage) return
  const request = ++previewRequest
  const car = selected()
  showroomStatus.hidden = false
  showroomStatus.textContent = 'Loading ' + car.name
  void garage.select(car, profile.paint).then(() => {
    if (request === previewRequest) showroomStatus.hidden = true
  }).catch((error) => {
    console.warn('Showroom vehicle load failed', error)
    if (request === previewRequest) showroomStatus.textContent = 'Could not load ' + car.name
  })
}
function createRenderer() {
  renderer = new T.WebGLRenderer({
    antialias: profile.settings.antialias,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.03
  renderer.shadowMap.type = T.PCFShadowMap
  garageMount.append(renderer.domElement)
  garage = new GarageScene(garageMount, renderer, assets)
  applyGraphics()
  paint()
}
function applyGraphics() {
  const s = profile.settings
  if (!renderer) return
  renderer.setPixelRatio(
    s.resolution === 'native'
      ? window.devicePixelRatio
      : Number(s.resolution) || 1,
  )
  renderer.shadowMap.enabled = s.shadows > 0
  for (const root of [garage?.scene, scene])
    root?.traverse((o) => {
      if (
        o instanceof T.DirectionalLight &&
        o.castShadow &&
        s.shadows > 0 &&
        o.shadow.mapSize.x !== s.shadows
      ) {
        o.shadow.map?.dispose()
        o.shadow.map = null
        o.shadow.mapSize.set(s.shadows, s.shadows)
        o.shadow.needsUpdate = true
      }
    })
  if (scene) {
    const forest = track.id === 'cedar-ridge'
    const wet = track.id === 'tokyo-rain'
    scene.fog = new T.Fog(track.fog, s.drawDistance * (forest || wet ? 0.12 : 0.3),
      s.drawDistance * (forest ? 0.65 : wet ? 0.83 : 1))
  }
  if (scene && s.postProcessing && PostProcessing && renderer.extensions.has('EXT_color_buffer_float'))
    raceEffects ??= new PostProcessing(renderer, track.id)
  else {
    raceEffects?.dispose()
    raceEffects = undefined
  }
  const reflection = (sim?.course ?? remoteCourse)?.reflection
  if (reflection) reflection.visible = Boolean(raceEffects)
  input.deadzone = s.deadzone
}
function controlModal() {
  showControls(
    input.keys,
    input.pad,
    (a, v) => {
      input.rebind(a, v)
      save()
    },
    (a, v) => {
      input.rebindPad(a, v)
      save()
    },
    () => {
      profile.keys = input.keys = structuredClone(defaultKeys)
      profile.pad = input.pad = { ...defaultPad }
      save()
      controlModal()
    },
  )
}
function addCredits() {
  profile.credits += 1000000;
  save();
}
addCredits();
function menuAction(a: string, v?: string | number | boolean) {
  if (a === 'settings') {
    showSettings(
      profile.settings,
      (k, value) => {
        Object.assign(profile.settings, { [k]: value })
        sound.apply(profile.settings)
        applyGraphics()
        save()
      },
      controlModal,
    )
    return
  }
  if (a === 'controls') {
    controlModal()
    return
  }
  if (a === 'mute') {
    profile.settings.mute = !profile.settings.mute
    sound.apply(profile.settings)
    save()
    return
  }
  if (a === 'car' && cars.some((c) => c.id === v)) profile.car = String(v)
  if (a === 'paint' && /^#[a-f0-9]{6}$/i.test(String(v)))
    profile.paint = String(v)
  if (a === 'car' || a === 'paint') paint()
  if (a === 'unlock') {
    const c = selected()
    if (!profile.unlocked.includes(c.id) && profile.credits >= c.price) {
      profile.credits -= c.price
      profile.unlocked.push(c.id)
    }
  }
  if (a === 'track' && tracks.some((t) => t.id === v)) profile.track = String(v)
  if (a === 'laps') profile.laps = Math.min(10, Math.max(1, Number(v)))
  if (a === 'opponents') profile.opponents = Math.min(7, Math.max(1, Number(v)))
  if (a === 'difficulty' && ['Easy', 'Medium', 'Hard'].includes(String(v)))
    profile.difficulty = v as typeof profile.difficulty
  if (a === 'start') {
    void solo()
    return
  }
  if (a === 'lobby') {
    machine.set('Lobby')
    party.open()
    return
  }
  save()
}
async function solo() {
  if (!['Garage', 'Results'].includes(machine.phase)) return
  if (!profile.settings.devUnlock && !profile.unlocked.includes(profile.car))
    return
  const g: Grid = {
    entries: gridWithAI(
      [
        {
          id: 'local',
          name: profile.name,
          carId: profile.car,
          color: profile.paint,
        },
      ],
      profile.opponents,
    ),
    track: profile.track,
    options: {
      laps: profile.laps,
      difficulty: profile.difficulty,
      manual: profile.settings.manual,
      rubberBand: profile.settings.rubberBand,
    },
  }
  try {
    await loadGrid(g, false)
    if (machine.phase === 'Loading') beginCountdown(Date.now() + 3000)
  } catch (e) {
    toGarage()
    message('Unable to start race', String(e))
  }
}
function cleanup() {
  generation++
  window.clearTimeout(resultsTimer)
  hud.close()
  mobile.hide()
  input.clear()
  input.enabled = false
  sound.drive()
  reflectionProbe?.dispose()
  reflectionProbe = undefined
  for (const e of entities.values()) e.dispose()
  entities.clear()
  particles?.dispose()
  particles = undefined
  sim?.dispose()
  sim = undefined
  remoteCourse?.dispose()
  remoteCourse = undefined
  raceEffects?.dispose()
  raceEffects = undefined
  scene?.clear()
  scene = undefined
  latest = previous = undefined
  netBuffer.clear()
  grid = undefined
  pausedMenu = false
  renderer?.renderLists.dispose()
}
function toGarage(keepRoom = false) {
  cleanup()
  sound.setScene('menu')
  if (!keepRoom) party.leave()
  machine.set('Garage')
  progress.hidden = true
  menu.show(true)
  if (renderer) garageMount.append(renderer.domElement)
  menu.update(model())
  paint()
  window.scrollTo(0, 0)
}
async function loadGrid(g: Grid, online: boolean) {
  if (!renderer)
    throw Error(
      'WebGL 2 is required. Enable hardware acceleration or use a WebGL-capable browser.',
    )
  cleanup()
  const seq = generation
  multiplayer = online
  localId = online ? party.id : 'local'
  sound.setVehicle(g.entries.find((entry) => entry.id === localId)?.carId ?? profile.car, g.entries)
  track = tracks.find((t) => t.id === g.track) ?? tracks[0]
  grid = g
  machine.set('Loading')
  menu.show(false)
  progress.hidden = false
  progress.textContent = 'Loading ' + track.name + '…'
  raceMount.append(renderer.domElement)
  scene = new T.Scene()
  scene.background = new T.Color(track.sky)
  scene.environmentIntensity = track.id === 'tokyo-rain' ? 1.26 : 0.9
  cam = new CameraRig()
  const [model, { CarEntity }, { Particles }, { RacePostProcessing }] = await Promise.all([
    assets.model(track.modelUrl),
    import('./entities/CarEntity'),
    import('./entities/Particles'),
    import('./core/RacePostProcessing'),
  ])
  if (seq !== generation) return
  PostProcessing = RacePostProcessing
  if (!online || party.host) {
    const { Race } = await import('./core/Race')
    if (seq !== generation) return
    const race = await Race.create(track, g.entries, g.options, model)
    if (seq !== generation) {
      race.dispose()
      return
    }
    sim = race
    scene.add(race.trackGroup)
    latest = sim.snapshot()
    previous = latest
  } else {
    const { TrackBuilder } = await import('./entities/TrackBuilder')
    if (seq !== generation) return
    remoteCourse = new TrackBuilder(track, null, model)
    scene.add(remoteCourse.group)
  }
  if (renderer.extensions.has('EXT_color_buffer_float'))
    scene.environment = (sim?.course ?? remoteCourse)?.environment ?? null
  else scene.environment = garage?.scene.environment ?? null
  await Promise.all(
    g.entries.map(async (e) => {
      const rig = await assets.car(
        cars.find((c) => c.id === e.carId) || cars[0],
        e.color,
      )
      if (seq !== generation) {
        assets.release(rig)
        return
      }
      const entity = new CarEntity(rig, e, scene!, e.id !== localId, assets)
      entities.set(e.id, entity)
    }),
  )
  if (seq !== generation) return
  const rig = entities.get(localId)?.rig
  if (rig?.reflective.length && profile.settings.quality === 'ultra' &&
      renderer.extensions.has('EXT_color_buffer_float')) {
    const { CarReflectionProbe } = await import('./entities/CarReflectionProbe')
    if (seq !== generation) return
    reflectionProbe = new CarReflectionProbe(renderer, rig)
  }
  particles = new Particles(scene, track.id === 'tokyo-rain')
  applyGraphics()
  // Warm the starting-grid materials before the synchronized clock starts.
  await renderer.compileAsync(scene, cam.camera)
  if (seq !== generation) return
  if (sim) render(0, 1)
  hud.open(route(track), track.name)
  hudAt = tickCount = firstHumanFinish = 0
  lastLap = 1
  lastBeep = ''
  input.enabled = true
  progress.textContent = 'Waiting for the starting grid…'
}
function beginCountdown(time: number) {
  if (machine.phase !== 'Loading') return
  countdownAt = time
  progress.hidden = true
  machine.set('Countdown')
  sound.setScene('race')
  updateStartSignal()
  mobile.show(profile.settings.touch, profile.settings.layout)
}
function updateStartSignal() {
  const remaining = countdownAt - Date.now()
  const label = remaining > 0 ? String(Math.min(3, Math.ceil(remaining / 1000)))
    : remaining > -750 ? 'GO!' : ''
  if (label === lastBeep) return
  hud.startSignal(label)
  if (label) sound.play(label === 'GO!' ? 'countdownGo' : 'countdownBeep')
  lastBeep = label
}
function raceAction(a: string) {
  if (!grid || machine.phase === 'Results') return
  if (a === 'cameraCycle') {
    cam.cycle()
    return
  }
  if (a === 'resetCar' && machine.phase === 'Racing') {
    if (sim) sim.reset(localId)
    else party.reset()
    return
  }
  if (a === 'pause' && machine.phase === 'Racing' && !pausedMenu) {
    pausedMenu = true
    if (!multiplayer) machine.set('Paused')
    input.clear()
    input.enabled = false
    mobile.hide()
    sound.drive()
    hud.pause(
      () => {
        if (!grid) return
        pausedMenu = false
        machine.set('Racing')
        input.clear()
        input.enabled = true
        mobile.show(profile.settings.touch, profile.settings.layout)
      },
      () => toGarage(),
    )
  }
}
function fixed(dt: number) {
  party.tick(dt)
  if (!grid) return
  input.poll()
  for (const a of ['pause', 'cameraCycle', 'resetCar'])
    if (input.take(a)) raceAction(a)
  if (machine.phase === 'Countdown' || (machine.phase === 'Racing' && lastBeep))
    updateStartSignal()
  if (machine.phase === 'Countdown') {
    if (multiplayer && party.host && latest && tickCount++ % 3 === 0)
      party.snapshot(latest)
    if (Date.now() >= countdownAt) machine.set('Racing')
    else return
  }
  if (machine.phase !== 'Racing') return
  tickCount++
  if (!sim) {
    if (tickCount % 3 === 0) party.input(pausedMenu ? idleInput : input.drive())
    return
  }
  const controls = multiplayer ? party.hostInputs() : {}
  controls[localId] = pausedMenu ? idleInput : input.drive()
  sim.step(controls, dt)
  previous = latest
  latest = sim.snapshot()
  if (multiplayer && tickCount % 3 === 0) party.snapshot(latest)
  const humans = latest.cars.filter((c) =>
    multiplayer ? party.humanIds.includes(c.id) : c.id === localId,
  )
  if (humans.some((c) => c.finishTime !== null) && !firstHumanFinish)
    firstHumanFinish = latest.elapsed
  const done = humans.every((c) => c.finishTime !== null)
  if (
    firstHumanFinish &&
    (latest.cars.every((c) => c.finishTime !== null) ||
      (done && latest.elapsed - firstHumanFinish > 8) ||
      (multiplayer && latest.elapsed - firstHumanFinish > 60))
  ) {
    if (multiplayer) party.finish(latest)
    finish(latest)
  }
}
function finish(snapshot: RaceSnapshot) {
  if (!grid || machine.phase === 'Results') return
  machine.set('Results')
  pausedMenu = false
  hud.closePause()
  mobile.hide()
  input.enabled = false
  input.clear()
  sound.drive()
  netBuffer.push(snapshot)
  const sorted = [...snapshot.cars].sort((a, b) => a.rank - b.rank)
  const best = Math.min(
    ...sorted.filter((c) => c.bestLap > 0).map((c) => c.bestLap),
  )
  const rows = sorted.map((s) => {
    const e = grid!.entries.find((p) => p.id === s.id)!
    const factor =
      track.difficulty === 'Hard'
        ? 1.5
        : track.difficulty === 'Medium'
          ? 1.25
          : 1
    const credits =
      !e.ai && s.finishTime !== null
        ? Math.round(
            (220 +
              85 * (sorted.length - s.rank) +
              Math.min(180, s.driftScore / 10) +
              (s.bestLap === best ? 150 : 0)) *
              factor,
          )
        : 0
    if (e.id === localId) {
      profile.credits += credits
      if (
        s.bestLap > 0 &&
        (!profile.bests[track.id] || s.bestLap < profile.bests[track.id])
      )
        profile.bests[track.id] = s.bestLap
    }
    return {
      name: e.name + (e.id === localId ? ' (you)' : ''),
      car: cars.find((c) => c.id === e.carId)!.name,
      total: s.finishTime,
      best: s.bestLap,
      credits,
    }
  })
  save()
  const local = snapshot.cars.find((car) => car.id === localId)
  const remaining = local && local.finishTime != null ? hud.showFinish(local.rank, local.finishTime) : 0
  const displayResults = () => {
    hud.close()
    showResults(
      rows,
      () => {
        if (multiplayer) {
          toGarage(true)
          machine.set('Lobby')
          party.rematch()
        } else void solo()
      },
      () => toGarage(),
    )
  }
  if (remaining > 0) resultsTimer = window.setTimeout(displayResults, remaining)
  else displayResults()
}
function render(dt: number, alpha: number) {
  if (!renderer) return
  if (!grid) {
    if (!document.hidden) garage?.draw(renderer, dt)
    return
  }
  const snap = sim
    ? previous && latest
      ? interpolate(previous, latest, alpha)
      : latest
    : netBuffer.sample()
  if (!scene || !snap) return
  const s = snap.cars.find((c) => c.id === localId),
    player = entities.get(localId)
  if (!s || !player) return
  const live = machine.phase === 'Racing'
  for (const car of snap.cars) {
    const entity = entities.get(car.id)
    if (entity) {
      entity.update(car, dt)
      if (live) particles?.emit(entity, car, profile.settings.particles, dt)
    }
  }
  particles?.update(dt)
  const w = raceMount.clientWidth,
    h = raceMount.clientHeight
  if (!w || !h) return
  const ratio = renderer.getPixelRatio()
  if (
    renderer.domElement.width !== Math.floor(w * ratio) ||
    renderer.domElement.height !== Math.floor(h * ratio)
  )
    renderer.setSize(w, h, false)
  cam.camera.aspect = w / h
  cam.update(s, player.rig, dt, input.lookBack, profile.settings)
  const course = sim?.course ?? remoteCourse
  course?.updateLighting?.(player.rig.root.position)
  reflectionProbe?.update(renderer, scene, dt, course?.reflection)
  if (raceEffects) raceEffects.render(scene, cam.camera, track.id === 'tokyo-rain', course?.sun)
  else renderer.render(scene, cam.camera)
  if (machine.phase === 'Results' || machine.phase === 'Loading') return
  if (s.finishTime !== null) hud.showFinish(s.rank, s.finishTime)
  if (lastLap !== s.lap) {
    sound.play('lapComplete')
    lastLap = s.lap
  }
  const enginesRunning = live || machine.phase === 'Countdown'
  if (!pausedMenu)
    sound.drive(enginesRunning ? s : undefined, enginesRunning ? snap.cars.filter((car) => car.id !== localId) : [])
  hudAt += dt
  if (hudAt < 1 / 20) return
  hudAt = 0
  const yaw = new T.Euler().setFromQuaternion(
    player.rig.root.quaternion,
    'YXZ',
  ).y
  hud.update({
    speed: s.speed,
    rpm: s.rpm,
    gear: s.gear,
    nitro: s.nitro,
    position: s.rank,
    totalCars: snap.cars.length,
    lap: s.lap,
    laps: grid.options.laps,
    current: s.lapTime,
    best: s.bestLap || profile.bests[track.id],
    total: snap.elapsed,
    split: s.split,
    drift: s.drifting ? s.driftScore : 0,
    wrongWay: s.wrongWay,
    units: profile.settings.units,
    markers: snap.cars.map((c) => ({
      x: c.position[0],
      z: c.position[2],
      player: c.id === localId,
      angle: yaw,
      color: grid!.entries.find((e) => e.id === c.id)?.color || '#fff',
    })),
    performance: profile.settings.performance
      ? Math.round(engine.fps) +
        ' FPS · ' +
        (1000 / engine.fps).toFixed(1) +
        ' ms' +
        (multiplayer ? ' · ' + Math.round(party.rtt) + ' ms RTT' : '')
      : '',
  })
}
const engine = new Engine(fixed, render)
document.addEventListener(
  'pointerdown',
  () => {
    void sound.unlock().catch(() => {})
  },
  { capture: true, once: true },
)
document.addEventListener(
  'keydown',
  () => {
    void sound.unlock().catch(() => {})
  },
  { capture: true, once: true },
)
document.addEventListener('click', (e) => {
  if ((e.target as Element)?.closest('button')) sound.play('uiClick')
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !multiplayer && machine.phase === 'Racing')
    raceAction('pause')
})
try {
  createRenderer()
} catch (e) {
  console.warn(e)
  garageMount.textContent = 'Enable WebGL 2 to preview and drive your car.'
}
void initializePhysics().catch((e) =>
  console.error('Physics initialization failed', e),
)
engine.start()
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    engine.dispose()
    cleanup()
    garage?.dispose()
    assets.dispose()
    renderer?.dispose()
    party.leave()
    sound.dispose()
  })
