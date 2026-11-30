// The dashboard (`g o`): the web UI's summary cards, the newest runs by agent, and the tasks touched last. Each count
// opens the list it counts, by click or by tab, left/right and enter.
import { RGBA, TextAttributes, type ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createMemo, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js"
import type { DashboardSummary, RecentRun, TaskSummary } from "../api/model.ts"
import { useCommands } from "../keymap/commands.tsx"
import { useRoute, type Route } from "../route.tsx"
import { useCompany } from "../store/context.tsx"
import { LIVE_STATUSES } from "../store/runs.ts"
import { useTheme } from "../theme/context.tsx"
import { ago, fit, money } from "../ui/format.ts"
import { useListCursor } from "../ui/list-cursor.ts"
import { Spinner } from "../ui/spinner.tsx"
import { Frame, useMainWidth } from "./frame.tsx"
import { StatusMark } from "./tasks.tsx"

/** Agent rows shown, as on the web dashboard; the rest are counted. */
const RUN_ROWS = 4
const RECENT_TASKS = 10

type Row = { kind: "run"; run: RecentRun } | { kind: "task"; task: TaskSummary }

/** Every count opens the list it counts, in reading order; tab selects them, left and right move between them. */
const CARDS = ["agents", "running", "paused", "errors", "inProgress", "open", "blocked", "spend", "approvals", "unread", "inbox"] as const
type Card = (typeof CARDS)[number]
const CARD_ROUTES: Record<Card, Route> = {
  agents: { name: "agents" },
  running: { name: "agents", status: "running" },
  paused: { name: "agents", status: "paused" },
  errors: { name: "agents", status: "error" },
  inProgress: { name: "tasks", filter: "status:in_progress" },
  open: { name: "tasks", filter: "status:open" },
  blocked: { name: "tasks", filter: "status:blocked" },
  spend: { name: "costs" },
  approvals: { name: "inbox", kind: "approval" },
  unread: { name: "tasks", mine: true },
  inbox: { name: "inbox" },
}


export function DashboardScreen(props: { version: string }) {
  const { theme } = useTheme()
  const company = useCompany()
  const route = useRoute()
  const { setSelected, index, move: moveRow } = useListCursor(() => rows().length, (i) => `dashboard-row-${i}`, () => scroll)
  // The selected count while tab has moved the selection to the counts row; null while it is on the lists.
  const [card, setCard] = createSignal<number | null>(null)
  const [now, setNow] = createSignal(Date.now())
  let scroll: ScrollBoxRenderable | undefined

  // The summary and runs are read on every visit; the task and agent lists are shared with other screens.
  onMount(() => {
    void company.dashboard.refresh()
    void company.recentRuns.refresh()
    void company.issues.list.load()
    void company.agents.list.load()
    void company.runs.live.load()
  })
  const tick = setInterval(() => setNow(Date.now()), 30_000)
  onCleanup(() => clearInterval(tick))

  const d = () => company.dashboard.data
  const runs = () => company.recentRuns.data.slice(0, RUN_ROWS)
  const recent = createMemo(() => [...company.issues.list.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, RECENT_TASKS))
  const rows = createMemo<Row[]>(() => [...runs().map((run): Row => ({ kind: "run", run })), ...recent().map((task): Row => ({ kind: "task", task }))])
  const current = () => rows()[index()]
  const liveTasks = createMemo(() => new Set(company.runs.live.data.map((r) => r.issueId).filter(Boolean)))
  const width = useMainWidth(() => false, 4)
  const runTitle = () => Math.max(10, width() - 2 - 22 - 9 - 18 - 2)
  const taskTitle = () => Math.max(10, width() - 2 - 9 - 22 - 9 - 2)

  const move = (delta: number) => {
    setCard(null)
    moveRow(delta)
  }
  const open = (row = current()) => {
    if (row?.kind === "run") route.navigate({ name: "run", id: row.run.id })
    else if (row?.kind === "task") route.navigate({ name: "thread", id: row.task.id })
  }
  useBindings(() => ({
    mode: "base",
    bindings: [
      { key: "down,j", cmd: () => move(1) },
      { key: "up,k", cmd: () => move(-1) },
      { key: "return", cmd: () => (card() === null ? open() : route.navigate(CARD_ROUTES[CARDS[card()!]!])) },
      { key: "tab", cmd: () => setCard((c) => (c === null ? 0 : null)) },
      { key: "right,l", cmd: () => card() !== null && setCard((c) => Math.min(CARDS.length - 1, c! + 1)) },
      { key: "left,h", cmd: () => card() !== null && setCard((c) => Math.max(0, c! - 1)) },
    ],
  }))
  useCommands(() => [
    {
      name: "dashboard.refresh",
      title: "Refresh",
      category: "View",
      keys: "r",
      run: () => void (company.dashboard.refresh(), company.recentRuns.refresh(), company.issues.list.refresh()),
    },
  ])

  /** One count: clickable, and highlighted while tab has selected it. */
  const count = (name: Card, children: JSX.Element) => (
    <box
      flexShrink={0}
      backgroundColor={card() === CARDS.indexOf(name) ? theme().selection : RGBA.fromInts(0, 0, 0, 0)}
      onMouseUp={() => route.navigate(CARD_ROUTES[name])}
    >
      <text fg={theme().muted} wrapMode="none">
        {children}
      </text>
    </box>
  )
  const strong = (n: number, warn = false) => <span style={{ fg: warn && n > 0 ? theme().warning : theme().text, attributes: TextAttributes.BOLD }}>{String(n)}</span>
  const runMark = (r: RecentRun) => {
    if (LIVE_STATUSES.includes(r.status)) return <Spinner color={theme().accent} />
    if (r.status === "succeeded") return <text fg={theme().success}>✓</text>
    if (r.status === "failed" || r.status === "timed_out") return <text fg={theme().error}>✗</text>
    return <text fg={theme().muted}>×</text>
  }
  // Rows are matched by place: the row list is rebuilt on every refresh, so a held row would stop matching.
  const rowBox = (at: () => number, children: JSX.Element) => (
    <box
      id={`dashboard-row-${at()}`}
      flexDirection="row"
      paddingLeft={2}
      backgroundColor={card() === null && index() === at() ? theme().selection : RGBA.fromInts(0, 0, 0, 0)}
      onMouseDown={() => setSelected(at())}
      onMouseUp={() => open(rows()[at()])}
    >
      {children}
    </box>
  )
  const header = (title: string, right: string) => (
    <box flexDirection="row" paddingLeft={2} paddingRight={2} marginTop={1}>
      <text fg={theme().text} attributes={TextAttributes.BOLD} flexGrow={1}>
        {title}
      </text>
      <text fg={theme().muted}>{right}</text>
    </box>
  )

  return (
    <Frame
      view="Dashboard"
      badge={company.attention.badge()}
      showSidebar={false}
      hints={[["j/k", "move"], ["enter", "open"], ["tab", "counts"], ["r", "refresh"], ["g", "go to"], ["ctrl+p", "commands"], ["?", "help"]]}
      narrowHints={[["j/k", "move"], ["enter", "open"]]}
      version={props.version}
    >
      <Show
        when={d()}
        fallback={
          <text fg={company.dashboard.status === "error" ? theme().error : theme().muted} paddingLeft={2}>
            {company.dashboard.status === "error" ? `✗ ${company.dashboard.error}` : "Loading…"}
          </text>
        }
      >
        {(s: () => DashboardSummary) => (
          <box flexDirection="row" paddingLeft={2} paddingRight={2} flexShrink={0}>
            <box flexDirection="column" flexGrow={1} flexBasis={0}>
              <box flexDirection="row">{count("agents", <>{strong(s().agents.active)} agents enabled</>)}</box>
              <box flexDirection="row">
                {count("running", `${s().agents.running} running`)}
                <text fg={theme().muted}>{" · "}</text>
                {count("paused", `${s().agents.paused} paused`)}
              </box>
              <box flexDirection="row">
                {count("errors", <span style={{ fg: s().agents.error > 0 ? theme().error : theme().muted }}>{`${s().agents.error} error${s().agents.error === 1 ? "" : "s"}`}</span>)}
              </box>
            </box>
            <box flexDirection="column" flexGrow={1} flexBasis={0}>
              <box flexDirection="row">{count("inProgress", <>{strong(s().tasks.inProgress)} tasks in progress</>)}</box>
              <box flexDirection="row">
                {count("open", `${s().tasks.open} open`)}
                <text fg={theme().muted}>{" · "}</text>
                {count("blocked", <span style={{ fg: s().tasks.blocked > 0 ? theme().warning : theme().muted }}>{`${s().tasks.blocked} blocked`}</span>)}
              </box>
            </box>
            <box flexDirection="column" flexGrow={1} flexBasis={0}>
              <box flexDirection="row">
                {count("spend", <><span style={{ fg: theme().text, attributes: TextAttributes.BOLD }}>{money(s().monthSpendCents)}</span> this month</>)}
              </box>
              <text fg={theme().muted}>
                {s().monthBudgetCents > 0 ? `of ${money(s().monthBudgetCents)} (${Math.round((s().monthSpendCents / s().monthBudgetCents) * 100)}%)` : "no budget"}
              </text>
            </box>
            <box flexDirection="column" flexGrow={1} flexBasis={0}>
              <box flexDirection="row">{count("approvals", <>{strong(s().pendingApprovals, true)} approvals pending</>)}</box>
              <text fg={theme().muted}>awaiting board review</text>
            </box>
            <box flexDirection="column" flexGrow={1} flexBasis={0}>
              <box flexDirection="row">{count("unread", <>{strong(company.issues.unreadCount())} unread tasks</>)}</box>
              <box flexDirection="row">{count("inbox", <>{strong(company.attention.badge() ?? 0)} in inbox</>)}</box>
            </box>
          </box>
        )}
      </Show>
      <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} minHeight={0} scrollbarOptions={{ visible: false }}>
        {header("Agents", `${company.recentRuns.data.length > RUN_ROWS ? `${company.recentRuns.data.length - RUN_ROWS} more recent runs  ` : ""}g a`)}
        <Show when={runs().length} fallback={<text fg={theme().muted} paddingLeft={2}>{company.recentRuns.status === "ready" ? "No runs yet" : "Loading…"}</text>}>
          <For each={runs()}>
            {(run, i) => {
              const task = () => company.issues.byId(run.issueId)
              const live = () => LIVE_STATUSES.includes(run.status)
              return rowBox(
                i,
                <>
                  <box width={2} flexShrink={0}>
                    {runMark(run)}
                  </box>
                  <text fg={theme().text} wrapMode="none">
                    {fit(run.agentName, 22)}
                    <span style={{ fg: theme().muted }}>{fit(task()?.identifier ?? "", 9)}</span>
                    {fit(task()?.title ?? (run.issueId ? "" : "no task"), runTitle()) + "  "}
                    <span style={{ fg: theme().muted }}>{fit(live() ? `started ${ago(run.startedAt ?? run.createdAt, now())}` : `finished ${ago(run.finishedAt, now())}`, 18, "right")}</span>
                  </text>
                </>,
              )
            }}
          </For>
        </Show>
        {header("Recent tasks", "g t")}
        <For each={recent()}>
          {(task, i) => {
            const at = () => runs().length + i()
            const assignee = () => company.agents.byId(task.assigneeAgentId)?.name ?? (task.assigneeUserId ? "you" : "—")
            return rowBox(
              at,
              <>
                <box width={2} flexShrink={0}>
                  <Show when={liveTasks().has(task.id)} fallback={<StatusMark status={task.status} />}>
                    <Spinner color={theme().accent} />
                  </Show>
                </box>
                <text fg={theme().text} wrapMode="none">
                  <span style={{ fg: theme().muted }}>{fit(task.identifier ?? "", 9)}</span>
                  {fit(task.title, taskTitle()) + "  "}
                  {fit(assignee(), 22)}
                  <span style={{ fg: theme().muted }}>{fit(ago(task.updatedAt, now()), 9, "right")}</span>
                </text>
              </>,
            )
          }}
        </For>
      </scrollbox>
    </Frame>
  )
}
