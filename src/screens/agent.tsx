// One agent: what it is doing now, its profile and its recent runs; enter opens a run's transcript, i its instructions.
import { RGBA, TextAttributes, type ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, onCleanup, onMount, Show } from "solid-js"
import type { AgentProfile, AgentSummary } from "../store/agents.ts"
import { useRoute } from "../route.tsx"
import { useCompany, useStores } from "../store/context.tsx"
import { LIVE_STATUSES } from "../store/runs.ts"
import { useTheme } from "../theme/context.tsx"
import { dateTime, fit } from "../ui/format.ts"
import { useListCursor } from "../ui/list-cursor.ts"
import { Spinner } from "../ui/spinner.tsx"
import { AgentSidebar, useAgentNow, stateColor } from "./agents.tsx"
import { Frame } from "./frame.tsx"
import { runDuration } from "./thread.tsx"
import { agentHints, useAgentActions } from "./agent-actions.tsx"
import { ProfileBlock } from "./agent-profile.tsx"
import { useCommands } from "../keymap/commands.tsx"

export function AgentScreen(props: { id: string; version: string; sidebar: boolean }) {
  const { theme } = useTheme()
  const company = useCompany()
  const { session } = useStores()
  const route = useRoute()
  const nowOf = useAgentNow()
  const runs = company.agents.runs(props.id)
  const profile = company.agents.profile(props.id)
  const dimensions = useTerminalDimensions()
  // The profile takes about ten lines; a short terminal keeps them for the runs.
  const tall = () => dimensions().height >= 30
  const { setSelected, index, move } = useListCursor(() => runs.data.length, (i) => `run-row-${i}`, () => scroll)
  const [now, setNow] = createSignal(Date.now())
  onMount(() => {
    void company.agents.list.load()
    void company.issues.list.load()
    // Cached for the session, and no live event updates it, so read it again on every visit.
    void runs.refresh()
    void profile.refresh()
  })
  const tick = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(tick))

  const agent = () => company.agents.byId(props.id)
  useAgentActions(agent)
  let scroll: ScrollBoxRenderable | undefined
  const open = () => {
    const run = runs.data[index()]
    if (run) route.navigate({ name: "run", id: run.id })
  }
  useCommands(() => [
    { name: "agent.instructions", title: "Read agent instructions", category: "Agent", keys: "i", run: () => route.navigate({ name: "instructions", agentId: props.id }) },
    { name: "agent.activity", title: "What this agent did (activity)", category: "Agent", keys: "a", run: () => route.navigate({ name: "activity", filter: { agentId: props.id } }) },
  ])
  useBindings(() => ({
    mode: "base",
    bindings: [
      { key: "escape,backspace", cmd: () => route.back() },
      { key: "down,j", cmd: () => move(1) },
      { key: "up,k", cmd: () => move(-1) },
      { key: "return", cmd: open },
      { key: "r", cmd: () => void (runs.refresh(), profile.refresh()) },
    ],
  }))

  return (
    <Frame
      view={`Agent · ${agent()?.name ?? ""}`}
      badge={company.attention.badge()}
      showSidebar={props.sidebar}
      sidebar={<Show when={agent()}>{(a: () => AgentSummary) => <AgentSidebar agent={a()} now={now()} />}</Show>}
      hints={[["esc", "back"], ["j/k", "move"], ["enter", "open run"], ["i", "instructions"], ["a", "activity"], ...agentHints(session.client().writes, agent()), ["ctrl+p", "commands"]]}
      narrowHints={[["esc", "back"], ["enter", "open run"]]}
      version={props.version}
    >
      <Show when={agent()}>
        {(() => {
          const state = () => nowOf(agent()!, now())
          return (
            <box flexDirection="column" paddingLeft={2} paddingRight={2} flexShrink={0}>
              <text fg={theme().text}>
                <span style={{ attributes: TextAttributes.BOLD }}>{agent()!.name}</span>
                <span style={{ fg: theme().muted }}>{`  ${agent()!.title ?? agent()!.role} · ${agent()!.model ?? agent()!.adapterType}`}</span>
              </text>
              <text fg={theme().muted}>
                <span style={{ fg: stateColor(state().state, theme()) }}>●</span> {state().line}
                {state().detail ? `  ${state().detail}` : ""}
              </text>
              <Show when={tall()}>
                <text fg={theme().text} attributes={TextAttributes.BOLD} marginTop={1}>
                  Profile
                </text>
                <Show when={profile.data} fallback={<text fg={theme().muted}>{profile.status === "error" ? `✗ ${profile.error}` : "loading"}</text>}>
                  {(p: () => AgentProfile) => <ProfileBlock profile={p()} agent={agent()!} team={company.agents.list.data} />}
                </Show>
              </Show>
              <text fg={theme().text} attributes={TextAttributes.BOLD} marginTop={1}>
                Recent runs
              </text>
            </box>
          )
        })()}
      </Show>
      <Show when={runs.loadedAt} fallback={<text fg={theme().muted} paddingLeft={2}>{runs.status === "error" ? `✗ ${runs.error}` : "loading"}</text>}>
        <Show when={runs.data.length} fallback={<text fg={theme().muted} paddingLeft={2}>No runs yet.</text>}>
          <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} minHeight={0} scrollbarOptions={{ visible: false }}>
            <For each={runs.data}>
              {(run, i) => (
                <box
                  id={`run-row-${i()}`}
                  flexDirection="row"
                  paddingLeft={2}
                  backgroundColor={index() === i() ? theme().selection : RGBA.fromInts(0, 0, 0, 0)}
                  onMouseDown={() => setSelected(i())}
                  onMouseUp={open}
                >
                  <box width={2} flexShrink={0}>
                    <Show
                      when={LIVE_STATUSES.includes(run.status)}
                      fallback={<text fg={run.status === "succeeded" ? theme().success : theme().error}>{run.status === "succeeded" ? "✓" : "✗"}</text>}
                    >
                      <Spinner color={theme().accent} />
                    </Show>
                  </box>
                  <text fg={theme().text} wrapMode="none">
                    {fit(run.id.slice(0, 8), 10)}
                    <span style={{ fg: theme().muted }}>{fit(company.issues.byId(run.issueId)?.identifier ?? "—", 10)}</span>
                    {fit(run.status.replace(/_/g, " "), 12)}
                    <span style={{ fg: theme().muted }}>
                      {fit(runDuration(run, now()), 10) + fit(run.costUsd !== null ? `$${run.costUsd.toFixed(2)}` : "", 8) + dateTime(run.startedAt ?? run.createdAt)}
                    </span>
                  </text>
                </box>
              )}
            </For>
          </scrollbox>
        </Show>
      </Show>
    </Frame>
  )
}
