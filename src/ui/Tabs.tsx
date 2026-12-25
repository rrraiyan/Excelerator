import { type KeyboardEvent, useEffect, useRef } from 'react'
import { type Overview, sheetTitle } from '../types'

type Props = { sheets: Overview['sheets']; open: string | undefined; onSheet: (sheet: string) => void }

/** The sheets along the bottom, in the order they have in Excel. */
export function Tabs({ sheets, open, onSheet }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const at = Math.max(0, sheets.findIndex((s) => s.name === open))
  useEffect(() => {
    // Only the bar scrolls, not the page.
    const [bar, tab] = [list.current!, list.current!.children[at] as HTMLElement]
    const [from, to] = [tab.offsetLeft - bar.offsetLeft, tab.offsetLeft - bar.offsetLeft + tab.offsetWidth]
    if (from < bar.scrollLeft || to > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = from - (bar.clientWidth - tab.offsetWidth) / 2
  }, [at])
  function key(e: KeyboardEvent) {
    const tabs = [...list.current!.children] as HTMLElement[]
    const now = tabs.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    tabs[Math.min(tabs.length - 1, Math.max(0, to))]!.focus()
  }
  return (
    <div className="sheet-tabs">
      <div ref={list} role="tablist" aria-label="Sheets, as in Excel" onKeyDown={key}>
        {sheets.map(({ name, hidden }, i) => (
          <button key={name} role="tab" aria-selected={name === open} tabIndex={i === at ? 0 : -1} title={sheetTitle(name)} onClick={() => onSheet(name)}>
            <span>{sheetTitle(name)}</span>
            {hidden && <small> hidden</small>}
          </button>
        ))}
      </div>
    </div>
  )
}
