import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID } from "../fake-server.ts"
import agents from "../fixtures/company/agents.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

test("g a lists the agents with role, adapter and what they do now; enter opens recent runs", async () => {
  app = await startApp()
  await app.frame()
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("a")
  let text = await app.frame()
  expect(text).toMatch(/Agents {2}9/)
  expect(text).toMatch(/Name\s+Role\s+Model\s+Now/)
  expect(text).toContain("claude_local")
  expect(text).toMatch(/waiting on you|idle/)
  expect(text).toMatch(/Team\s+9/)
  app.mockInput.pressEnter()
  text = await app.frame()
  expect(text).toContain("Agent · ")
  expect(text).toContain("Recent runs")
})

test("ctrl+x s opens settings with the instance, company and theme", async () => {
  app = await startApp()
  await app.frame()
  app.mockInput.pressKey("x", { ctrl: true })
  app.mockInput.pressKey("s")
  const text = await app.frame()
  expect(text).toContain("Settings")
  expect(text).toMatch(/Instance\s+127\.0\.0\.1/)
  expect(text).toMatch(/Theme\s+clipode dark/)
  expect(text).toMatch(/Signed in as\s+Operator/)
})

test("in a short terminal the agent screens keep their headings, and the selected run stays in view", async () => {
  app = await startApp({ route: { name: "agents" }, height: 20 })
  expect(await app.frame()).toMatch(/Name\s+Role\s+Model\s+Now/)
  app.renderer.destroy()

  app = await startApp({ route: { name: "agent", id: "00000000-0000-4000-8000-00000000000f" }, height: 16 })
  let text = await app.frame()
  expect(text).toContain("Recent runs")
  for (let i = 0; i < 15; i++) app.mockInput.pressKey("j")
  text = await app.frame()
  expect(text).toContain("Recent runs")
  // The last of the 16 runs is selected; its row is on screen.
  const runs = (await import("../fixtures/company/heartbeat-runs.json")).default.filter((r) => r.agentId === "00000000-0000-4000-8000-00000000000f")
  expect(text).toContain(runs.at(-1)!.id.slice(0, 8))
})

test('"sidebar": "show" shows the sidebar below 100 columns too', async () => {
  app = await startApp({ width: 90, config: { sidebar: "show" } })
  expect(await app.frame()).toContain("Needs you")
  app.renderer.destroy()
  app = await startApp({ width: 90 })
  expect(await app.frame()).not.toContain("Needs you")
})

test("a terminated agent is counted nowhere: not in the list, the Team count or the inbox sidebar", async () => {
  const withRetired = [...agents, { ...agents[0]!, id: "retired", name: "Retired", status: "terminated" }]
  app = await startApp({ before: (s) => s.set(`/api/companies/${COMPANY_ID}/agents`, withRetired) })
  expect(await app.frame()).toMatch(/Agents\s+9\b/)
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("a")
  const text = await app.frame()
  expect(text).toMatch(/Agents {2}9/)
  expect(text).toMatch(/Team\s+9/)
})

const AGENT = "00000000-0000-4000-8000-00000000000f"
const profileRoutes = (s: import("../fake-server.ts").FakeServer) => {
  s.set(`/api/agents/${AGENT}`, { capabilities: "Keeps the calendar", budgetMonthlyCents: 0, runtimeConfig: { heartbeat: { enabled: false, wakeOnDemand: true, maxConcurrentRuns: 1 }, aiConnection: { provider: "anthropic", method: "subscription" } } })
  s.set(`/api/agents/${AGENT}/runtime-state`, { totalInputTokens: 978234, totalOutputTokens: 128538, totalCachedInputTokens: 11921499, totalCostCents: 0, lastError: null })
  s.set(`/api/agents/${AGENT}/skills`, { entries: [{ key: "a/complain", runtimeName: "complain", desired: true }, { key: "a/slack", runtimeName: "slack", desired: false }] })
  s.set(`/api/agents/${AGENT}/instructions-bundle`, { files: [{ path: "memory/today.md" }, { path: "AGENTS.md", isEntryFile: true }] })
  s.set(`/api/agents/${AGENT}/instructions-bundle/file`, (url: URL) => ({ path: url.searchParams.get("path"), content: `# File ${url.searchParams.get("path")}`, markdown: true }))
}

test("the agent screen shows the profile; i opens AGENTS.md first, and f picks another file", async () => {
  app = await startApp({ route: { name: "agent", id: AGENT }, height: 44, before: profileRoutes })
  let text = await app.frame()
  expect(text).toContain("Keeps the calendar")
  expect(text).toMatch(/Heartbeat\s+off, wakes on demand/)
  expect(text).toMatch(/AI\s+anthropic subscription/)
  expect(text).toMatch(/Lifetime\s+978k in · 129k out · 11\.9M cached · \$0\.00/)
  expect(text).toMatch(/Skills\s+complain(?!,) /)
  expect(text).toMatch(/Instructions\s+AGENTS\.md and 1 more · i to read/)
  expect(text).toContain("Recent runs")
  app.mockInput.pressKey("i")
  text = await app.frame()
  expect(text).toContain("Instructions · ")
  expect(text).toContain("AGENTS.md  (1 of 2)")
  expect(text).toContain("File AGENTS.md")
  app.mockInput.pressKey("f")
  expect(await app.frame()).toContain("Instruction file")
  app.mockInput.pressArrow("down")
  app.mockInput.pressEnter()
  text = await app.frame()
  expect(text).toContain("File memory/today.md")
  app.mockInput.pressEscape()
  await new Promise((r) => setTimeout(r, 40))
  expect(await app.frame()).toContain("Recent runs")
})

test("in a short terminal the agent screen leaves the profile out", async () => {
  app = await startApp({ route: { name: "agent", id: AGENT }, height: 24, before: profileRoutes })
  const text = await app.frame()
  expect(text).not.toContain("Heartbeat")
  expect(text).toContain("Recent runs")
})

test("o on Agents shows the reporting tree under the head of the company, and o again the list", async () => {
  app = await startApp({ route: { name: "agents" } })
  await app.frame()
  app.mockInput.pressKey("o")
  let text = await app.frame()
  expect(text).toContain("Agents · org")
  expect(text).toContain("├ ")
  expect(text).toContain("└ ")
  app.mockInput.pressKey("o")
  text = await app.frame()
  expect(text).not.toContain("└ ")
})
