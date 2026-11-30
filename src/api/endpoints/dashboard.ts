// The dashboard: the web UI's summary cards and its agent rows (the newest runs, going or finished).
import type { Client } from "../client.ts"
import type { DashboardSummary } from "../model.ts"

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
