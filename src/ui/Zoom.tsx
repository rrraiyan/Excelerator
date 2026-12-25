import { useEffect, useRef, type RefObject } from 'react'
import { Icon } from './Icon'

type Props = { scale: number; onZoom: (by: 1 | -1) => void; onReset: () => void; low: boolean; high: boolean }

/** Smaller, the size now, which goes back to the usual one, and larger. */
export const Zoom = ({ scale, onZoom, onReset, low, high }: Props) => (
  <div className="zoom" role="group" aria-label="Zoom">
    <button aria-label="Zoom out" title="Zoom out" aria-disabled={low} onClick={() => !low && onZoom(-1)}>
      <Icon name="minus" />
    </button>
    <button className="size" title="Back to 100%" aria-label={`${Math.round(scale * 100)}%, back to 100%`} onClick={onReset}>
      {Math.round(scale * 100)}%
    </button>
    <button aria-label="Zoom in" title="Zoom in" aria-disabled={high} onClick={() => !high && onZoom(1)}>
      <Icon name="plus" />
    </button>
  </div>
)

/** Hears the wheel of the mouse, and may keep the page from scrolling, which React's own listener cannot. */
export function useWheel(element: RefObject<HTMLElement | null>, onWheel: (e: WheelEvent) => void) {
  const heard = useRef(onWheel)
  heard.current = onWheel
  useEffect(() => {
    const on = element.current!
    const turned = (e: WheelEvent) => heard.current(e)
    on.addEventListener('wheel', turned, { passive: false })
    return () => on.removeEventListener('wheel', turned)
  }, [])
}
