import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Focus, Minus, Plus, RotateCcw } from 'lucide-react'
import { edgeId } from './brain.ts'
import type { Edge, Network, Neuron, Prediction } from './brain.ts'
import { GRAPH_PAGE_SIZE as PAGE, screenPoint, worldPoint } from './graphLayout.ts'
import type { Layout, Point } from './graphLayout.ts'
import { GraphMinimap } from './GraphMinimap.tsx'
import { useGraphNavigation } from './useGraphNavigation.ts'

type GraphProps = {
  layoutKey: string
  initialLayout?: Layout
  net: Network
  prediction?: Prediction
  neuron: string
  edge: string
  layer: number | null
  page: number
  setLayer: (layer: number | null) => void
  chooseNeuron: (id: string) => void
  chooseEdge: (id: string) => void
  editable: boolean
  linkFrom: string
  setLinkFrom: (id: string) => void
  connect: (from: string, to: string) => void
}
type Dot = { id: string; x: number; y: number; radius: number; height?: number; layer?: number }
type Line = { id: string; from: Dot; to: Dot }
type Position = Dot & { node: Neuron; world: Point }
type Drag = { id: string; startX: number; startY: number }
const accents = ['#80d9e6', '#a9edbd', '#ffc489']
const columnX = (group: number) => 0.18 + group * 0.32
const arrowOffsets: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
}

export const LAYER_NAMES = ['Inputs', 'Hidden', 'Outputs']
export { PAGE }
export const labelNeuron = (net: Network, node: Neuron) => node.layer === 1 ? 'Neuron ' + node.id.slice(1, 8)
  : (node.layer === 0 ? net.inputs : net.labels)[Number(node.id.slice(1))]

function curve(ctx: CanvasRenderingContext2D, a: Dot, b: Dot) {
  const mid = (a.x + b.x) / 2
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y)
  ctx.stroke()
}

export function Graph({ layoutKey, initialLayout, net, prediction, neuron, edge, layer, page, setLayer, chooseNeuron, chooseEdge,
  editable, linkFrom, setLinkFrom, connect }: GraphProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const hit = useRef<{ dots: Dot[]; lines: Line[] }>({ dots: [], lines: [] })
  const [hover, setHover] = useState('')
  const [wire, setWire] = useState<{ id: string; x: number; y: number }>()
  const dragging = useRef<Drag | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const navigation = useGraphNavigation(layoutKey, size, initialLayout)
  const { viewport, nodes: placements, preview } = navigation
  const { zoom } = viewport
  const nodeScale = Math.min(1.65, Math.max(0.75, zoom))

  useEffect(() => {
    const el = canvas.current!
    const resize = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      setSize({ width, height })
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])

  const groups = useMemo(() => LAYER_NAMES.map((_, index) => net.neurons.filter(node => node.layer === index)), [net.neurons])
  const nodeById = useMemo(() => new Map(net.neurons.map(node => [node.id, node])), [net.neurons])
  const edgeIds = useMemo(() => new Set(net.edges.map(link => link.id)), [net.edges])
  const source = nodeById.get(linkFrom)
  const visibleGroups = useMemo(() => {
    if (layer === null) return []
    const selected = net.edges.find(link => link.id === edge)
    const preferred = new Set([selected?.from, selected?.to, neuron, linkFrom])
    const priority = (node: Neuron) => {
      if (preferred.has(node.id)) return 2
      return source && node.layer > source.layer && !edgeIds.has(edgeId(source.id, node.id)) ? 1 : 0
    }
    return groups.map((group, i) => i === layer ? group.slice(page * PAGE, (page + 1) * PAGE)
      : [...group].sort((a, b) => priority(b) - priority(a)).slice(0, PAGE))
  }, [edge, edgeIds, groups, layer, linkFrom, net.edges, neuron, page, source])
  const visibleLinks = useMemo(() => {
    if (!visibleGroups.length) return []
    const ids = new Set(visibleGroups.flat().map(node => node.id))
    return net.edges.filter(link => ids.has(link.from) && ids.has(link.to))
  }, [net.edges, visibleGroups])
  const positions = useMemo(() => {
    if (!size.width || !size.height) return []
    const spacing = Math.min((size.height - 68) / PAGE, 32) / size.height
    return visibleGroups.flatMap((group, layerIndex): Position[] => group.map((node, index) => {
      const world = (preview?.id === node.id ? preview.point : placements[node.id]) ?? {
        x: columnX(layerIndex), y: 0.52 + (index - (group.length - 1) / 2) * spacing,
      }
      return { id: node.id, node, world, ...screenPoint(world, viewport, size), radius: 13 * nodeScale }
    }))
  }, [visibleGroups, size, viewport, preview, placements, nodeScale])
  const shown = useMemo(() => new Map(positions.map(dot => [dot.id, dot])), [positions])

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
    const yAt = (value: number) => screenPoint({ x: 0, y: value / height }, viewport, size).y
    const midY = yAt(height * 0.52)
    const center = (group: number) => screenPoint({ x: columnX(group), y: 0 }, viewport, size).x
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
          y: yAt(height * 0.52 + (Math.floor(i / columns) - (Math.ceil(count / columns) - 1) / 2) * 24),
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
        const tint = accents[i]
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
        ctx.fillText(LAYER_NAMES[i].toUpperCase(), x, yAt(height * 0.52 - 98))
        ctx.font = '12px monospace'
        ctx.fillStyle = '#e1ebe2'
        ctx.fillText(group.length + ' neurons', x, yAt(height * 0.52 + 97))
        ctx.font = '10px monospace'
        ctx.fillStyle = '#a2bcaa'
        ctx.fillText('mean |a| ' + activity.toFixed(2), x, yAt(height * 0.52 + 116))
        dots.push({ id: String(i), x, y: midY, radius: Math.max(radius, 38), height: 76 * zoom, layer: i })
      })
    } else {
      for (let i = 0; i < groups.length; i++) {
        const x = center(i)
        const top = yAt(36)
        const bottom = yAt(height - 29)
        ctx.fillStyle = accents[i] + '0c'
        ctx.fillRect(x - 24 * nodeScale, top, 48 * nodeScale, bottom - top)
        ctx.strokeStyle = accents[i] + '21'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x, top)
        ctx.lineTo(x, bottom)
        ctx.stroke()
        ctx.fillStyle = accents[i]
        ctx.font = '600 10px system-ui'
        ctx.fillText(LAYER_NAMES[i].toUpperCase(), x, yAt(19))
      }
      function drawLink(link: Edge) {
        const a = shown.get(link.from)
        const b = shown.get(link.to)
        if (!a || !b) return
        const chosen = link.id === edge || link.id === hover
        const related = link.from === neuron || link.to === neuron
        ctx.lineWidth = chosen ? 2.6 : related ? 1.45 : 0.85
        ctx.strokeStyle = chosen ? '#f4ffde'
          : (link.weight < 0 ? '#eda18c' : '#85d6b4') + (related ? 'aa' : neuron ? '25' : '60')
        ctx.setLineDash(link.frozen ? [4, 3] : [])
        curve(ctx, a, b)
        ctx.setLineDash([])
        lines.push({ id: link.id, from: a, to: b })
        if (chosen) {
          ctx.fillStyle = '#f4ffde'
          ctx.beginPath()
          ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 3.2, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
      const highlighted = visibleLinks.find(link => link.id === (hover || edge))
      visibleLinks.forEach(link => { if (link !== highlighted) drawLink(link) })
      if (highlighted) drawLink(highlighted)
      const dragged = wire && shown.get(wire.id)
      if (dragged && wire) {
        ctx.strokeStyle = '#ddffa7'
        ctx.lineWidth = 2
        ctx.setLineDash([6, 4])
        curve(ctx, dragged, { id: '', x: wire.x, y: wire.y, radius: 0 })
      }
    }
    hit.current = { dots, lines }
  }, [net, prediction, neuron, edge, layer, size, zoom, groups, shown, hover, wire, visibleLinks, viewport, nodeScale])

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
      if (x < Math.min(from.x, to.x) - 8 || x > Math.max(from.x, to.x) + 8
        || y < Math.min(from.y, to.y) - 8 || y > Math.max(from.y, to.y) + 8) continue
      // Measure against the same curve drawn on the canvas, including wires running leftward or vertically.
      let previous: Point = from
      let distance = Infinity
      for (let sample = 1; sample <= 18; sample++) {
        const t = sample / 18
        const next = {
          x: from.x + (to.x - from.x) * (3 * t - 3 * t * t + 2 * t ** 3) / 2,
          y: from.y + (to.y - from.y) * t * t * (3 - 2 * t),
        }
        const dx = next.x - previous.x
        const dy = next.y - previous.y
        const length = dx * dx + dy * dy
        const offset = length ? Math.min(1, Math.max(0, ((x - previous.x) * dx + (y - previous.y) * dy) / length)) : 0
        distance = Math.min(distance, (x - previous.x - dx * offset) ** 2 + (y - previous.y - dy * offset) ** 2)
        previous = next
      }
      if (distance <= best) { best = distance; line = candidate }
    }
    return { dot, line }
  }

  function destination(node: Neuron) {
    return editable && source && node.layer > source.layer && !edgeIds.has(edgeId(source.id, node.id))
  }

  const fit = () => navigation.fit(positions.map(dot => dot.world))
  const minimapNodes = layer === null
    ? groups.flatMap((group, index) => group.length ? [{ id: 'layer-' + index, x: columnX(index), y: 0.52, color: accents[index] }] : [])
    : positions.map(dot => ({ ...dot.world, id: dot.id, color: accents[dot.node.layer] }))
  return <div className="graph-viewport">
    <div ref={navigation.bounds} className={'graph-surface' + (navigation.panning ? ' graph-panning' : '')}
      style={{
        backgroundSize: 16 * zoom + 'px ' + 16 * zoom + 'px, auto',
        backgroundPosition: (viewport.x * size.width + 8) + 'px ' + (viewport.y * size.height + 8) + 'px, center',
      }}
      onPointerMove={event => {
        if (navigation.move(event)) return
        if (event.target !== canvas.current) return
        const { dot, line } = target(event.clientX, event.clientY)
        setHover(line?.id ?? (dot ? 'group' : ''))
      }}
      onPointerUp={event => navigation.end(event)}
      onPointerCancel={event => navigation.end(event, true)}
      onClickCapture={event => {
        if (event.detail !== 0 && navigation.ignoreClick.current
          && (event.target === canvas.current || (event.target as HTMLElement).closest('.graph-neuron'))) {
          event.stopPropagation()
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && linkFrom) { event.stopPropagation(); setLinkFrom('') }
      }}>
      <canvas ref={canvas} role="img" tabIndex={0}
        aria-label="Neural network. Drag the background or use arrow keys to pan. Scroll or press plus and minus to zoom."
        style={{ cursor: navigation.panning ? 'grabbing' : hover ? 'pointer' : 'grab' }}
        onPointerDown={event => navigation.begin(event)}
        onKeyDown={event => {
          const direction = arrowOffsets[event.key]
          if (direction) {
            event.preventDefault()
            navigation.pan({ x: -direction.x * 28, y: -direction.y * 28 })
          } else if (event.key === '=' || event.key === '+' || event.key === '-') {
            event.preventDefault()
            navigation.zoomBy(event.key === '-' ? 1 / 1.2 : 1.2)
          } else if (event.key === 'Home') { event.preventDefault(); fit() }
        }}
        onPointerLeave={() => setHover('')}
        onClick={event => {
          const { dot, line } = target(event.clientX, event.clientY)
          if (dot?.layer !== undefined) setLayer(dot.layer)
          else if (line) chooseEdge(line.id)
        }} />
      {positions.map(dot => {
        const { node } = dot
        const name = labelNeuron(net, node)
        const selected = neuron === node.id || source?.id === node.id
        const available = !!destination(node)
        const activation = Math.abs(prediction?.activations[node.id] ?? 0)
        const visibleName = node.layer === 1 ? node.id.slice(0, 7) : name
        return <div key={node.id} className="graph-node" data-layer={node.layer}
          style={{ left: dot.x, top: dot.y, '--node-color': accents[node.layer], '--node-zoom': nodeScale } as CSSProperties}>
          <button type="button" className={'graph-neuron' + (available ? ' graph-destination' : '')}
            aria-label={(available ? 'Connect to ' : 'Select ') + name} aria-pressed={selected}
            title={available ? 'Connect to ' + name : name + ' (drag to move)'}
            onPointerDown={event => {
              if (!linkFrom) navigation.begin(event, { id: node.id, point: dot.world })
            }}
            onKeyDown={event => {
              const direction = arrowOffsets[event.key]
              if (!direction || linkFrom) return
              event.preventDefault()
              const point = worldPoint({ x: dot.x + 12 * direction.x, y: dot.y + 12 * direction.y }, viewport, size)
              navigation.drop({ id: node.id, point })
            }}
            onClick={() => {
              if (available) connect(source!.id, node.id)
              else if (!linkFrom) chooseNeuron(node.id)
              else if (node.id === linkFrom) setLinkFrom('')
            }}>
            <span className="graph-node-core" style={{ opacity: selected ? 1 : 0.65 + Math.min(0.35, 0.35 * activation) }} />
            <span className="graph-node-label">{visibleName}</span>
          </button>
          {editable && node.layer < 2 && <button type="button" className="graph-port"
            title={'Connect from ' + name + ' (tap or drag)'} aria-label={'Connect from ' + name}
            aria-pressed={source?.id === node.id}
            onPointerDown={event => {
              if (event.button !== 0 || navigation.active()) return
              event.currentTarget.setPointerCapture(event.pointerId)
              dragging.current = { id: node.id, startX: event.clientX, startY: event.clientY }
            }}
            onPointerMove={event => {
              const drag = dragging.current
              if (drag?.id !== node.id || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return
              const bounds = canvas.current!.getBoundingClientRect()
              setWire({ id: node.id, x: event.clientX - bounds.left, y: event.clientY - bounds.top })
            }}
            onPointerUp={event => {
              const drag = dragging.current
              dragging.current = null
              setWire(undefined)
              if (!drag) return
              const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 5
              if (!moved) { setLinkFrom(linkFrom === node.id ? '' : node.id); return }
              const bounds = canvas.current!.getBoundingClientRect()
              const to = positions.find(point => point.node.layer > node.layer
                && Math.abs(event.clientX - bounds.left - point.x) <= point.radius + 7
                && Math.abs(event.clientY - bounds.top - point.y) <= point.radius + 2)
              if (to) connect(node.id, to.id)
            }}
            onPointerCancel={() => { dragging.current = null; setWire(undefined) }}
            onClick={event => { if (event.detail === 0) setLinkFrom(linkFrom === node.id ? '' : node.id) }}>
            +
          </button>}
        </div>
      })}
    </div>
    <div className="graph-navigation">
      <GraphMinimap nodes={minimapNodes} viewport={viewport} jump={navigation.jump} />
      <div className="graph-tools" aria-label="Graph view controls">
        <button title="Reset layout" aria-label="Reset layout" onClick={navigation.reset}><RotateCcw size={14} /></button>
        <button title="Zoom out" aria-label="Zoom out" onClick={() => navigation.zoomBy(1 / 1.2)}><Minus size={15} /></button>
        <span className="graph-zoom-level" aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
        <button title="Zoom in" aria-label="Zoom in" onClick={() => navigation.zoomBy(1.2)}><Plus size={15} /></button>
        <button title="Fit graph" aria-label="Fit graph" onClick={fit}><Focus size={15} /></button>
      </div>
    </div>
  </div>
}
