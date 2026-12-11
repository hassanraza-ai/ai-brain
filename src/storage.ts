import { SKILLS } from './brain.ts'
import type { NetworkLayouts } from './graphLayout.ts'
import type { Brain, Network, Skill, Tier } from './brain.ts'

export type Slot = { id: string; name: string; starter: string; capacity: Tier }
type Index = { active: string; slots: Slot[] }
type Parameters = { weights: Float32Array; biases: Float32Array; steps: number }

export function pack(net: Network): Parameters {
  return {
    weights: Float32Array.from(net.edges, link => link.weight),
    biases: Float32Array.from(net.neurons, node => node.bias),
    steps: net.steps,
  }
}

export function restore(net: Network, parameters?: Parameters) {
  if (!parameters || parameters.weights.length !== net.edges.length
    || parameters.biases.length !== net.neurons.length) return net
  net.edges.forEach((link, i) => { if (!link.frozen) link.weight = parameters.weights[i] })
  net.neurons.forEach((node, i) => { node.bias = parameters.biases[i] })
  net.steps = parameters.steps
  return net
}

export async function openStorage() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ai-brain-workshop', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('checkpoints')
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}

type Store = IDBObjectStore

function commit<T>(db: IDBDatabase, change: (store: Store, complete: (result: T) => void,
  abort: (error: Error) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('checkpoints', 'readwrite')
    let result: T
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(transaction.error ?? new Error('Checkpoint cancelled.'))
    change(transaction.objectStore('checkpoints'), value => { result = value }, error => {
      reject(error)
      transaction.abort()
    })
  })
}

export class CheckpointConflict extends Error {
  constructor() {
    super('Another tab saved changes to this brain. This tab will keep its copy in memory. Export it to preserve your changes.')
  }
}

function readMany(db: IDBDatabase, keys: string[]) {
  return new Promise<unknown[]>((resolve, reject) => {
    const transaction = db.transaction('checkpoints', 'readonly')
    const requests = keys.map(key => transaction.objectStore('checkpoints').get(key))
    transaction.oncomplete = () => resolve(requests.map(request => request.result))
    transaction.onabort = () => reject(transaction.error)
  })
}

const base = (id: string, skill: Skill) => id + '/' + skill
const params = (id: string, skill: Skill) => base(id, skill) + '/parameters'
const token = (id: string, skill: Skill) => base(id, skill) + '/token'
const layoutKey = (id: string) => id + '/layouts'

export type Revisions = Partial<Record<Skill, string>>

export async function readIndex(db: IDBDatabase) {
  return (await readMany(db, ['index']))[0] as Index | undefined
}

export async function readSlot(db: IDBDatabase, slot: Slot) {
  const [layouts, ...values] = await readMany(db, [
    layoutKey(slot.id),
    ...SKILLS.flatMap(skill => [base(slot.id, skill), params(slot.id, skill), token(slot.id, skill)]),
  ])
  const networks = Object.fromEntries(SKILLS.map((skill, index) => [skill,
    restore(values[index * 3] as Network, values[index * 3 + 1] as Parameters),
  ])) as Brain['networks']
  const revisions: Revisions = {}
  SKILLS.forEach((skill, index) => { revisions[skill] = values[index * 3 + 2] as string | undefined })
  const brain: Brain = { format: 1, starter: slot.starter, capacity: slot.capacity, networks }
  if (layouts) brain.layouts = layouts as NetworkLayouts
  return { brain, revisions }
}

export function activateSlot(db: IDBDatabase, slot: Slot, brain?: Brain) {
  return commit<Index>(db, (store, complete) => {
    const request = store.get('index')
    request.onsuccess = () => {
      const previous = request.result as Index | undefined
      const slots = previous?.slots ?? []
      const index = { active: slot.id, slots: slots.some(item => item.id === slot.id) ? slots : [...slots, slot] }
      if (brain) {
        for (const skill of SKILLS) store.put(brain.networks[skill], base(slot.id, skill))
        if (brain.layouts) store.put(brain.layouts, layoutKey(slot.id))
      }
      store.put(index, 'index')
      complete(index)
    }
  })
}

export type Checkpoint = { network: Network } | { parameters: Parameters }

export function saveCheckpoint(db: IDBDatabase, id: string, skill: Skill, checkpoint: Checkpoint,
  previous: string | undefined) {
  return commit<string>(db, (store, complete, abort) => {
    const key = token(id, skill)
    const request = store.get(key)
    request.onsuccess = () => {
      if (request.result !== previous) { abort(new CheckpointConflict()); return }
      const next = crypto.randomUUID()
      if ('network' in checkpoint) store.put(checkpoint.network, base(id, skill))
      store.put('parameters' in checkpoint ? checkpoint.parameters : null, params(id, skill))
      store.put(next, key)
      complete(next)
    }
  })
}
