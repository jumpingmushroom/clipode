import { expect, test } from "bun:test"
import { age, count, elapsed, fit, truncate } from "../../src/ui/format.ts"

test("age, elapsed and truncation", () => {
  const now = Date.parse("2026-11-20T15:00:00Z")
  expect(age("2026-11-20T14:48:00Z", now)).toBe("12m")
  expect(age("2026-11-20T14:00:00Z", now)).toBe("1h")
  expect(age("2026-11-18T15:00:00Z", now)).toBe("2d")
  expect(age(null, now)).toBe("")
  expect(elapsed("2026-11-20T14:56:48Z", now)).toBe("3m 12s")
  expect(truncate("Keep or drop the old CSV importer", 10)).toBe("Keep or d…")
  expect(truncate("short", 10)).toBe("short")
  expect(fit("12m", 4, "right")).toBe(" 12m")
})

test("count rolls over to the next precision and unit after rounding", () => {
  expect(count(950)).toBe("950")
  expect(count(12_345)).toBe("12.3k")
  expect(count(99_949)).toBe("99.9k")
  expect(count(99_960)).toBe("100k")
  expect(count(999_499)).toBe("999k")
  expect(count(999_950)).toBe("1.0M")
  expect(count(4_500_000)).toBe("4.5M")
  expect(count(999_960_000)).toBe("1.0B")
  expect(count(2_500_000_000_000)).toBe("2500B")
})
