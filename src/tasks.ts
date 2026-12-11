import { createNetwork, MAX_INPUTS, MAX_LABELS, MAX_SAMPLES, rng, winner } from './brain.ts'
import type { Engine, Network, Normalization, Sample, Tier } from './brain.ts'

export type Point = { x: number; y: number }
export type Sketch = Point[][]

export function rasterize(strokes: Sketch) {
  const points = strokes.flat()
  if (!points.length) return Array<number>(64).fill(0)
  const minX = Math.min(...points.map(p => p.x))
  const maxX = Math.max(...points.map(p => p.x))
  const minY = Math.min(...points.map(p => p.y))
  const maxY = Math.max(...points.map(p => p.y))
  const span = Math.max(maxX - minX, maxY - minY, 0.08)
  const normalize = (point: Point): Point => ({
    x: 3.5 + 5.3 * (point.x - (maxX + minX) / 2) / span,
    y: 3.5 + 5.3 * (point.y - (maxY + minY) / 2) / span,
  })
  const pixels = Array<number>(64).fill(0)
  for (const stroke of strokes) {
    if (!stroke.length) continue
    const path = stroke.map(normalize)
    for (let i = 0; i < path.length; i++) {
      const end = path[i]
      const start = path[Math.max(0, i - 1)]
      const dx = end.x - start.x
      const dy = end.y - start.y
      const length = dx * dx + dy * dy
      for (let pixel = 0; pixel < 64; pixel++) {
        const x = pixel % 8 - start.x
        const y = Math.floor(pixel / 8) - start.y
        const fraction = length ? Math.min(1, Math.max(0, (x * dx + y * dy) / length)) : 0
        const distance = Math.hypot(x - fraction * dx, y - fraction * dy)
        pixels[pixel] = Math.max(pixels[pixel], Math.exp(-1.8 * distance ** 2))
      }
    }
  }
  return pixels.map(value => Math.round(value * 10000) / 10000)
}

export const DRAW_LABELS = ['Circle', 'Triangle', 'Square']
export const DRAW_INPUTS = Array.from({ length: 64 }, (_, i) => 'Pixel ' + (i + 1))
export function shape(label: number, seed: number, clean = false): Sketch {
  const random = rng(seed)
  const sides = [48, 3, 4][label]
  const rotation = -Math.PI / 2 + (label === 2 ? Math.PI / 4 : 0)
  const turn = clean ? 0 : (random() - 0.5) * 0.75
  const aspect = clean ? 1 : 0.8 + random() * 0.4
  const vertices = Array.from({ length: sides }, (_, i) => {
    const angle = i * 2 * Math.PI / sides + rotation + turn
    const radius = clean ? 0.31 : 0.28 + random() * 0.065
    return { x: 0.5 + Math.cos(angle) * radius * aspect, y: 0.5 + Math.sin(angle) * radius }
  })
  return [[...vertices, vertices[0]]]
}

export function drawingExamples(seed: number, perClass: number, test = false): Sample[] {
  return DRAW_LABELS.flatMap((_, label) => Array.from({ length: perClass }, (_, index) => ({
    x: rasterize(shape(label, seed + label * 2101 + index * 3571)), y: label, test,
  })))
}

export function createXor(capacity: Tier) {
  const network = createNetwork(['Input A', 'Input B'], ['False', 'True'], capacity, 381)
  network.examples = [[0, 0], [0, 1], [1, 0], [1, 1]].map(x => ({ x, y: x[0] ^ x[1] }))
  return network
}

export const DIRECTIONS = ['Up', 'Right', 'Down', 'Left']
export const DELTAS = [[0, -1], [1, 0], [0, 1], [-1, 0]]
export const AGENT_INPUTS = ['Goal Δx', 'Goal Δy', 'Wall up', 'Wall right', 'Wall down', 'Wall left',
  'Agent x', 'Agent y', 'Goal x', 'Goal y']
export const GRID_SIZE = 7
export type Grid = { name: string; start: number; goal: number; walls: number[] }
export type Run = { position: number; steps: number; collisions: number; reached: boolean; path: number[] }
export const MAPS: Grid[] = [
  { name: 'Crossing', start: 42, goal: 6, walls: [10, 17, 24, 30, 32, 39] },
  { name: 'Switchback', start: 44, goal: 4, walls: [9, 10, 11, 25, 26, 33] },
  { name: 'Courtyard', start: 6, goal: 36, walls: [15, 16, 18, 19, 25, 32] },
  { name: 'Outbound', start: 7, goal: 41, walls: [8, 17, 22, 23, 24, 37] },
]
export const PRACTICE_MAPS: Grid[] = [
  { name: 'Practice route', start: 42, goal: 13, walls: [15, 16, 24, 31, 32] },
  { name: 'Practice loop', start: 5, goal: 43, walls: [9, 10, 23, 25, 30, 39] },
]

export const TUTORIAL_GRID: Grid = {
  name: 'Tutorial route', start: 35, goal: 11, walls: [4, 10, 12, 19, 22, 25, 29, 32, 36],
}

export function createTutorialAgent() {
  return createNetwork(AGENT_INPUTS, DIRECTIONS, 32, 97)
}

export function demonstratedMoves(grid: Grid, path: number[]): Sample[] {
  // Use the completed route. Removing loops avoids teaching two actions for the same observation.
  const trail: number[] = []
  for (const position of path) {
    const prior = trail.indexOf(position)
    if (prior < 0) trail.push(position)
    else trail.length = prior + 1
  }
  return trail.slice(0, -1).map((position, index) => {
    const direction = DELTAS.findIndex((_, action) => move(grid, position, action) === trail[index + 1])
    return { x: observe(grid, position), y: direction }
  })
}

function coords(position: number) {
  return [position % GRID_SIZE, Math.floor(position / GRID_SIZE)]
}

export function move(grid: Grid, position: number, direction: number) {
  const [x, y] = coords(position)
  const [dx, dy] = DELTAS[direction]
  const nx = x + dx
  const ny = y + dy
  const next = ny * GRID_SIZE + nx
  if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE || grid.walls.includes(next)) return position
  return next
}

export function observe(grid: Grid, position: number) {
  const [x, y] = coords(position)
  const [gx, gy] = coords(grid.goal)
  return [(gx - x) / 6, (gy - y) / 6, ...DELTAS.map((_, i) => Number(move(grid, position, i) === position)),
    x / 3 - 1, y / 3 - 1, gx / 3 - 1, gy / 3 - 1]
}

export function startRun(grid: Grid): Run {
  return { position: grid.start, steps: 0, collisions: 0, reached: false, path: [grid.start] }
}

export function takeStep(grid: Grid, run: Run, action: number): Run {
  if (run.reached || run.steps >= 42) return run
  const position = move(grid, run.position, action)
  return {
    position, steps: run.steps + 1, collisions: run.collisions + Number(position === run.position),
    reached: position === grid.goal, path: [...run.path, position],
  }
}

export function simulate(engine: Engine, grid: Grid) {
  let run = startRun(grid)
  while (run.steps < 42 && !run.reached) {
    run = takeStep(grid, run, winner(engine.run(observe(grid, run.position))))
  }
  return run
}

export function agentExamples(seed: number, maps: number): Sample[] {
  const random = rng(seed)
  const examples: Sample[] = []
  for (let i = 0; i < maps; i++) {
    const goal = Math.floor(random() * 49)
    const generatedWalls = Array.from({ length: 49 }, (_, j) => j).filter(j => random() < 0.13 && j !== goal)
    const grid = { name: '', goal, start: 0, walls: generatedWalls }
    // Reverse breadth-first search records the shortest remaining distance at each reachable cell.
    const distance = new Map([[goal, 0]])
    const queue = [goal]
    for (const position of queue) {
      for (let direction = 0; direction < 4; direction++) {
        const next = move(grid, position, direction)
        if (distance.has(next)) continue
        distance.set(next, distance.get(position)! + 1)
        queue.push(next)
      }
    }
    for (const position of queue.slice(1)) {
      const options = DELTAS.map((_, direction) => direction)
        .filter(direction => distance.get(move(grid, position, direction)) === distance.get(position)! - 1)
      examples.push({ x: observe(grid, position), y: options[0] })
    }
  }
  return examples
}

export function parseCsv(text: string) {
  if (text.length > 2_000_000) throw new Error('Use a CSV smaller than 2 MB.')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  const endField = () => {
    row.push(field.trim())
    field = ''
    closed = false
  }
  const endRow = () => {
    endField()
    if (row.some(Boolean)) rows.push(row)
    if (rows.length > MAX_SAMPLES + 1) throw new Error('Use at most 4,000 data rows.')
    row = []
  }
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') { quoted = false; closed = true }
      else field += char
    } else if (char === ',') endField()
    else if (char === '\n') endRow()
    else if (closed && char === ' ') continue
    else if (char === '"' && !field && !closed) quoted = true
    else if (closed || char === '"') throw new Error('Unexpected character in a quoted CSV field.')
    else field += char
  }
  if (quoted) throw new Error('The CSV contains an unclosed quote.')
  endRow()
  const [headers, ...records] = rows
  if (!headers || headers.length < 2 || headers.length > MAX_INPUTS + 1
    || headers.some(name => !name || name.length > 80) || new Set(headers).size !== headers.length
    || records.length < 4 || records.some(record => record.length !== headers.length)) {
    throw new Error('Use unique column headings and at least four rows with the same number of fields.')
  }
  return { headers, records }
}

export type Csv = ReturnType<typeof parseCsv>

export function normalizeNumber(value: number, spec?: Normalization) {
  if (!Number.isFinite(value)) throw new Error('Enter finite numbers for each input.')
  const scaled = spec ? value / spec.scale - spec.center / spec.scale : value
  return Math.min(8, Math.max(-8, scaled || 0))
}

export function networkFromCsv(csv: Csv, inputColumns: number[], target: number, capacity: Tier): Network {
  if (!inputColumns.length || inputColumns.includes(target)) throw new Error('Select input columns and a separate label column.')
  const labels = [...new Set(csv.records.map(row => row[target]))]
  if (labels.length < 2 || labels.length > MAX_LABELS || labels.some(label => !label || label.length > 80)) {
    throw new Error('The target must contain 2–16 distinct labels, each 1–80 characters long.')
  }
  const random = rng(413)
  const split = csv.records.map(row => ({
    x: inputColumns.map(column => row[column] === '' ? NaN : Number(row[column])),
    y: labels.indexOf(row[target]), order: random(), test: false,
  })).sort((a, b) => a.order - b.order)
  if (split.some(row => row.x.some(value => !Number.isFinite(value)))) throw new Error('Input columns must contain finite numbers in every row.')
  for (let i = 0; i < labels.length; i++) {
    const rows = split.filter(row => row.y === i)
    rows.slice(0, Math.min(rows.length - 1, Math.max(1, Math.round(rows.length * 0.2)))).forEach(row => { row.test = true })
  }
  const training = split.filter(row => !row.test)
  const normalization = inputColumns.map((_, index) => {
    const values = training.map(row => row.x[index])
    const magnitude = Math.max(1, ...values.map(Math.abs))
    const scaled = values.map(value => value / magnitude)
    const mean = scaled.reduce((sum, value) => sum + value, 0) / scaled.length
    const stddev = Math.sqrt(scaled.reduce((sum, value) => sum + (value - mean) ** 2, 0) / scaled.length)
    return { center: mean * magnitude, scale: Math.max(Number.MIN_VALUE, magnitude * (stddev || 1)) }
  })
  const network = createNetwork(inputColumns.map(index => csv.headers[index]), labels, capacity, 830)
  network.normalization = normalization
  network.examples = split.map(({ x, y, test }) => ({
    x: x.map((value, index) => normalizeNumber(value, normalization[index])), y, test,
  }))
  return network
}
