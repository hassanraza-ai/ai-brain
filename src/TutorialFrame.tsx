import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { BookOpen, X } from 'lucide-react'

export function TutorialFrame({ step, title, busy, compact, onExit, children }: {
  step: number
  title: string
  busy: boolean
  compact?: boolean
  onExit: () => void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [step])

  return <section className={'panel tutorial-panel' + (compact ? ' compact-tutorial' : '')} aria-labelledby="tutorial-heading">
    <div className="section-icon"><BookOpen size={18} /></div>
    <div className="tutorial-body">
      <span className="tutorial-step">Step {step} of 3 · Practice brain</span>
      <h2 ref={heading} id="tutorial-heading" tabIndex={-1}>{title}</h2>
      {children}
    </div>
    <button className="icon-button tutorial-exit" title="Exit tutorial" aria-label="Exit tutorial" disabled={busy} onClick={onExit}><X size={17} /></button>
  </section>
}
