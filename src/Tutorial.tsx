import { useEffect, useRef } from 'react'
import { BookOpen, Check, X } from 'lucide-react'
import { PARAM_LIMIT, winner } from './brain.ts'
import type { Prediction, Sample, Skill } from './brain.ts'
import { score } from './Workspaces.tsx'

type Lesson = { originalId: string; originalSkill: Skill }
export type TutorialProgress = Lesson & (
  | { step: 'teach' }
  | { step: 'rewire' | 'compare'; sample: Sample; before: Prediction; from: string; to: string }
)

export function Tutorial({ progress, busy, labels, prediction, connected, edited, onPin, onWeight, onExit }: {
  progress: TutorialProgress
  busy: boolean
  labels: string[]
  prediction?: Prediction
  connected: boolean
  edited: boolean
  onPin: () => void
  onWeight: () => void
  onExit: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [progress.step])
  const step = progress.step === 'teach' ? 1 : progress.step === 'rewire' ? 2 : 3
  const output = progress.step === 'teach' ? -1 : Number(progress.to.slice(1))
  const before = progress.step === 'teach' ? undefined : progress.before.scores
  const after = prediction?.scores
  const title = step === 1 ? 'Teach a new shape' : step === 2 ? 'Rewire a neuron' : 'See what changed'

  return <section className="panel tutorial-panel" aria-labelledby="tutorial-heading">
    <div className="section-icon"><BookOpen size={18} /></div>
    <div className="tutorial-body">
      <span className="tutorial-step">Step {step} of 3 · Practice brain</span>
      <h2 ref={heading} id="tutorial-heading" tabIndex={-1}>{title}</h2>
      {step === 1 && <p>Draw a new shape or use <strong>Load zigzag</strong> below. Enter a new label, click <strong>+</strong>,
        then select <strong>Teach example</strong>.</p>}
      {step === 2 && <p>Pin the scores for the drawing you just taught. Then click <strong>Connect</strong> in the Inspector to
        send a pixel directly to the <strong>{labels[output]}</strong> output.</p>}
      {step === 3 && <p>{connected
        ? <>Set the new connection’s weight to <strong>{PARAM_LIMIT}</strong> and click <strong>Apply</strong>. The drawing stays pinned while the scores update.</>
        : <>Reconnect the pixel to the <strong>{labels[output]}</strong> output to continue the comparison.</>}</p>}
      {step === 3 && before && after?.length === labels.length && <div className="tutorial-comparison" aria-label="Tutorial prediction comparison" aria-live="polite">
        <div><span>Before rewiring</span><strong>{labels[winner(before)]}</strong><small>{labels[output]} {score(before[output])}</small></div>
        <div><span>After rewiring</span><strong>{labels[winner(after)]}</strong><small>{labels[output]} {score(after[output])}</small></div>
      </div>}
      {step > 1 && <div className="form-line tutorial-actions">
        {step === 2 || !connected
          ? <button className="primary" disabled={busy} onClick={onPin}>Pin prediction and select neurons</button>
          : <button className="secondary" disabled={busy} onClick={onWeight}>Use weight {PARAM_LIMIT}</button>}
        {edited && <button className="primary" disabled={busy} onClick={onExit}><Check size={15} /> Finish tutorial</button>}
      </div>}
    </div>
    <button className="icon-button tutorial-exit" title="Exit tutorial" aria-label="Exit tutorial" disabled={busy} onClick={onExit}><X size={17} /></button>
  </section>
}
