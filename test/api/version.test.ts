import { expect, test } from "bun:test"
import { OLDEST_VERSION, TESTED_VERSION, versionNote } from "../../src/api/version.ts"

test("a supported server has no warning; older or newer ones do", () => {
  expect(versionNote(TESTED_VERSION)).toBeNull()
  expect(versionNote(OLDEST_VERSION)).toBeNull()
  expect(versionNote("2026.1110.3")).toBeNull()
  expect(versionNote("2026.1105.9")).toContain("older than 2026.1106.0")
  expect(versionNote("2026.1117.1")).toContain("newer than 2026.1117.0")
  expect(versionNote("2026.1201.0")).toContain("newer than")
})

test("no version, or one that is not dotted numbers, gives no warning", () => {
  expect(versionNote(null)).toBeNull()
  expect(versionNote("dev")).toBeNull()
})
