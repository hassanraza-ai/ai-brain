import { SKILLS } from './brain.ts'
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

export function write(db: IDBDatabase, values: [string, unknown][]) {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('checkpoints', 'readwrite')
    for (const [key, value] of values) transaction.objectStore('checkpoints').put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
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

export async function readIndex(db: IDBDatabase) {
  return (await readMany(db, ['index']))[0] as Index | undefined
}

export async function readSlot(db: IDBDatabase, slot: Slot): Promise<Brain> {
  const values = await readMany(db, SKILLS.flatMap(skill => [base(slot.id, skill), params(slot.id, skill)]))
  const networks = Object.fromEntries(SKILLS.map((skill, index) => [skill,
    restore(values[index * 2] as Network, values[index * 2 + 1] as Parameters),
  ])) as Brain['networks']
  return { format: 1, starter: slot.starter, capacity: slot.capacity, networks }
}

export function saveSlot(db: IDBDatabase, index: Index, brain: Brain) {
  return write(db, [['index', index], ...SKILLS.flatMap((skill): [string, unknown][] => [
    [base(index.active, skill), brain.networks[skill]], [params(index.active, skill), null],
  ])])
}

export function saveNetwork(db: IDBDatabase, id: string, skill: Skill, net: Network) {
  return write(db, [[base(id, skill), net], [params(id, skill), null]])
}

export function saveParameters(db: IDBDatabase, id: string, skill: Skill, net: Network) {
  return write(db, [[params(id, skill), pack(net)]])
}
