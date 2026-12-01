import { afterAll, expect, test } from "bun:test"
import { ApiError, Client, ReadOnlyError } from "../../src/api/client.ts"

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255])
const server = Bun.serve({
  port: 0,
  fetch: (req) => {
    const path = new URL(req.url).pathname
    if (path === "/api/attachments/a1/content") return new Response(png, { headers: { "Content-Type": "image/png" } })
    if (path === "/api/attachments/gone/content") return Response.json({ error: "no" }, { status: 401 })
    return Response.json({ error: "not found" }, { status: 404 })
  },
})
afterAll(() => server.stop())
const base = `http://localhost:${server.port}`

test("bytes reads a file as it is, with its type", async () => {
  const r = await new Client(base, "", "key").bytes("/api/attachments/a1/content")
  expect([...r.bytes]).toEqual([...png])
  expect(r.type).toBe("image/png")
})

test("bytes keeps the client's guards: other hosts are refused, a 401 signs out, other errors throw", async () => {
  const c = new Client(base, "s=1")
  await expect(c.bytes("https://evil.example/x")).rejects.toBeInstanceOf(ReadOnlyError)
  await expect(c.bytes("/api/attachments/nope/content")).rejects.toMatchObject({ kind: "http", status: 404 })
  await expect(c.bytes("/api/attachments/gone/content")).rejects.toBeInstanceOf(ApiError)
  expect(c.cookieHeader()).toBe("")
})
