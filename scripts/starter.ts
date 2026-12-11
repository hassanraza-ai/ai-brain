import { readFileSync, writeFileSync } from 'node:fs'
import { countHidden, createNetwork, Engine, rng, SKILLS, validateBrain } from '../src/brain.ts'
import type { Brain, Network } from '../src/brain.ts'
import { AGENT_INPUTS, agentExamples, createXor, DIRECTIONS, DRAW_INPUTS, DRAW_LABELS, drawingExamples, MAPS, simulate } from '../src/tasks.ts'

const starterPath = new URL('../public/models/starter.brain.json', import.meta.url)
const review = process.argv.includes('--review')
const candidatePath = process.argv[3] || starterPath

function fit(net: Network, batches: number, rate: number) {
  const engine = new Engine(net)
  const dataset = net.examples.filter(sample => !sample.test)
  const random = rng(303)
  for (let i = 0; i < batches; i++) {
    const batch = Array.from({ length: 16 }, () => dataset[Math.floor(random() * dataset.length)])
    engine.train(batch, rate)
  }
  engine.sync()
  return net
}

function createStarter(): Brain {
  const drawing = createNetwork(DRAW_INPUTS, DRAW_LABELS, 32, 741)
  drawing.examples = [...drawingExamples(29, 120), ...drawingExamples(90001, 36, true)]
  const agent = createNetwork(AGENT_INPUTS, DIRECTIONS, 32, 209)
  agent.examples = agentExamples(813, 48)
  return {
    format: 1, starter: '1.0.0', capacity: 32,
    networks: { drawing: fit(drawing, 950, 0.015), numeric: fit(createXor(32), 340, 0.025), agent: fit(agent, 2200, 0.009) },
  }
}

const brain = validateBrain(review ? JSON.parse(readFileSync(candidatePath, 'utf8')) : createStarter())
const { drawing, numeric, agent } = brain.networks
if (brain.capacity !== 32 || SKILLS.some(skill => countHidden(brain.networks[skill]) > 32)
  || drawing.labels.join('|') !== DRAW_LABELS.join('|') || numeric.labels.join('|') !== 'False|True'
  || numeric.inputs.length !== 2 || numeric.normalization) {
  throw new Error('The starter must use the base tier, original shape labels, and the XOR numeric task.')
}
const accuracy = new Engine(drawing).evaluate(drawingExamples(90001, 36, true)).accuracy
const xor = new Engine(numeric).evaluate(createXor(32).examples).accuracy
const reports = MAPS.map(map => {
  const { reached, steps, collisions } = simulate(new Engine(agent), map)
  const baseline = simulate(new Engine(createNetwork(AGENT_INPUTS, DIRECTIONS, 32, 209)), map)
  return { map: map.name, reached, steps, collisions, baselineReached: baseline.reached }
})
console.log(JSON.stringify({ starter: brain.starter, drawingAccuracy: accuracy, xorAccuracy: xor, agent: reports,
  bundledExamples: Object.fromEntries(Object.entries(brain.networks).map(([name, net]) => [name, net.examples.length])) }, null, 2))
if (accuracy < 0.85 || xor !== 1 || reports.filter(run => run.reached).length <= reports.filter(run => run.baselineReached).length) {
  throw new Error('The starter did not pass the release benchmarks.')
}
if (!review) writeFileSync(starterPath, JSON.stringify(brain) + '\n')
