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

test("Settings opens the keyboard cheat sheet with commands and the basics", async () => {
  app = await startApp({ home: "dashboard" })
  await app.frame()
  app.mockInput.pressKey("x", { ctrl: true })
  app.mockInput.pressKey("s")
  await app.frame()
  await app.mockInput.typeText("keyboard")
  app.mockInput.pressEnter()
  const frame = await app.frame()
  expect(frame).toContain("Keyboard shortcuts")
  expect(frame).toMatch(/Inbox\s+.*g i/)
  await app.mockInput.typeText("paste")
  expect(await app.frame()).toMatch(/Paste into a text field\s+ctrl\+v/)
})
