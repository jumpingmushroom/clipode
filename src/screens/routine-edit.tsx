// Creating and editing routines (the task dialog, with a title required) and managing their schedules.
import { useCommands, type AppCommand } from "../keymap/commands.tsx"
import { createDialogs } from "../plugin/dialogs.tsx"
import { useRoute } from "../route.tsx"
import type { RoutineDetail, RoutineTrigger, Schedule } from "../api/model.ts"
import { useCompany, useStores } from "../store/context.tsx"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { useToast } from "../ui/toast.tsx"
import { toastRun } from "../ui/toast-run.ts"
import { DAYS, PRESETS, buildSchedule, localTimeZone, looksLikeCron, parseTime, type Preset } from "./schedule.ts"
import { TaskDialog, type TaskForm } from "./task-dialog.tsx"

const blank: TaskForm = { description: "", title: "", projectId: null, assigneeAgentId: null, model: null, workMode: "standard", private: false, files: [] }
const fields = (f: TaskForm) => ({ title: f.title.trim(), description: f.description.trim() || null, projectId: f.projectId, assigneeAgentId: f.assigneeAgentId })

type Dialogs = ReturnType<typeof createDialogs>

/** Asks for a schedule step by step; null when any step is cancelled or wrong (a toast says which). */
async function askSchedule(dialogs: Dialogs, warn: (m: string) => void, timezone: string): Promise<Schedule | null> {
  const preset = await dialogs.select<Preset>("Schedule", PRESETS.map((p) => ({ title: p.title, value: p.value })))
  if (!preset) return null
  let built: { cron: string; label: string }
  if (preset === "cron") {
    const cron = await dialogs.prompt("Cron line", "Five fields: minute hour day month weekday, e.g. */30 8-22 * * *")
    if (cron === null) return null
    if (!looksLikeCron(cron)) return warn("A cron line has five fields"), null
    built = { cron: cron.trim().replace(/\s+/g, " "), label: cron.trim() }
  } else if (preset === "hourly") {
    const text = await dialogs.prompt("Minutes past the hour", "0 to 59")
    if (text === null) return null
    const minute = Number(text.trim())
    if (!/^\d{1,2}$/.test(text.trim()) || minute > 59) return warn("Type a minute from 0 to 59"), null
    built = buildSchedule("hourly", { minute })
  } else {
    let day: number | undefined
    if (preset === "weekly") {
      const picked = await dialogs.select("Day", [1, 2, 3, 4, 5, 6, 0].map((d) => ({ title: DAYS[d]!, value: String(d) })))
      if (picked === null) return null
      day = Number(picked)
    }
    if (preset === "monthly") {
      const text = await dialogs.prompt("Day of the month", "1 to 28 runs every month; 29 to 31 skip shorter months")
      if (text === null) return null
      day = Number(text.trim())
      if (!/^\d{1,2}$/.test(text.trim()) || day < 1 || day > 31) return warn("Type a day from 1 to 31"), null
    }
    const text = await dialogs.prompt("At", "Time of day, e.g. 07:30")
    if (text === null) return null
    const time = parseTime(text)
    if (!time) return warn("Type a time such as 07:30"), null
    built = buildSchedule(preset, { time, day })
  }
  const tz = await dialogs.prompt("Time zone", "enter keeps it; e.g. Europe/Oslo or UTC", timezone)
  if (tz === null) return null
  const label = await dialogs.prompt("Label", "What people see for this schedule", built.label)
  if (label === null) return null
  return { cronExpression: built.cron, timezone: tz.trim() || timezone, label: label.trim() || built.label }
}

/** `n` on Routines: a new routine, opened once it exists. */
export function useNewRoutine() {
  const { session } = useStores()
  const company = useCompany()
  const route = useRoute()
  const toast = useToast()
  const dialog = useDialog()
  const create = () =>
    afterDispatch(() =>
      dialog.replace(
        () => (
          <TaskDialog
            heading="New routine"
            initial={blank}
            edit
            titleRequired
            onSubmit={async (form) => {
              const id = await company.routine.create(fields(form))
              dialog.clear()
              toast.show("Routine created; t adds a schedule", "success")
              route.navigate({ name: "routine", id })
            }}
          />
        ),
        undefined,
        "large",
      ),
    )
  useCommands(() => (session.client().writes ? [{ name: "routine.new", title: "New routine", category: "Routine", keys: "n", run: create }] : []))
}

/** `e` edits the routine, `t` manages its schedules. */
export function useRoutineEditing(routine: () => RoutineDetail | null | undefined) {
  const { session } = useStores()
  const company = useCompany()
  const toast = useToast()
  const dialog = useDialog()
  const dialogs = createDialogs(dialog)
  const warn = (m: string) => toast.show(m, "warning")
  const run = (done: string, action: () => Promise<void>) => toastRun(toast, done, action)

  const edit = () =>
    afterDispatch(() => {
      const r = routine()
      if (!r) return
      dialog.replace(
        () => (
          <TaskDialog
            heading="Edit routine"
            initial={{ ...blank, title: r.title, description: r.description ?? "", projectId: r.projectId, assigneeAgentId: r.assigneeAgentId }}
            edit
            titleRequired
            onSubmit={async (form) => {
              await company.routine.update(r.id, fields(form), r.revisionId)
              dialog.clear()
              toast.show("Routine saved", "success")
            }}
          />
        ),
        undefined,
        "large",
      )
    })

  /** The time zone a new schedule starts from: the routine's own, else this machine's. */
  const zone = (r: RoutineDetail) => r.triggers.find((t) => t.timezone)?.timezone ?? localTimeZone()

  const triggerMenu = async (r: RoutineDetail, t: RoutineTrigger) => {
    const action = await dialogs.select(t.label, [
      ...(t.kind === "schedule" ? [{ title: "Change the schedule", value: "schedule" }] : []),
      { title: "Rename", value: "rename" },
      { title: t.enabled ? "Turn off" : "Turn on", value: "toggle" },
      { title: "Delete", value: "delete" },
    ])
    if (action === "schedule") {
      const next = await askSchedule(dialogs, warn, t.timezone ?? zone(r))
      if (next) void run(`Schedule changed: ${next.label}`, () => company.routine.updateTrigger(r.id, t.id, next))
    }
    if (action === "rename") {
      const label = await dialogs.prompt("Label", "What people see for this trigger", t.label)
      if (label?.trim() && label.trim() !== t.label) void run("Trigger renamed", () => company.routine.updateTrigger(r.id, t.id, { label: label.trim() }))
    }
    if (action === "toggle") void run(t.enabled ? "Trigger off" : "Trigger on", () => company.routine.updateTrigger(r.id, t.id, { enabled: !t.enabled }))
    if (action === "delete" && (await dialogs.confirm(`Delete “${t.label}”?`, t.kind === "schedule" ? "The routine stops running on this schedule." : "Callers of this trigger are refused from now on.")))
      void run("Trigger deleted", () => company.routine.deleteTrigger(r.id, t.id))
  }

  const triggers = () =>
    afterDispatch(async () => {
      const r = routine()
      if (!r) return
      const picked = await dialogs.select("Triggers", [
        ...r.triggers.map((t) => ({ title: t.label, value: t.id, footer: `${t.kind}${t.enabled ? "" : " · off"}` })),
        { title: "Add a schedule", value: "" },
      ])
      if (picked === null) return
      const t = r.triggers.find((x) => x.id === picked)
      if (t) return triggerMenu(r, t)
      const schedule = await askSchedule(dialogs, warn, zone(r))
      if (schedule) void run(`Schedule added: ${schedule.label}`, () => company.routine.addSchedule(r.id, schedule))
    })

  useCommands(() =>
    session.client().writes
      ? ([
          { name: "routine.edit", title: "Edit routine", category: "Routine", keys: "e", run: edit },
          { name: "routine.triggers", title: "Schedules and triggers", category: "Routine", keys: "t", run: triggers },
        ] satisfies AppCommand[])
      : [],
  )
}
