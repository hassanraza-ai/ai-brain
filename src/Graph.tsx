import { useEffect, useRef, useState } from 'react'
import { Focus, Minus, Plus } from 'lucide-react'
import type { Edge, Network, Neuron, Prediction } from './brain.ts'

type GraphProps = {
  net: Network
  prediction?: Prediction
  neuron: string
  edge: string
  layer: number | null
  page: number
  setLayer: (layer: number | null) => void
  chooseNeuron: (id: string) => void
  chooseEdge: (id: string) => void
}
type Dot = { id: string; x: number; y: number; radius: number; height?: number; layer?: number }
type Line = { id: string; from: Dot; to: Dot }

export const LAYER_NAMES = ['Inputs', 'Hidden', 'Outputs']
export const PAGE = 8
export const labelNeuron = (net: Network, node: Neuron) => node.layer === 1 ? 'Neuron ' + node.id.slice(1, 8)
  : (node.layer === 0 ? net.inputs : net.labels)[Number(node.id.slice(1))]

function curve(ctx: CanvasRenderingContext2D, a: Dot, b: Dot) {
  const mid = (a.x + b.x) / 2
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y)
  ctx.stroke()
}

export function Graph({ net, prediction, neuron, edge, layer, page, setLayer, chooseNeuron, chooseEdge }: GraphProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const hit = useRef<{ dots: Dot[]; lines: Line[] }>({ dots: [], lines: [] })
  const [zoom, setZoom] = useState(1)
  const [hover, setHover] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const el = canvas.current!
    const resize = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      setSize({ width, height })
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])

  useEffect(() => {
    const el = canvas.current!
    const { width, height } = size
    if (!width || !height) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    el.width = Math.round(width * ratio)
    el.height = Math.round(height * ratio)
    const ctx = el.getContext('2d')!
    ctx.scale(ratio, ratio)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const midY = height * 0.52
    const yAt = (value: number) => midY + (value - midY) * zoom
    const xAt = (value: number) => width / 2 + (value - width / 2) * zoom
    const center = (group: number) => xAt(width * (0.18 + group * 0.32))
    const groups = LAYER_NAMES.map((_, index) => net.neurons.filter(node => node.layer === index))
    const dots: Dot[] = []
    const lines: Line[] = []
    if (layer === null) {
      const representatives = groups.map((group, groupIndex) => {
        const columns = groupIndex === 1 ? 3 : groupIndex === 0 ? 2 : 1
        const rows = groupIndex === 1 ? 5 : groupIndex === 0 ? 5 : Math.min(5, group.length)
        const count = Math.min(columns * rows, group.length)
        return Array.from({ length: count }, (_, i): Dot => ({
          id: group[Math.floor(i * group.length / count)].id,
          x: center(groupIndex) + ((i % columns) - (columns - 1) / 2) * 18 * zoom,
          y: yAt(midY + (Math.floor(i / columns) - (Math.ceil(count / columns) - 1) / 2) * 24),
          radius: 3.8 * zoom,
        }))
      })
      const bins = new Map<string, Dot>()
      groups.forEach((group, i) => group.forEach((node, index) => {
        const dotsInGroup = representatives[i]
        bins.set(node.id, dotsInGroup[Math.min(dotsInGroup.length - 1, Math.ceil((index + 1) * dotsInGroup.length / group.length) - 1)])
      }))
      const bundles = new Map<string, { from: Dot; to: Dot; count: number }>()
      for (const link of net.edges) {
        const from = bins.get(link.from)!
        const to = bins.get(link.to)!
        const key = from.id + '>' + to.id
        const existing = bundles.get(key)
        if (existing) existing.count++
        else bundles.set(key, { from, to, count: 1 })
      }
      ctx.lineWidth = 0.85
      for (const { from, to, count } of bundles.values()) {
        ctx.strokeStyle = 'rgba(155, 237, 186,' + (0.12 + Math.min(0.26, Math.log2(count + 1) * 0.037)) + ')'
        curve(ctx, from, to)
      }
      groups.forEach((group, i) => {
        const x = center(i)
        const tint = ['#b6eec8', '#ff895f', '#b6eec8'][i]
        const radius = (width < 450 ? 36 : 47) * zoom
        const activity = group.reduce((sum, node) => sum + Math.abs(prediction?.activations[node.id] ?? 0), 0) / (group.length || 1)
        const glow = ctx.createRadialGradient(x, midY, 2, x, midY, radius * 1.6)
        glow.addColorStop(0, i === 1 ? 'rgba(255,113,67,.18)' : 'rgba(136,239,175,.12)')
        glow.addColorStop(1, 'transparent')
        ctx.fillStyle = glow
        ctx.fillRect(x - radius * 1.6, midY - radius * 1.6, radius * 3.2, radius * 3.2)
        ctx.beginPath()
        ctx.ellipse(x, midY, radius, 73 * zoom, 0, 0, Math.PI * 2)
        ctx.strokeStyle = i === 1 ? '#774939' : '#345747'
        ctx.lineWidth = 1
        ctx.stroke()
        for (const dot of representatives[i]) {
          const active = Math.abs(prediction?.activations[dot.id] ?? 0)
          ctx.beginPath()
          ctx.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2)
          ctx.fillStyle = tint
          ctx.globalAlpha = 0.4 + Math.min(0.6, active * 0.6)
          ctx.fill()
          ctx.globalAlpha = 1
        }
        ctx.font = '600 12px system-ui'
        ctx.fillStyle = tint
        ctx.fillText(LAYER_NAMES[i].toUpperCase(), x, yAt(midY - 98))
        ctx.font = '12px monospace'
        ctx.fillStyle = '#e1ebe2'
        ctx.fillText(group.length + ' neurons', x, yAt(midY + 97))
        ctx.font = '10px monospace'
        ctx.fillStyle = '#a2bcaa'
        ctx.fillText('mean |a| ' + activity.toFixed(2), x, yAt(midY + 116))
        dots.push({ id: String(i), x, y: midY, radius: Math.max(radius, 38), height: 76 * zoom, layer: i })
      })
    } else {
      const selected = net.edges.find(link => link.id === edge)
      const detail = groups[layer].slice(page * PAGE, (page + 1) * PAGE)
      const focusIds = new Set(detail.map(node => node.id))
      const relatives = new Set<string>()
      for (const link of net.edges) {
        if (focusIds.has(link.from)) relatives.add(link.to)
        if (focusIds.has(link.to)) relatives.add(link.from)
      }
      const shown = new Map<string, Dot>()
      groups.forEach((group, i) => {
        const visible = i === layer ? detail : group.filter(node => relatives.has(node.id)
          || node.id === selected?.from || node.id === selected?.to)
          .sort((a, b) => Number(b.id === neuron || b.id === selected?.from || b.id === selected?.to)
            - Number(a.id === neuron || a.id === selected?.from || a.id === selected?.to)).slice(0, PAGE)
        visible.forEach((node, j) => {
          const dot = { id: node.id, x: center(i), y: yAt(midY + (j - (visible.length - 1) / 2) * 28), radius: 13 }
          shown.set(node.id, dot)
          dots.push(dot)
        })
        ctx.fillStyle = '#a2bcaa'
        ctx.font = '600 10px system-ui'
        ctx.fillText(LAYER_NAMES[i].toUpperCase(), center(i), 22)
      })
      const drawLink = (link: Edge) => {
        const a = shown.get(link.from)
        const b = shown.get(link.to)
        if (!a || !b) return
        const chosen = link.id === edge
        ctx.lineWidth = chosen ? 2.4 : 0.9
        ctx.strokeStyle = chosen ? '#fdf4e5' : link.weight < 0 ? 'rgba(255,131,89,.43)' : 'rgba(162,232,187,.34)'
        curve(ctx, a, b)
        const x = (a.x + b.x) / 2
        const y = (a.y + b.y) / 2
        lines.push({ id: link.id, from: a, to: b })
        if (chosen) {
          ctx.fillStyle = '#fdf4e5'
          ctx.beginPath()
          ctx.arc(x, y, 3, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
      net.edges.forEach(link => { if (link !== selected) drawLink(link) })
      if (selected) drawLink(selected)
      dots.forEach(dot => {
        const active = Math.abs(prediction?.activations[dot.id] ?? 0)
        ctx.beginPath()
        ctx.arc(dot.x, dot.y, dot.id === neuron ? 8 : 5, 0, 2 * Math.PI)
        ctx.fillStyle = dot.id === neuron ? '#ff895f' : '#b6eec8'
        ctx.globalAlpha = dot.id === neuron ? 1 : 0.5 + Math.min(0.5, active * 0.5)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.fillStyle = '#d6e6da'
        ctx.font = '10px monospace'
        ctx.fillText(dot.id.slice(0, 7), dot.x, dot.y + 11)
      })
    }
    hit.current = { dots, lines }
  }, [net, prediction, neuron, edge, layer, page, size, zoom])

  function target(clientX: number, clientY: number) {
    const bounds = canvas.current!.getBoundingClientRect()
    const x = clientX - bounds.left
    const y = clientY - bounds.top
    const dot = hit.current.dots.find(point =>
      ((x - point.x) / point.radius) ** 2 + ((y - point.y) / (point.height ?? point.radius)) ** 2 < 1)
    let line: Line | undefined
    let best = 64
    if (!dot) for (const candidate of hit.current.lines) {
      const { from, to } = candidate
      if (x < from.x - 8 || x > to.x + 8 || y < Math.min(from.y, to.y) - 8 || y > Math.max(from.y, to.y) + 8) continue
      let left = 0
      let right = 1
      // The curve moves monotonically between columns, so find its height at the pointer's x.
      for (let i = 0; i < 10; i++) {
        const t = (left + right) / 2
        const fraction = (3 * t - 3 * t * t + 2 * t ** 3) / 2
        if (from.x + (to.x - from.x) * fraction < x) left = t
        else right = t
      }
      const t = (left + right) / 2
      const curveY = from.y + (to.y - from.y) * t * t * (3 - 2 * t)
      const distance = (y - curveY) ** 2
      if (distance <= best) { best = distance; line = candidate }
    }
    return { dot, line }
  }

  return <div className="graph-surface">
    <canvas ref={canvas} role="img" aria-label="Neural network. Use the layer and neuron controls to navigate with a keyboard."
      style={{ cursor: hover ? 'pointer' : 'default' }}
      onPointerMove={event => { const t = target(event.clientX, event.clientY); setHover(!!(t.dot || t.line)) }}
      onPointerUp={event => {
        const { dot, line } = target(event.clientX, event.clientY)
        if (dot?.layer !== undefined) setLayer(dot.layer)
        else if (dot) chooseNeuron(dot.id)
        else if (line) chooseEdge(line.id)
      }} />
    <div className="graph-tools" aria-label="Graph zoom">
      <button title="Zoom out" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(0.65, value - 0.15))}><Minus size={15} /></button>
      <button title="Fit graph" aria-label="Fit graph" onClick={() => setZoom(1)}><Focus size={15} /></button>
      <button title="Zoom in" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(1.6, value + 0.15))}><Plus size={15} /></button>
    </div>
  </div>
}
