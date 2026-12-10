export type Triple = [number, number, number]
export type EnginePack = 'Sport1' | 'Sport2' | 'Bass' | 'Muscle'
export interface CarSpec {
  id: string
  name: string
  category: string
  description: string
  drive: 'AWD' | 'RWD' | 'FWD'
  price: number
  topSpeed: number
  acceleration: number
  grip: number
  rearSlip: number
  boost: number
  mass: number
  offRoad: number
  aero: number
  wheelRadius: number
  chassisSize: Triple
  wheelPositions: Triple[]
  modelUrl: string | null
  normalizeModel: boolean
  enginePack?: EnginePack
  suspension: {
    rest: number
    travel: number
    stiffness: number
    compression: number
    rebound: number
    antiRoll: number
  }
  stats: {
    speed: number
    acceleration: number
    handling: number
    drift: number
    nitro: number
  }
}

function spec(
  id: string,
  name: string,
  category: string,
  description: string,
  drive: CarSpec['drive'],
  price: number,
  topSpeed: number,
  acceleration: number,
  grip: number,
  rearSlip: number,
  boost: number,
  mass: number,
  size: Triple,
  wheelRadius: number,
  offRoad = 1,
  aero = 0.26,
): CarSpec {
  const axle = size[2] * 0.31
  const halfTrack = size[0] * 0.48
  return {
    id,
    name,
    category,
    description,
    drive,
    price,
    topSpeed,
    acceleration,
    grip,
    rearSlip,
    boost,
    mass,
    offRoad,
    aero,
    wheelRadius,
    chassisSize: size,
    modelUrl: null,
    normalizeModel: true,
    wheelPositions: [
      [-halfTrack, 0, -axle],
      [halfTrack, 0, -axle],
      [-halfTrack, 0, axle],
      [halfTrack, 0, axle],
    ],
    suspension: {
      rest: 0.4,
      travel: 0.25,
      stiffness: mass * 22,
      compression: mass * 1.65,
      rebound: mass * 2.15,
      antiRoll: mass * 3.8,
    },
    stats: {
      speed: Math.round((topSpeed / 320) * 100),
      acceleration: Math.round((acceleration / 15) * 100),
      handling: Math.round((grip / 2) * 100),
      drift: Math.round((1 - rearSlip) * 100),
      nitro: Math.round((boost / 10) * 100),
    },
  }
}

const roster: CarSpec[] = [
  spec(
    'apex-hatch',
    'Apex Hatch',
    'Sport hatch',
    'A compact all-wheel-drive hatch with predictable grip and a quick launch.',
    'AWD',
    0,
    212,
    8.8,
    1.46,
    0.36,
    6.5,
    1190,
    [1.82, 0.46, 4.16],
    0.335,
  ),
  spec(
    'veloce-gt',
    'Veloce GT',
    'Sport coupe',
    'A light, rear-driven grand tourer with sharp turn-in and long gearing.',
    'RWD',
    0,
    246,
    9.7,
    1.53,
    0.25,
    7.4,
    1330,
    [1.93, 0.4, 4.52],
    0.35,
  ),
  spec(
    'tarmac-rally',
    'Tarmac Rally',
    'Rally special',
    'Short gearing and long-travel suspension keep all four wheels pulling on gravel.',
    'AWD',
    2400,
    228,
    11.4,
    1.68,
    0.3,
    7.2,
    1250,
    [1.88, 0.52, 4.2],
    0.365,
    1.42,
  ),
  {
    ...spec(
      'iron-drift-v8',
      'Iron Drift V8',
      'Muscle coupe',
      'A high-torque V8 and loose rear axle built for long, sustained slides.',
      'RWD',
      3800,
      259,
      10.6,
      1.38,
      0.13,
      8.3,
      1580,
      [2.04, 0.49, 4.98],
      0.38,
    ),
    modelUrl: '/models/mustang/mustang.fbx',
    wheelPositions: [
      [-0.865, 0, -1.49],
      [0.865, 0, -1.49],
      [-0.856, 0, 1.33],
      [0.856, 0, 1.33],
    ],
  },
  spec(
    'circuit-rs',
    'Circuit RS',
    'Track special',
    'High downforce, short shifts and a wide track reward precision through fast bends.',
    'RWD',
    5600,
    281,
    12.1,
    1.88,
    0.32,
    8,
    1140,
    [2.02, 0.38, 4.66],
    0.35,
    1,
    0.67,
  ),
  spec(
    'hyperion-x',
    'Hyperion X',
    'Hypercar',
    'An all-wheel-drive flagship with a long sixth gear and a high-output boost system.',
    'AWD',
    8400,
    316,
    14.4,
    1.78,
    0.25,
    9.8,
    1420,
    [2.1, 0.36, 4.86],
    0.37,
    1,
    0.5,
  ),
]

// Keep the original roster IDs so saves, unlocks and multiplayer selections still resolve.
const importedCars: readonly {
  name: string; category: string; model: string; engine: EnginePack
  radius: number; front: [number, number]; rear: [number, number]
}[] = [
  { name: 'Audi R8', category: 'Sport coupe', model: 'r8/Audi R8.fbx', engine: 'Sport1',
    radius: 0.313, front: [0.769, -1.14], rear: [0.769, 1.345] },
  { name: 'Corvette C8', category: 'Mid-engine sports car', model: 'corvette/Chevrolet Corvette C8.fbx', engine: 'Sport2',
    radius: 0.326, front: [0.803, -1.249], rear: [0.801, 1.404] },
  { name: 'GT-R Nismo', category: 'AWD performance coupe', model: 'gtr/Nissan GT-R Nismo.fbx', engine: 'Bass',
    radius: 0.336, front: [0.721, -1.26], rear: [0.728, 1.229] },
  { name: 'Ford Mustang', category: 'Muscle coupe', model: 'mustang/mustang.fbx', engine: 'Muscle',
    radius: 0.38, front: [0.865, -1.49], rear: [0.856, 1.33] },
  { name: 'Ferrari 458 Italia', category: 'Mid-engine supercar', model: 'italia/Ferarri Italia.fbx', engine: 'Sport2',
    radius: 0.387, front: [0.835, -1.19], rear: [0.831, 1.542] },
  { name: 'Bugatti Chiron', category: 'Hypercar', model: 'chiron/Bugatti Chiron.fbx', engine: 'Bass',
    radius: 0.404, front: [0.942, -1.417], rear: [0.955, 1.497] },
]

export const cars: CarSpec[] = roster.map((entry, i) => {
  const model = importedCars[i]
  const [[frontX, frontZ], [rearX, rearZ]] = [model.front, model.rear]
  return {
    ...entry,
    name: model.name,
    category: model.category,
    modelUrl: '/models/' + model.model,
    enginePack: model.engine,
    wheelRadius: model.radius,
    wheelPositions: [
      [-frontX, 0, frontZ], [frontX, 0, frontZ],
      [-rearX, 0, rearZ], [rearX, 0, rearZ],
    ],
  }
})
