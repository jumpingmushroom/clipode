import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID, THREAD_ID } from "../fake-server.ts"
import agents from "../fixtures/company/agents.json"
import detail from "../fixtures/writes/routine-detail.json"
import runs from "../fixtures/writes/routine-runs.json"
import runAnswer from "../fixtures/writes/routine-run.json"
import coalesced from "../fixtures/writes/routine-run-coalesced.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const ID = detail.response.id
const soon = new Date(Date.now() + 3 * 3600_000).toISOString()
const trigger = { id: "t1", kind: "schedule", label: "Every morning", enabled: true, cronExpression: "0 8 * * *", timezone: "Europe/Oslo", nextRunAt: soon, lastFiredAt: null, lastResult: null }
const routine = {
  ...detail.response,
  title: "Morning sweep",
  assigneeAgentId: agents[0]!.id,
  descriptionDocument: { ...detail.response.descriptionDocument, body: "Sweep the **inbox** every morning." },
  triggers: [trigger],
}
const history = runs.response.map((r, i) => ({ ...r, linkedIssue: { ...r.linkedIssue, id: THREAD_ID, identifier: `DEMO-${90 + i}` } }))
const listed = { ...routine, lastRun: null, activeIssue: null }

function setUp(s: Running["server"], over: Record<string, unknown> = {}) {
  s.set(`/api/companies/${COMPANY_ID}/routines`, [{ ...listed, ...over }])
  s.set(`/api/routines/${ID}`, { ...routine, ...over })
  s.set(`/api/routines/${ID}/runs`, history)
}

test("enter on Routines opens the routine: description, triggers and runs; enter on a run opens its task", async () => {
  app = await startApp({ route: { name: "routines" }, before: (s) => setUp(s) })
  await app.frame()
  app.mockInput.pressEnter()
  await Bun.sleep(60)
  const text = await app.frame()
  expect(text).toContain("Routine · Morning sweep")
  expect(text).toContain("Sweep the inbox every morning.")
  expect(text).toMatch(/Every morning\s+next in [23]h\s+Europe\/Oslo/)
  expect(text).toMatch(/· coalesced\s+manual .*DEMO-90/)
  expect(text).toMatch(/✓ completed\s+manual .*DEMO-91/)
  app.mockInput.pressEnter()
  await Bun.sleep(60)
  expect((await app.frame()).split("\n")[0]).toContain("Task · ")
})

test("w asks, then runs the routine now and says what happened", async () => {
  app = await startApp({
    route: { name: "routine", id: ID },
    before: (s) => (setUp(s), s.set(`/api/routines/${ID}/run`, runAnswer.response, 202)),
  })
  await app.frame()
  app.mockInput.pressKey("w")
  expect(await app.frame()).toContain("Run Morning sweep now?")
  expect(app.server.writes).toHaveLength(0)
  app.mockInput.pressEnter()
  await Bun.sleep(60)
  expect(app.server.writes[0]).toEqual({ method: "POST", path: `/api/routines/${ID}/run`, body: { source: "manual", idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) } })
  expect(await app.frame()).toContain("Routine run started")
})

test("a run that joins one still going says so", async () => {
  app = await startApp({ route: { name: "routines" }, before: (s) => (setUp(s), s.set(`/api/routines/${ID}/run`, coalesced.response, 202)) })
  await app.frame()
  app.mockInput.pressKey("w")
  await app.frame()
  app.mockInput.pressEnter()
  await Bun.sleep(60)
  expect(await app.frame()).toContain("this one joined it")
})

test("p pauses an active routine and resumes a paused one, at once", async () => {
  app = await startApp({ route: { name: "routines" }, before: (s) => (setUp(s), s.set(`/api/routines/${ID}`, { ...routine, status: "paused" })) })
  await app.frame()
  app.mockInput.pressKey("p")
  await Bun.sleep(60)
  expect(app.server.writes[0]).toEqual({ method: "PATCH", path: `/api/routines/${ID}`, body: { status: "paused" } })
  expect(await app.frame()).toContain("Morning sweep paused")
  app.renderer.destroy()
  app = await startApp({ route: { name: "routine", id: ID }, before: (s) => setUp(s, { status: "paused" }) })
  await app.frame()
  app.mockInput.pressKey("p")
  await Bun.sleep(60)
  expect(app.server.writes[0]?.body).toEqual({ status: "active" })
})

test("with readOnly, w and p send nothing", async () => {
  app = await startApp({ route: { name: "routine", id: ID }, config: { readOnly: true }, before: (s) => setUp(s) })
  await app.frame()
  app.mockInput.pressKey("w")
  app.mockInput.pressKey("p")
  await Bun.sleep(60)
  expect(app.server.writes).toHaveLength(0)
})

const writesTo = (method: string, suffix: string) => app!.server.writes.filter((w) => w.method === method && w.path.endsWith(suffix))
const step = async (text?: string) => {
  if (text !== undefined) await app!.mockInput.typeText(text)
  app!.mockInput.pressEnter()
  await Bun.sleep(40)
  return app!.frame()
}

test("n on Routines creates a routine: the title is required, then it opens", async () => {
  app = await startApp({ route: { name: "routines" }, before: (s) => (setUp(s), s.set(`/api/companies/${COMPANY_ID}/routines`, { id: ID }, 201)) })
  await app.frame()
  app.mockInput.pressKey("n")
  expect(await app.frame()).toContain("New routine")
  await app.mockInput.typeText("Sweep the evening inbox")
  app.mockInput.pressKey("s", { ctrl: true })
  expect(await app.frame()).toContain("Write a title")
  app.mockInput.pressTab()
  await app.frame()
  await app.mockInput.typeText("Evening sweep")
  app.mockInput.pressKey("s", { ctrl: true })
  await Bun.sleep(80)
  expect(writesTo("POST", `/companies/${COMPANY_ID}/routines`)[0]?.body).toEqual({ title: "Evening sweep", description: "Sweep the evening inbox", projectId: null, assigneeAgentId: null })
  const text = await app.frame()
  expect(text).toContain("Routine · ")
  expect(text).toContain("t adds a schedule")
})

test("t adds a schedule from a preset, in the routine's time zone, with a label made from it", async () => {
  app = await startApp({ route: { name: "routine", id: ID }, before: (s) => setUp(s) })
  await app.frame()
  app.mockInput.pressKey("t")
  let text = await app.frame()
  expect(text).toContain("Triggers")
  expect(text).toContain("Add a schedule")
  text = await step("Add a schedule")
  expect(text).toContain("Weekdays")
  text = await step("Weekdays")
  expect(text).toContain("At")
  await step("7:30")
  // The time zone and label start filled in; enter keeps them.
  expect(await app.frame()).toContain("Europe/Oslo")
  await step()
  expect(await app.frame()).toContain("Weekdays at 07:30")
  await step()
  await Bun.sleep(40)
  expect(writesTo("POST", `/routines/${ID}/triggers`)[0]?.body).toEqual({ kind: "schedule", cronExpression: "30 7 * * 1-5", timezone: "Europe/Oslo", label: "Weekdays at 07:30" })
  expect(await app.frame()).toContain("Schedule added: Weekdays at 07:30")
})

test("t on a trigger turns it off, or deletes it after a confirmation; a bad time sends nothing", async () => {
  app = await startApp({ route: { name: "routine", id: ID }, before: (s) => setUp(s) })
  await app.frame()
  app.mockInput.pressKey("t")
  await app.frame()
  let text = await step("Every morning")
  expect(text).toMatch(/Change the schedule[\s\S]*Rename[\s\S]*Turn off[\s\S]*Delete/)
  await step("Turn off")
  expect(writesTo("PATCH", "/routine-triggers/t1")[0]?.body).toEqual({ enabled: false })

  app.mockInput.pressKey("t")
  await app.frame()
  await step("Every morning")
  text = await step("Delete")
  expect(text).toContain("Delete “Every morning”?")
  await step()
  expect(writesTo("DELETE", "/routine-triggers/t1")).toHaveLength(1)

  app.mockInput.pressKey("t")
  await app.frame()
  await step("Add a schedule")
  await step("Every day")
  text = await step("noon")
  expect(text).toContain("Type a time such as 07:30")
  expect(writesTo("POST", "/triggers")).toHaveLength(0)
})

test("e edits the routine in the task dialog, based on the revision it was read at", async () => {
  app = await startApp({ route: { name: "routine", id: ID }, before: (s) => setUp(s, { latestRevisionId: "rev-1" }) })
  await app.frame()
  app.mockInput.pressKey("e")
  expect(await app.frame()).toContain("Edit routine")
  app.mockInput.pressKey("s", { ctrl: true })
  await Bun.sleep(80)
  expect(writesTo("PATCH", `/routines/${ID}`)[0]?.body).toEqual({
    title: "Morning sweep",
    description: "Sweep the **inbox** every morning.",
    projectId: routine.projectId,
    assigneeAgentId: agents[0]!.id,
    baseRevisionId: "rev-1",
  })
  expect(await app.frame()).toContain("Routine saved")
})
