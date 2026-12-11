import {
  applyEdit, canRun, Engine, expandBrain, MAX_SAMPLES, rng, SKILLS, TIERS, validateBrain, validateSample, withBrainLayouts,
} from './brain.ts'
import type { Brain, Network, Sample, Skill, Tier } from './brain.ts'
import { calibrate, yieldTask } from './calibration.ts'
import type { Command, Event, Reply, Training } from './protocol.ts'
import { activateSlot, CheckpointConflict, openStorage, pack, readIndex, readSlot, saveCheckpoint } from './storage.ts'
import type { Revisions, Slot } from './storage.ts'
import { createTutorialAgent, createXor, networkFromCsv, simulate } from './tasks.ts'

let db: IDBDatabase | undefined
let starter: Brain
let brain: Brain
let capacity: Tier = 32
let deviceLimit: Tier = 32
let active: Slot
let slots: Slot[] = []
let storageError = false
let persistence = Promise.resolve()
let revisions: Revisions = {}
const conflicts = new Set<string>()
let calibrationRunning = false
let cancelled = false
let training: Training | undefined
let stopTraining = false
let trainDone: Promise<void> | undefined
let engineCache: Partial<Record<Skill, Engine>> = {}
let undo: Record<Skill, Network[]> = { drawing: [], numeric: [], agent: [] }
const sessionBrains = new Map<string, Brain>()
const emit = (message: Event | Reply) => self.postMessage(message)

function publish() {
  emit({ event: 'view', view: { brain, active, slots, capacity, canRun: canRun(brain, deviceLimit),
    undo: { drawing: !!undo.drawing.length, numeric: !!undo.numeric.length, agent: !!undo.agent.length },
    saved: !!db && !storageError && !conflicts.has(active.id) } })
}

function persist(action: (database: IDBDatabase) => Promise<void>, id = active.id) {
  const pending = persistence.then(async () => {
    if (!db || conflicts.has(id)) return
    try {
      await action(db)
      storageError = false
    } catch (error) {
      sessionBrains.set(active.id, brain)
      if (error instanceof CheckpointConflict) {
        conflicts.add(id)
        emit({ event: 'notice', message: error.message })
      } else {
        if (!storageError) emit({ event: 'notice', message: 'Local saving failed. Export this brain to keep your changes.' })
        storageError = true
      }
    }
  })
  persistence = pending
  return pending
}

function checkpoint(skill: Skill, net: Network, structure: boolean) {
  const id = active.id
  if (!db || conflicts.has(id)) return Promise.resolve()
  const snapshot = structure ? { network: structuredClone(net) } : { parameters: pack(net) }
  return persist(async database => {
    revisions[skill] = await saveCheckpoint(database, id, skill, snapshot, revisions[skill])
  }, id)
}

function adopt(model: Brain, slot: Slot, tokens: Revisions = {}) {
  brain = model
  active = slot
  engineCache = {}
  undo = { drawing: [], numeric: [], agent: [] }
  revisions = tokens
  if (!db) sessionBrains.set(slot.id, model)
}

async function createSlot(model: Brain, name: string) {
  const slot = { id: crypto.randomUUID(), name, starter: model.starter, capacity: model.capacity }
  slots = [...slots, slot]
  adopt(model, slot)
  await persist(async database => { slots = (await activateSlot(database, slot, model)).slots })
  publish()
  return slot
}

async function measure() {
  if (calibrationRunning) throw new Error('Calibration is already running.')
  calibrationRunning = true
  cancelled = false
  try {
    const result = await calibrate(() => cancelled, tier => emit({ event: 'calibrating', tier }))
    deviceLimit = capacity = result.tier
    emit({ event: 'calibrated', ...result })
  } finally {
    calibrationRunning = false
  }
}

function requireRuntime() {
  if (!brain || !canRun(brain, deviceLimit)) throw new Error('This brain exceeds the device limit. Create a smaller brain to run it here.')
}

function engine(skill: Skill) {
  return engineCache[skill] ??= new Engine(brain.networks[skill])
}

async function haltTraining() {
  stopTraining = true
  await trainDone
}

function remember(skill: Skill) {
  const { neurons, edges, labels, inputs, normalization, steps, examples } = brain.networks[skill]
  undo[skill].push({ inputs, labels: [...labels], normalization, steps, examples, neurons: structuredClone(neurons), edges: structuredClone(edges) })
  if (undo[skill].length > 5) undo[skill].shift()
}

async function saveChanged(skill: Skill) {
  delete engineCache[skill]
  await checkpoint(skill, brain.networks[skill], true)
  publish()
}

function holdout(net: Network) {
  const test = net.examples.filter(sample => sample.test)
  return (test.length ? test : net.examples).slice(0, 192)
}

async function train(skill: Skill, total: number, focus?: Sample) {
  if (training?.running) throw new Error('Pause the current training session first.')
  const initial = brain.networks[skill]
  if (!initial.examples.some(sample => !sample.test)) throw new Error('Add a training example first.')
  if (focus) validateSample(initial, focus)
  const baseline = holdout(initial)
  const before = engine(skill).evaluate(baseline)
  const random = rng(initial.steps + 572)
  const state: Training = { skill, total, step: 0, before, after: before, running: true }
  training = state
  stopTraining = false
  emit({ event: 'training', training: state })
  let lastReport = performance.now()
  try {
    for (let step = 0; step < total && !stopTraining; step++) {
      const net = brain.networks[skill]
      const runtime = engine(skill)
      const samples = net.examples.filter(sample => !sample.test)
      if (!samples.length) break
      const batch = Array.from({ length: 8 }, (_, index) => focus && index < 4 && focus.y < net.labels.length
        ? focus : samples[Math.floor(random() * samples.length)])
      runtime.train(batch, focus ? 0.018 : 0.012)
      runtime.sync()
      state.step = step + 1
      await checkpoint(skill, net, false)
      if (step === 0 || performance.now() - lastReport > 240) {
        state.after = engine(skill).evaluate(baseline.filter(sample => sample.x.length === brain.networks[skill].inputs.length
          && sample.y < brain.networks[skill].labels.length))
        emit({ event: 'training', training: state })
        publish()
        lastReport = performance.now()
      }
      await yieldTask()
    }
  } finally {
    state.running = false
    const net = brain.networks[skill]
    state.after = engine(skill).evaluate(baseline.filter(sample => sample.x.length === net.inputs.length && sample.y < net.labels.length))
    emit({ event: 'training', training: state })
    publish()
  }
}

async function handle(cmd: Command): Promise<unknown> {
  if (cmd.type === 'cancelCalibration') { cancelled = true; return }
  if (cmd.type === 'stop') { stopTraining = true; return }
  if (cmd.type === 'init') {
    const response = await fetch(cmd.starterUrl)
    if (!response.ok) throw new Error('Could not load the curated starter.')
    starter = validateBrain(await response.json())
    try { db = await openStorage() } catch { storageError = true }
    if (cmd.cached && TIERS.includes(cmd.cached)) deviceLimit = capacity = cmd.cached
    else await measure()
    const index = db ? await readIndex(db) : undefined
    const slot = index?.slots.find(item => item.id === index.active)
    if (slot && index && db) {
      slots = index.slots
      try {
        const stored = await readSlot(db, slot)
        adopt(validateBrain(stored.brain), slot, stored.revisions)
        publish()
        return
      } catch {
        emit({ event: 'notice', message: 'The previous checkpoint could not be opened. It is still listed under Saved brains.' })
      }
    }
    await createSlot(expandBrain(starter, capacity), 'My brain')
    return
  }
  if (cmd.type === 'calibrate') { await haltTraining(); await measure(); publish(); return }
  if (cmd.type === 'tutorial') {
    await haltTraining()
    const practice = expandBrain(starter, 32)
    if (cmd.skill === 'agent') {
      practice.networks.agent = createTutorialAgent()
      return createSlot(practice, 'Agent tutorial practice')
    }
    if (cmd.skill === 'numeric') {
      practice.networks.numeric = { ...createXor(32), examples: [] }
      return createSlot(practice, 'Numeric tutorial practice')
    }
    return createSlot(practice, 'Tutorial practice')
  }
  if (cmd.type === 'new') {
    if (!TIERS.includes(cmd.capacity) || cmd.capacity > capacity) throw new Error('Choose a supported capacity.')
    await haltTraining()
    return createSlot(expandBrain(starter, cmd.capacity), 'Starter ' + starter.starter)
  }
  if (cmd.type === 'open') {
    await haltTraining()
    const slot = slots.find(item => item.id === cmd.id)
    if (!slot) throw new Error('This saved brain is unavailable.')
    const sessionModel = sessionBrains.get(slot.id)
    if (sessionModel) adopt(sessionModel, slot)
    else if (db) {
      const stored = await readSlot(db, slot)
      adopt(validateBrain(stored.brain), slot, stored.revisions)
    } else throw new Error('This saved brain is unavailable.')
    await persist(async database => { slots = (await activateSlot(database, slot)).slots })
    publish()
    return
  }
  if (cmd.type === 'import') {
    const model = validateBrain(cmd.data)
    await haltTraining()
    return createSlot(model, cmd.name.slice(0, 80) || 'Imported brain')
  }
  if (cmd.type === 'saveCopy') {
    const name = cmd.name.trim()
    if (!name || name.length > 80) throw new Error('Use a name between 1 and 80 characters.')
    await haltTraining()
    await createSlot(structuredClone(withBrainLayouts(brain, cmd.layouts ?? brain.layouts)), name)
    return
  }
  if (cmd.type === 'export') return withBrainLayouts(brain, cmd.layouts ?? brain.layouts)
  requireRuntime()
  if (cmd.type === 'simulate') return simulate(engine('agent'), cmd.grid)
  const skill = cmd.skill
  if (!SKILLS.includes(skill)) throw new Error('Choose a valid skill.')
  const net = brain.networks[skill]
  if (cmd.type === 'predict') {
    validateSample(net, { x: cmd.input, y: 0 })
    return engine(skill).inspect(cmd.input)
  }
  if (cmd.type === 'train') {
    if (trainDone) throw new Error('Pause the current training session first.')
    trainDone = train(skill, Math.max(1, Math.min(500, Math.floor(cmd.batches))), cmd.focus)
    try { await trainDone } finally { trainDone = undefined }
    return
  }
  if (cmd.type === 'edit') {
    if (skill === 'agent' && cmd.edit.type === 'addLabel') throw new Error('The agent uses four movement commands.')
    remember(skill)
    try { applyEdit(net, cmd.edit, brain.capacity) } catch (error) { undo[skill].pop(); throw error }
  }
  if (cmd.type === 'undo') {
    const previous = undo[skill].pop()
    if (!previous) return
    // Retain samples gathered since the edit unless their ports disappeared.
    if (net.inputs === previous.inputs) previous.examples = net.examples.filter(sample => sample.y < previous.labels.length)
    brain.networks[skill] = previous
  }
  if (cmd.type === 'sample' || cmd.type === 'replaceExamples') {
    const previous = cmd.type === 'sample' ? net.examples : []
    const examples = cmd.type === 'sample' ? [cmd.sample] : cmd.examples
    if (previous.length + examples.length > MAX_SAMPLES) throw new Error('This skill supports up to 4,000 examples.')
    for (const sample of examples) validateSample(net, sample)
    net.examples = [...previous, ...examples]
  }
  if (cmd.type === 'csv' || cmd.type === 'xor') {
    await haltTraining()
    const next = cmd.type === 'csv' ? networkFromCsv(cmd.csv, cmd.columns, cmd.target, brain.capacity)
      : createXor(brain.capacity)
    remember(skill)
    brain.networks[skill] = next
  }
  await saveChanged(skill)
  if (cmd.type === 'edit' && cmd.edit.type === 'addNeuron') return net.neurons.at(-1)?.id
}

let edits = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<{ id: number; command: Command }>) => {
  const { id, command } = data
  const run = async () => {
    try { emit({ id, data: await handle(command) }) }
    catch (error) { emit({ id, error: error instanceof Error ? error.message : 'The brain could not complete this action.' }) }
  }
  if (['cancelCalibration', 'stop', 'train', 'predict', 'simulate'].includes(command.type)) void run()
  else edits = edits.then(run)
}
