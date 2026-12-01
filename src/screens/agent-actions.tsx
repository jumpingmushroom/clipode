// Agent commands shared by the Agents screen (on the selected agent) and agent detail: wake, pause or resume, clear an
// error, set the budget, reset the session, and terminate.
import { useCommands, type AppCommand } from "../keymap/commands.tsx"
import { createDialogs } from "../plugin/dialogs.tsx"
import type { AgentSummary } from "../store/agents.ts"
import { useCompany, useStores } from "../store/context.tsx"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { useToast } from "../ui/toast.tsx"
import { toastRun } from "../ui/toast-run.ts"
import { money } from "../ui/format.ts"

/** Footer hints for the keys useAgentActions binds: none without writes, x only for an agent in error. */
export const agentHints = (writes: boolean, agent: AgentSummary | undefined): [string, string][] =>
  writes ? [["w", "wake"], ["p", "pause/resume"], ...(agent?.status === "error" ? [["x", "clear error"] as [string, string]] : []), ["b", "budget"]] : []

/** Dollars as typed ("$25", "25.50", "0") to cents, or null when it is not an amount. */
export function toCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, "")
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

export function useAgentActions(agent: () => AgentSummary | undefined) {
  const { session } = useStores()
  const company = useCompany()
  const toast = useToast()
  const dialogs = createDialogs(useDialog())

  const run = (done: string, action: () => Promise<void>) => toastRun(toast, done, action)
  // Dialogs open after the key dispatch: the keymap forbids adding layers during one.
  const wake = () =>
    afterDispatch(async () => {
      const a = agent()
      if (!a) return
      const reason = await dialogs.prompt(`Wake ${a.name}`, "Optional: what should it look at? enter to wake")
      if (reason === null) return
      void run(`${a.name} woken`, () => company.agents.wake(a.id, reason.trim() || undefined))
    })
  // One key for both: a paused agent resumes at once; pausing a working one asks first, since it interrupts work.
  const pauseOrResume = () =>
    afterDispatch(async () => {
      const a = agent()
      if (!a) return
      if (a.status === "paused") return void run(`${a.name} resumed`, () => company.agents.resume(a.id))
      if (!(await dialogs.confirm(`Pause ${a.name}?`, "p resumes it later."))) return
      void run(`${a.name} paused`, () => company.agents.pause(a.id))
    })

  const clearError = () => {
    const a = agent()
    if (!a) return
    if (a.status !== "error") return toast.show(`${a.name} is not in error`, "info")
    void run(`${a.name} is idle again`, () => company.agents.clearError(a.id))
  }

  const budget = () =>
    afterDispatch(async () => {
      const a = agent()
      if (!a) return
      const text = await dialogs.prompt(`Monthly budget for ${a.name}`, `Dollars a month, 0 for none (now ${a.budgetCents ? money(a.budgetCents) : "none"})`)
      if (text === null) return
      const cents = toCents(text)
      if (cents === null) return toast.show("Type an amount in dollars, for example 25", "warning")
      if (cents === a.budgetCents) return
      void run(cents ? `${a.name}: budget ${money(cents)} a month` : `${a.name}: no budget`, () => company.agents.setBudget(a.id, cents))
    })
  // The session is the agent's memory of earlier runs; dropping it is not undone, so it is confirmed.
  const resetSession = () =>
    afterDispatch(async () => {
      const a = agent()
      if (!a) return
      if (!(await dialogs.confirm(`Reset ${a.name}'s session?`, "Its next run starts with an empty context. Tasks, comments and documents stay."))) return
      void run(`${a.name}: session reset`, () => company.agents.resetSession(a.id))
    })
  // Terminating cannot be undone, so the name is typed, not just confirmed.
  const terminate = () =>
    afterDispatch(async () => {
      const a = agent()
      if (!a || a.status === "terminated") return
      const reports = company.agents.active().filter((x) => x.reportsTo === a.id).length
      const why = reports ? ` The ${reports === 1 ? "agent" : `${reports} agents`} reporting to it stop too.` : ""
      const typed = await dialogs.prompt(`Terminate ${a.name}? This cannot be undone.${why}`, `Type ${a.name} to terminate`)
      if (typed === null) return
      if (typed.trim().toLowerCase() !== a.name.trim().toLowerCase()) return toast.show("The name did not match; nothing was sent", "info")
      void run(`${a.name} terminated`, () => company.agents.terminate(a.id))
    })

  useCommands(() =>
    session.client().writes
      ? ([
          { name: "agent.wake", title: "Wake agent", category: "Agent", keys: "w", run: wake },
          { name: "agent.pause", title: "Pause or resume agent", category: "Agent", keys: "p", run: pauseOrResume },
          { name: "agent.clear-error", title: "Clear agent error", category: "Agent", keys: "x", run: clearError },
          { name: "agent.budget", title: "Set the agent's monthly budget", category: "Agent", keys: "b", run: budget },
          { name: "agent.reset-session", title: "Reset the agent's session", category: "Agent", keys: "s", run: resetSession },
          { name: "agent.terminate", title: "Terminate the agent", category: "Agent", keys: "T", run: terminate },
        ] satisfies AppCommand[])
      : [],
  )
}
