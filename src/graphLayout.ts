export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Viewport = Point & { zoom: number }
export type Layout = { viewport: Viewport; nodes: Record<string, Point> }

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

function validPoint(point: Point | undefined) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) && Math.abs(point.x) <= 32 && Math.abs(point.y) <= 32
}

export function readLayout(key: string): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Layout> | null
    const view = saved?.viewport
    return {
      viewport: view && validPoint(view) && Number.isFinite(view.zoom)
        ? { ...view, zoom: clampZoom(view.zoom) } : initialViewport,
      nodes: Object.fromEntries(Object.entries(saved?.nodes ?? {}).filter(([id, point]) =>
        /^[hio][\da-z-]{1,50}$/.test(id) && validPoint(point))),
    }
  } catch {
    return { viewport: initialViewport, nodes: {} }
  }
}

export function writeLayout(key: string, layout: Layout) {
  try { localStorage.setItem(key, JSON.stringify(layout)) } catch { /* Layout stays usable for the current visit. */ }
}
