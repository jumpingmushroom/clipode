// The cursor every list screen keeps: a selected row, clamped to the list as it grows and shrinks.
import type { ScrollBoxRenderable } from "@opentui/core"
import { createSignal } from "solid-js"

/** `rowId` names the row element so a move can scroll it into view; `scroll` returns the list's scroll box. */
export function useListCursor(count: () => number, rowId: (i: number) => string, scroll: () => ScrollBoxRenderable | undefined) {
  const [selected, setSelected] = createSignal(0)
  const index = () => Math.max(0, Math.min(selected(), count() - 1))
  // Moves from the clamped index, so the first move after the list shrinks is not swallowed.
  const move = (delta: number) => {
    if (!count()) return
    const next = Math.max(0, Math.min(count() - 1, index() + delta))
    setSelected(next)
    scroll()?.scrollChildIntoView(rowId(next))
  }
  return { selected, setSelected, index, move }
}
