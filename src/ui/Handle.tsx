import { useRef } from 'react'
import { within } from '../prefs'

type Props = { label: string; side: 'left' | 'right'; width: number | undefined; range: { usual: number; low: number; high: number }; onWidth: (width: number | undefined) => void }

/** The edge between a side and the page, which can be moved with the mouse, a finger or the arrow keys. A double press puts it back. */
export function Handle({ label, side, width, range, onWidth }: Props) {
  const { usual, low, high } = range
  const now = width ?? usual
  const from = useRef<{ x: number; width: number }>(undefined)
  const out = side === 'left' ? 1 : -1
  /** What it is now, which can differ from what was chosen on a small screen or a compact page. */
  const real = (edge: HTMLElement) => (side === 'left' ? edge.parentElement!.previousElementSibling : edge.parentElement!.nextElementSibling)!.getBoundingClientRect().width
  const to = (width: number) => onWidth(within(Math.round(width), low, high))
  return (
    <div
      className={`handle ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={now}
      aria-valuemin={low}
      aria-valuemax={high}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, width: real(e.currentTarget) }
      }}
      onPointerMove={(e) => from.current && to(from.current.width + out * (e.clientX - from.current.x))}
      onLostPointerCapture={() => (from.current = undefined)}
      onDoubleClick={() => onWidth(undefined)}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!by) return
        e.preventDefault()
        to(real(e.currentTarget) + out * by)
      }}
    />
  )
}
