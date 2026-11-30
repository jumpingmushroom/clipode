import { afterEach, expect, test } from "bun:test"
import type { HomePage } from "../../src/route.tsx"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

test("clipode starts on the main page, and Settings changes it and saves the choice", async () => {
  const changes: HomePage[] = []
  app = await startApp({ home: "dashboard", onHomeChange: (p) => changes.push(p) })
  expect(await app.frame()).toContain("Recent tasks")

  app.mockInput.pressKey("x", { ctrl: true })
  app.mockInput.pressKey("s")
  expect(await app.frame()).toMatch(/Main page\s+Dashboard/)
  await app.mockInput.typeText("main page")
  app.mockInput.pressEnter()
  await app.frame()
  await app.mockInput.typeText("tasks")
  app.mockInput.pressEnter()
  await app.frame()
  expect(changes).toEqual(["tasks"])

  app.mockInput.pressKey("x", { ctrl: true })
  app.mockInput.pressKey("s")
  expect(await app.frame()).toMatch(/Main page\s+Tasks/)
})
