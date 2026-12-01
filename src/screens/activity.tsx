// Activity: what agents, people and the system did in the company, newest first. Bookkeeping is hidden until `a`;
// `c` switches to agent commentary, the complaints and suggestions agents file from their runs. `f` narrows the list
// to an agent or a kind of action through the audit feed, and older entries load as the end of the list is reached.
import { RGBA, TextAttributes, type ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import type { ActivityEntry, AuditFilter, CommentaryEntry } from "../api/model.ts"
import { createAuditFeed } from "../store/audit.ts"
import { createDialogs } from "../plugin/dialogs.tsx"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { useCommands } from "../keymap/commands.tsx"
import { useRoute } from "../route.tsx"
import { useCompany, useStores } from "../store/context.tsx"
import { useTheme } from "../theme/context.tsx"
import { age, dateTime, fit } from "../ui/format.ts"
import { useListCursor } from "../ui/list-cursor.ts"
import { Frame } from "./frame.tsx"
import { CommentaryRow, CommentarySidebar } from "./commentary.tsx"
import { SidebarHeader, SidebarLine } from "./inbox-sidebar.tsx"

/** The kinds of action `f` offers, as action prefixes the audit route matches. Exported for tests. */
export const KINDS: { title: string; action: string }[] = [
  { title: "Comments", action: "issue.comment" },
  { title: "Requests and answers", action: "issue.thread_interaction" },
  { title: "Task changes", action: "issue." },
  { title: "Approvals", action: "approval." },
  { title: "Agents", action: "agent." },
  { title: "Runs", action: "heartbeat." },
  { title: "Routines", action: "routine." },
]

/** At most this many pages load by themselves to fill a short list (bookkeeping is hidden, a filter matches little). */
const AUTO_PAGES = 5

export function ActivityScreen(props: { version: string; sidebar: boolean; filter?: AuditFilter }) {
  const { theme } = useTheme()
  const company = useCompany()
  const { session } = useStores()
  const route = useRoute()
  const [all, setAll] = createSignal(false)
  const [commentary, setCommentary] = createSignal(false)
  const [opened, setOpened] = createSignal<string | null>(null)
  const { setSelected, index, move } = useListCursor(() => count(), (i) => `activity-row-${i}`, () => scroll)
  const [now, setNow] = createSignal(Date.now())
  let scroll: ScrollBoxRenderable | undefined

  const filtered = !!(props.filter && (props.filter.agentId || props.filter.runId || props.filter.action))
  // Filtered, the feed is the whole list; unfiltered, it continues below the newest entries Activity already reads.
  const feed = createAuditFeed(session, company.companyId, props.filter ?? {}, () => (filtered ? null : (company.activity.data.at(-1)?.at ?? null)))
  const dialogs = createDialogs(useDialog())
  let autoPages = 0
  onMount(() => {
    if (filtered) void feed.more()
    void company.activity.load()
    void company.agents.list.load()
    void company.issues.list.load()
  })
  const tick = setInterval(() => setNow(Date.now()), 30_000)
  onCleanup(() => clearInterval(tick))

  const loaded = createMemo(() => {
    if (filtered) return feed.entries
    const base = company.activity.data
    const ids = new Set(base.map((e) => e.id))
    return [...base, ...feed.entries.filter((e) => !ids.has(e.id))]
  })
  const entries = createMemo(() => loaded().filter((e) => all() || !e.minor))
  // Near the end of the list, the next page loads; a short list fills itself, a few pages at most.
  const older = () => {
    if (commentary() || feed.done || feed.loading || (!filtered && !company.activity.loadedAt)) return
    void feed.more()
  }
  // On the last row, the line under the list (loading, or the start of the activity) scrolls into view too.
  const atEnd = () => {
    if (index() < count() - 3) return
    if (index() === count() - 1) scroll?.scrollTo(scroll.scrollHeight)
    older()
  }
  createEffect(() => {
    if (commentary() || feed.loading || feed.done || feed.error || autoPages >= AUTO_PAGES) return
    if ((filtered ? feed.started : company.activity.loadedAt) && entries().length < 30) {
      autoPages++
      older()
    }
  })
  const agentName = (id: string | undefined) => (id ? (company.agents.byId(id)?.name ?? "an agent") : null)
  const filterTitle = () =>
    [agentName(props.filter?.agentId), KINDS.find((k) => k.action === props.filter?.action)?.title, props.filter?.runId && `run ${props.filter.runId.slice(0, 8)}`].filter(Boolean).join(" · ")
  const setFilter = (next: AuditFilter) => route.reset({ name: "activity", ...(Object.keys(next).length ? { filter: next } : {}) })
  const pickFilter = () =>
    afterDispatch(async () => {
      const choice = await dialogs.select("Filter activity", [
        { title: "By agent", value: "agent" },
        { title: "By kind of action", value: "kind" },
        ...(filtered ? [{ title: "Show everything", value: "clear" }] : []),
      ])
      if (choice === "clear") return setFilter({})
      if (choice === "agent") {
        const id = await dialogs.select("Agent", company.agents.active().map((a) => ({ title: a.name, value: a.id, footer: a.title ?? a.role })))
        if (id) setFilter({ ...props.filter, runId: undefined, agentId: id })
      }
      if (choice === "kind") {
        const action = await dialogs.select("Kind of action", KINDS.map((k) => ({ title: k.title, value: k.action })))
        if (action) setFilter({ ...props.filter, action })
      }
    })
  const current = () => entries()[index()]
  const notes = () => company.commentary.data
  const note = () => notes()[index()]
  const count = () => (commentary() ? notes().length : entries().length)
  const actor = (e: ActivityEntry) =>
    e.actor.type === "agent"
      ? (company.agents.byId(e.actor.id)?.name ?? "an agent")
      : e.actor.type === "user"
        ? e.actor.id === session.state.userId
          ? "You"
          : "Board"
        : e.actor.type === "plugin"
          ? "A plugin"
          : "System"
  const subject = (e: ActivityEntry) => {
    if (e.subject) return e.subject
    if (e.target?.kind === "task") {
      const t = company.issues.byId(e.target.id)
      return t ? `${t.identifier ?? ""} ${t.title}`.trim() : ""
    }
    if (e.target?.kind === "agent") return company.agents.byId(e.target.id)?.name ?? ""
    if (e.target?.kind === "run") return company.agents.byId(e.target.agentId)?.name ?? ""
    return ""
  }
  const open = () => {
    if (commentary()) {
      const n = note()
      if (!n) return
      if (opened() === n.id) return setOpened(null)
      void company.commentaryBody(n.id).load()
      return setOpened(n.id)
    }
    const t = current()?.target
    if (t?.kind === "task") route.navigate({ name: "thread", id: t.id })
    else if (t?.kind === "agent") route.navigate({ name: "agent", id: t.id })
    else if (t?.kind === "run") route.navigate({ name: "run", id: t.id })
  }

  useBindings(() => ({
    mode: "base",
    bindings: [
      { key: "down,j", cmd: () => (move(1), atEnd()) },
      { key: "escape", cmd: () => filtered && setFilter({}) },
      { key: "up,k", cmd: () => move(-1) },
      { key: "return", cmd: open },
      { key: "o", cmd: () => commentary() && note()?.task && route.navigate({ name: "thread", id: note()!.task!.id }) },
    ],
  }))
  const toggleCommentary = () => {
    setSelected(0)
    setOpened(null)
    if (!commentary()) void company.commentary.load()
    setCommentary((v) => !v)
  }
  useCommands(() => [
    { name: "activity.commentary", title: commentary() ? "Show activity" : "Show agent commentary", category: "View", keys: "c", run: toggleCommentary },
    ...(commentary() ? [] : [{ name: "activity.all", title: all() ? "Hide bookkeeping" : "Show all activity", category: "View", keys: "a", run: () => (setSelected(0), setAll((v) => !v)) }]),
    ...(commentary() ? [] : [{ name: "activity.filter", title: "Filter activity by agent or kind", category: "View", keys: "f", run: pickFilter }]),
    {
      name: "activity.refresh",
      title: "Refresh",
      category: "View",
      keys: "r",
      run: () => {
        if (commentary()) return void company.commentary.refresh()
        feed.reset()
        autoPages = 0
        if (filtered) void feed.more()
        else void company.activity.refresh()
      },
    },
  ])

  return (
    <Frame
      view={commentary() ? "Activity · commentary" : ["Activity", filterTitle()].filter(Boolean).join(" · ")}
      badge={company.attention.badge()}
      showSidebar={props.sidebar}
      sidebar={
        commentary() ? (
          <Show when={note()}>{(n: () => CommentaryEntry) => <CommentarySidebar entry={n()} total={notes().length} />}</Show>
        ) : (
          <Show when={current()}>{(e: () => ActivityEntry) => <ActivitySidebar entry={e()} actor={actor(e())} shown={entries().length} total={loaded().length} />}</Show>
        )
      }
      hints={
        commentary()
          ? [["j/k", "move"], ["enter", "read"], ["o", "open task"], ["c", "activity"], ["g", "go to"], ["ctrl+p", "commands"], ["?", "help"]]
          : [["j/k", "move"], ["enter", "open"], ["f", "filter"], ...(filtered ? ([["esc", "everything"]] as [string, string][]) : []), ["a", all() ? "hide bookkeeping" : "show all"], ["c", "commentary"], ["g", "go to"], ["?", "help"]]
      }
      narrowHints={commentary() ? [["j/k", "move"], ["enter", "read"], ["c", "activity"]] : [["j/k", "move"], ["enter", "open"], ["a", "all"]]}
      version={props.version}
    >
      <Show when={commentary()}>
        <text fg={theme().text} paddingLeft={2} flexShrink={0}>
          <span style={{ attributes: TextAttributes.BOLD }}>Agent commentary</span>
          <span style={{ fg: theme().muted }}>{`  ${notes().length}  complaints and suggestions from runs`}</span>
        </text>
        <Show
          when={notes().length}
          fallback={
            <text fg={theme().muted} paddingLeft={2} marginTop={1}>
              {company.commentary.status === "ready" ? "No commentary yet" : (company.commentary.error ?? "Loading…")}
            </text>
          }
        >
          <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} minHeight={0} marginTop={1} scrollbarOptions={{ visible: false }}>
            <For each={notes()}>
              {(n, i) => <CommentaryRow entry={n} index={i()} selected={note() === n} open={opened() === n.id} now={now()} onSelect={() => setSelected(i())} onOpen={open} />}
            </For>
          </scrollbox>
        </Show>
      </Show>
      <Show when={!commentary()}>
        <text fg={theme().text} paddingLeft={2} flexShrink={0}>
          <span style={{ attributes: TextAttributes.BOLD }}>Activity</span>
          <span style={{ fg: theme().muted }}>{`  ${entries().length}${all() ? "" : "  without bookkeeping"}${filterTitle() ? `  · ${filterTitle()}` : ""}`}</span>
        </text>
        <Show
          when={entries().length}
          fallback={
            <text fg={theme().muted} paddingLeft={2} marginTop={1}>
              {feed.error ?? (filtered ? (feed.done ? "Nothing matches this filter" : "Loading…") : company.activity.status === "ready" ? "Nothing yet" : (company.activity.error ?? "Loading…"))}
            </text>
          }
        >
          <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} minHeight={0} marginTop={1} scrollbarOptions={{ visible: false }}>
            <For each={entries()}>
              {(e, i) => (
                <box
                  id={`activity-row-${i()}`}
                  flexDirection="row"
                  paddingLeft={2}
                  backgroundColor={current() === e ? theme().selection : RGBA.fromInts(0, 0, 0, 0)}
                  onMouseDown={() => setSelected(i())}
                  onMouseUp={open}
                >
                  <text fg={theme().text} wrapMode="none">
                    <span style={{ fg: theme().muted }}>{fit(age(e.at, now()), 4)}</span>
                    <span style={{ fg: e.actor.type === "agent" ? theme().accent : theme().text }}>{fit(actor(e), 14)}</span>
                    <span style={{ fg: e.minor ? theme().muted : theme().text }}>{e.verb}</span>
                    {" " + subject(e)}
                  </text>
                </box>
              )}
            </For>
            <text fg={theme().muted} paddingLeft={2}>
              {feed.error ? `✗ ${feed.error}` : feed.loading ? "loading older…" : feed.done ? "— the start of the activity —" : "j at the end loads older"}
            </text>
          </scrollbox>
        </Show>
      </Show>
    </Frame>
  )
}

function ActivitySidebar(props: { entry: ActivityEntry; actor: string; shown: number; total: number }) {
  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="column">
        <SidebarHeader title="Entry" />
        <SidebarLine label="By" value={props.actor} />
        <SidebarLine label="When" value={dateTime(props.entry.at)} />
        <SidebarLine label="Action" value={props.entry.action} />
        <Show when={props.entry.runId}>
          <SidebarLine label="Run" value={props.entry.runId!.slice(0, 8)} />
        </Show>
      </box>
      <box flexDirection="column">
        <SidebarHeader title="Shown" count={props.shown} />
        <SidebarLine label="Loaded" value={props.total} />
        <SidebarLine label="Bookkeeping" value={props.total - props.shown} />
      </box>
    </box>
  )
}
