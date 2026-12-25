// How a person likes the page: what is folded, how wide the sides are and how large things show. Nothing from a file is in it.
import { useSyncExternalStore } from 'react'

export const VIEW_KEY = 'excelerator-view'

export type Prefs = {
  /** The menu on the left and the details on the right, folded to a strip. */
  menu: boolean
  details: boolean
  /** In pixels, where a person chose it. */
  menuWidth?: number
  detailsWidth?: number
  compact: boolean
  /** The size of the cells on the sheets. 1 is the usual one. */
  zoom: number
  /** Whether a card is open, by its id. One that was never touched is not here. */
  cards: Record<string, boolean>
}

export const MENU = { usual: 264, low: 180, high: 440 }
export const DETAILS = { usual: 416, low: 300, high: 680 }
export const ZOOMS = [0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 2]
const USUAL: Prefs = { menu: false, details: false, compact: false, zoom: 1, cards: {} }

export const within = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
/** The next larger or smaller size, or the same at the end. */
export const zoomStep = (zoom: number, by: 1 | -1) => (by > 0 ? ZOOMS.find((z) => z > zoom + 0.001) : ZOOMS.filter((z) => z < zoom - 0.001).at(-1)) ?? zoom

/** What is in storage may be anything. */
export function readPrefs(text: string | null): Prefs {
  try {
    const { menu, details, menuWidth, detailsWidth, compact, zoom, cards } = (JSON.parse(text ?? '{}') ?? {}) as Record<string, unknown>
    const width = (value: unknown, { low, high }: { low: number; high: number }) => (typeof value === 'number' && Number.isFinite(value) ? within(value, low, high) : undefined)
    const [left, right] = [width(menuWidth, MENU), width(detailsWidth, DETAILS)]
    return {
      menu: menu === true,
      details: details === true,
      ...(left !== undefined && { menuWidth: left }),
      ...(right !== undefined && { detailsWidth: right }),
      compact: compact === true,
      zoom: ZOOMS.includes(zoom as number) ? (zoom as number) : 1,
      cards: Object.fromEntries(typeof cards === 'object' && cards && !Array.isArray(cards) ? Object.entries(cards).filter((e): e is [string, boolean] => typeof e[1] === 'boolean') : []),
    }
  } catch {
    return USUAL
  }
}

function stored() {
  try {
    return readPrefs(localStorage.getItem(VIEW_KEY))
  } catch {
    return USUAL
  }
}

let prefs: Prefs | undefined
const heard = new Set<() => void>()
export const getPrefs = () => (prefs ??= stored())
export function setPrefs(changed: Partial<Prefs>) {
  prefs = { ...getPrefs(), ...changed }
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(prefs))
  } catch {
    // It holds until the page is closed.
  }
  for (const tell of heard) tell()
}
export const setCard = (id: string, open: boolean) => setPrefs({ cards: { ...getPrefs().cards, [id]: open } })

export const usePrefs = () =>
  useSyncExternalStore((tell) => {
    heard.add(tell)
    return () => heard.delete(tell)
  }, getPrefs)
