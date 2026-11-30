import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID, THREAD_ID } from "../fake-server.ts"
import agents from "../fixtures/company/agents.json"
import issues from "../fixtures/company/issues.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const agent = agents[0]!
const thread = issues.find((i) => i.id === THREAD_ID)!
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const run = (id: string, status: string, startedMin: number, finishedMin: number | null) => ({
  id, status, agentId: agent.id, agentName: "Builder", issueId: THREAD_ID, startedAt: minutesAgo(startedMin), finishedAt: finishedMin === null ? null : minutesAgo(finishedMin), createdAt: minutesAgo(startedMin),
})

test("g o shows the summary, the newest runs and the tasks touched last; enter opens a run", async () => {
  app = await startApp({
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/dashboard`, {
        companyId: COMPANY_ID,
        agents: { active: 9, running: 1, paused: 0, error: 2 },
        tasks: { open: 14, inProgress: 3, blocked: 3, done: 40 },
        costs: { monthSpendCents: 1234, monthBudgetCents: 0, monthUtilizationPercent: 0 },
        pendingApprovals: 1,
        budgets: { activeIncidents: 0, pendingApprovals: 0, pausedAgents: 0, pausedProjects: 0 },
        runActivity: [],
      })
      // Only the dashboard asks with minCount; the live-run list everywhere else stays empty.
      s.set(`/api/companies/${COMPANY_ID}/live-runs`, (url: URL) =>
        url.searchParams.get("minCount") ? [run("r1", "running", 1, null), run("r2", "succeeded", 10, 2.5), run("r3", "failed", 50, 40.5), ...Array.from({ length: 6 }, (_, i) => run(`old${i}`, "succeeded", 90, 80))] : [],
      )
    },
  })
  await app.frame()
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("o")
  const text = await app.frame()
  expect(text.split("\n")[0]).toContain("Dashboard")
  expect(text).toContain("9 agents enabled")
  expect(text).toContain("2 errors")
  expect(text).toContain("3 tasks in progress")
  expect(text).toContain("14 open · 3 blocked")
  expect(text).toContain("$12.34 this month")
  expect(text).toContain("no budget")
  expect(text).toContain("1 approvals pending")
  expect(text).toContain("5 more recent runs")
  expect(text).toMatch(new RegExp(`Builder\\s+${thread.identifier}.*started just now`))
  expect(text).toMatch(/✓ Builder.*finished 2m ago/)
  expect(text).toMatch(/✗ Builder.*finished 40m ago/)
  expect(text).toContain("Recent tasks")
  const newest = [...issues].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!
  expect(text).toContain(newest.identifier!)
  app.mockInput.pressKey("j")
  app.mockInput.pressEnter()
  await app.frame()
  expect(app.server.requests).toContain("GET /api/heartbeat-runs/r2")
})
