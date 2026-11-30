// Pinned tasks, shown as a one-line tab bar when any are pinned. Opening a task does not pin it.
import { RGBA } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createContext, createSignal, For, Show, useContext, type ParentProps } from "solid-js"
import { useRoute } from "../route.tsx"
import { useCommands } from "../keymap/commands.tsx"
import { useCompany } from "../store/context.tsx"
import { useTheme } from "../theme/context.tsx"
import { truncate } from "../ui/format.ts"
import { Spinner } from "../ui/spinner.tsx"
import { useToast } from "../ui/toast.tsx"

// One per leader 1..9.
const MAX_TABS = 9
const FINISHED = ["done", "cancelled"]

function init(initial: string[], onChange?: (ids: string[]) => void) {
  const route = useRoute()
  const [tabs, setTabs] = createSignal(initial.slice(0, MAX_TABS))
  const update = (next: string[]) => {
    setTabs(next)
    onChange?.(next)
  }
  const current = () => {
    const r = route.current()
    return r.name === "thread" ? r.id : null
  }
  const go = (id: string) => (current() === id ? undefined : route.navigate({ name: "thread", id }))
  return {
    tabs,
    current,
    /** Pins or unpins a task; a tenth pin is refused rather than pushing one out. */
    toggle(id: string): "pinned" | "unpinned" | "full" {
      if (tabs().includes(id)) {
        update(tabs().filter((t) => t !== id))
        return "unpinned"
      }
      if (tabs().length >= MAX_TABS) return "full"
      update([...tabs(), id])
      return "pinned"
    },
    /** Unpins the task on screen; you stay where you are. */
    close(id = current()) {
      if (id) update(tabs().filter((t) => t !== id))
    },
    jump(n: number) {
      const id = tabs()[n]
      if (id) go(id)
    },
    cycle(delta: number) {
      const list = tabs()
      if (!list.length) return
      const at = list.indexOf(current() ?? "")
      go(list[at < 0 ? (delta > 0 ? 0 : list.length - 1) : (at + delta + list.length) % list.length]!)
    },
  }
}

export type Tabs = ReturnType<typeof init>
const Ctx = createContext<Tabs>()

export function TabsProvider(props: ParentProps<{ initial?: string[]; onChange?: (ids: string[]) => void }>) {
  return <Ctx.Provider value={init(props.initial ?? [], props.onChange)}>{props.children}</Ctx.Provider>
}

export const useTabs = () => useContext(Ctx)

/** Binds leader p on a screen to pin or unpin its current task; works in read-only mode, since pins stay local. */
export function usePin(task: () => string | null | undefined) {
  const tabs = useTabs()
  const toast = useToast()
  const company = useCompany()
  const pin = () => {
    const id = task()
    if (!tabs || !id) return toast.show("Nothing to pin here", "info", 2000)
    const name = company.issues.byId(id)?.identifier ?? "Task"
    const result = tabs.toggle(id)
    if (result === "full") toast.show(`${MAX_TABS} tasks pinned; unpin one first`, "warning")
    else toast.show(`${result === "pinned" ? "Pinned" : "Unpinned"} ${name}`, "info", 2000)
  }
  useCommands(() => [{ name: "tabs.pin", title: "Pin / unpin task", category: "Tabs", keys: "<leader>p", run: pin }])
}

export function TabBar() {
  const tabs = useTabs()
  const { theme } = useTheme()
  const company = useCompany()
  const dimensions = useTerminalDimensions()
  // About 29 columns a tab with its title; past that, identifiers only.
  const narrow = () => (tabs?.tabs().length ?? 0) * 29 + 2 > dimensions().width
  const marker = (id: string) => {
    if (company.runs.live.data.some((r) => r.issueId === id)) return "live"
    const items = company.attention.items().filter((i) => !i.snoozed && (i.issueId === id || (!!i.blocked?.identifier && i.blocked.identifier === company.issues.byId(id)?.identifier)))
    if (items.some((i) => i.kind === "failed_run")) return "error"
    if (items.length) return "attention"
    return FINISHED.includes(company.issues.byId(id)?.status ?? "") ? "done" : null
  }
  const symbol = { error: "✗", attention: "▲", done: "✓" } as const
  return (
    <Show when={tabs && tabs.tabs().length > 0} fallback={<box height={1} />}>
      <box flexDirection="row" height={1} paddingLeft={2} gap={3}>
        <For each={tabs!.tabs()}>
          {(id) => {
            const task = () => company.issues.byId(id)
            const active = () => tabs!.current() === id
            return (
              <box flexDirection="row" onMouseUp={() => tabs!.jump(tabs!.tabs().indexOf(id))} backgroundColor={RGBA.fromInts(0, 0, 0, 0)}>
                <Show when={marker(id) === "live"} fallback={
                  <text fg={marker(id) === "error" ? theme().error : marker(id) === "done" ? theme().muted : theme().warning}>{symbol[marker(id) as keyof typeof symbol] ?? " "}</text>
                }>
                  <Spinner color={theme().accent} />
                </Show>
                <text fg={active() ? theme().text : theme().muted} wrapMode="none">
                  {` ${task()?.identifier ?? "…"}${narrow() ? "" : ` ${truncate((task()?.title ?? "").toLowerCase(), 16)}`}`}
                </text>
              </box>
            )
          }}
        </For>
      </box>
    </Show>
  )
}
