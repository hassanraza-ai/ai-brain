import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, ArrowUpRight, Binary, BookOpen, BrainCircuit, Cable, Check, ChevronLeft, ChevronRight, CircleHelp, Download,
  GitBranch, LibraryBig, LockKeyhole, Network as NetworkIcon, Pause, Play, Plus, Route, Settings2, Shapes, SlidersHorizontal,
  Undo2, UnlockKeyhole, Upload, X,
} from 'lucide-react'
import { DEFAULT_CONNECTION_WEIGHT, FILE_LIMIT, PARAM_LIMIT, SKILLS, TIERS, countHidden, edgeId as connectionId, winner } from './brain.ts'
import type { Brain, Edit, Prediction, Sample, Skill, Tier } from './brain.ts'
import { Graph, labelNeuron, LAYER_NAMES, PAGE } from './Graph.tsx'
import { graphLayoutKey, readLayout } from './graphLayout.ts'
import type { GraphFocus, NetworkLayouts } from './graphLayout.ts'
import type { Command, Event as WorkerEvent, Reply, Training, View } from './protocol.ts'
import { Agent, Drawing, Numeric, Scores } from './Workspaces.tsx'
import type { Send } from './Workspaces.tsx'
import { downloadBrain, NetworkLibrary } from './NetworkLibrary.tsx'
import { NumericTutorial } from './NumericTutorial.tsx'
import { Tutorial } from './Tutorial.tsx'
import type { TutorialProgress } from './Tutorial.tsx'
import './style.css'

const COPY = {
  drawing: { tab: 'Drawing', tutorial: 'Teach a shape, rewire a connection, and compare predictions.', heading: 'Drawing recognition', instructions: 'Draw a shape, then teach the brain what it is.', icon: Shapes },
  numeric: { tab: 'Numeric patterns', tutorial: 'Train on a sample CSV and compare predictions on held-out rows.', heading: 'Numeric patterns', instructions: 'Try an XOR input or train on your own dataset.', icon: Binary },
  agent: { tab: 'Agent playground', tutorial: 'Teach the agent a route and replay it before and after training.', heading: 'Agent playground', instructions: 'Show the agent how to move through the grid.', icon: Route },
}
const cacheKey = 'ai-brain-capacity-v1'
const dialogTitles = { library: 'Network library', tutorials: 'Tutorials', help: 'Using AI Brain', settings: 'Brain settings' }
type TutorialSession = TutorialProgress | (
  { originalId: string; originalSkill: Skill } & ({ step: 'agent' } | { step: 'numeric' })
)

function browserTier() {
  try {
    const cached = Number(localStorage.getItem(cacheKey)) as Tier
    return TIERS.includes(cached) ? cached : undefined
  } catch { return undefined }
}
function saveTier(tier: Tier, measured: boolean) {
  try {
    if (measured) localStorage.setItem(cacheKey, String(tier))
    else localStorage.removeItem(cacheKey)
  } catch { /* The active worker still holds the measured tier. */ }
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const signed = (value: number) => (value >= 0 ? '+' : '−') + Math.abs(value).toFixed(3)

function App() {
  const worker = useRef<Worker | null>(null)
  const nextId = useRef(0)
  const pending = useRef(new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>())
  const [view, setView] = useState<View>()
  const [skill, setSkill] = useState<Skill>('drawing')
  const [calibration, setCalibration] = useState<Tier>()
  const [newCapacity, setNewCapacity] = useState<Tier>(32)
  const [fatal, setFatal] = useState('')
  const [notice, setNotice] = useState('')
  const [openDialog, setOpenDialog] = useState<keyof typeof dialogTitles>()
  const [training, setTraining] = useState<Training>()
  const [teaching, setTeaching] = useState(false)
  const [input, setInput] = useState<number[]>([])
  const [prediction, setPrediction] = useState<Prediction>()
  const [pinned, setPinned] = useState<{ input: number[]; scores: number[] }>()
  const [layer, setLayer] = useState<0 | 1 | 2 | null>(1)
  const [page, setPage] = useState(0)
  const [neuronId, setNeuronId] = useState('')
  const [edgeId, setEdgeId] = useState('')
  const [connectFrom, setConnectFrom] = useState('')
  const [connectTo, setConnectTo] = useState('')
  const [linkFrom, setLinkFrom] = useState('')
  const [weight, setWeight] = useState('')
  const [focusWeightRequested, setFocusWeightRequested] = useState(false)
  const [tutorial, setTutorial] = useState<TutorialSession>()
  const [tutorialBusy, setTutorialBusy] = useState(false)
  const destinationInput = useRef<HTMLSelectElement>(null)
  const weightInput = useRef<HTMLInputElement>(null)
  const suggestedEdge = useRef('')
  const tutorialButton = useRef<HTMLButtonElement>(null)
  const returnTutorialFocus = useRef(false)
  const file = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const inferVersion = useRef(0)
  const visitedGraphPages = useRef(new Map<string, GraphFocus | undefined>())

  const send = useCallback((cmd: Command) => new Promise<unknown>((resolve, reject) => {
    if (!worker.current) { reject(new Error('The training worker is unavailable.')); return }
    const id = ++nextId.current
    pending.current.set(id, { resolve, reject })
    worker.current.postMessage({ id, command: cmd })
  }), []) as Send
  const report = useCallback((text: string) => setNotice(text), [])
  const perform = (cmd: Command) => send(cmd).catch(error => report(message(error)))

  useEffect(() => {
    const runtime = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.current = runtime
    runtime.onerror = () => {
      setFatal('The training worker stopped. Reload the page to reopen your last checkpoint.')
      for (const handler of pending.current.values()) handler.reject(new Error('The training worker stopped.'))
      pending.current.clear()
    }
    runtime.onmessage = ({ data }: MessageEvent<WorkerEvent | Reply>) => {
      if ('id' in data) {
        const handler = pending.current.get(data.id)
        pending.current.delete(data.id)
        if (data.error) handler?.reject(new Error(data.error))
        else handler?.resolve(data.data)
        return
      }
      if (data.event === 'view') setView(data.view)
      if (data.event === 'training') setTraining(data.training)
      if (data.event === 'calibrating') setCalibration(data.tier)
      if (data.event === 'calibrated') {
        setCalibration(undefined)
        setNewCapacity(data.tier)
        saveTier(data.tier, data.results.length > 0)
      }
      if (data.event === 'notice') report(data.message)
    }
    const cached = browserTier()
    const starterUrl = new URL(import.meta.env.BASE_URL + 'models/starter.brain.json', document.baseURI).href
    if (cached) setNewCapacity(cached)
    void send<'init'>({ type: 'init', cached, starterUrl }).catch(error => setFatal(message(error)))
    return () => { runtime.terminate(); worker.current = null }
  }, [report, send])

  const net = view?.brain.networks[skill]
  const activeId = view?.active.id
  const ready = view?.canRun && !fatal
  const linkSource = linkFrom ? net?.neurons.find(node => node.id === linkFrom) : undefined
  const selectedNode = net?.neurons.find(node => node.id === neuronId)
  const selectedEdge = net?.edges.find(link => link.id === edgeId)
  const agentTutorial = tutorial?.step === 'agent'
  const numericTutorial = tutorial?.step === 'numeric'
  const trainingTutorial = agentTutorial || numericTutorial
  const drawingTutorial = tutorial?.step === 'agent' || tutorial?.step === 'numeric' ? undefined : tutorial
  const tutorialEdge = drawingTutorial?.step === 'compare'
    ? net?.edges.find(link => link.id === connectionId(drawingTutorial.from, drawingTutorial.to)) : undefined
  const shownInput = pinned?.input ?? input
  const currentTraining = training?.skill === skill ? training : undefined
  const running = !!training?.running
  const sampleCount = net?.examples.filter(example => !example.test).length ?? 0
  const heldCount = (net?.examples.length ?? 0) - sampleCount
  const counts = useMemo(() => net ? LAYER_NAMES.map((_, i) => net.neurons.filter(node => node.layer === i)) : [], [net])
  const incoming = useMemo(() => net?.edges.filter(link => link.to === neuronId).map(link => ({
    link, contribution: link.weight * (prediction?.activations[link.from] ?? 0),
  })).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)) ?? [], [net, neuronId, prediction])
  const pageCount = layer === null ? 1 : Math.max(1, Math.ceil(counts[layer]?.length / PAGE) || 1)
  const outgoing = useMemo(() => net?.edges.filter(link => link.from === neuronId) ?? [], [net, neuronId])

  function clearSelection(focus?: GraphFocus) {
    setLayer(focus?.layer ?? 1); setPage(focus?.page ?? 0); setNeuronId(''); setEdgeId(''); setConnectFrom(''); setConnectTo(''); setLinkFrom(''); setPinned(undefined); setFocusWeightRequested(false)
  }

  useEffect(() => {
    setTraining(undefined)
    setPrediction(undefined)
  }, [activeId])

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1)
  }, [page, pageCount])

  useEffect(() => {
    clearSelection(view?.brain.layouts?.[skill]?.focus)
  }, [activeId, skill])

  useEffect(() => {
    const version = ++inferVersion.current
    if (!ready || !net || shownInput.length !== net.inputs.length) return
    // Coalesce pointer movements and progress messages into one inference per paint.
    const frame = requestAnimationFrame(() => {
      void send<'predict'>({ type: 'predict', skill, input: shownInput }).then(result => {
        if (inferVersion.current === version) setPrediction(result)
      }).catch(error => { if (inferVersion.current === version) report(message(error)) })
    })
    return () => { cancelAnimationFrame(frame); inferVersion.current++ }
  }, [net, ready, report, send, shownInput, skill])

  useEffect(() => {
    if (selectedEdge && suggestedEdge.current === selectedEdge.id) {
      suggestedEdge.current = ''
      setWeight(String(PARAM_LIMIT))
    } else setWeight(selectedEdge ? String(Number(selectedEdge.weight.toFixed(6))) : '')
  }, [selectedEdge?.id, selectedEdge?.weight])
  useEffect(() => {
    if (!focusWeightRequested || !selectedEdge || !weightInput.current) return
    weightInput.current.focus({ preventScroll: true })
    weightInput.current.scrollIntoView({ block: 'nearest' })
    setFocusWeightRequested(false)
  }, [focusWeightRequested, selectedEdge?.id])

  useEffect(() => {
    if (openDialog && dialog.current && !dialog.current.open) dialog.current.showModal()
    if (!openDialog && dialog.current?.open) dialog.current.close()
  }, [openDialog])

  useEffect(() => {
    if (!tutorial && !tutorialBusy && returnTutorialFocus.current) {
      returnTutorialFocus.current = false
      tutorialButton.current?.focus()
    }
  }, [tutorial, tutorialBusy])

  function switchSkill(next: Skill) {
    if (next === skill) return
    if (activeId) visitedGraphPages.current.set(graphLayoutKey(activeId, skill), layer === null ? undefined : { layer, page })
    setPrediction(undefined); setInput([]); setSkill(next)
  }

  function showLayer(next: number | null) {
    setLayer(next === 0 || next === 1 || next === 2 ? next : null); setPage(0); setNeuronId(''); setEdgeId('')
    if (next === null) setLinkFrom('')
  }

  function chooseNeuron(id: string) {
    const node = net?.neurons.find(item => item.id === id)
    if (!node) return
    if (connectFrom && id !== connectFrom) {
      setConnectTo(id)
      return
    }
    setLayer(node.layer)
    setPage(Math.floor(counts[node.layer].findIndex(item => item.id === id) / PAGE))
    setNeuronId(id)
    setEdgeId('')
  }

  function chooseEdge(id: string) {
    const link = net?.edges.find(item => item.id === id)
    if (!link) return
    setConnectFrom('')
    setConnectTo('')
    setLinkFrom('')
    const to = net!.neurons.find(node => node.id === link.to)!
    setLayer(to.layer)
    setPage(Math.floor(counts[to.layer].findIndex(node => node.id === to.id) / PAGE))
    setNeuronId(to.id)
    setEdgeId(id)
  }

  function edit(change: Edit) { return perform({ type: 'edit', skill, edit: change }) }

  function selectGraphEdge(id: string) {
    if (!id) return
    chooseEdge(id)
    if (!trainingTutorial) setFocusWeightRequested(true)
  }

  async function addGraphNeuron() {
    try {
      const id = await send<'edit'>({ type: 'edit', skill, edit: { type: 'addNeuron' } })
      if (!id) return
      setLinkFrom('')
      setConnectFrom('')
      setConnectTo('')
      setLayer(1)
      setPage(Math.floor(counts[1].length / PAGE))
      setNeuronId(id)
      setEdgeId('')
    } catch (error) { report(message(error)) }
  }

  async function connectGraph(from: string, to: string) {
    try {
      await connectNodes(from, to)
      setFocusWeightRequested(true)
    } catch (error) { report(message(error)) }
  }

  function compare() {
    if (pinned) { setPinned(undefined); return }
    if (prediction) setPinned({ input: [...input], scores: [...prediction.scores] })
  }

  function guide() {
    if (!net || !prediction) return
    const target = 'o' + winner(prediction.scores)
    const link = net.edges.filter(edge => edge.to === target)
      .sort((a, b) => Math.abs(b.weight * (prediction.activations[b.from] ?? 0))
        - Math.abs(a.weight * (prediction.activations[a.from] ?? 0)))[0]
    if (!link) { report('Connect a neuron to the winning output to try the guided edit.'); return }
    if (!pinned) compare()
    chooseEdge(link.id)
    report('The original prediction is pinned. Change the selected weight and apply it to see the difference.')
    setFocusWeightRequested(true)
  }

  async function startTutorial(lesson: Skill) {
    if (!activeId || tutorialBusy || running || teaching) return
    setOpenDialog(undefined)
    setTutorialBusy(true)
    setNotice('')
    try {
      await send<'tutorial'>({ type: 'tutorial', skill: lesson })
      switchSkill(lesson)
      setTutorial({ originalId: activeId, originalSkill: skill, step: lesson === 'drawing' ? 'teach' : lesson })
    } catch (error) { report(message(error)) }
    finally { setTutorialBusy(false) }
  }

  async function exitTutorial() {
    if (!tutorial || tutorialBusy) return
    setTutorialBusy(true)
    try {
      await send<'open'>({ type: 'open', id: tutorial.originalId })
      switchSkill(tutorial.originalSkill)
      returnTutorialFocus.current = true
      setTutorial(undefined)
      setNotice('')
    } catch (error) { report(message(error)) }
    finally { setTutorialBusy(false) }
  }

  function prepareTutorialConnection() {
    if (!drawingTutorial || drawingTutorial.step === 'teach') return
    setTutorial({ ...drawingTutorial, step: 'rewire' })
    setPinned({ input: drawingTutorial.sample.x, scores: drawingTutorial.before.scores })
    setPrediction(drawingTutorial.before)
    setLayer(0)
    setPage(Math.floor(counts[0].findIndex(node => node.id === drawingTutorial.from) / PAGE))
    setNeuronId(drawingTutorial.from)
    setEdgeId('')
    setConnectFrom(drawingTutorial.from)
    setConnectTo(drawingTutorial.to)
    requestAnimationFrame(() => destinationInput.current?.focus())
  }

  function suggestTutorialWeight() {
    if (!tutorialEdge) return
    if (edgeId === tutorialEdge.id) setWeight(String(PARAM_LIMIT))
    else {
      suggestedEdge.current = tutorialEdge.id
      chooseEdge(tutorialEdge.id)
    }
    setFocusWeightRequested(true)
  }

  async function connectNodes(from: string, to: string) {
    await send<'edit'>({ type: 'edit', skill, edit: { type: 'connect', from, to } })
    setConnectFrom('')
    setConnectTo('')
    setLinkFrom('')
    const target = net!.neurons.find(node => node.id === to)!
    setLayer(target.layer)
    setPage(Math.floor(counts[target.layer].findIndex(node => node.id === to) / PAGE))
    setNeuronId(to)
    setEdgeId(connectionId(from, to))
    if (drawingTutorial?.step === 'rewire' && from === drawingTutorial.from && to === drawingTutorial.to) {
      setTutorial({ ...drawingTutorial, step: 'compare' })
    }
  }

  async function teach(sample: Sample) {
    if (running || teaching) { report('Pause the current training session before teaching a correction.'); return }
    if (tutorial?.step === 'teach' && sample.y < 3) { report('Add and select a new label to finish this step.'); return }
    setTeaching(true)
    try {
      await send<'sample'>({ type: 'sample', skill, sample })
      await send<'train'>({ type: 'train', skill, batches: 32, focus: sample })
      if (tutorial?.step === 'teach') {
        const before = await send<'predict'>({ type: 'predict', skill, input: sample.x })
        const first = winner(before.scores)
        const runnerUp = winner(before.scores.map((value, index) => index === first ? -1 : value))
        setTutorial({ ...tutorial, step: 'rewire', sample, before, from: 'i' + winner(sample.x), to: 'o' + runnerUp })
        setNotice('')
      }
    } catch (error) { report(message(error)) }
    finally { setTeaching(false) }
  }

  function currentGraphLayouts(): NetworkLayouts | undefined {
    if (!activeId || !view) return undefined
    const layouts: NetworkLayouts = {}
    for (const workspace of SKILLS) {
      const key = graphLayoutKey(activeId, workspace)
      const layout = readLayout(key, view.brain.layouts?.[workspace])
      const focus = workspace === skill
        ? (layer === null ? undefined : { layer, page })
        : (visitedGraphPages.current.has(key) ? visitedGraphPages.current.get(key) : layout.focus)
      layouts[workspace] = { ...layout, focus }
    }
    return layouts
  }

  function exportSnapshot() {
    return send<'export'>({ type: 'export', layouts: currentGraphLayouts() })
  }

  async function exportBrain() {
    try {
      const brain = await exportSnapshot()
      downloadBrain(brain, 'ai-brain-' + brain.starter.replace(/[^a-zA-Z0-9.-]/g, '-') + '.brain.json')
    } catch (error) { report(message(error)) }
  }

  async function importBrain(source?: File) {
    if (!source) return
    try {
      if (source.size > FILE_LIMIT) throw new Error('Use a brain file smaller than ' + FILE_LIMIT / 1024 ** 2 + ' MiB.')
      const data: Brain = JSON.parse(await source.text())
      await send<'import'>({ type: 'import', data, name: source.name.replace(/\.brain\.json$/i, '') })
      setOpenDialog(undefined)
    } catch (error) { report(message(error)) }
  }

  const prefs = <>
    <label className="field-label">Saved brains
      <select value={view?.active.id ?? ''} onChange={event => {
        void perform({ type: 'open', id: event.target.value }); setOpenDialog(undefined)
      }}>{view?.slots.map(slot => <option value={slot.id} key={slot.id}>{slot.name} · {slot.capacity} hidden</option>)}</select>
    </label>
    <label className="field-label">New brain capacity
      <select value={newCapacity} onChange={event => setNewCapacity(Number(event.target.value) as Tier)}>
        {TIERS.filter(tier => tier <= (view?.capacity ?? 32)).map(tier => <option value={tier} key={tier}>{tier.toLocaleString()} hidden neurons per skill</option>)}
      </select>
    </label>
    <div className="form-line">
      <button className="primary" disabled={!!calibration} onClick={() => {
        void perform({ type: 'new', capacity: newCapacity }); setOpenDialog(undefined)
      }}><Plus size={16} /> New starter brain</button>
      {calibration ? <button className="secondary" onClick={() => void perform({ type: 'cancelCalibration' })}>Skip calibration</button>
        : <button className="secondary" onClick={() => void perform({ type: 'calibrate' })}>Recalibrate</button>}
    </div>
    {calibration && <p className="micro" role="status">Testing {calibration.toLocaleString()} hidden neurons…</p>}
    <div className="form-line file-actions">
      <button className="secondary" onClick={() => file.current?.click()}><Upload size={16} /> Import brain</button>
      <button className="secondary" onClick={() => void exportBrain()}><Download size={16} /> Export brain</button>
    </div>
  </>

  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <a className="wordmark" href="./" aria-label="AI Brain home"><span className="mark"><BrainCircuit size={23} /></span><span>AI<span className="wordmark-space"> </span>Brain</span></a>
        <div className="top-actions">
          <span className="save-state" role="status"><span className={view?.saved ? 'status-dot' : 'status-dot pending'} />{view?.saved ? 'Saved on this device' : view ? 'Session only' : 'Starting'}</span>
          <button className="icon-button" title="How to use AI Brain" aria-label="How to use AI Brain" onClick={() => setOpenDialog('help')}><CircleHelp size={19} /></button>
          <button className="secondary settings-button" disabled={!view || !!tutorial || tutorialBusy} onClick={() => setOpenDialog('settings')}><Settings2 size={17} /><span>Brain settings</span></button>
        </div>
      </div>
    </header>

    <main>
      <section className="intro">
        <div>
          <div className="intro-kicker"><span className="orange-rule" /> NEURAL WORKSHOP</div>
          <h1>AI Brain <span aria-hidden="true">.</span></h1>
          <p>Teach a neural network, trace its decisions, and rewire it yourself.</p>
        </div>
        {view && <div className="intro-tools">
          {!tutorial && <div className="intro-actions">
            <button ref={tutorialButton} className="secondary tutorial-launch" aria-haspopup="dialog"
              disabled={!!fatal || running || teaching || tutorialBusy} onClick={() => setOpenDialog('tutorials')}>
              <BookOpen size={16} /> {tutorialBusy ? 'Preparing…' : 'Tutorials'}
            </button>
            <button className="secondary tutorial-launch" aria-haspopup="dialog"
              disabled={!!fatal || tutorialBusy} onClick={() => setOpenDialog('library')}>
              <LibraryBig size={16} /> Library
            </button>
          </div>}
          <div className="device-readout"><Activity size={17} /><div><strong>{view.capacity.toLocaleString()} neurons</strong><span>Device capacity per skill</span></div></div>
        </div>}
      </section>

      <nav className="work-tabs" aria-label="Learning workspaces">
        {SKILLS.map(key => {
          const Icon = COPY[key].icon
          return <button aria-current={skill === key ? 'page' : undefined} disabled={!ready || tutorialBusy || (!!tutorial && key !== skill)} key={key} onClick={() => switchSkill(key)}>
            <Icon size={19} /><span>{COPY[key].tab}</span>
          </button>
        })}
      </nav>

      {notice && <div className="notice" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={17} /></button></div>}
      {drawingTutorial && net && !fatal && <Tutorial progress={drawingTutorial} busy={teaching || tutorialBusy}
        labels={net.labels} prediction={prediction} connected={!!tutorialEdge}
        edited={!!tutorialEdge && tutorialEdge.weight !== DEFAULT_CONNECTION_WEIGHT}
        onPin={prepareTutorialConnection} onWeight={suggestTutorialWeight} onExit={() => void exitTutorial()} />}
      {fatal ? <section className="panel empty"><h2>Brain unavailable</h2><p>{fatal}</p><button className="primary" onClick={() => location.reload()}>Reload</button></section>
        : !view || !net ? <section className="panel empty" aria-live="polite"><Activity size={28} /><h2>{calibration ? 'Sizing your brain' : 'Loading the starter'}</h2>
          {calibration && <><p>Testing {calibration.toLocaleString()} hidden neurons on this device.</p>
            <button className="secondary" onClick={() => void perform({ type: 'cancelCalibration' })}>Use 32 neurons</button></>}</section>
        : !ready ? <section className="panel empty"><BrainCircuit size={28} /><h2>{view.active.name}</h2>
          <p>This saved brain has a capacity of {view.brain.capacity.toLocaleString()} hidden neurons per skill. This device can run {view.capacity.toLocaleString()}.</p>
          <p>{SKILLS.map(key => COPY[key].tab + ' ' + countHidden(view.brain.networks[key]).toLocaleString()).join(' · ')}</p>
          <div className="form-line"><button className="primary" onClick={() => void perform({ type: 'new', capacity: view.capacity })}>Open device-sized starter</button>
            <button className="secondary" onClick={() => void exportBrain()}>Export saved brain</button></div></section>
        : <div className="workbench">
          <aside className="panel lesson">
            <div className="panel-heading"><div className="section-icon"><COPY_ICON skill={skill} /></div><div>
              <h2>{COPY[skill].heading}</h2><p>{COPY[skill].instructions}</p>
            </div></div>
            <div className="lesson-body" key={activeId + skill + (trainingTutorial ? '-tutorial' : '')}>
              {skill === 'drawing' && <Drawing net={net} setInput={setInput} send={send} report={report} teach={teach} showTutorialSample={tutorial?.step === 'teach'} lockTeaching={!!tutorial && tutorial.step !== 'teach'} />}
              {skill === 'numeric' && (numericTutorial
                ? <NumericTutorial net={net} prediction={prediction} setInput={setInput} send={send} report={report}
                  exiting={tutorialBusy} onExit={() => void exitTutorial()} />
                : <Numeric net={net} setInput={setInput} send={send} report={report} />)}
              {skill === 'agent' && <Agent net={net} setInput={setInput} send={send} report={report}
                tutorial={agentTutorial ? { exiting: tutorialBusy, onExit: () => void exitTutorial() } : undefined} />}
              {!numericTutorial && <Scores labels={net.labels} result={prediction} pinned={pinned?.scores} />}
            </div>
          </aside>
          <div className="right-column">
            <section className="panel network-panel" aria-labelledby="network-title">
              <div className="network-heading">
                <div className="panel-heading"><div className="section-icon"><NetworkIcon size={18} /></div>
                  <div><h2 id="network-title">Neural network</h2><p>Drag neurons to arrange them. Drag the background to pan and scroll or pinch to zoom.</p></div>
                </div>
                <button className="secondary guide-button" disabled={!prediction || !!tutorial} onClick={guide}><BookOpen size={15} /> Guided edit</button>
              </div>
              <div className="canvas-shell">
                <div className="canvas-top"><span><span className="status-dot" />{layer === null ? 'Network overview' : LAYER_NAMES[layer] + ' detail'}</span>
                  <span><span className="graph-count">{net.edges.length.toLocaleString()}</span> connections</span></div>
                <Graph key={activeId + '/' + skill} layoutKey={graphLayoutKey(view.active.id, skill)}
                  initialLayout={view.brain.layouts?.[skill]} net={net} prediction={prediction} neuron={neuronId} edge={edgeId} layer={layer} page={page}
                  setLayer={showLayer} chooseNeuron={chooseNeuron} chooseEdge={selectGraphEdge}
                  editable={!trainingTutorial && !drawingTutorial} linkFrom={linkSource?.id ?? ''} setLinkFrom={id => {
                    setConnectFrom(''); setConnectTo(''); setLinkFrom(id)
                  }} connect={(from, to) => void connectGraph(from, to)} />
                <div className="canvas-bottom">
                  <div className="layers" aria-label="Network layers">
                    <button aria-pressed={layer === null} onClick={() => showLayer(null)}>Overview</button>
                    {LAYER_NAMES.map((name, i) => <button key={name} aria-pressed={layer === i} onClick={() => showLayer(i)}>{name}</button>)}
                  </div>
                  <span className="canvas-caption"><span className="orange-dot" /> {countHidden(net).toLocaleString()} hidden</span>
                </div>
              </div>
              {linkSource && <div className="graph-status" role="status">
                <span>Connecting from <strong>{labelNeuron(net, linkSource)}</strong>. Select a highlighted destination.</span>
                <button type="button" className="quiet-button" onClick={() => setLinkFrom('')}>Cancel connection</button>
              </div>}
              <div className="network-footer">
                <div className="form-line">
                  <button className="secondary" disabled={trainingTutorial} onClick={() => void addGraphNeuron()}><Plus size={15} /> Add neuron</button>
                  <button className="secondary" disabled={!view.undo[skill] || trainingTutorial} onClick={() => {
                    void perform({ type: 'undo', skill }); setEdgeId('')
                  }}><Undo2 size={15} /> Undo edit</button>
                </div>
                {layer !== null ? <div className="pager" aria-label={LAYER_NAMES[layer] + ' pages'}>
                  <button aria-label="Previous neurons" className="icon-button" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></button>
                  <span>{page + 1}/{pageCount}</span>
                  <button aria-label="Next neurons" className="icon-button" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></button>
                </div> : <span className="micro">{net.inputs.length} inputs · {net.labels.length} outputs</span>}
              </div>
              {(selectedNode || connectFrom) && <div className="graph-edit-panel" role="region" aria-label="Graph editor">
                {selectedEdge ? <strong>{selectedEdge.from} → {selectedEdge.to}</strong>
                  : selectedNode && <strong>{labelNeuron(net, selectedNode)}</strong>}
                {selectedNode && !selectedEdge &&
                  <div className="form-line">
                    <span className="metric-chip">Activation {prediction?.activations[neuronId]?.toFixed(3) ?? '—'}</span>
                    {selectedNode.layer < 2 && !trainingTutorial && <button className="secondary" onClick={() => {
                      setLinkFrom(''); setConnectFrom(selectedNode.id); setConnectTo('')
                    }}><Cable size={15} /> Connect from here</button>}
                    {selectedNode.layer === 1 && !trainingTutorial && <button className="quiet-button" onClick={() => {
                      void edit({ type: 'removeNeuron', id: selectedNode.id }); setNeuronId(''); setEdgeId('')
                    }}>Remove neuron</button>}
                  </div>}
                {connectFrom && <form className="connect-form" onSubmit={async event => {
                  event.preventDefault()
                  try {
                    await connectNodes(connectFrom, connectTo)
                  } catch (error) { report(message(error)) }
                }}>
                  <label className="field-label">Destination for {connectFrom}
                    <select ref={destinationInput} value={connectTo} onChange={event => setConnectTo(event.target.value)}><option value="">Select a destination</option>
                      {net.neurons.filter(node => node.layer > (net.neurons.find(item => item.id === connectFrom)?.layer ?? 2))
                        .map(node => <option value={node.id} key={node.id}>{labelNeuron(net, node)}</option>)}</select>
                  </label>
                  <div className="form-line"><button className="primary" disabled={!connectTo}>Connect</button>
                    <button className="quiet-button" type="button" onClick={() => { setConnectFrom(''); setConnectTo('') }}>Cancel</button></div>
                </form>}
                {selectedEdge && <div className="edge-editor">
                  <form className="form-line" onSubmit={event => {
                    event.preventDefault()
                    if (weight.trim()) void edit({ type: 'weight', id: selectedEdge.id, value: Number(weight) })
                  }}>
                    <label className="field-label">Weight
                      <input ref={weightInput} type="number" step="any" min={-PARAM_LIMIT} max={PARAM_LIMIT} value={weight} onChange={event => setWeight(event.target.value)} required />
                    </label>
                    <button className="primary" disabled={trainingTutorial}>Apply</button>
                    <button className="secondary" type="button" disabled={!prediction || !!tutorial} onClick={compare}>{pinned ? 'Clear comparison' : 'Compare'}</button>
                  </form>
                  <div className="form-line">
                    <button className="secondary" disabled={trainingTutorial} onClick={() => void edit({ type: 'freeze', id: selectedEdge.id })}>
                      {selectedEdge.frozen ? <UnlockKeyhole size={15} /> : <LockKeyhole size={15} />}
                      {selectedEdge.frozen ? 'Unfreeze' : 'Freeze weight'}
                    </button>
                    <button className="quiet-button" disabled={trainingTutorial} onClick={() => {
                      void edit({ type: 'removeEdge', id: selectedEdge.id }); setEdgeId('')
                    }}>Delete connection</button>
                    <span className="micro">Contribution {signed(selectedEdge.weight * (prediction?.activations[selectedEdge.from] ?? 0))}</span>
                  </div>
                </div>}
              </div>}
            </section>

            <section className="panel inspect-panel">
              <div className="panel-heading"><div className="section-icon"><SlidersHorizontal size={17} /></div><div>
                <h2>Inspector</h2><p>{selectedEdge ? selectedEdge.from + ' → ' + selectedEdge.to
                  : selectedNode ? labelNeuron(net, selectedNode) : 'Select a neuron to trace its connections.'}</p>
              </div></div>
              {layer !== null && <div className="inspect-body">
                <div className="neuron-picker">
                  <label className="field-label">Neuron
                    <select value={selectedNode?.id ?? ''} onChange={event => chooseNeuron(event.target.value)}>
                      <option value="">Choose a neuron</option>
                      {counts[layer].map(node => <option value={node.id} key={node.id}>{labelNeuron(net, node)} · {node.id.slice(0, 13)}</option>)}
                    </select>
                  </label>
                </div>
                {selectedNode && <div className="neuron-details">
                  {incoming.length > 0 && <details open={!selectedEdge}><summary>Incoming contributions · {incoming.length}</summary>
                    <div className="connection-list">
                      {incoming.map(({ link, contribution }) => <button key={link.id} onClick={() => selectGraphEdge(link.id)} aria-pressed={link.id === edgeId}>
                        <span>{link.from} → {link.to}</span><span>{signed(contribution)}</span>
                      </button>)}
                    </div></details>}
                  {outgoing.length > 0 && <label className="field-label">Outgoing connection
                    <select value="" onChange={event => selectGraphEdge(event.target.value)}><option value="">Choose a connection</option>
                      {outgoing.map(link => <option value={link.id} key={link.id}>{link.from} → {link.to}</option>)}</select>
                  </label>}
                </div>}
              </div>}
            </section>
          </div>

          <section className="panel training-panel">
            <div className="panel-heading"><div className="section-icon"><Activity size={18} /></div><div>
              <h2>Training</h2><p>{sampleCount.toLocaleString()} training examples · {heldCount.toLocaleString()} held out · {net.steps.toLocaleString()} batches completed</p>
            </div></div>
            <div className="training-actions">
              {running ? <button className="primary" disabled={trainingTutorial} onClick={() => void perform({ type: 'stop' })}>
                {trainingTutorial ? 'Training…' : <><Pause size={16} /> Pause</>}</button>
                : <button className="primary" disabled={!sampleCount || teaching || !!tutorial} onClick={() => void perform({
                  type: 'train', skill, batches: skill === 'numeric' ? 200 : 100,
                })}><Play size={15} /> Train brain</button>}
            </div>
            {currentTraining && <div className="training-metrics">
              <progress aria-label="Training batches completed" value={currentTraining.step} max={currentTraining.total} />
              <span>{currentTraining.step}/{currentTraining.total} batches</span>
              <span>{heldCount ? 'Held-out' : 'Training set'} accuracy <strong>{Math.round(currentTraining.before.accuracy * 100)}% → {Math.round(currentTraining.after.accuracy * 100)}%</strong></span>
              <span>Loss <strong>{currentTraining.before.loss.toFixed(2)} → {currentTraining.after.loss.toFixed(2)}</strong></span>
            </div>}
          </section>
        </div>}
      <footer><span><Check size={14} /> Training data stays in this browser.</span>
        {createElement('privacy-settings')}
        <a href="https://github.com/hassanraza-ai/ai-brain" target="_blank" rel="noreferrer"><GitBranch size={16} /> Source on GitHub <ArrowUpRight size={13} /></a></footer>
    </main>

    <input ref={file} type="file" hidden accept=".json,application/json" onChange={event => {
      const source = event.target.files?.[0]; event.target.value = ''; void importBrain(source)
    }} />
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => setOpenDialog(undefined)}>
      <div className="dialog-title"><h2 id="dialog-title">{openDialog && dialogTitles[openDialog]}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={() => setOpenDialog(undefined)}><X size={20} /></button></div>
      {openDialog === 'tutorials' && <ul className="tutorial-picker">
        {SKILLS.map(lesson => {
          const { icon: Icon, tab, tutorial: description } = COPY[lesson]
          return <li key={lesson}>
            <button className="tutorial-choice" aria-labelledby={lesson + '-tutorial-title'}
              aria-describedby={lesson + '-tutorial-description'} onClick={() => void startTutorial(lesson)}>
              <span className="section-icon"><Icon size={18} aria-hidden="true" /></span>
              <span>
                <strong id={lesson + '-tutorial-title'}>{tab}</strong>
                <span id={lesson + '-tutorial-description'}>{description}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </li>
        })}
      </ul>}
      {openDialog === 'help' && <div className="help-body"><p><strong>Teach.</strong> Draw and label an example, import a numeric dataset, or record moves in the agent grid.</p>
        <p><strong>Inspect.</strong> Click a neuron to see its activation. The inspector lists its incoming contributions.</p>
        <p><strong>Rewire.</strong> Tap or drag a neuron’s plus handle to add a forward connection. Click a wire to change its weight or pin a prediction.</p>
        <p><strong>Save.</strong> Your browser keeps checkpoints. Export a brain file from the settings to take it to another device.</p></div>}
      {openDialog === 'settings' && prefs}
      {openDialog === 'library' && view && <NetworkLibrary key={view.active.id} slots={view.slots} active={view.active}
        running={running || teaching} save={async name => {
          await send<'saveCopy'>({ type: 'saveCopy', name, layouts: currentGraphLayouts() })
          setOpenDialog(undefined)
          report('Created private copy “' + name + '”.')
        }}
        open={async id => { await send<'open'>({ type: 'open', id }); setOpenDialog(undefined) }}
        snapshot={exportSnapshot}
        importCopy={async (data, name) => {
          await send<'import'>({ type: 'import', data, name })
          const arrangedWorkspace = data.layouts?.[skill] ? skill : SKILLS.find(workspace => data.layouts?.[workspace])
          if (arrangedWorkspace) switchSkill(arrangedWorkspace)
          setOpenDialog(undefined)
        }} />}
    </dialog>
  </>
}

function COPY_ICON({ skill }: { skill: Skill }) {
  const Icon = COPY[skill].icon
  return <Icon size={18} />
}

createRoot(document.getElementById('root')!).render(<App />)
