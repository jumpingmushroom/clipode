import { afterAll, expect, test } from "bun:test"
import { Client } from "../../src/api/client.ts"
import { listTasks, TASK_PAGE } from "../../src/api/endpoints/issues.ts"

// 2500 tasks, paged as the server does; `ignoreOffset` plays a server that always sends the first page.
let ignoreOffset = false
const asked: string[] = []
const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `t${i}`, identifier: `T-${i}`, title: `Task ${i}`, status: "todo", priority: "medium", updatedAt: "2026-12-01T00:00:00Z" }))
const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url)
    asked.push(url.search)
    const limit = Number(url.searchParams.get("limit") ?? 500)
    const offset = ignoreOffset ? 0 : Number(url.searchParams.get("offset") ?? 0)
    return Response.json(rows.slice(offset, offset + limit))
  },
})
afterAll(() => server.stop())
const client = new Client(`http://localhost:${server.port}`, "", "key")

test("every page of tasks is read until a short page", async () => {
  asked.length = 0
  const tasks = await listTasks(client, "c1")
  expect(tasks.length).toBe(2500)
  expect(tasks.at(-1)?.identifier).toBe("T-2499")
  expect(asked.length).toBe(3)
  expect(asked[2]).toContain(`offset=${2 * TASK_PAGE}`)
})

test("a server that ignores the offset ends the loop instead of repeating", async () => {
  ignoreOffset = true
  asked.length = 0
  expect((await listTasks(client, "c1")).length).toBe(TASK_PAGE)
  expect(asked.length).toBe(2)
  ignoreOffset = false
})
