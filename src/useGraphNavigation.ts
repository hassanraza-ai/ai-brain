import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { centerViewport, fitViewport, initialViewport, panBy, readLayout, rememberLayout, screenPoint, worldPoint, writeLayout, zoomAt } from './graphLayout.ts'
import type { Layout, Point, Size, Viewport } from './graphLayout.ts'

type NodePlacement = { id: string; point: Point }
type Pointer = { point: Point; start: Point; viewport: Viewport; node?: NodePlacement; moved: boolean }
type Pinch = { center: Point; distance: number; viewport: Viewport }
const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const center = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function useGraphNavigation(key: string, size: Size, initialLayout?: Layout) {
  const [layout, setLayout] = useState(() => readLayout(key, initialLayout))
  const [viewport, setViewport] = useState(layout.viewport)
  const [preview, setPreview] = useState<NodePlacement>()
  const [panning, setPanning] = useState(false)
  const snapshot = useRef(layout)
  const camera = useRef(viewport)
  const dragged = useRef<NodePlacement | undefined>(undefined)
  const pointers = useRef(new Map<number, Pointer>())
  const pinch = useRef<Pinch | undefined>(undefined)
  const ignoreClick = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dirty = useRef(false)
  const bounds = useRef<HTMLDivElement>(null)

  function local(clientX: number, clientY: number) {
    const box = bounds.current!.getBoundingClientRect()
    return { x: clientX - box.left, y: clientY - box.top }
  }

  function updateViewport(next: Viewport) {
    camera.current = next
    setViewport(next)
  }

  function persist(next = snapshot.current) {
    snapshot.current = next
    rememberLayout(key, next)
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      writeLayout(key, snapshot.current)
      dirty.current = false
    }, 140)
  }

  useEffect(() => {
    const flush = () => {
      if (dirty.current) writeLayout(key, snapshot.current)
      dirty.current = false
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      clearTimeout(timer.current)
      flush()
    }
  }, [key])

  function saveCamera(next: Viewport) {
    updateViewport(next)
    persist({ ...snapshot.current, viewport: next })
  }

  function zoomBy(factor: number, anchor = { x: size.width / 2, y: size.height / 2 }) {
    saveCamera(zoomAt(camera.current, camera.current.zoom * factor, anchor, size))
  }

  useEffect(() => {
    const element = bounds.current!
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (pointers.current.size || !size.width || !size.height) return
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1
      zoomBy(Math.exp(-event.deltaY * multiplier * 0.0018), local(event.clientX, event.clientY))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [size, key])

  function drop(node: NodePlacement) {
    const next = { ...snapshot.current, nodes: { ...snapshot.current.nodes, [node.id]: node.point } }
    setLayout(next)
    persist(next)
  }

  function begin(event: PointerEvent<HTMLElement | SVGElement>, node?: NodePlacement) {
    if (!size.width || !size.height || (event.button !== 0 && event.button !== 1) || pointers.current.size >= 2) return
    if (pointers.current.size && event.pointerType !== 'touch') return
    const point = local(event.clientX, event.clientY)
    const pointer = { point, start: point, viewport: camera.current, node: event.button === 1 ? undefined : node, moved: false }
    const other = pointers.current.values().next().value
    pointers.current.set(event.pointerId, pointer)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (event.button === 1) event.preventDefault()
    if (!other) {
      ignoreClick.current = false
      return
    }
    ignoreClick.current = true
    dragged.current = undefined
    setPreview(undefined)
    pinch.current = { center: center(other.point, point), distance: Math.max(1, distance(other.point, point)), viewport: camera.current }
    setPanning(true)
  }

  function move(event: PointerEvent) {
    const pointer = pointers.current.get(event.pointerId)
    if (!pointer) return false
    pointer.point = local(event.clientX, event.clientY)
    if (pinch.current) {
      const [first, second] = pointers.current.values()
      const start = pinch.current
      const zoom = start.viewport.zoom * distance(first.point, second.point) / start.distance
      updateViewport(panBy(zoomAt(start.viewport, zoom, start.center, size), delta(center(first.point, second.point), start.center), size))
      return true
    }
    if (!pointer.moved && distance(pointer.point, pointer.start) < 4) return true
    pointer.moved = true
    ignoreClick.current = true
    const offset = delta(pointer.point, pointer.start)
    if (pointer.node) {
      const origin = screenPoint(pointer.node.point, pointer.viewport, size)
      const point = worldPoint({ x: origin.x + offset.x, y: origin.y + offset.y }, pointer.viewport, size)
      dragged.current = { id: pointer.node.id, point }
      setPreview(dragged.current)
    } else {
      setPanning(true)
      updateViewport(panBy(pointer.viewport, offset, size))
    }
    return true
  }

  function end(event: PointerEvent, cancelled = false) {
    const pointer = pointers.current.get(event.pointerId)
    if (!pointer) return
    if (!cancelled) move(event)
    pointers.current.delete(event.pointerId)
    if (pinch.current) {
      pinch.current = undefined
      const remaining = pointers.current.values().next().value
      if (remaining) {
        remaining.start = remaining.point
        remaining.viewport = camera.current
        remaining.node = undefined
        remaining.moved = true
      }
      saveCamera(camera.current)
    } else if (pointer.moved && !pointer.node) saveCamera(camera.current)
    else if (!cancelled && dragged.current) drop(dragged.current)
    dragged.current = undefined
    setPreview(undefined)
    setPanning(pointers.current.size > 0)
  }

  function reset() {
    updateViewport(initialViewport)
    const next = { viewport: initialViewport, nodes: {} }
    setLayout(next)
    persist(next)
  }

  return {
    bounds, viewport, preview, nodes: layout.nodes, panning, ignoreClick,
    active: () => pointers.current.size > 0,
    begin, move, end, drop, zoomBy, reset,
    pan: (offset: Point) => saveCamera(panBy(camera.current, offset, size)),
    fit: (points: Point[]) => saveCamera(fitViewport(points)),
    jump: (point: Point) => saveCamera(centerViewport(camera.current, point)),
  }
}
