// Keeps the selected company's stores current: live events patch or refetch them, a reconnect or resync refetches
// everything on screen, and while the WebSocket is down the stores are polled instead.
import { createEffect, on } from "solid-js"
import { connectLive, type LiveEvent } from "../api/live.ts"
import type { CompanyStores } from "./context.tsx"
import type { Session } from "./session.ts"

export type PollIntervals = { inbox: number; list: number }
const DEFAULT_POLL: PollIntervals = { inbox: 30, list: 60 }
/** Polling slows by this factor while the terminal does not have focus. */
const UNFOCUSED_FACTOR = 4

function debounce(fn: () => void, ms = 300) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const run = () => {
    clearTimeout(timer)
    timer = setTimeout(fn, ms)
    timer.unref?.()
  }
  run.cancel = () => clearTimeout(timer)
  return run
}

const str = (v: unknown) => (typeof v === "string" ? v : null)
export function eventIds(event: LiveEvent): { issueId: string | null; runId: string | null; entityType: string | null } {
  const p = event.payload
  return {
    issueId: str(p.issueId) ?? (p.entityType === "issue" ? str(p.entityId) : null),
    runId: str(p.runId) ?? (p.entityType === "heartbeat_run" ? str(p.entityId) : null) ?? (event.type.startsWith("heartbeat.run.") ? str(p.id) : null),
    entityType: str(p.entityType),
  }
}

export function startLiveSync(
  session: Session,
  company: CompanyStores,
  opts: {
    poll?: Partial<PollIntervals>
    focused?: () => boolean
    /** Every live event, after the stores have been told; for plugins. */
    onEvent?: (event: LiveEvent) => void
    WebSocketImpl?: Parameters<typeof connectLive>[0]["WebSocketImpl"]
  } = {},
) {
  const poll = { ...DEFAULT_POLL, ...opts.poll }
  const refreshInbox = debounce(() => void company.attention.refresh())
  const refreshTasks = debounce(() => {
    void company.issues.list.refresh()
    void company.issues.mine.refresh()
  })
  const refreshRuns = debounce(() => void company.runs.live.refresh())
  const refreshAgents = debounce(() => void company.agents.list.refresh())
  // Routines and activity have their own screens; fetch them again only once they have been opened.
  const ifOpened = (r: { status: string; refresh(): Promise<void> }) => () => void (r.status !== "idle" && r.refresh())
  const refreshActivity = debounce(ifOpened(company.activity))
  const refreshRoutines = debounce(ifOpened(company.routines))
  const refreshDecided = debounce(ifOpened(company.decided))
  const refreshArtifacts = debounce(ifOpened(company.artifacts))
  const refreshCommentary = debounce(ifOpened(company.commentary))
  const refreshDashboard = debounce(ifOpened(company.dashboard))
  const refreshRecentRuns = debounce(ifOpened(company.recentRuns))
  // What polling fetches at the inbox interval and at the list interval; a resync fetches both.
  const inboxGroup = [refreshInbox, refreshRuns]
  const listGroup = [refreshTasks, refreshAgents, refreshActivity, refreshRoutines, refreshDecided, refreshArtifacts, refreshCommentary, refreshDashboard, refreshRecentRuns]
  const refreshAll = () => [...inboxGroup, ...listGroup].forEach((f) => f())

  const onEvent = (event: LiveEvent) => {
    const { issueId, runId, entityType } = eventIds(event)
    switch (event.type) {
      case "activity.logged":
        // No event announces an inbox change, so any activity may have added or resolved an item.
        refreshInbox()
        refreshTasks()
        refreshActivity()
        refreshDecided()
        refreshArtifacts()
        refreshCommentary()
        refreshDashboard()
        if (entityType?.startsWith("routine")) refreshRoutines()
        if (issueId) company.issues.refreshThread(issueId)
        break
      case "heartbeat.run.queued":
      case "heartbeat.run.status":
        refreshRuns()
        refreshRecentRuns()
        if (runId) company.runs.refreshTranscript(runId)
        if (issueId) company.issues.refreshThread(issueId)
        break
      case "heartbeat.run.log":
      case "heartbeat.run.event":
        if (runId) company.runs.refreshTranscript(runId)
        break
      case "agent.status":
        refreshAgents()
        break
    }
    opts.onEvent?.(event)
  }

  const url = `${session.client().origin.replace(/^http/, "ws")}/api/companies/${encodeURIComponent(company.companyId)}/events/ws`
  // The events socket accepts only agent keys as bearer tokens, so a session signed in by API key polls instead.
  const live = session.client().token
    ? (session.setConnection("polling"), { setInterests() {}, reconnect() {}, close() {} })
    : connectLive({
    url,
    headers: () => ({ Cookie: session.client().cookieHeader() }),
    onEvent,
    onState: (s) => session.setConnection(s.status, s.retryAt, s.attempt),
    onResync: refreshAll,
    check: () => session.check(),
    onUnauthorized: () => session.expire(),
    WebSocketImpl: opts.WebSocketImpl,
  })
  createEffect(on(company.runs.watching, (ids) => live.setInterests(ids)))

  // Polling fallback: only while the WebSocket is not live.
  let lastInbox = Date.now()
  let lastList = Date.now()
  const tick = setInterval(() => {
    if (session.state.connection === "live") return
    const factor = opts.focused?.() === false ? UNFOCUSED_FACTOR : 1
    const now = Date.now()
    if (now - lastInbox >= poll.inbox * 1000 * factor) {
      lastInbox = now
      inboxGroup.forEach((f) => f())
    }
    if (now - lastList >= poll.list * 1000 * factor) {
      lastList = now
      listGroup.forEach((f) => f())
    }
  }, 1000)
  tick.unref?.()

  return {
    reconnect: () => live.reconnect(),
    stop() {
      clearInterval(tick)
      for (const f of [...inboxGroup, ...listGroup]) f.cancel()
      live.close()
    },
  }
}
