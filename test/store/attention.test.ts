import { afterAll, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { Client } from "../../src/api/client.ts"
import { createAttentionStore, type InboxItem } from "../../src/store/attention.ts"
import type { Session } from "../../src/store/session.ts"

let reads = 0
let fail = false
let gate: Promise<void> = Promise.resolve()
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname.endsWith("/attention")) return Response.json({ items: [], totalCount: 0 })
    reads++
    await gate
    return fail ? Response.json({ error: "down" }, { status: 500 }) : Response.json([])
  },
})
afterAll(() => server.stop(true))

const session = { client: () => new Client(`http://127.0.0.1:${server.port}`), handleError() {} } as unknown as Session
const item = (id: string) => ({ id, kind: "confirmation", issueId: `issue-${id}`, subjectId: "s", summary: "sure?" }) as unknown as InboxItem
const settled = async (store: ReturnType<typeof createAttentionStore>, id: string) => {
  while (store.detail(id)?.status === "loading") await Bun.sleep(5)
}

test("a failed interactions read is not cached, so opening the item again asks again", async () => {
  const store = createRoot(() => createAttentionStore(session, "c1"))
  reads = 0
  fail = true
  store.open(item("a"))
  await settled(store, "a")
  expect(store.detail("a")?.status).toBe("error")
  fail = false
  store.open(item("a"))
  await settled(store, "a")
  expect(reads).toBe(2)
  expect(store.detail("a")?.status).toBe("ready")
})

test("a detail fetched before a refresh does not land in the cleared cache", async () => {
  const store = createRoot(() => createAttentionStore(session, "c1"))
  let release = () => {}
  gate = new Promise((done) => (release = done))
  reads = 0
  store.open(item("b"))
  while (reads === 0) await Bun.sleep(5)
  void store.refresh()
  release()
  await Bun.sleep(30)
  expect(store.detail("b")).toBeUndefined()
  gate = Promise.resolve()
})
