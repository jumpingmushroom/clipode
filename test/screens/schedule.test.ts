import { expect, test } from "bun:test"
import { buildSchedule, looksLikeCron, parseTime } from "../../src/screens/schedule.ts"

test("times are read loosely and checked", () => {
  expect(parseTime("7")).toEqual({ h: 7, m: 0 })
  expect(parseTime(" 07:30 ")).toEqual({ h: 7, m: 30 })
  expect(parseTime("19.05")).toEqual({ h: 19, m: 5 })
  for (const bad of ["24:00", "7:60", "7:3", "noon", ""]) expect(parseTime(bad)).toBeNull()
})

test("each preset becomes a cron line and a label people read", () => {
  const t = { h: 7, m: 30 }
  expect(buildSchedule("hourly", { minute: 15 })).toEqual({ cron: "15 * * * *", label: "Every hour at :15" })
  expect(buildSchedule("daily", { time: t })).toEqual({ cron: "30 7 * * *", label: "Every day at 07:30" })
  expect(buildSchedule("weekdays", { time: t })).toEqual({ cron: "30 7 * * 1-5", label: "Weekdays at 07:30" })
  expect(buildSchedule("weekly", { time: t, day: 0 })).toEqual({ cron: "30 7 * * 0", label: "Every Sunday at 07:30" })
  expect(buildSchedule("monthly", { time: t, day: 22 })).toEqual({ cron: "30 7 22 * *", label: "Monthly on the 22nd at 07:30" })
  expect(buildSchedule("monthly", { time: t, day: 11 }).label).toBe("Monthly on the 11th at 07:30")
})

test("a cron line has five fields", () => {
  expect(looksLikeCron("*/30 8-22 * * *")).toBe(true)
  expect(looksLikeCron("0 9 * *")).toBe(false)
})
