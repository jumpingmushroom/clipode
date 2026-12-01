// Schedules as people say them ("weekdays at 07:30") turned into the five-field cron line the server runs.

export type Preset = "hourly" | "daily" | "weekdays" | "weekly" | "monthly" | "cron"

export const PRESETS: { value: Preset; title: string }[] = [
  { value: "hourly", title: "Every hour" },
  { value: "daily", title: "Every day" },
  { value: "weekdays", title: "Weekdays" },
  { value: "weekly", title: "Once a week" },
  { value: "monthly", title: "Once a month" },
  { value: "cron", title: "Custom: a cron line" },
]

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** "7", "07:30", "7.30" or "19:05" to hours and minutes, or null. */
export function parseTime(text: string): { h: number; m: number } | null {
  const match = text.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2] ?? 0)
  return h < 24 && m < 60 ? { h, m } : null
}

const pad = (n: number) => String(n).padStart(2, "0")
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`

/**
 * The cron line and a label for a preset. `minute` is the minute past the hour for "hourly"; `time` the time of day
 * for the rest; `day` the weekday (0 is Sunday) or the day of the month.
 */
export function buildSchedule(preset: Exclude<Preset, "cron">, opts: { minute?: number; time?: { h: number; m: number }; day?: number }): { cron: string; label: string } {
  const t = opts.time ?? { h: 9, m: 0 }
  const at = `${pad(t.h)}:${pad(t.m)}`
  switch (preset) {
    case "hourly":
      return { cron: `${opts.minute ?? 0} * * * *`, label: `Every hour at :${pad(opts.minute ?? 0)}` }
    case "daily":
      return { cron: `${t.m} ${t.h} * * *`, label: `Every day at ${at}` }
    case "weekdays":
      return { cron: `${t.m} ${t.h} * * 1-5`, label: `Weekdays at ${at}` }
    case "weekly":
      return { cron: `${t.m} ${t.h} * * ${opts.day ?? 1}`, label: `Every ${DAYS[opts.day ?? 1]} at ${at}` }
    case "monthly":
      return { cron: `${t.m} ${t.h} ${opts.day ?? 1} * *`, label: `Monthly on the ${ordinal(opts.day ?? 1)} at ${at}` }
  }
}

/** Five space-separated fields; the server checks the rest and says what is wrong. */
export const looksLikeCron = (text: string) => text.trim().split(/\s+/).length === 5

/** This machine's time zone, as the default for a new schedule. */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
