import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID, THREAD_ID } from "../fake-server.ts"
import agents from "../fixtures/company/agents.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const soon = new Date(Date.now() + 25 * 60_000).toISOString()
const routines = [
  {
    id: "r1", title: "Inbox sweep", status: "active", assigneeAgentId: agents[0]!.id, projectId: null, concurrencyPolicy: "skip_if_active",
    triggers: [{ id: "t1", kind: "schedule", label: "Every 30 min", enabled: true, cronExpression: "*/30 * * * *", timezone: "Europe/Oslo", nextRunAt: soon, lastFiredAt: null, lastResult: null }],
    lastRun: { status: "completed", triggeredAt: new Date(Date.now() - 5 * 60_000).toISOString(), createdAt: "", linkedIssueId: THREAD_ID, linkedIssue: { id: THREAD_ID, identifier: "DEMO-9" } },
    activeIssue: null,
  },
  { id: "r2", title: "Monthly close", status: "paused", assigneeAgentId: null, projectId: null, concurrencyPolicy: "always_enqueue", triggers: [], lastRun: null, activeIssue: null },
]
const at = new Date(Date.now() - 2 * 3600_000).toISOString()
const activity = [
  { id: "e1", actorType: "agent", actorId: agents[0]!.id, action: "issue.updated", entityType: "issue", entityId: THREAD_ID, details: { identifier: "DEMO-9", issueTitle: "Sweep", status: "done", _previous: { status: "in_progress" } }, createdAt: at },
  { id: "e2", actorType: "system", actorId: "s", action: "cost.reported", entityType: "cost_event", entityId: "c1", details: {}, createdAt: at },
  { id: "e3", actorType: "user", actorId: "u", action: "issue.comment_added", entityType: "issue", entityId: THREAD_ID, details: { identifier: "DEMO-9", issueTitle: "Sweep" }, createdAt: at },
  // More rows than the screen holds, so a header squeezed out by the list would show.
  ...Array.from({ length: 60 }, (_, i) => ({ id: `f${i}`, actorType: "agent", actorId: "gone", action: "issue.checked_out", entityType: "issue", entityId: "x", details: {}, createdAt: "2026-01-01T00:00:00.000Z" })),
]

test("g r lists routines with schedule, next and last run; o opens the last run's task", async () => {
  app = await startApp({ before: (s) => s.set(`/api/companies/${COMPANY_ID}/routines`, routines) })
  await app.frame()
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("r")
  let text = await app.frame()
  expect(text).toMatch(/Routines {2}2/)
  expect(text).toMatch(/Inbox sweep\s+example name\s+Every 30 min\s+in 2\dm\s+completed 5m/)
  expect(text).toMatch(/Monthly close\s+—\s+no trigger\s+paused\s+never/)
  expect(text).toContain("Every 30 min")
  app.mockInput.pressKey("o")
  text = await app.frame()
  expect(text.split("\n")[0]).toContain("Task · ")
})

test("g h shows activity without bookkeeping; a shows all; you are named", async () => {
  app = await startApp({ before: (s) => s.set(`/api/companies/${COMPANY_ID}/activity`, activity) })
  await app.frame()
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("h")
  let text = await app.frame()
  expect(text).toMatch(/Activity {2}62 {2}without bookkeeping/)
  expect(text).toMatch(/2h\s+example name\s+changed status from in progress to done on DEMO-9 Sweep/)
  expect(text).toMatch(/2h\s+You\s+commented on DEMO-9 Sweep/)
  expect(text).not.toContain("reported cost")
  app.mockInput.pressKey("a")
  text = await app.frame()
  expect(text).toContain("System        reported cost for")
  app.mockInput.pressEnter()
  text = await app.frame()
  expect(text.split("\n")[0]).toContain("Task · ")
})

const audit = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id, actorType: "agent", actorId: agents[0]!.id, action: "issue.comment_added", entityType: "issue", entityId: THREAD_ID, agentId: agents[0]!.id, runId: "run-12345678", details: {}, createdAt, entity: { issue: { id: THREAD_ID, identifier: "DEMO-7", title: "Older work" } }, ...extra,
})

test("the end of the list loads older activity from the audit feed, below the oldest entry already shown", async () => {
  const asked: URLSearchParams[] = []
  app = await startApp({
    route: { name: "activity" },
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/activity`, activity)
      s.set(`/api/companies/${COMPANY_ID}/audit/agent-actions`, (url: URL) => {
        asked.push(url.searchParams)
        // The server's `to` is inclusive, so the oldest shown entry comes again and must not show twice.
        return { items: [audit("f59", "2026-01-01T00:00:00.000Z"), audit("old1", "2025-12-30T00:00:00.000Z")], nextCursor: null }
      })
    },
  })
  await app.frame()
  for (let i = 0; i < 70; i++) app.mockInput.pressKey("j")
  await Bun.sleep(80)
  // The page arrives below the selected row; move onto it.
  for (let i = 0; i < 3; i++) app.mockInput.pressKey("j")
  const text = await app.frame()
  expect(asked[0]?.get("actorScope")).toBe("all")
  expect(asked[0]?.get("to")).toBe("2026-01-01T00:00:00.000Z")
  expect(asked[0]?.get("cursor")).toBeNull()
  expect(text).toMatch(/Activity {2}63/)
  expect(text).toContain("commented on DEMO-7 Older work")
  expect(text).toContain("the start of the activity")
  expect(text).toMatch(/Run\s+run-1234/)
})

test("a on an agent opens its activity from the audit feed; esc shows everything again", async () => {
  const asked: URLSearchParams[] = []
  app = await startApp({
    route: { name: "agent", id: agents[0]!.id },
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/activity`, activity)
      s.set(`/api/companies/${COMPANY_ID}/audit/agent-actions`, (url: URL) => {
        asked.push(url.searchParams)
        return url.searchParams.get("cursor")
          ? { items: [audit("a3", "2026-11-18T00:00:00.000Z")], nextCursor: null }
          : { items: [audit("a1", "2026-11-20T00:00:00.000Z"), audit("a2", "2026-11-19T00:00:00.000Z")], nextCursor: "c2" }
      })
    },
  })
  await app.frame()
  app.mockInput.pressKey("a")
  await Bun.sleep(100)
  let text = await app.frame()
  expect(text.split("\n")[0]).toContain("Activity · example name")
  expect(asked[0]?.get("agentId")).toBe(agents[0]!.id)
  expect(asked[0]?.get("to")).toBeNull()
  // A short list fills itself from the next page, by cursor.
  expect(asked[1]?.get("cursor")).toBe("c2")
  expect(text).toMatch(/Activity {2}3/)
  expect(text).toContain("esc everything")
  app.mockInput.pressEscape()
  await Bun.sleep(60)
  text = await app.frame()
  expect(text.split("\n")[0]).not.toContain("Activity · example name")
  expect(text).toMatch(/Activity {2}62/)
})

test("f filters by kind of action, sent as the action prefix", async () => {
  const asked: URLSearchParams[] = []
  app = await startApp({
    route: { name: "activity" },
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/activity`, activity)
      s.set(`/api/companies/${COMPANY_ID}/audit/agent-actions`, (url: URL) => (asked.push(url.searchParams), { items: [audit("k1", "2026-11-20T00:00:00.000Z", { action: "approval.approved", entityType: "approval", entityId: "ap1", entity: { issue: null } })], nextCursor: null }))
    },
  })
  await app.frame()
  app.mockInput.pressKey("f")
  await app.frame()
  app.mockInput.pressArrow("down")
  app.mockInput.pressEnter()
  await app.frame()
  await app.mockInput.typeText("Approvals")
  app.mockInput.pressEnter()
  await Bun.sleep(100)
  const text = await app.frame()
  expect(text.split("\n")[0]).toContain("Activity · Approvals")
  expect(asked.at(-1)?.get("action")).toBe("approval.")
})
