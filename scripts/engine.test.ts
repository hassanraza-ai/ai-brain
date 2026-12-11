import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { applyEdit, countHidden, Engine, expandBrain, validateBrain, winner } from '../src/brain.ts'
import { selectTier } from '../src/calibration.ts'
import { pack, restore } from '../src/storage.ts'
import { createXor, drawingExamples, MAPS, networkFromCsv, parseCsv, simulate } from '../src/tasks.ts'

const starter = () => validateBrain(JSON.parse(readFileSync(new URL('../public/models/starter.brain.json', import.meta.url), 'utf8')))

test('a seeded network learns XOR through minibatch backpropagation', () => {
  const net = createXor(32)
  const engine = new Engine(net)
  for (let i = 0; i < 200; i++) engine.train(net.examples, 0.025)
  assert.deepEqual(net.examples.map(sample => winner(engine.run(sample.x))), net.examples.map(sample => sample.y))
})

test('edits affect the real output and freezing and deletion survive training and reload', () => {
  const net = starter().networks.numeric
  const input = [0, 1]
  const link = net.edges.find(edge => edge.to === 'o1')!
  const before = new Engine(net).inspect(input)
  applyEdit(net, { type: 'weight', id: link.id, value: 0.625 }, 32)
  const after = new Engine(net).inspect(input)
  const expectedChange = (0.625 - beforeWeight()) * before.activations[link.from]
  function beforeWeight() { return starter().networks.numeric.edges.find(edge => edge.id === link.id)!.weight }
  assert.ok(Math.abs(after.activations.o1 - before.activations.o1 - expectedChange) < 1e-5)
  applyEdit(net, { type: 'freeze', id: link.id }, 32)
  const runtime = new Engine(net)
  runtime.train(net.examples, 0.025)
  runtime.sync()
  assert.equal(link.weight, 0.625)
  applyEdit(net, { type: 'removeEdge', id: link.id }, 32)
  const resumed = new Engine(net)
  resumed.train(net.examples, 0.025)
  resumed.sync()
  const reloaded = JSON.parse(JSON.stringify(net))
  assert.ok(!reloaded.edges.some(edge => edge.id === link.id))
  assert.deepEqual(new Engine(reloaded).inspect(input), resumed.inspect(input))
})

test('rewiring uses stable IDs and rejects cycles, duplicate links, and port removal', () => {
  const brain = starter()
  const net = brain.networks.numeric
  assert.throws(() => applyEdit(net, { type: 'connect', from: 'o0', to: 'i0' }, 32))
  assert.throws(() => applyEdit(net, { type: 'removeNeuron', id: 'i0' }, 32))
  applyEdit(net, { type: 'addNeuron' }, 32)
  const added = net.neurons.at(-1)!
  applyEdit(net, { type: 'connect', from: 'i0', to: added.id }, 32)
  assert.throws(() => applyEdit(net, { type: 'connect', from: 'i0', to: added.id }, 32))
  assert.doesNotThrow(() => validateBrain(brain))
  net.neurons.unshift({ id: 'intruder', layer: undefined, bias: 0 } as never)
  assert.throws(() => validateBrain(brain))
})

test('larger capacities preserve starter predictions and calibration uses measured limits', () => {
  assert.equal(selectTier([{ tier: 128, inference: 2, batch: 68, bytes: 2000 }]), 32)
  assert.equal(selectTier([{ tier: 128, inference: 2, batch: 6, bytes: 2000 },
    { tier: 2048, inference: 2, batch: 3, bytes: 90 * 1024 * 1024 }]), 128)
  const brain = starter()
  const expanded = expandBrain(brain, 2048)
  for (const skill of ['numeric', 'drawing', 'agent'] as const) {
    const original = brain.networks[skill]
    const widened = expanded.networks[skill]
    const example = original.examples[0]
    assert.equal(countHidden(widened), 2048)
    assert.deepEqual(new Engine(widened).inspect(example.x).scores, new Engine(original).inspect(example.x).scores)
  }
})

test('a parameter checkpoint restores exact predictions and frozen weights', () => {
  const net = createXor(32)
  const initial = structuredClone(net)
  const trained = new Engine(net)
  trained.train(net.examples, 0.025)
  trained.sync()
  const checkpoint = restore(initial, pack(net))
  assert.equal(checkpoint.steps, 1)
  assert.deepEqual(new Engine(checkpoint).inspect([0, 1]), trained.inspect([0, 1]))
})

test('drawing examples teach a new label in isolation and the agent reaches unseen goals', () => {
  const brain = starter()
  const { drawing, agent } = brain.networks
  assert.ok(new Engine(drawing).evaluate(drawingExamples(90001, 36, true)).accuracy >= 0.85)
  const agentEngine = new Engine(agent)
  const runs = () => MAPS.map(map => simulate(agentEngine, map))
  const before = runs()
  assert.ok(before.filter(run => run.reached).length >= 2)
  applyEdit(drawing, { type: 'addLabel', label: 'Custom' }, 32)
  const x = Array.from({ length: 64 }, (_, i) => Number(i % 9 === 0))
  const drawingEngine = new Engine(drawing)
  for (let i = 0; i < 32; i++) drawingEngine.train([{ x, y: 3 }], 0.01)
  assert.equal(winner(drawingEngine.run(x)), 3)
  assert.deepEqual(runs(), before)
})

test('CSV import validates rows and keeps held-out examples separate', () => {
  const csv = parseCsv('\uFEFFx,y,label\r\n1,8,"first, one"\r\n2,4,"first, one"\r\n3,5,"last"\r\n4,9,"last"\r\n')
  const net = networkFromCsv(csv, [0, 1], 2, 32)
  assert.deepEqual(net.labels, ['first, one', 'last'])
  assert.equal(net.examples.filter(sample => sample.test).length, 2)
  assert.throws(() => parseCsv('x,label\n1,"open'))
  assert.throws(() => networkFromCsv(csv, [2], 1, 32), /finite numbers/)
})
