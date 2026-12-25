import { type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { within } from '../prefs'
import { Icon } from './Icon'
import { useWheel, Zoom } from './Zoom'

export type Rect = { x: number; y: number; w: number; h: number }
/** Where the map stands in its window: how far it is moved, and how large it is. */
export type Look = { x: number; y: number; s: number }
export type Handles = {
  /** Moves the map as little as brings these into view. */
  show: (rects: Rect[]) => void
  /** Puts one in the middle, large enough to read. */
  centre: (rect: Rect) => void
  /** Shows the whole map. With a box to go to, only where the words can still be read. */
  fit: (or?: Rect) => void
}

const LOW = 0.1
const HIGH = 2.5
/** Smaller than this, the words cannot be read. */
const READABLE = 0.75
const EDGE = 28
/** Above and below there is room for the buttons, which lie over the map. */
const EDGE_Y = 60
/** A press that moves further than this drags. */
const SLOP = 5
const SMALL = { w: 160, h: 100 }
/** Its distance from the edges, with some room around it. */
const CORNER = 20

const around = (rects: Rect[]): Rect => {
  const [x, y] = [Math.min(...rects.map((r) => r.x)), Math.min(...rects.map((r) => r.y))]
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y }
}

type Props = {
  ref?: Ref<Handles>
  label: string
  /** Every box on the map. There is at least one. */
  rects: Rect[]
  /** Those that stand out in the overview. */
  strong?: ReadonlySet<number>
  /** Where the map begins, unless it was looked at before: around this one. */
  home: Rect
  look: Look | undefined
  onLook: (look: Look) => void
  /** This box stays where it is on the screen when the others make room. */
  hold?: { now: { x: number; y: number }; was: { x: number; y: number } } | undefined
  onKeyDown?: (e: KeyboardEvent) => void
  /** Buttons beside the zoom. */
  tools?: ReactNode
  children: ReactNode
}

/** A window on a map that can be dragged and zoomed, with a small overview in its corner. */
export function Board({ ref, label, rects, strong, home, look, onLook, hold, onKeyDown, tools, children }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>()
  const [at, setAt] = useState<Look>(look ?? { x: 0, y: 0, s: 1 })
  const now = useRef(at)
  function put(next: Look) {
    now.current = next
    setAt(next)
    onLook(next)
  }
  /** Until the person moves it, the map fits itself to its window and to what is on it. */
  const own = useRef(!look)
  const all = around(rects)

  /** Zooms around a point of the window, or its middle. */
  function zoom(by: number, px = size!.w / 2, py = size!.h / 2) {
    const { x, y, s } = now.current
    const next = within(s * by, LOW, HIGH)
    put({ s: next, x: px - ((px - x) * next) / s, y: py - ((py - y) * next) / s })
  }
  function middle(r: Rect, s: number) {
    put({ s, x: size!.w / 2 - (r.x + r.w / 2) * s, y: size!.h / 2 - (r.y + r.h / 2) * s })
  }
  const fitting = (r: Rect) => Math.min((size!.w - 2 * EDGE) / r.w, (size!.h - 2 * EDGE_Y) / r.h)
  function fit(or?: Rect) {
    if (!size) return
    const s = fitting(all)
    if (or && s < READABLE / 1.5) middle(or, READABLE)
    else middle(all, within(s, LOW, 1.25))
  }
  function show(wanted: Rect[]) {
    if (!size || !wanted.length) return
    const r = around(wanted)
    const { x, y, s } = now.current
    // What is larger than the window is shown from its middle.
    const move = (from: number, length: number, view: number, edge: number) => (length > view - 2 * edge ? (view - length) / 2 - from : from < edge ? edge - from : Math.min(0, view - edge - from - length))
    const [dx, dy] = [move(r.x * s + x, r.w * s, size.w, EDGE), move(r.y * s + y, r.h * s, size.h, EDGE_Y)]
    // The overview lies over the corner, so what would end under it goes above it.
    const under = Math.max(0, r.y * s + y + dy + r.h * s - (size.h - all.h * ty - CORNER))
    const covered = under > 0 && (r.x + r.w) * s + x + dx > size.w - all.w * tx - CORNER && r.y * s + y + dy - under >= 0
    const up = covered ? dy - under : dy
    if (dx || up) put({ s, x: x + dx, y: y + up })
  }
  /** Moved on purpose, so it no longer fits itself. */
  const mine =
    <T extends unknown[]>(then: (...args: T) => void) =>
    (...args: T) => {
      own.current = false
      then(...args)
    }
  useImperativeHandle(ref, () => ({ fit: mine(fit), show: mine(show), centre: mine((r: Rect) => size && middle(r, Math.max(now.current.s, READABLE))) }))

  useLayoutEffect(() => {
    const element = frame.current!
    const measure = () => setSize({ w: element.clientWidth, h: element.clientHeight })
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(element)
    return () => resized.disconnect()
  }, [])

  const known = useRef<typeof size>(undefined)
  useLayoutEffect(() => {
    if (!size?.w || !size.h) return
    const before = known.current
    known.current = size
    if (own.current) {
      const s = fitting(all)
      if (s >= READABLE) middle(all, Math.min(s, 1))
      else middle(home, READABLE)
    } else if (before && (before.w !== size.w || before.h !== size.h)) {
      // A side was folded: what was in the middle stays there.
      const { x, y, s } = now.current
      put({ s, x: x + (size.w - before.w) / 2, y: y + (size.h - before.h) / 2 })
    }
  }, [size, all.x, all.y, all.w, all.h])

  useLayoutEffect(() => {
    if (!hold || own.current) return
    const [dx, dy] = [hold.now.x - hold.was.x, hold.now.y - hold.was.y]
    const { x, y, s } = now.current
    if (dx || dy) put({ s, x: x - dx * s, y: y - dy * s })
  }, [hold?.now, hold?.was])

  /** The fingers or the mouse button that are down. */
  const down = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ x: number; y: number; moved: boolean }>(undefined)
  const place = (e: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  function pressed(e: PointerEvent) {
    if (e.button) return
    down.current.set(e.pointerId, place(e))
    drag.current = { ...place(e), moved: down.current.size > 1 }
  }
  function moved(e: PointerEvent) {
    const from = down.current.get(e.pointerId)
    if (!from || !drag.current) return
    // It was let go outside the window.
    if (!e.buttons) return void down.current.delete(e.pointerId)
    const to = place(e)
    if (!drag.current.moved && Math.hypot(to.x - drag.current.x, to.y - drag.current.y) < SLOP) return
    drag.current.moved = true
    own.current = false
    // From here on it is a drag, also outside the window.
    if (!frame.current!.hasPointerCapture(e.pointerId)) frame.current!.setPointerCapture(e.pointerId)
    const other = [...down.current].find(([id]) => id !== e.pointerId)?.[1]
    down.current.set(e.pointerId, to)
    const { x, y, s } = now.current
    if (!other) return put({ s, x: x + to.x - from.x, y: y + to.y - from.y })
    const [was, is] = [Math.hypot(from.x - other.x, from.y - other.y), Math.hypot(to.x - other.x, to.y - other.y)]
    zoom(is / Math.max(was, 1), (to.x + other.x) / 2, (to.y + other.y) / 2)
  }
  const lifted = (e: PointerEvent) => down.current.delete(e.pointerId)

  useWheel(frame, (e) => {
    e.preventDefault()
    if (!size) return
    own.current = false
    const { x, y } = place(e)
    // One notch of a mouse is about 100, and a trackpad sends many small ones.
    zoom(Math.exp(-within(e.deltaMode ? e.deltaY * 30 : e.deltaY, -100, 100) * (e.ctrlKey ? 0.006 : 0.0018)), x, y)
  })

  function key(e: KeyboardEvent) {
    onKeyDown?.(e)
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === '+' || e.key === '=') mine(zoom)(1.25)
    else if (e.key === '-') mine(zoom)(0.8)
    else if (e.key === '0') mine(() => fit())()
    else return
    e.preventDefault()
  }

  /** What the keyboard reaches comes into view. Under a mouse or a finger the map stays still. */
  function focused(e: FocusEvent) {
    const spot = e.target.closest('.spot')
    if (!spot || down.current.size || !size) return
    frame.current!.scrollTo(0, 0)
    const { x, y, s } = now.current
    const [box, on] = [spot.getBoundingClientRect(), place({ clientX: 0, clientY: 0 })]
    mine(show)([{ x: (box.left + on.x - x) / s, y: (box.top + on.y - y) / s, w: box.width / s, h: box.height / s }])
  }

  const { x, y, s } = at
  const outside = !!size && (all.x * s + x < -1 || all.y * s + y < -1 || (all.x + all.w) * s + x > size.w + 1 || (all.y + all.h) * s + y > size.h + 1)
  // A map that is long and thin is squeezed, so that it can still be pointed at.
  const [tx, ty] = [Math.min(0.12, SMALL.w / all.w), Math.min(0.12, SMALL.h / all.h)]
  function jump(e: PointerEvent<SVGSVGElement>) {
    if (!e.buttons) return
    const box = e.currentTarget.getBoundingClientRect()
    own.current = false
    const [mx, my] = [all.x + (e.clientX - box.left) / tx, all.y + (e.clientY - box.top) / ty]
    put({ s, x: size!.w / 2 - mx * s, y: size!.h / 2 - my * s })
  }

  return (
    <div className="board" role="group" aria-label={label} onKeyDown={key}>
      <div
        ref={frame}
        className="window"
        // The browser scrolls to what takes the focus. The map moves in its own way.
        onScroll={(e) => e.currentTarget.scrollTo(0, 0)}
        onFocus={focused}
        onPointerDown={pressed}
        onPointerMove={moved}
        onPointerUp={lifted}
        onPointerCancel={lifted}
        // A drag that ends on a box does not press it.
        onClickCapture={(e) => {
          if (!drag.current?.moved || !e.detail) return
          drag.current = undefined
          e.stopPropagation()
          e.preventDefault()
        }}
      >
        <div className="world" style={{ transform: `translate(${x}px, ${y}px) scale(${s})` }}>
          {children}
        </div>
      </div>
      <div className="board-tools">
        <Zoom scale={s} low={s <= LOW} high={s >= HIGH} onZoom={mine((by) => zoom(by > 0 ? 1.25 : 0.8))} onReset={mine(() => zoom(1 / now.current.s))} />
        <button onClick={mine(() => fit())} title="Show the whole map">
          <Icon name="fit" />
          Fit
        </button>
        {tools}
      </div>
      {outside && (
        <svg
          className="overview"
          width={all.w * tx}
          height={all.h * ty}
          aria-hidden="true"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            jump(e)
          }}
          onPointerMove={jump}
        >
          {rects.map((r, i) => (
            <rect key={i} className={strong?.has(i) ? 'strong' : undefined} x={(r.x - all.x) * tx} y={(r.y - all.y) * ty} width={Math.max(2, r.w * tx)} height={Math.max(1.5, r.h * ty)} rx={1} />
          ))}
          <rect className="seen" x={(-x / s - all.x) * tx} y={(-y / s - all.y) * ty} width={(size!.w / s) * tx} height={(size!.h / s) * ty} />
        </svg>
      )}
    </div>
  )
}

/** A line from the side of one box to the side of another. */
export function curve(from: Rect, to: Rect) {
  const right = to.x >= from.x + from.w
  const left = to.x + to.w <= from.x
  const [x1, y1] = [right || !left ? from.x + from.w : from.x, from.y + from.h / 2]
  // Boxes in one column are joined around their right side.
  const [x2, y2] = [right ? to.x : to.x + to.w, to.y + to.h / 2]
  const bend = right || left ? Math.max(24, Math.abs(x2 - x1) / 2) : 36
  const out = right || !left ? 1 : -1
  return `M${x1} ${y1}C${x1 + out * bend} ${y1} ${x2 + (right ? -bend : bend)} ${y2} ${x2} ${y2}`
}
