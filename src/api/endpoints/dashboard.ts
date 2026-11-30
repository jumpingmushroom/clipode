// The dashboard: the web UI's summary cards and its agent rows (the newest runs, going or finished).
import type { Client } from "../client.ts"
import type { DashboardSummary, RecentRun } from "../model.ts"

const id = encodeURIComponent
/** How many runs the agent rows ask for, as the web dashboard does; the rows beyond those shown are counted. */
export const RECENT_RUNS = 50

type WireDashboard = {
  agents: DashboardSummary["agents"]
  tasks: DashboardSummary["tasks"]
  costs: { monthSpendCents: number; monthBudgetCents: number }
  pendingApprovals: number
}

export async function getDashboard(client: Client, companyId: string): Promise<DashboardSummary> {
  const d = await client.get<WireDashboard>(`/api/companies/${id(companyId)}/dashboard`)
  return {
    agents: d.agents,
    tasks: { open: d.tasks.open, inProgress: d.tasks.inProgress, blocked: d.tasks.blocked },
    monthSpendCents: d.costs.monthSpendCents,
    monthBudgetCents: d.costs.monthBudgetCents,
    pendingApprovals: d.pendingApprovals,
  }
}

type WireRun = { id: string; status: string; agentId: string; agentName: string; issueId?: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string }

/** The newest runs, newest first: those going, padded with finished ones. Without minCount the route sends only live runs. */
export async function listRecentRuns(client: Client, companyId: string): Promise<RecentRun[]> {
  const rows = await client.get<WireRun[]>(`/api/companies/${id(companyId)}/live-runs`, { minCount: RECENT_RUNS, limit: RECENT_RUNS })
  return rows.map((r) => ({ id: r.id, agentId: r.agentId, agentName: r.agentName, issueId: r.issueId ?? null, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt, createdAt: r.createdAt }))
}
