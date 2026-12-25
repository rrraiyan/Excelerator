import { useEffect, useRef, useState } from 'react'
import { type Overview, sheetTitle } from '../types'
import { Fold } from './Fold'
import { Icon } from './Icon'
import type { Page } from './views'
import { KINDS } from './words'

/** With more sheets than this, each group says how many it has. */
const MANY = 40

type Props = {
  sheets: Overview['sheets']
  page: Page
  /** Changes with each view, and closes the menu. */
  n: number
  /** The sheets that were opened. */
  seen: Set<string>
  /** Things worth checking that were not looked at. */
  left: number
  /** The tour points at the checks, or at the menu they are behind on a `small` page. */
  aim: boolean
  small: boolean
  /** Folded to its icons. */
  shut: boolean
  onShut: (shut: boolean) => void
  onSummary: () => void
  onMap: () => void
  onTry: () => void
  onChecks: () => void
  onSheet: (sheet: string) => void
  onOtherFile: () => void
  /** The file is the example. */
  example: boolean
}

/** The way round the workbook. On a narrow page it is behind a Menu button. */
export function Rail({ sheets, page, n, seen, left, aim, small, shut, onShut, onSummary, onMap, onTry, onChecks, onSheet, onOtherFile, example }: Props) {
  const [menu, setMenu] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const sheet = page.at === 'sheet' ? page.sheet : undefined
  /** With no sheet linked to another, there is only one group. */
  const apart = sheets.every((s) => s.kind === 'alone')
  useEffect(() => setMenu(false), [n])
  useEffect(() => {
    nav.current!.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [page.at, sheet, menu])
  /** Also when the page asked for is the one that is open. */
  const press = (then: () => void) => () => {
    setMenu(false)
    then()
  }

  return (
    <nav
      ref={nav}
      className={menu ? 'rail shown' : shut ? 'rail shut' : 'rail'}
      aria-label="Workbook"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !menu) return
        setMenu(false)
        button.current!.focus()
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenu(false)
      }}
    >
      <div className="brand">
        <i />
        <span>Excelerator</span>
        <button ref={button} className={aim && small && !menu ? 'menu aim' : 'menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Icon name="menu" />
          Menu
        </button>
        {!small && (
          <button className="folder" aria-label={shut ? 'Open the menu' : 'Fold the menu'} title={shut ? 'Open the menu' : 'Fold the menu'} onClick={() => onShut(!shut)}>
            <Icon name={shut ? 'openLeft' : 'foldLeft'} />
          </button>
        )}
      </div>
      <ul>
        <li>
          <button aria-current={page.at === 'summary' ? 'page' : undefined} title="Results" onClick={press(onSummary)}>
            <Icon name="home" />
            <span>Results</span>
          </button>
        </li>
        <li>
          <button aria-current={page.at === 'map' ? 'page' : undefined} title="Map" onClick={press(onMap)}>
            <Icon name="map" />
            <span>Map</span>
          </button>
        </li>
        <li>
          <button aria-current={page.at === 'try' ? 'page' : undefined} title="Try a number" onClick={press(onTry)}>
            <Icon name="tune" />
            <span>Try a number</span>
          </button>
        </li>
        <li>
          <button className={aim && (!small || menu) ? 'aim' : undefined} aria-current={page.at === 'checks' ? 'page' : undefined} title="Worth checking" onClick={press(onChecks)}>
            <Icon name="alert" />
            <span>Worth checking</span>
            {left > 0 && <small className="count">{left}</small>}
          </button>
        </li>
      </ul>
      {KINDS.map(([kind, , title]) => {
        const group = sheets.filter((s) => s.kind === kind)
        if (!group.length) return null
        return (
          <Fold
            key={kind}
            id={`menu ${kind}`}
            title={
              <>
                {apart ? 'Sheets' : title}
                {sheets.length > MANY && <> {group.length}</>}
              </>
            }
          >
            <ul>
              {group.map(({ name, hidden }) => (
                <li key={name}>
                  <button title={sheetTitle(name)} aria-current={name === sheet ? 'page' : undefined} onClick={press(() => onSheet(name))}>
                    <span>{sheetTitle(name)}</span>
                    {hidden && <small> hidden</small>}
                    {seen.has(name) && (
                      <>
                        <Icon name="check" />
                        <small className="vh"> opened</small>
                      </>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </Fold>
        )
      })}
      <footer>
        <button className={example ? 'own' : undefined} title={example ? 'Open your own file' : 'Open another file'} onClick={press(onOtherFile)}>
          <Icon name="file" />
          <span>{example ? 'Open your own file' : 'Open another file'}</span>
        </button>
        <p>{example ? 'This is an example. Your own file stays on this device.' : 'Your file stays on this device.'}</p>
      </footer>
    </nav>
  )
}
