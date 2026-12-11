import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Brush, Circle, Eraser, Flag, Play, Plus, RotateCcw, Square, Triangle, Upload } from 'lucide-react'
import { AgentTutorial } from './AgentTutorial.tsx'
import type { Network, Prediction, Sample } from './brain.ts'
import { winner } from './brain.ts'
import type { Command, Result as Responses } from './protocol.ts'
import {
  demonstratedMoves, DIRECTIONS, GRID_SIZE, MAPS, move, normalizeNumber, observe, parseCsv, PRACTICE_MAPS,
  rasterize, shape, startRun, takeStep, TUTORIAL_GRID,
} from './tasks.ts'
import type { Csv, Run, Sketch } from './tasks.ts'

export type Send = <Type extends Command['type']>(cmd: Extract<Command, { type: Type }>)
  => Promise<Type extends keyof Responses ? Responses[Type] : void>
type Shared = { net: Network; setInput: (input: number[]) => void; send: Send; report: (message: string) => void }
export const score = (value: number) => (100 * value).toFixed(1) + '%'

export function Scores({ labels, result, pinned }: { labels: string[]; result?: Prediction; pinned?: number[] }) {
  const leading = result ? winner(result.scores) : -1
  return <div className="scores" aria-label="Prediction scores">
    <div className="scores-heading"><span>Prediction</span><span>{pinned ? 'Pinned / current' : 'Confidence'}</span></div>
    {labels.map((label, i) => <div className={'score-row' + (leading === i ? ' leading' : '')} key={label}>
      <div className="score-label"><span>{label}</span><strong>
        {pinned && <small>{pinned[i] === undefined ? '—' : score(pinned[i])} / </small>}
        {result?.scores[i] === undefined ? '—' : score(result.scores[i])}</strong></div>
      <div className="score-track"><div style={{ width: (result ? result.scores[i] * 100 : 0) + '%' }} /></div>
    </div>)}
  </div>
}

const zigzag: Sketch = [[{ x: 0.23, y: 0.26 }, { x: 0.70, y: 0.40 }, { x: 0.33, y: 0.57 }, { x: 0.76, y: 0.73 }]]

export function Drawing({ net, setInput, send, report, teach, showTutorialSample, lockTeaching }: Shared & {
  teach: (sample: Sample) => Promise<void>; showTutorialSample?: boolean; lockTeaching?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<number | null>(null)
  const [strokes, setStrokes] = useState<Sketch>(() => shape(0, 0, true))
  const [padSize, setPadSize] = useState({ width: 360, height: 360 })
  const [label, setLabel] = useState(0)
  const [newLabel, setNewLabel] = useState('')
  const pointCount = useRef(0)
  const hasPreset = useRef(true)
  useEffect(() => {
    const field = canvas.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setPadSize({ width, height })
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { setInput(rasterize(strokes)) }, [strokes, setInput])
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    el.width = Math.round(padSize.width * ratio)
    el.height = Math.round(padSize.height * ratio)
    const side = Math.min(el.width, el.height)
    const x = (value: number) => el.width / 2 + (value - 0.5) * side
    const y = (value: number) => el.height / 2 + (value - 0.5) * side
    ctx.lineWidth = 4.5 * ratio
    ctx.strokeStyle = '#242922'
    ctx.fillStyle = '#242922'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const stroke of strokes) {
      const first = stroke[0]
      if (!first) continue
      ctx.beginPath()
      if (stroke.length === 1) {
        ctx.arc(x(first.x), y(first.y), 2.25 * ratio, 0, 2 * Math.PI)
        ctx.fill()
        continue
      }
      ctx.moveTo(x(first.x), y(first.y))
      stroke.slice(1).forEach(point => ctx.lineTo(x(point.x), y(point.y)))
      ctx.stroke()
    }
  }, [strokes, padSize])

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const side = Math.min(box.width, box.height)
    return { x: 0.5 + (event.clientX - box.left - box.width / 2) / side,
      y: 0.5 + (event.clientY - box.top - box.height / 2) / side }
  }
  function preset(index: number) {
    pointCount.current = 0
    hasPreset.current = index >= 0
    setStrokes(index < 0 ? [] : shape(index, 0, true))
    if (index >= 0) setLabel(index)
  }

  return <>
    <div className="drawing-wrap">
      <canvas width={360} height={360} ref={canvas} aria-label="Drawing pad" role="img"
        onPointerDown={event => {
          if (pointer.current !== null || event.button !== 0 || pointCount.current >= 1000) return
          pointer.current = event.pointerId
          event.currentTarget.setPointerCapture(event.pointerId)
          const next = point(event)
          pointCount.current++
          const replace = hasPreset.current
          hasPreset.current = false
          setStrokes(previous => replace ? [[next]] : [...previous, [next]])
        }}
        onPointerMove={event => {
          if (pointer.current !== event.pointerId || pointCount.current >= 1000) return
          const next = point(event)
          pointCount.current++
          setStrokes(previous => [...previous.slice(0, -1), [...previous.at(-1)!, next]])
        }}
        onLostPointerCapture={() => { pointer.current = null }} />
      <div className="pad-corner" aria-hidden="true"><Brush size={13} /> DRAW HERE</div>
    </div>
    <div className="drawing-tools">
      <div className="samples" aria-label="Sample drawings">
        <button title="Sample circle" aria-label="Sample circle" onClick={() => preset(0)}><Circle size={16} /></button>
        <button title="Sample triangle" aria-label="Sample triangle" onClick={() => preset(1)}><Triangle size={16} /></button>
        <button title="Sample square" aria-label="Sample square" onClick={() => preset(2)}><Square size={15} /></button>
      </div>
      {showTutorialSample && <button className="secondary" onClick={() => {
        pointCount.current = 0
        hasPreset.current = true
        setStrokes(zigzag)
        const existing = net.labels.findIndex(name => name.toLowerCase() === 'zigzag')
        if (existing >= 0) setLabel(existing)
        else setNewLabel('Zigzag')
      }}>Load zigzag</button>}
      <button className="quiet-button" onClick={() => preset(-1)}><Eraser size={15} /> Clear</button>
    </div>
    <div className="form-line">
      <label className="visually-hidden" htmlFor="drawing-label">Correct label</label>
      <select id="drawing-label" disabled={lockTeaching} value={Math.min(label, net.labels.length - 1)} onChange={event => setLabel(Number(event.target.value))}>
        {net.labels.map((name, i) => <option value={i} key={name}>{name}</option>)}
      </select>
      <button className="primary" disabled={lockTeaching} onClick={() => {
        if (!strokes.some(stroke => stroke.length > 1)) { report('Draw a shape before teaching it.'); return }
        void teach({ x: rasterize(strokes), y: Math.min(label, net.labels.length - 1) })
      }}>Teach example</button>
    </div>
    <form className="form-line new-label" onSubmit={async event => {
      event.preventDefault()
      if (lockTeaching || !newLabel.trim()) return
      try {
        await send<'edit'>({ type: 'edit', skill: 'drawing', edit: { type: 'addLabel', label: newLabel } })
        setLabel(net.labels.length)
        setNewLabel('')
      } catch (error) { report((error as Error).message) }
    }}>
      <input disabled={lockTeaching} value={newLabel} onChange={event => setNewLabel(event.target.value)} maxLength={80} placeholder="New label" aria-label="New drawing label" />
      <button className="icon-button" disabled={lockTeaching} aria-label="Add drawing label" title="Add drawing label"><Plus size={16} /></button>
    </form>
  </>
}

export function Numeric({ net, setInput, send, report }: Shared) {
  const [values, setValues] = useState<string[]>([])
  const [csv, setCsv] = useState<Csv>()
  const [columns, setColumns] = useState<number[]>([])
  const [target, setTarget] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const inputKey = net.inputs.join('\0')
  const normalized = net.normalization?.map(value => [value.center, value.scale].join(',')).join('|')
  const xor = net.inputs.join(',') === 'Input A,Input B' && !net.normalization
  useEffect(() => {
    setValues(net.inputs.map((_, index) => String(net.normalization?.[index].center ?? (xor && index === 1 ? 1 : 0))))
  }, [inputKey, normalized, xor])
  useEffect(() => {
    if (values.length !== net.inputs.length || values.some(value => !value.trim() || !Number.isFinite(Number(value)))) return
    setInput(values.map((value, i) => normalizeNumber(Number(value), net.normalization?.[i])))
  }, [values, normalized, inputKey, setInput])
  async function load(event: FormEvent) {
    event.preventDefault()
    if (!csv) return
    try { await send<'csv'>({ type: 'csv', skill: 'numeric', csv, target, columns }); setCsv(undefined) }
    catch (error) { report((error as Error).message) }
  }

  return <>
    <div className="numeric-inputs">
      {net.inputs.map((name, i) => <label className="field-label" key={name}>{name}
        <input type="number" step="any" value={values[i] ?? ''} onChange={event => {
          const next = [...values]; next[i] = event.target.value; setValues(next)
        }} /></label>)}
    </div>
    {xor && <div className="numeric-examples" aria-label="XOR input examples">
      {['0, 0', '0, 1', '1, 0', '1, 1'].map(preset => <button className="chip" key={preset} onClick={() => setValues(preset.split(', '))}>{preset}</button>)}
    </div>}
    {!!net.examples.filter(sample => sample.test).length && <label className="field-label">Try a held-out row
      <select defaultValue="" key={inputKey} onChange={event => {
        const sample = net.examples[Number(event.target.value)]
        if (!sample || event.target.value === '') return
        const raw = sample.x.map((value, i) => String(net.normalization ? value * net.normalization[i].scale + net.normalization[i].center : value))
        setValues(raw)
      }}>
        <option value="">Choose a row</option>
        {net.examples.map((sample, i) => sample.test && <option value={i} key={i}>Row {i + 1} · {net.labels[sample.y]}</option>)}
      </select>
    </label>}
    <div className="numeric-actions">
      <button className="secondary" onClick={() => file.current?.click()}><Upload size={15} /> Import CSV</button>
      <button className="quiet-button" onClick={() => void send<'xor'>({ type: 'xor', skill: 'numeric' }).catch(error => report(error.message))}><RotateCcw size={14} /> Untrained XOR</button>
      <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={async event => {
        const source = event.target.files?.[0]
        event.target.value = ''
        if (!source) return
        try {
          if (source.size > 2_000_000) throw new Error('Use a CSV smaller than 2 MB.')
          const data = parseCsv(await source.text())
          const last = data.headers.length - 1
          setCsv(data)
          setTarget(last)
          setColumns(data.headers.map((_, index) => index).filter(index => index !== last
            && data.records.every(row => row[index] !== '' && Number.isFinite(Number(row[index])))))
        } catch (error) { report((error as Error).message) }
      }} />
    </div>
    {csv && <form onSubmit={load} className="csv-config">
      <label className="field-label">Target column
        <select value={target} onChange={event => {
          const next = Number(event.target.value); setTarget(next); setColumns(previous => previous.filter(index => index !== next))
        }}>{csv.headers.map((name, i) => <option value={i} key={name}>{name}</option>)}</select>
      </label>
      <fieldset><legend>Numeric input columns</legend>
        {csv.headers.map((name, i) => i !== target && <label key={name}><input type="checkbox" checked={columns.includes(i)}
          onChange={event => {
            const checked = event.target.checked
            setColumns(previous => checked ? [...previous, i].sort((a, b) => a - b) : previous.filter(index => index !== i))
          }} /> {name}</label>)}
      </fieldset>
      <div className="form-line"><button className="primary">Load dataset</button><button className="quiet-button" type="button" onClick={() => setCsv(undefined)}>Cancel</button></div>
    </form>}
  </>
}

const ALL_MAPS = [...PRACTICE_MAPS, ...MAPS, TUTORIAL_GRID]
const arrows = [ArrowUp, ArrowRight, ArrowDown, ArrowLeft]
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function Agent({ setInput, send, report, tutorial }: Shared & {
  tutorial?: { exiting: boolean; onExit: () => void }
}) {
  const [map, setMap] = useState(0)
  const grid = tutorial ? TUTORIAL_GRID : ALL_MAPS[map]
  const [run, setRun] = useState<Run>(() => startRun(grid))
  const [record, setRecord] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [baseline, setBaseline] = useState<Run>()
  const [trainedRun, setTrainedRun] = useState<Run>()
  const [fitting, setFitting] = useState(false)
  const gridElement = useRef<HTMLDivElement>(null)
  const generation = useRef(0)
  const running = useRef(false)
  const runRef = useRef(run)
  useEffect(() => () => { generation.current++ }, [])
  useEffect(() => { setInput(observe(grid, run.position)) }, [grid, run.position, setInput])

  const canDrive = !playing && (!tutorial || (!!baseline && !trainedRun && !fitting && !tutorial.exiting))
  const route = tutorial ? demonstratedMoves(grid, run.path) : []

  function update(next: Run) { runRef.current = next; setRun(next) }
  function reset(nextGrid = grid) {
    generation.current++
    running.current = false
    setPlaying(false)
    update(startRun(nextGrid))
  }
  function step(action: number) {
    if (running.current || !canDrive) return
    const current = runRef.current
    const next = takeStep(grid, current, action)
    if (next === current) return
    update(next)
    if (!tutorial && record && move(grid, current.position, action) !== current.position) {
      void send<'sample'>({ type: 'sample', skill: 'agent', sample: { x: observe(grid, current.position), y: action } })
        .catch(error => report(error.message))
    }
  }
  async function replay(saved?: Run) {
    reset()
    const id = generation.current
    running.current = true
    setPlaying(true)
    try {
      const result = saved ?? await send<'simulate'>({ type: 'simulate', grid })
      if (generation.current !== id) return
      if (tutorial) gridElement.current?.scrollIntoView({ block: 'nearest' })
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        update(result)
        return result
      }
      let current = startRun(grid)
      for (const position of result.path.slice(1)) {
        await pause(tutorial ? 50 : 85)
        if (generation.current !== id) return
        current = { position, steps: current.steps + 1, collisions: current.collisions + Number(position === current.position),
          reached: position === grid.goal, path: [...current.path, position] }
        update(current)
      }
      return result
    } catch (error) { report((error as Error).message) }
    finally { if (generation.current === id) { running.current = false; setPlaying(false) } }
  }

  async function watchBaseline() {
    const result = await replay()
    if (!result) return
    setBaseline(result)
    reset()
  }

  async function trainRoute() {
    if (!run.reached || !route.length || fitting) return
    setFitting(true)
    try {
      await send<'replaceExamples'>({ type: 'replaceExamples', skill: 'agent', examples: route })
      await send<'train'>({ type: 'train', skill: 'agent', batches: 160 })
      const result = await send<'simulate'>({ type: 'simulate', grid })
      await replay(result)
      setTrainedRun(result)
    } catch (error) { report((error as Error).message) }
    finally { setFitting(false) }
  }

  return <>
    {tutorial ? <AgentTutorial before={baseline} after={trainedRun} examples={route.length} atGoal={run.reached}
      playing={playing} training={fitting} exiting={tutorial.exiting} onBaseline={() => void watchBaseline()}
      onTrain={() => void trainRoute()} onReplay={result => void replay(result)} onExit={tutorial.onExit} />
    : <label className="field-label">Map
      <select value={map} onChange={event => {
        const next = Number(event.target.value)
        setMap(next); reset(ALL_MAPS[next]); setBaseline(undefined)
      }}>
        {ALL_MAPS.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
      </select>
    </label>}
    <div ref={gridElement} className="agent-grid" tabIndex={0} role="group" aria-label="Agent grid. Use arrow keys to move." onKeyDown={event => {
      const key = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(event.key)
      if (key >= 0) { event.preventDefault(); step(key) }
    }}>
      {Array.from({ length: GRID_SIZE ** 2 }, (_, i) => (
        <div key={i} className={'tile' + (grid.walls.includes(i) ? ' wall' : '') + (run.path.includes(i) ? ' visited' : '')}>
          {i === run.position ? <span className="agent-token" aria-label="Agent" /> : i === grid.goal ? <Flag size={16} aria-label="Goal" /> : null}
        </div>
      ))}
    </div>
    <div className="form-line agent-controls">
      <div className="samples">{arrows.map((Arrow, i) => <button aria-label={DIRECTIONS[i]} key={i} disabled={!canDrive} onClick={() => step(i)}><Arrow size={16} /></button>)}</div>
      <button className="icon-button" title="Reset map" aria-label="Reset map" disabled={!!tutorial && !canDrive} onClick={() => reset()}><RotateCcw size={16} /></button>
    </div>
    {!tutorial && <>
      <label className="checkbox-line"><input type="checkbox" checked={record} onChange={event => setRecord(event.target.checked)} /> Record valid moves as examples</label>
      <div className="form-line"><button className="primary" disabled={playing} onClick={() => void replay()}><Play size={14} /> Run brain</button>
        <button className="secondary" onClick={async () => {
          try { setBaseline(await send<'simulate'>({ type: 'simulate', grid })) }
          catch (error) { report((error as Error).message) }
        }}>{baseline ? 'Repin baseline' : 'Pin baseline'}</button></div>
    </>}
    <div className="run-stats" aria-live="polite">
      <span>{run.reached ? 'Goal reached' : run.steps >= 42 ? 'Step limit reached' : 'Goal pending'} · {run.steps} {run.steps === 1 ? 'step' : 'steps'} · {run.collisions} {run.collisions === 1 ? 'collision' : 'collisions'}</span>
      {baseline && !tutorial && <small>Pinned {baseline.reached ? 'goal reached' : 'goal missed'} · {baseline.steps} steps · {baseline.collisions} collisions</small>}
    </div>
  </>
}
