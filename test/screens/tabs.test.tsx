import { afterEach, expect, test } from "bun:test"
import { THREAD_ID } from "../fake-server.ts"
import issues from "../fixtures/company/issues.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const tabRow = (text: string) => text.split("\n")[1]!
const leader = (key: string) => {
  app!.mockInput.pressKey("x", { ctrl: true })
  app!.mockInput.pressKey(key)
}
const thread = issues.find((t) => t.id === THREAD_ID)!

test("the bar is empty with no pins, and opening a task does not add a tab", async () => {
  app = await startApp({ route: { name: "thread", id: THREAD_ID } })
  expect(tabRow(await app.frame()).trim()).toBe("")
})

test("leader p pins the task on screen and unpins it again; leader w unpins and stays on the task", async () => {
  app = await startApp({ route: { name: "thread", id: THREAD_ID } })
  await app.frame()
  leader("p")
  let text = await app.frame()
  expect(tabRow(text)).toContain(thread.identifier)
  expect(text).toContain(`Pinned ${thread.identifier}`)
  leader("p")
  expect(tabRow(await app.frame())).not.toMatch(/DEMO-/)
  leader("p")
  await app.frame()
  leader("w")
  text = await app.frame()
  expect(tabRow(text)).not.toMatch(/DEMO-/)
  expect(text.split("\n")[0]).toContain(`Task · ${thread.identifier}`)
})

test("saved pins come back; leader 1 jumps; a finished task shows a check", async () => {
  const done = issues.find((t) => t.status === "done")!
  app = await startApp({ pins: [done.id] })
  let text = await app.frame()
  expect(tabRow(text)).toContain(`✓ ${done.identifier}`)
  leader("1")
  text = await app.frame()
  expect(text.split("\n")[0]).toContain(`Task · ${done.identifier}`)
})

test("leader p pins the selected inbox item's task", async () => {
  app = await startApp()
  await app.frame()
  leader("p")
  const text = await app.frame()
  expect(text).toMatch(/Pinned DEMO-\d+/)
  expect(tabRow(text)).toMatch(/DEMO-\d+/)
})

test("a tenth pin is refused", async () => {
  const nine = issues.filter((t) => t.id !== THREAD_ID).slice(0, 9).map((t) => t.id)
  app = await startApp({ route: { name: "thread", id: THREAD_ID }, pins: nine, width: 160 })
  await app.frame()
  leader("p")
  const text = await app.frame()
  expect(text).toContain("9 tasks pinned; unpin one first")
  const ids = tabRow(text).match(/DEMO-\d+/g)!
  expect(ids.length).toBe(9)
  expect(ids).not.toContain(thread.identifier)
})
