import { SKILLS, withBrainLayouts } from './brain.ts'
import type { Brain, Network } from './brain.ts'

function withoutExamples(net: Network): Network {
  return {
    inputs: [...net.inputs],
    labels: [...net.labels],
    neurons: net.neurons.map(({ id, layer, bias }) => ({ id, layer, bias })),
    edges: net.edges.map(({ id, from, to, weight, frozen }) => ({ id, from, to, weight, frozen })),
    examples: [],
    steps: net.steps,
    ...(net.normalization && { normalization: net.normalization.map(({ center, scale }) => ({ center, scale })) }),
  }
}

export function librarySnapshot(brain: Brain): Brain {
  return withBrainLayouts({
    format: brain.format,
    starter: 'Public library',
    capacity: brain.capacity,
    networks: Object.fromEntries(SKILLS.map(skill => [skill, withoutExamples(brain.networks[skill])])) as Brain['networks'],
  }, brain.layouts)
}

export function libraryFilename(title: string) {
  const slug = title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72).replace(/-$/, '')
  return slug ? slug + '.brain.json' : ''
}

export const validLibraryFile = (name: string) => /^[a-z0-9]+(?:-[a-z0-9]+)*\.brain\.json$/.test(name)
  && name.length <= 83
