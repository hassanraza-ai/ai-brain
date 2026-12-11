import { Check, Play } from 'lucide-react'
import type { Run } from './tasks.ts'
import { TutorialFrame } from './TutorialFrame.tsx'

export function AgentTutorial({ before, after, examples, atGoal, playing, training, exiting, onBaseline, onTrain, onReplay, onExit }: {
  before?: Run
  after?: Run
  examples: number
  atGoal: boolean
  playing: boolean
  training: boolean
  exiting: boolean
  onBaseline: () => void
  onTrain: () => void
  onReplay: (result: Run) => void
  onExit: () => void
}) {
  const step = !before ? 1 : !after ? 2 : 3
  const busy = playing || training || exiting
  const title = !before ? 'Watch the untrained agent' : !after ? 'Show it a route' : 'Compare the runs'

  return <TutorialFrame compact step={step} title={title} busy={busy} onExit={onExit}>
    {!before && <>
      <p>Watch the agent try to reach the flag. This run gives you a baseline for the same map after training.</p>
      <div className="form-line tutorial-actions">
        <button className="primary" disabled={busy} onClick={onBaseline}><Play size={15} /> Run before training</button>
      </div>
    </>}
    {before && !after && <>
      <p>Before training · {before.reached ? 'Goal reached' : 'Goal missed'} · {before.steps} steps · {before.collisions} collisions</p>
      <p>Use the arrow buttons or focus the grid and use your arrow keys. Reach the flag to teach the agent your route.</p>
      <details className="route-hint">
        <summary>Route hint</summary>
        <p>Go up three times, right four times, then up once.</p>
      </details>
      <div className="form-line tutorial-actions">
        <button className="primary" disabled={busy || !atGoal} onClick={onTrain}>
          {training ? 'Training…' : 'Train on this route'}
        </button>
        <span className="micro">{examples} {examples === 1 ? 'move' : 'moves'} to teach</span>
      </div>
    </>}
    {before && after && <>
      <p>The agent started from the same square on both runs.</p>
      <div className="tutorial-comparison" aria-label="Agent run comparison">
        {([['Before training', before], ['After training', after]] as const).map(([label, run]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{run.reached ? 'Goal reached' : 'Goal missed'}</strong>
            <small>{run.steps} steps<br />{run.collisions} collisions</small>
          </div>
        ))}
      </div>
      <div className="form-line tutorial-actions">
        <button className="secondary" disabled={busy} onClick={() => onReplay(before)}>Replay before</button>
        <button className="secondary" disabled={busy} onClick={() => onReplay(after)}>Replay after</button>
        <button className="primary" disabled={busy} onClick={onExit}><Check size={15} /> Finish tutorial</button>
      </div>
    </>}
  </TutorialFrame>
}
