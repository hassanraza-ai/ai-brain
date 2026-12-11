import { createNetwork, Engine, ENGINE_BUDGET, estimateBytes, TIERS } from './brain.ts'
import type { Tier } from './brain.ts'

export type Measurement = { tier: Tier; inference: number; batch: number; bytes: number }

export function selectTier(results: Measurement[]) {
  return TIERS.reduce<Tier>((chosen, tier) => {
    const result = results.find(entry => entry.tier === tier)
    return result && result.inference <= 16 && result.batch <= 50 && result.bytes <= ENGINE_BUDGET ? tier : chosen
  }, 32)
}

export const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0))

export async function calibrate(cancelled: () => boolean, onTier: (tier: Tier) => void) {
  const results: Measurement[] = []
  const inputs = Array.from({ length: 64 }, (_, i) => 'Pixel ' + (i + 1))
  const labels = Array.from({ length: 16 }, (_, i) => 'Label ' + (i + 1))
  const samples = Array.from({ length: 8 }, (_, y) => ({ x: inputs.map((_, i) => ((i + y) % 17) / 17), y }))
  // The widest supported input and label counts also exercise the maximum starter fan-out.
  for (const tier of TIERS) {
    onTier(tier)
    await yieldTask()
    if (cancelled()) return { tier: 32 as const, results: [] }
    const network = createNetwork(inputs, labels, tier, 153)
    const bytes = estimateBytes(tier, network.edges.length)
    if (bytes > ENGINE_BUDGET) break
    const engine = new Engine(network)
    engine.train(samples, 0.001)
    const inference: number[] = []
    const batch: number[] = []
    for (let attempt = 0; attempt < 5; attempt++) {
      await yieldTask()
      if (cancelled()) return { tier: 32 as const, results: [] }
      let start = performance.now()
      for (let i = 0; i < 12; i++) engine.run(samples[i % 8].x)
      inference.push((performance.now() - start) / 12)
      start = performance.now()
      engine.train(samples, 0.001)
      batch.push(performance.now() - start)
    }
    results.push({ tier, bytes, inference: inference.sort((a, b) => a - b)[2], batch: batch.sort((a, b) => a - b)[2] })
  }
  return { tier: selectTier(results), results }
}
