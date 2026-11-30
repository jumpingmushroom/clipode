import type { Client } from "../client.ts"
import type { HeartbeatRun } from "@paperclipai/shared"
import type { RecentRun, RunDetail } from "../model.ts"

// The live-runs row is typed in Paperclip's web UI package, not in @paperclipai/shared; these are the fields used.
type LiveRunRow = {
  id: string
  status: string
  agentId: string
  agentName: string
  issueId?: string | null
  startedAt: string | null
  finishedAt?: string | null
  createdAt: string
}

/**
 * Runs from the live-runs route, newest first. Without minCount the route sends only live runs; with it, those going
 * padded with finished ones up to minCount.
 */
export async function listLiveRuns(client: Client, companyId: string, opts: { minCount?: number; limit?: number } = {}): Promise<RecentRun[]> {
  const rows = await client.get<LiveRunRow[]>(`/api/companies/${encodeURIComponent(companyId)}/live-runs`, opts)
  return rows.map((r) => ({
    id: r.id,
    agentId: r.agentId,
    agentName: r.agentName,
    issueId: r.issueId ?? null,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt ?? null,
    createdAt: r.createdAt,
  }))
}

type RunRow = HeartbeatRun & { issueId?: string | null }

/** Recent runs of the company, newest first, optionally for one agent. */
export async function listRuns(client: Client, companyId: string, agentId?: string, limit = 20): Promise<RunDetail[]> {
  const rows = await client.get<RunRow[]>(`/api/companies/${encodeURIComponent(companyId)}/heartbeat-runs`, { agentId, limit })
  return rows.map(toRunDetail)
}

export async function getRun(client: Client, runId: string): Promise<RunDetail> {
  return toRunDetail(await client.get<RunRow>(`/api/heartbeat-runs/${encodeURIComponent(runId)}`))
}

function toRunDetail(r: RunRow): RunDetail {
  const usage = (r.usageJson ?? {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === "number" ? v : null)
  return {
    id: r.id,
    status: r.status,
    agentId: r.agentId,
    issueId: r.issueId ?? null,
    createdAt: String(r.createdAt),
    startedAt: r.startedAt ? String(r.startedAt) : null,
    finishedAt: r.finishedAt ? String(r.finishedAt) : null,
    error: r.error ?? null,
    costUsd: num(usage.costUsd),
    inputTokens: num(usage.inputTokens),
    outputTokens: num(usage.outputTokens),
  }
}

/** One byte range of a run's log. `next` is where the following read starts. */
export async function getRunLog(client: Client, runId: string, offset: number, limitBytes = 256_000): Promise<{ content: string; next: number; more: boolean }> {
  const log = await client.get<{ content: string; nextOffset?: number }>(`/api/heartbeat-runs/${encodeURIComponent(runId)}/log`, { offset, limitBytes })
  // nextOffset is set only when the read stopped at limitBytes; otherwise it reached the end of the log.
  // shortcut: a multi-byte character cut at limitBytes decodes as a replacement character; raise limitBytes if that shows up.
  if (typeof log.nextOffset === "number") return { content: log.content, next: log.nextOffset, more: true }
  return { content: log.content, next: offset + Buffer.byteLength(log.content, "utf8"), more: false }
}

/** Stops a run. Cancelling an already cancelled run answers as success. */
export function cancelRun(client: Client, runId: string) {
  return client.post(`/api/heartbeat-runs/${encodeURIComponent(runId)}/cancel`, {})
}
