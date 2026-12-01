// Older and filtered activity from the audit feed, a page at a time as the Activity list is scrolled.
import { createStore } from "solid-js/store"
import { listAudit } from "../api/endpoints/activity.ts"
import type { ActivityEntry, AuditFilter } from "../api/model.ts"
import type { Session } from "./session.ts"

/**
 * With a filter the feed starts at the newest entry; without one it continues below `before` (the oldest entry the
 * Activity list already has). Entries already held are skipped, so overlapping pages never show twice.
 */
export function createAuditFeed(session: Session, companyId: string, filter: AuditFilter, before: () => string | null) {
  const [state, set] = createStore({ entries: [] as ActivityEntry[], next: null as string | null, started: false, done: false, loading: false, error: null as string | null })
  let generation = 0
  return {
    get entries() {
      return state.entries
    },
    get done() {
      return state.done
    },
    get loading() {
      return state.loading
    },
    get error() {
      return state.error
    },
    get started() {
      return state.started
    },
    /** Loads the next page, unless one is loading or there is no more. */
    async more() {
      if (state.loading || state.done) return
      const mine = generation
      set({ loading: true, error: null })
      try {
        const page = await listAudit(session.client(), companyId, filter, state.next ? { cursor: state.next } : { before: before() ?? undefined })
        if (mine !== generation) return
        const seen = new Set(state.entries.map((e) => e.id))
        set({ entries: [...state.entries, ...page.entries.filter((e) => !seen.has(e.id))], next: page.next, done: !page.next, started: true })
      } catch (err) {
        session.handleError(err)
        if (mine === generation) set({ error: err instanceof Error ? err.message : String(err) })
      } finally {
        if (mine === generation) set("loading", false)
      }
    },
    /** Drops what was loaded, for a refresh; the next `more` starts again. */
    reset() {
      generation++
      set({ entries: [], next: null, started: false, done: false, loading: false, error: null })
    },
  }
}
