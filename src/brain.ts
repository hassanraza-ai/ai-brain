import { GRAPH_PAGE_SIZE, initialViewport, parseLayout } from './graphLayout.ts'
import type { NetworkLayouts } from './graphLayout.ts'

export const SKILLS = ['drawing', 'numeric', 'agent'] as const
export type Skill = typeof SKILLS[number]
export const TIERS = [32, 128, 512, 2048] as const
export type Tier = typeof TIERS[number]
export const MAX_INPUTS = 64
export const MAX_LABELS = 16
export const MAX_SAMPLES = 4000
export const FILE_LIMIT = 48 * 1024 * 1024
export const ENGINE_BUDGET = 64 * 1024 * 1024
export const PARAM_LIMIT = 16
export const DEFAULT_CONNECTION_WEIGHT = 0.25

export type Neuron = { id: string; layer: 0 | 1 | 2; bias: number }
export type Edge = { id: string; from: string; to: string; weight: number; frozen: boolean }
export type Sample = { x: number[]; y: number; test?: boolean }
export type Normalization = { center: number; scale: number }
export type Network = {
  inputs: string[]
  labels: string[]
  neurons: Neuron[]
  edges: Edge[]
  examples: Sample[]
  normalization?: Normalization[]
  steps: number
}
export type Brain = {
  format: 1
  starter: string
  capacity: Tier
  networks: Record<Skill, Network>
  layouts?: NetworkLayouts
}
export type Prediction = { scores: number[]; activations: Record<string, number> }
export type Metrics = { accuracy: number; loss: number; count: number }
export type Edit =
  | { type: 'weight'; id: string; value: number }
  | { type: 'freeze'; id: string }
  | { type: 'removeEdge'; id: string }
  | { type: 'connect'; from: string; to: string }
  | { type: 'addNeuron' }
  | { type: 'removeNeuron'; id: string }
  | { type: 'addLabel'; label: string }

export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function countHidden(net: Network) {
  return net.neurons.filter(node => node.layer === 1).length
}

export function hiddenLimit(tier: Tier) {
  return tier + Math.max(8, tier / 16)
}

export function limits(tier: Tier) {
  return hiddenLimit(tier) * (16 + MAX_LABELS) + MAX_INPUTS * MAX_LABELS
}

export function estimateBytes(hidden: number, edges: number, inputs = MAX_INPUTS, examples = MAX_SAMPLES) {
  return (hidden + inputs + MAX_LABELS) * 240 + edges * 240 + examples * (inputs * 8 + 96)
}

export function canRun(brain: Brain, capacity: Tier) {
  return SKILLS.every(skill => {
    const net = brain.networks[skill]
    return countHidden(net) <= hiddenLimit(capacity) && net.edges.length <= limits(capacity)
      && estimateBytes(countHidden(net), net.edges.length, net.inputs.length, net.examples.length) <= ENGINE_BUDGET
  })
}

export function edgeId(from: string, to: string) {
  return from + '>' + to
}

function edge(from: string, to: string, weight: number): Edge {
  return { id: edgeId(from, to), from, to, weight, frozen: false }
}

export function addCapacity(net: Network, capacity: Tier, seed: number, silent: boolean) {
  const random = rng(seed)
  const existing = new Set(net.neurons.map(node => node.id))
  for (let remaining = capacity - countHidden(net), index = 0; remaining > 0; index++) {
    const id = 'h' + index
    if (existing.has(id)) continue
    net.neurons.push({ id, layer: 1, bias: random() * 0.24 - 0.12 })
    const ports = net.inputs.map((_, port) => 'i' + port)
    const fanIn = Math.min(16, ports.length)
    for (let port = 0; port < fanIn; port++) {
      const chosen = port + Math.floor(random() * (ports.length - port))
      ;[ports[port], ports[chosen]] = [ports[chosen], ports[port]]
      net.edges.push(edge(ports[port], id, (random() * 2 - 1) / Math.sqrt(fanIn)))
    }
    for (let port = 0; port < net.labels.length; port++) {
      net.edges.push(edge(id, 'o' + port, silent ? 0 : random() * 0.36 - 0.18))
    }
    remaining--
  }
}

export function createNetwork(inputs: string[], labels: string[], capacity: Tier, seed: number): Network {
  const net: Network = {
    inputs, labels, edges: [], examples: [], steps: 0,
    neurons: [
      ...inputs.map((_, index): Neuron => ({ id: 'i' + index, layer: 0, bias: 0 })),
      ...labels.map((_, index): Neuron => ({ id: 'o' + index, layer: 2, bias: 0 })),
    ],
  }
  addCapacity(net, capacity, seed, false)
  return net
}

export function expandBrain(starter: Brain, capacity: Tier): Brain {
  const brain = structuredClone(starter)
  brain.capacity = capacity
  SKILLS.forEach((skill, index) => addCapacity(brain.networks[skill], capacity, 5029 + index, true))
  return brain
}

export function validateBrain(data: unknown): Brain {
  const brain = data as Brain
  if (!brain || brain.format !== 1 || typeof brain.starter !== 'string' || brain.starter.length > 80
    || !TIERS.includes(brain.capacity) || !brain.networks) throw new Error('Unsupported brain file.')
  for (const skill of SKILLS) validateNetwork(brain.networks[skill], skill, brain.capacity)
  return withBrainLayouts(brain, brain.layouts)
}

export function withBrainLayouts(brain: Brain, layouts: unknown): Brain {
  const result: NetworkLayouts = {}
  for (const skill of SKILLS) {
    const candidate = (layouts as NetworkLayouts | undefined)?.[skill]
    if (!candidate) continue
    const neurons = brain.networks[skill].neurons
    const layout = parseLayout(candidate, new Set(neurons.map(node => node.id)))
    if (layout.focus && layout.focus.page > 0
      && layout.focus.page * GRAPH_PAGE_SIZE >= neurons.filter(node => node.layer === layout.focus?.layer).length) {
      delete layout.focus
    }
    const { viewport, nodes, focus } = layout
    if (focus?.page || (focus && focus.layer !== 1) || Object.keys(nodes).length
      || viewport.x !== initialViewport.x || viewport.y !== initialViewport.y || viewport.zoom !== initialViewport.zoom) {
      result[skill] = layout
    }
  }
  const model = { ...brain }
  if (Object.keys(result).length) model.layouts = result
  else delete model.layouts
  return model
}

const names = (value: unknown, min: number, max: number): value is string[] =>
  Array.isArray(value) && value.length >= min && value.length <= max
  && value.every(name => typeof name === 'string' && name.trim().length > 0 && name.length <= 80)
  && new Set(value).size === value.length

export function validateNetwork(net: Network, skill: Skill, capacity: Tier) {
  if (!net || !names(net.inputs, 1, MAX_INPUTS) || !names(net.labels, 2, MAX_LABELS)
    || !Array.isArray(net.neurons) || net.neurons.length > net.inputs.length + net.labels.length + hiddenLimit(capacity)
    || !Array.isArray(net.edges) || net.edges.length > limits(capacity)
    || !Array.isArray(net.examples) || net.examples.length > MAX_SAMPLES
    || !Number.isSafeInteger(net.steps) || net.steps < 0) throw new Error('Invalid network size or metadata.')
  if ((skill === 'drawing' && net.inputs.length !== 64)
    || (skill === 'agent' && (net.inputs.length !== 10 || net.labels.join('|') !== 'Up|Right|Down|Left'))) {
    throw new Error('The skill has incompatible input or output ports.')
  }
  const required = new Map<string, 0 | 2>()
  net.inputs.forEach((_, index) => required.set('i' + index, 0))
  net.labels.forEach((_, index) => required.set('o' + index, 2))
  const layers = new Map<string, number>()
  for (const node of net.neurons) {
    if (!node || typeof node.id !== 'string' || !validParameter(node.bias) || layers.has(node.id)
      || (node.layer === 1 ? !/^h[0-9a-z-]{1,50}$/.test(node.id) : (node.layer !== 0 && node.layer !== 2) || required.get(node.id) !== node.layer)) {
      throw new Error('Invalid neuron.')
    }
    layers.set(node.id, node.layer)
  }
  if ([...required.keys()].some(id => !layers.has(id))) throw new Error('A required port is missing.')
  if (countHidden(net) > hiddenLimit(capacity)) throw new Error('Too many hidden neurons.')
  const connections = new Set<string>()
  for (const link of net.edges) {
    if (!link || !layers.has(link.from) || !layers.has(link.to)
      || layers.get(link.from)! >= layers.get(link.to)! || link.id !== edgeId(link.from, link.to)
      || connections.has(link.id) || !validParameter(link.weight) || typeof link.frozen !== 'boolean') {
      throw new Error('Invalid or duplicate forward connection.')
    }
    connections.add(link.id)
  }
  if (net.normalization !== undefined && (skill !== 'numeric' || !Array.isArray(net.normalization)
    || net.normalization.length !== net.inputs.length
    || net.normalization.some(value => !value || !Number.isFinite(value.center)
      || !Number.isFinite(value.scale) || value.scale <= 0))) throw new Error('Invalid numeric preprocessing.')
  for (const sample of net.examples) validateSample(net, sample)
}

export function validateSample(net: Network, sample: Sample) {
  if (!sample || !Array.isArray(sample.x) || sample.x.length !== net.inputs.length
    || !sample.x.every(value => Number.isFinite(value) && Math.abs(value) <= 8)
    || !Number.isInteger(sample.y) || sample.y < 0 || sample.y >= net.labels.length
    || (sample.test !== undefined && typeof sample.test !== 'boolean')) throw new Error('Invalid training example.')
}

const validParameter = (value: number) => Number.isFinite(value) && Math.abs(value) <= PARAM_LIMIT

export function applyEdit(net: Network, edit: Edit, tier: Tier) {
  const link = 'id' in edit ? net.edges.find(item => item.id === edit.id) : undefined
  switch (edit.type) {
    case 'weight':
      if (!link || !validParameter(edit.value)) throw new Error('Enter a weight between −16 and +16.')
      link.weight = edit.value
      break
    case 'freeze':
      if (!link) throw new Error('Select a connection.')
      link.frozen = !link.frozen
      break
    case 'removeEdge':
      if (!link) throw new Error('Select a connection.')
      net.edges = net.edges.filter(item => item !== link)
      break
    case 'connect': {
      const from = net.neurons.find(node => node.id === edit.from)
      const to = net.neurons.find(node => node.id === edit.to)
      if (!from || !to || from.layer >= to.layer) throw new Error('Connections must advance toward the outputs.')
      const connection = edge(from.id, to.id, DEFAULT_CONNECTION_WEIGHT)
      if (net.edges.some(item => item.id === connection.id)) throw new Error('These neurons are already connected.')
      if (net.edges.length >= limits(tier)) throw new Error('This brain has reached its connection limit.')
      net.edges.push(connection)
      break
    }
    case 'addNeuron':
      if (countHidden(net) >= hiddenLimit(tier)) throw new Error('This brain has reached its hidden neuron capacity.')
      net.neurons.push({ id: 'h' + crypto.randomUUID(), layer: 1, bias: 0 })
      break
    case 'removeNeuron':
      if (!net.neurons.some(node => node.id === edit.id && node.layer === 1)) throw new Error('Select a hidden neuron.')
      net.neurons = net.neurons.filter(node => node.id !== edit.id)
      net.edges = net.edges.filter(item => item.from !== edit.id && item.to !== edit.id)
      break
    case 'addLabel': {
      const label = edit.label.trim()
      if (!label || label.length > 80 || net.labels.some(name => name.toLowerCase() === label.toLowerCase())
        || net.labels.length >= MAX_LABELS) throw new Error('Use a unique label. Each network supports up to 16 labels.')
      const id = 'o' + net.labels.length
      const hidden = net.neurons.filter(node => node.layer === 1)
      if (net.edges.length + hidden.length > limits(tier)) throw new Error('This brain has reached its connection limit.')
      net.labels.push(label)
      net.neurons.push({ id, layer: 2, bias: -2 })
      for (const node of hidden) net.edges.push(edge(node.id, id, 0))
      break
    }
  }
}

export class Engine {
  readonly outputs: number[]
  readonly nodes: Neuron[]
  private readonly edges: Edge[]
  private readonly weights: Float32Array
  private readonly biases: Float32Array
  private readonly source: Uint32Array
  private readonly destination: Uint32Array
  private readonly offsets: Uint32Array
  private readonly frozen: Uint8Array
  private readonly activation: Float32Array
  private readonly delta: Float32Array
  private readonly weightGradient: Float32Array
  private readonly biasGradient: Float32Array
  private readonly weightMoment: Float32Array
  private readonly weightVariance: Float32Array
  private readonly biasMoment: Float32Array
  private readonly biasVariance: Float32Array
  private readonly scores: Float32Array
  private iteration = 0

  readonly net: Network

  constructor(net: Network) {
    this.net = net
    this.nodes = [...net.neurons].sort((a, b) => a.layer - b.layer
      || (a.layer === 1 ? 0 : Number(a.id.slice(1)) - Number(b.id.slice(1))))
    const indexes = new Map(this.nodes.map((node, index) => [node.id, index]))
    this.outputs = net.labels.map((_, index) => indexes.get('o' + index)!)
    this.edges = [...net.edges].sort((a, b) => indexes.get(a.to)! - indexes.get(b.to)!)
    this.weights = Float32Array.from(this.edges, link => link.weight)
    this.biases = Float32Array.from(this.nodes, node => node.bias)
    this.source = Uint32Array.from(this.edges, link => indexes.get(link.from)!)
    this.destination = Uint32Array.from(this.edges, link => indexes.get(link.to)!)
    this.frozen = Uint8Array.from(this.edges, link => Number(link.frozen))
    this.offsets = new Uint32Array(this.nodes.length + 1)
    for (const node of this.destination) this.offsets[node + 1]++
    for (let i = 1; i < this.offsets.length; i++) this.offsets[i] += this.offsets[i - 1]
    this.activation = new Float32Array(this.nodes.length)
    this.delta = new Float32Array(this.nodes.length)
    this.weightGradient = new Float32Array(this.edges.length)
    this.biasGradient = new Float32Array(this.nodes.length)
    this.weightMoment = new Float32Array(this.edges.length)
    this.weightVariance = new Float32Array(this.edges.length)
    this.biasMoment = new Float32Array(this.nodes.length)
    this.biasVariance = new Float32Array(this.nodes.length)
    this.scores = new Float32Array(this.outputs.length)
  }

  run(input: number[]) {
    this.activation.set(input)
    for (let i = input.length; i < this.nodes.length; i++) {
      let sum = this.biases[i]
      for (let j = this.offsets[i]; j < this.offsets[i + 1]; j++) sum += this.weights[j] * this.activation[this.source[j]]
      this.activation[i] = this.nodes[i].layer === 1 ? Math.tanh(sum) : sum
    }
    let max = -Infinity
    for (const i of this.outputs) max = Math.max(max, this.activation[i])
    let total = 0
    this.outputs.forEach((node, index) => { total += this.scores[index] = Math.exp(this.activation[node] - max) })
    for (let i = 0; i < this.scores.length; i++) this.scores[i] /= total
    return this.scores
  }

  inspect(input: number[]): Prediction {
    return {
      scores: Array.from(this.run(input)),
      activations: Object.fromEntries(this.nodes.map((node, index) => [node.id, this.activation[index]])),
    }
  }

  train(samples: Sample[], rate: number) {
    if (!samples.length) return
    this.weightGradient.fill(0)
    this.biasGradient.fill(0)
    for (const sample of samples) {
      const scores = this.run(sample.x)
      this.delta.fill(0)
      this.outputs.forEach((node, index) => { this.delta[node] = scores[index] - Number(index === sample.y) })
      for (let i = this.nodes.length - 1; i >= this.net.inputs.length; i--) {
        const delta = this.nodes[i].layer === 1 ? this.delta[i] * (1 - this.activation[i] ** 2) : this.delta[i]
        this.biasGradient[i] += delta
        for (let j = this.offsets[i]; j < this.offsets[i + 1]; j++) {
          this.weightGradient[j] += delta * this.activation[this.source[j]]
          this.delta[this.source[j]] += delta * this.weights[j]
        }
      }
    }
    this.iteration++
    const first = 1 - 0.9 ** this.iteration
    const second = 1 - 0.999 ** this.iteration
    const update = (values: Float32Array, gradients: Float32Array, moment: Float32Array,
      variance: Float32Array, start: number, frozen?: Uint8Array) => {
      for (let i = start; i < values.length; i++) {
        if (frozen?.[i]) continue
        const gradient = gradients[i] / samples.length
        moment[i] = 0.9 * moment[i] + 0.1 * gradient
        variance[i] = 0.999 * variance[i] + 0.001 * gradient * gradient
        const next = values[i] - rate * (moment[i] / first) / (Math.sqrt(variance[i] / second) + 1e-8)
        values[i] = Math.max(-PARAM_LIMIT, Math.min(PARAM_LIMIT, next))
      }
    }
    update(this.weights, this.weightGradient, this.weightMoment, this.weightVariance, 0, this.frozen)
    update(this.biases, this.biasGradient, this.biasMoment, this.biasVariance, this.net.inputs.length)
    this.net.steps++
  }

  sync() {
    this.edges.forEach((link, index) => { if (!link.frozen) link.weight = this.weights[index] })
    this.nodes.forEach((node, index) => { node.bias = this.biases[index] })
  }

  evaluate(examples: Sample[]): Metrics {
    let loss = 0
    let correct = 0
    for (const sample of examples) {
      const scores = this.run(sample.x)
      correct += Number(winner(scores) === sample.y)
      loss -= Math.log(Math.max(1e-8, scores[sample.y]))
    }
    return { accuracy: correct / (examples.length || 1), loss: loss / (examples.length || 1), count: examples.length }
  }
}

export function winner(scores: ArrayLike<number>) {
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i
  return best
}
