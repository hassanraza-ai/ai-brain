import { useEffect, useState } from 'react'
import { Check, Play, Table2 } from 'lucide-react'
import { winner } from './brain.ts'
import type { Network, Prediction } from './brain.ts'
import sampleCsv from './examples/greenhouse.csv?raw'
import { parseCsv } from './tasks.ts'
import { TutorialFrame } from './TutorialFrame.tsx'
import { score, Scores } from './Workspaces.tsx'
import type { Send } from './Workspaces.tsx'

export function NumericTutorial({ net, prediction, setInput, send, report, exiting, onExit }: {
  net: Network
  prediction?: Prediction
  setInput: (input: number[]) => void
  send: Send
  report: (message: string) => void
  exiting: boolean
  onExit: () => void
}) {
  const [loaded, setLoaded] = useState(false)
  const [working, setWorking] = useState(false)
  const [selected, setSelected] = useState(0)
  const [before, setBefore] = useState<number[][]>()
  const [after, setAfter] = useState<number[][]>()

  const rows = loaded ? net.examples.filter(row => row.test) : []
  const row = rows[selected]
  const input = row?.x
  const step = !rows.length ? 1 : !after ? 2 : 3
  const title = step === 1 ? 'Load a sample CSV' : step === 2 ? 'Train on the sample' : 'Compare predictions'
  const busy = working || exiting

  useEffect(() => { setInput(input ?? []) }, [input, setInput])

  async function load() {
    setWorking(true)
    try {
      const csv = parseCsv(sampleCsv)
      await send<'csv'>({ type: 'csv', skill: 'numeric', csv, columns: [0, 1], target: 2 })
      setLoaded(true)
    } catch (error) { report((error as Error).message) }
    finally { setWorking(false) }
  }

  async function train() {
    setWorking(true)
    const predictRows = () => Promise.all(rows.map(async example =>
      (await send<'predict'>({ type: 'predict', skill: 'numeric', input: example.x })).scores))
    try {
      if (!before) setBefore(await predictRows())
      await send<'train'>({ type: 'train', skill: 'numeric', batches: 120 })
      setAfter(await predictRows())
    } catch (error) { report((error as Error).message) }
    finally { setWorking(false) }
  }

  return <>
    <TutorialFrame compact step={step} title={title} busy={busy} onExit={onExit}>
      {step === 1 && <>
        <p>This sample uses stem height and leaf span to predict whether a greenhouse plant is compact or tall.</p>
        <details className="csv-preview">
          <summary>Preview greenhouse.csv</summary>
          <pre tabIndex={0}>{sampleCsv.trim()}</pre>
        </details>
        <div className="form-line tutorial-actions">
          <button className="primary" disabled={busy} onClick={() => void load()}><Table2 size={15} /> Load sample CSV</button>
        </div>
      </>}
      {step === 2 && <p>The brain trains on {net.examples.length - rows.length} rows. The {rows.length} held-out rows stay separate
        so you can test whether the brain learned the pattern. Choose a row to see its current prediction.</p>}
      {row && <div className="tutorial-row">
        <label className="field-label">Held-out row
          <select value={selected} onChange={event => setSelected(Number(event.target.value))}>
            {rows.map((_, index) => <option key={index} value={index}>Row {index + 1}</option>)}
          </select>
        </label>
        <dl>
          {net.inputs.map((name, index) => {
            const norm = net.normalization?.[index]
            const raw = norm ? row.x[index] * norm.scale + norm.center : row.x[index]
            return <div key={name}><dt>{name}</dt><dd>{Number(raw.toFixed(2))}</dd></div>
          })}
          <div><dt>Actual group</dt><dd>{net.labels[row.y]}</dd></div>
        </dl>
      </div>}
      {step === 2 && <div className="form-line tutorial-actions">
        <button className="primary" disabled={busy} onClick={() => void train()}><Play size={15} /> {working ? 'Training…' : 'Train on this CSV'}</button>
      </div>}
      {before && after && <div className="tutorial-comparison" aria-label="Numeric prediction comparison" aria-live="polite">
        {([['Before training', before], ['After training', after]] as const).map(([label, scores]) => {
          const rowScores = scores[selected]
          const predicted = winner(rowScores)
          const correct = scores.filter((values, index) => winner(values) === rows[index].y).length
          return <div key={label}>
            <span>{label}</span>
            <strong>{net.labels[predicted]}</strong>
            <small>Score {score(rowScores[predicted])}</small>
            <small>{correct}/{rows.length} correct</small>
          </div>
        })}
      </div>}
      {step === 3 && <div className="form-line tutorial-actions">
        <button className="primary" disabled={busy} onClick={onExit}><Check size={15} /> Finish tutorial</button>
      </div>}
    </TutorialFrame>
    {row && <Scores labels={net.labels} result={prediction} />}
  </>
}
