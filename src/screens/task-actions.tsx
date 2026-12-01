// Task commands shared by the task list (on the selected row) and the thread: status, priority, assignee, subtree hold, edit, new.
import { useCommands, type AppCommand } from "../keymap/commands.tsx"
import { createDialogs } from "../plugin/dialogs.tsx"
import { useRoute } from "../route.tsx"
import { useCompany, useStores } from "../store/context.tsx"
import type { TaskPatch, TaskSummary, TreeMode, TreePreview } from "../store/issues.ts"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { useToast } from "../ui/toast.tsx"
import { PRIORITY, STATUS_GROUPS } from "./tasks.tsx"
import { TaskDialog } from "./task-dialog.tsx"
import { AttachPrompt, type Added } from "./attach-prompt.tsx"

const notAttached = (failed: { path: string; reason: string }[]) => `not attached: ${failed.map((f) => `${f.path.split("/").pop()} (${f.reason})`).join(", ")}`

const TREE: { mode: TreeMode; title: string; verb: string; done: string }[] = [
  { mode: "pause", title: "Pause the task and its sub-tasks; running work stops", verb: "Pause", done: "paused" },
  { mode: "resume", title: "Resume a paused subtree", verb: "Resume", done: "resumed" },
  { mode: "cancel", title: "Cancel the task and its sub-tasks", verb: "Cancel", done: "cancelled" },
  { mode: "restore", title: "Restore a cancelled subtree", verb: "Restore", done: "restored" },
]

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** What a subtree control will do, in words, for its confirmation. Exported for tests. */
export function treeSummary(p: TreePreview): string {
  const stops = p.runningRuns + p.queuedRuns
  return [
    `${plural(p.affected, "task")}${p.skipped ? ` (${p.skipped} left as they are)` : ""}${p.agents ? `, ${plural(p.agents, "agent")}` : ""}.`,
    stops ? `Stops ${plural(stops, "run")} going now.` : "",
    ...p.warnings,
  ]
    .filter(Boolean)
    .join(" ")
}

export function useTaskActions(task: () => TaskSummary | undefined, opts: { description?: () => string | null } = {}) {
  const { session } = useStores()
  const company = useCompany()
  const route = useRoute()
  const toast = useToast()
  const dialog = useDialog()
  const dialogs = createDialogs(dialog)

  const change = (done: string, patch: TaskPatch) => {
    const t = task()
    if (!t) return
    company.issues.update(t.id, patch).then(
      () => toast.show(`${t.identifier ?? "Task"}: ${done}`, "success"),
      (err) => toast.error(err),
    )
  }
  // Dialogs open after the key dispatch: the keymap forbids adding layers during one.
  const later = (fn: () => Promise<void>) => afterDispatch(() => void fn())

  const status = () =>
    later(async () => {
      const t = task()
      if (!t) return
      const next = await dialogs.select("Status", STATUS_GROUPS.map((g) => ({ title: g.title, value: g.status, footer: g.status === t.status ? "current" : undefined })))
      if (next && next !== t.status) change(STATUS_GROUPS.find((g) => g.status === next)!.title.toLowerCase(), { status: next })
    })
  const priority = () =>
    later(async () => {
      const t = task()
      if (!t) return
      const next = await dialogs.select("Priority", Object.entries(PRIORITY).map(([value, p]) => ({ title: `${p.mark} ${p.label}`, value, footer: value === t.priority ? "current" : undefined })))
      if (next && next !== t.priority) change(`priority ${PRIORITY[next]!.label}`, { priority: next })
    })
  const assign = () =>
    later(async () => {
      const t = task()
      if (!t) return
      const agents = company.agents.active()
      const next = await dialogs.select("Assign to", [
        { title: "Unassigned", value: "", footer: t.assigneeAgentId ? undefined : "current" },
        ...agents.map((a) => ({ title: a.name, value: a.id, footer: a.id === t.assigneeAgentId ? "current" : (a.title ?? a.role) })),
      ])
      if (next === null || next === (t.assigneeAgentId ?? "")) return
      change(next ? `assigned to ${agents.find((a) => a.id === next)?.name}` : "unassigned", { assigneeAgentId: next || null })
    })
  // Shows the server's preview before anything changes; pause and cancel stop runs, so both are always confirmed.
  const tree = () =>
    later(async () => {
      const t = task()
      if (!t) return
      const mode = await dialogs.select(`Subtree of ${t.identifier ?? "the task"}`, TREE.map((x) => ({ title: x.title, value: x.mode })))
      const choice = TREE.find((x) => x.mode === mode)
      if (!choice) return
      const preview = await company.issues.previewTree(t.id, choice.mode).catch((err: unknown) => void toast.error(err))
      if (!preview) return
      if (!preview.affected) return toast.show(preview.warnings[0] ?? `Nothing here to ${choice.verb.toLowerCase()}`, "info")
      if (!(await dialogs.confirm(`${choice.verb} ${plural(preview.affected, "task")}?`, treeSummary(preview)))) return
      company.issues.applyTree(t.id, choice.mode).then(
        () => toast.show(`${t.identifier ?? "Task"}: subtree ${choice.done}`, "success"),
        (err) => toast.error(err),
      )
    })
  const edit = () =>
    later(async () => {
      const t = task()
      if (!t) return
      dialog.replace(
        () => (
          <TaskDialog
            heading={`Edit ${t.identifier ?? "task"}`}
            edit
            initial={{ description: opts.description?.() ?? "", title: t.title, projectId: t.projectId, assigneeAgentId: t.assigneeAgentId, model: null, workMode: "standard", private: false, files: [] }}
            onSubmit={async (form) => {
              await company.issues.update(t.id, {
                title: form.title.trim() || t.title,
                // List rows carry no description, so it is sent only when it was loaded (in the thread).
                ...(opts.description ? { description: form.description.trim() || null } : {}),
                ...(form.projectId !== t.projectId ? { projectId: form.projectId } : {}),
                ...(form.assigneeAgentId !== t.assigneeAgentId ? { assigneeAgentId: form.assigneeAgentId } : {}),
              })
              dialog.clear()
              toast.show(`${t.identifier ?? "Task"}: saved`, "success")
            }}
          />
        ),
        undefined,
        "large",
      )
    })
  /** Uploads files straight to the task, without a comment. */
  const attachFiles = () =>
    later(async () => {
      const t = task()
      if (!t) return
      const done = async (added: Added) => {
        dialog.clear()
        if (added.problem) toast.show(added.problem, "warning")
        if (!added.files.length) return
        const { failed } = await company.issues.attach(t.id, added.files)
        company.issues.refreshThread(t.id)
        const sent = added.files.length - failed.length
        if (failed.length) toast.show(`${sent ? `${t.identifier ?? "Task"}: ${sent} attached; ` : ""}${notAttached(failed)}`, "warning", 8000)
        else toast.show(`${t.identifier ?? "Task"}: ${sent} file${sent === 1 ? "" : "s"} attached`, "success")
      }
      dialog.replace(() => <AttachPrompt onDone={(added) => void done(added)} />)
    })
  const create = () =>
    later(async () => {
      const t = task()
      await company.agents.list.load()
      const assignee = company.agents.defaultAssignee(session.lastAssignee(company.companyId))
      dialog.replace(
        () => (
          <TaskDialog
            heading="New task"
            // Like the web UI, a new task starts in the project of the task on screen.
            initial={{ description: "", title: "", projectId: t?.projectId ?? null, assigneeAgentId: assignee, model: null, workMode: "standard", private: false, files: [] }}
            onSubmit={async (form) => {
              const created = await company.issues.create({
                description: form.description.trim() || undefined,
                title: form.title.trim() || undefined,
                projectId: form.projectId,
                assigneeAgentId: form.assigneeAgentId,
                model: form.model,
                workMode: form.workMode,
                private: form.private,
              })
              if (form.assigneeAgentId) session.rememberAssignee(company.companyId, form.assigneeAgentId)
              // Files go up once the task exists, as in the web UI; the task stays even if some are refused.
              const { failed } = form.files.length ? await company.issues.attach(created.id, form.files) : { failed: [] }
              dialog.clear()
              if (failed.length) toast.show(`${created.identifier ?? "Task"} created; ${notAttached(failed)}`, "warning", 8000)
              else toast.show(`${created.identifier ?? "Task"} created${form.files.length ? ` with ${form.files.length} file${form.files.length === 1 ? "" : "s"}` : ""}`, "success")
              route.navigate({ name: "thread", id: created.id })
            }}
          />
        ),
        undefined,
        "large",
      )
    })

  useCommands(() =>
    session.client().writes
      ? ([
          { name: "task.status", title: "Change status", category: "Task", keys: "s", run: status },
          { name: "task.priority", title: "Change priority", category: "Task", keys: "p", run: priority },
          { name: "task.assign", title: "Assign", category: "Task", keys: "a", run: assign },
          { name: "task.tree", title: "Pause, resume, cancel or restore the subtree", category: "Task", keys: "h", run: tree },
          { name: "task.attach", title: "Attach files", category: "Task", keys: "f", run: attachFiles },
          { name: "task.edit", title: "Edit title and description", category: "Task", keys: "e", run: edit },
          { name: "task.new", title: "New task", category: "Task", keys: "n", run: create },
        ] satisfies AppCommand[])
      : [],
  )
}
