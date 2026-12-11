import type { NetworkLayouts } from './graphLayout.ts'
import type { Brain, Edit, Metrics, Prediction, Sample, Skill, Tier } from './brain.ts'
import type { Measurement } from './calibration.ts'
import type { Slot } from './storage.ts'
import type { Grid, Run, Csv } from './tasks.ts'

export type Command =
  | { type: 'init'; starterUrl: string; cached?: Tier }
  | { type: 'calibrate' }
  | { type: 'cancelCalibration' }
  | { type: 'new'; capacity: Tier }
  | { type: 'tutorial'; skill: Skill }
  | { type: 'open'; id: string }
  | { type: 'import'; data: unknown; name: string }
  | { type: 'export'; layouts?: NetworkLayouts }
  | { type: 'saveCopy'; name: string; layouts?: NetworkLayouts }
  | { type: 'predict'; skill: Skill; input: number[] }
  | { type: 'simulate'; grid: Grid }
  | { type: 'edit'; skill: Skill; edit: Edit }
  | { type: 'undo'; skill: Skill }
  | { type: 'sample'; skill: Skill; sample: Sample }
  | { type: 'replaceExamples'; skill: Skill; examples: Sample[] }
  | { type: 'train'; skill: Skill; batches: number; focus?: Sample }
  | { type: 'stop' }
  | { type: 'xor'; skill: 'numeric' }
  | { type: 'csv'; skill: 'numeric'; csv: Csv; columns: number[]; target: number }

export type View = {
  brain: Brain
  active: Slot
  slots: Slot[]
  capacity: Tier
  canRun: boolean
  undo: Record<Skill, boolean>
  saved: boolean
}
export type Training = { skill: Skill; step: number; total: number; before: Metrics; after: Metrics; running: boolean }
export type Event =
  | { event: 'view'; view: View }
  | { event: 'training'; training: Training }
  | { event: 'calibrating'; tier: Tier }
  | { event: 'calibrated'; tier: Tier; results: Measurement[] }
  | { event: 'notice'; message: string }
export type Reply = { id: number; data?: unknown; error?: string }
export type Result = { edit: string | undefined; tutorial: Slot; predict: Prediction; simulate: Run; export: Brain }
