import { afterAll, expect, test } from "bun:test"
import { Client } from "../../src/api/client.ts"
import { getAgentProfile } from "../../src/api/endpoints/agent-profile.ts"
import { profileLines } from "../../src/screens/agent-profile.tsx"

// Only the agent route answers: runtime state, skills and instructions fail, and the profile still loads.
const server = Bun.serve({
  port: 0,
  fetch: (req) =>
    new URL(req.url).pathname === "/api/agents/a1"
      ? Response.json({ budgetMonthlyCents: 5000, spentMonthlyCents: 1250, runtimeConfig: { heartbeat: { enabled: true, intervalSec: 1800, wakeOnDemand: false, maxConcurrentRuns: 2 } } })
      : Response.json({ error: "not found" }, { status: 404 }),
})
afterAll(() => server.stop())

test("a profile loads without the optional parts, and its lines say what is set", async () => {
  const p = await getAgentProfile(new Client(`http://localhost:${server.port}`, "", "key"), "a1")
  expect(p).toMatchObject({ usage: null, skills: [], files: [], ai: null })
  const team = [
    { id: "a1", name: "Ada", role: "engineer", title: null, status: "idle", adapterType: "x", model: null, reportsTo: "b1" },
    { id: "b1", name: "Boss", role: "ceo", title: null, status: "idle", adapterType: "x", model: null, reportsTo: null },
    { id: "c1", name: "Cy", role: "qa", title: null, status: "idle", adapterType: "x", model: null, reportsTo: "a1" },
  ]
  expect(Object.fromEntries(profileLines(p, team[0]!, team))).toEqual({
    "Reports to": "Boss",
    "Direct reports": "Cy",
    Heartbeat: "every 30 min, 2 runs at once",
    AI: "—",
    Budget: "$12.50 of $50.00 this month",
    Skills: "none",
    Instructions: "none",
  })
})
