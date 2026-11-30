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

const summary = {
  companyId: COMPANY_ID,
  agents: { active: 9, running: 1, paused: 0, error: 2 },
  tasks: { open: 14, inProgress: 3, blocked: 3, done: 40 },
  costs: { monthSpendCents: 1234, monthBudgetCents: 0, monthUtilizationPercent: 0 },
  pendingApprovals: 1,
  budgets: { activeIncidents: 0, pendingApprovals: 0, pausedAgents: 0, pausedProjects: 0 },
  runActivity: [],
}

test("g o shows the summary, the newest runs and the tasks touched last; enter opens a run", async () => {
  app = await startApp({
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/dashboard`, summary)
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

test("tab selects the counts; each opens the list it counts, filtered", async () => {
  const blocked = issues.filter((i) => i.status === "blocked").length
  app = await startApp({ route: { name: "dashboard" }, before: (s) => s.set(`/api/companies/${COMPANY_ID}/dashboard`, summary) })
  await app.frame()
  const openCount = async (steps: number) => {
    app!.mockInput.pressTab()
    for (let i = 0; i < steps; i++) app!.mockInput.pressArrow("right")
    app!.mockInput.pressEnter()
    const text = await app!.frame()
    app!.mockInput.pressKey("g")
    app!.mockInput.pressKey("o")
    await app!.frame()
    return text
  }
  expect((await openCount(0)).split("\n")[0]).toMatch(/Agents\s/)
  let text = await openCount(3)
  expect(text.split("\n")[0]).toContain("Agents · errors")
  text = await openCount(6)
  expect(text).toContain("status:blocked")
  expect(text).toContain(`${blocked} tasks`)
  expect((await openCount(7)).split("\n")[0]).toContain("Costs")
  text = await openCount(8)
  expect(text.split("\n")[0]).toContain("Inbox · approvals")
  // esc on a filtered inbox shows everything again.
  app.mockInput.pressTab()
  for (let i = 0; i < 8; i++) app.mockInput.pressArrow("right")
  app.mockInput.pressEnter()
  await app.frame()
  app.mockInput.pressEscape()
  await Bun.sleep(40)
  expect((await app.frame()).split("\n")[0]).not.toContain("approvals")
})

test("a click on a count opens its list: blocked tasks, pending approvals", async () => {
  app = await startApp({ route: { name: "dashboard" }, before: (s) => s.set(`/api/companies/${COMPANY_ID}/dashboard`, summary) })
  const clickOn = async (label: string) => {
    const lines = (await app!.frame()).split("\n")
    const y = lines.findIndex((l) => l.includes(label))
    await app!.mockMouse.click(lines[y]!.indexOf(label) + 1, y)
    return app!.frame()
  }
  expect(await clickOn("3 blocked")).toContain("status:blocked")
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("o")
  expect((await clickOn("approvals pending")).split("\n")[0]).toContain("Inbox · approvals")
})

test("the unread and inbox counts open Mine and the inbox", async () => {
  const unread = issues.find((i) => i.id === THREAD_ID)!
  app = await startApp({
    route: { name: "dashboard" },
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/dashboard`, summary)
      s.set(`/api/companies/${COMPANY_ID}/inbox/mine`, { userId: "u", issues: [{ ...unread, isUnreadForMe: true, lastActivityAt: minutesAgo(1) }], contextIssues: [], failureRuns: [], failureIssueIds: [] })
    },
  })
  const clickOn = async (label: string) => {
    const lines = (await app!.frame()).split("\n")
    const y = lines.findIndex((l) => l.includes(label))
    await app!.mockMouse.click(lines[y]!.indexOf(label) + 1, y)
    return app!.frame()
  }
  expect(await app.frame()).toContain("1 unread tasks")
  expect((await clickOn("unread tasks")).split("\n")[0]).toContain("Mine")
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("o")
  expect((await clickOn("in inbox")).split("\n")[0]).toMatch(/Inbox(?! ·)/)
})
