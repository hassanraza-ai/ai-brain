import { useRef } from 'react'
import type { PointerEvent } from 'react'
import { viewportCenter } from './graphLayout.ts'
import type { Point, Viewport } from './graphLayout.ts'

export type MinimapNode = Point & { id: string; color: string }

const percent = (value: number) => value * 100 + '%'
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

export function GraphMinimap({ nodes, viewport, jump }: {
  nodes: MinimapNode[]
  viewport: Viewport
  jump: (point: Point) => void
}) {
  const pointer = useRef<number | null>(null)
  const left = Math.min(0, ...nodes.map(node => node.x)) - 0.06
  const right = Math.max(1, ...nodes.map(node => node.x)) + 0.06
  const top = Math.min(0, ...nodes.map(node => node.y)) - 0.06
  const bottom = Math.max(1, ...nodes.map(node => node.y)) + 0.06
  const width = right - left
  const height = bottom - top
  const xAt = (x: number) => (x - left) / width
  const yAt = (y: number) => (y - top) / height
  const center = viewportCenter(viewport)
  const half = 0.5 / viewport.zoom
  const startX = xAt(center.x - half)
  const endX = xAt(center.x + half)
  const startY = yAt(center.y - half)
  const endY = yAt(center.y + half)
  const outside = startX >= 1 || startY >= 1 || endX <= 0 || endY <= 0

  function navigate(event: PointerEvent<HTMLButtonElement>) {
    const button = event.currentTarget
    const box = button.getBoundingClientRect()
    jump({
      x: left + clamp((event.clientX - box.left - button.clientLeft) / button.clientWidth) * width,
      y: top + clamp((event.clientY - box.top - button.clientTop) / button.clientHeight) * height,
    })
  }

  return <div className="graph-minimap">
    <span className="minimap-label" aria-hidden="true">Minimap</span>
    <button type="button" className="minimap-map" aria-label="Graph minimap"
      aria-describedby="minimap-instructions" title="Click or drag to jump around the graph"
      onPointerDown={event => {
        if (event.button !== 0 || pointer.current !== null) return
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        navigate(event)
      }}
      onPointerMove={event => { if (pointer.current === event.pointerId) navigate(event) }}
      onPointerUp={event => { if (pointer.current === event.pointerId) navigate(event) }}
      onLostPointerCapture={event => { if (pointer.current === event.pointerId) pointer.current = null }}
      onClick={event => {
        if (event.detail === 0) jump({ x: (left + right) / 2, y: (top + bottom) / 2 })
      }}
      onKeyDown={event => {
        const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
        const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
        if (!dx && !dy) return
        event.preventDefault()
        jump({ x: clamp(center.x + dx * width / 8, left, right), y: clamp(center.y + dy * height / 8, top, bottom) })
      }}>
      <span className="minimap-content" aria-hidden="true">
        {nodes.map(node => <span className="minimap-node" key={node.id}
          style={{ left: percent(xAt(node.x)), top: percent(yAt(node.y)), background: node.color }} />)}
        {!outside && <span className="minimap-viewport" style={{ left: percent(startX), top: percent(startY),
          width: percent(endX - startX), height: percent(endY - startY) }} />}
        <span className="minimap-center" style={{ left: percent(clamp(xAt(center.x), 0.035, 0.965)),
          top: percent(clamp(yAt(center.y), 0.055, 0.945)) }} />
      </span>
    </button>
    <span className="visually-hidden" id="minimap-instructions">
      Shows the current graph page and viewport. Click or drag to jump. Use the arrow keys to move or Enter to center.
    </span>
  </div>
}
