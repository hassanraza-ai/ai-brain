import type { Skill } from './brain.ts'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Viewport = Point & { zoom: number }
export type GraphFocus = { layer: 0 | 1 | 2; page: number }
export type Layout = { viewport: Viewport; nodes: Record<string, Point>; focus?: GraphFocus }
export type NetworkLayouts = Partial<Record<Skill, Layout>>
export const graphLayoutKey = (id: string, skill: Skill) => 'ai-brain-layout-v1/' + id + '/' + skill

export const GRAPH_PAGE_SIZE = 8
export const initialViewport: Viewport = { x: 0, y: 0, zoom: 1 }
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const clampZoom = (zoom: number) => clamp(zoom, 0.25, 3)
const bound = (value: number) => clamp(value, -32, 32)

export function screenPoint(point: Point, viewport: Viewport, size: Size) {
  return {
    x: ((point.x - 0.5) * viewport.zoom + 0.5 + viewport.x) * size.width,
    y: ((point.y - 0.5) * viewport.zoom + 0.5 + viewport.y) * size.height,
  }
}

export function worldPoint(point: Point, viewport: Viewport, size: Size) {
  return {
    x: (point.x / size.width - 0.5 - viewport.x) / viewport.zoom + 0.5,
    y: (point.y / size.height - 0.5 - viewport.y) / viewport.zoom + 0.5,
  }
}

export function viewportCenter(viewport: Viewport): Point {
  return worldPoint({ x: 0.5, y: 0.5 }, viewport, { width: 1, height: 1 })
}

export function centerViewport(viewport: Viewport, point: Point): Viewport {
  return {
    ...viewport,
    x: bound((0.5 - point.x) * viewport.zoom),
    y: bound((0.5 - point.y) * viewport.zoom),
  }
}

export function panBy(viewport: Viewport, offset: Point, size: Size): Viewport {
  return { ...viewport, x: bound(viewport.x + offset.x / size.width), y: bound(viewport.y + offset.y / size.height) }
}

export function zoomAt(viewport: Viewport, zoom: number, anchor: Point, size: Size) {
  const world = worldPoint(anchor, viewport, size)
  const next = { ...viewport, zoom: clampZoom(zoom) }
  const moved = screenPoint(world, next, size)
  return panBy(next, { x: anchor.x - moved.x, y: anchor.y - moved.y }, size)
}

export function fitViewport(points: Point[]): Viewport {
  if (!points.length) return initialViewport
  const left = Math.min(0.18, ...points.map(point => point.x))
  const right = Math.max(0.82, ...points.map(point => point.x))
  const top = Math.min(0.16, ...points.map(point => point.y))
  const bottom = Math.max(0.88, ...points.map(point => point.y))
  const zoom = clampZoom(Math.min(1, 0.78 / (right - left), 0.78 / (bottom - top)))
  return { zoom, x: (0.5 - (left + right) / 2) * zoom, y: (0.52 - (top + bottom) / 2) * zoom }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function readPoint(value: unknown): Point | undefined {
  const { x, y } = record(value)
  if (typeof x !== 'number' || typeof y !== 'number' || !(Math.abs(x) <= 32 && Math.abs(y) <= 32)) return undefined
  return { x, y }
}

export function parseLayout(value: unknown, ids?: ReadonlySet<string>): Layout {
  const data = record(value)
  const point = readPoint(data.viewport)
  const { zoom } = record(data.viewport)
  const viewport = point && typeof zoom === 'number' && Number.isFinite(zoom)
    ? { ...point, zoom: clampZoom(zoom) } : initialViewport
  const nodes: Record<string, Point> = {}
  for (const [id, candidate] of Object.entries(record(data.nodes))) {
    if (!/^[hio][\da-z-]{1,50}$/.test(id) || (ids && !ids.has(id))) continue
    const coords = readPoint(candidate)
    if (coords) nodes[id] = coords
  }
  const { layer, page } = record(data.focus)
  if ((layer === 0 || layer === 1 || layer === 2) && typeof page === 'number'
    && Number.isSafeInteger(page) && page >= 0) return { viewport, nodes, focus: { layer, page } }
  return { viewport, nodes }
}

const pendingLayouts = new Map<string, Layout>()

export function readLayout(key: string, fallback?: Layout): Layout {
  const pending = pendingLayouts.get(key)
  if (pending) return pending
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) return parseLayout(JSON.parse(saved))
  } catch { /* The network can supply the original layout. */ }
  return fallback ?? { viewport: initialViewport, nodes: {} }
}

export function rememberLayout(key: string, layout: Layout) {
  pendingLayouts.set(key, layout)
}

export function writeLayout(key: string, layout: Layout) {
  try {
    localStorage.setItem(key, JSON.stringify(layout))
    if (pendingLayouts.get(key) === layout) pendingLayouts.delete(key)
  } catch { /* The current visit still has the latest layout in memory. */ }
}
