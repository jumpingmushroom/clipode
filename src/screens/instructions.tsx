// An agent's instruction files (AGENTS.md and the files beside it), read-only; f picks another file.
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createSignal, Match, onMount, Switch } from "solid-js"
import { useCommands } from "../keymap/commands.tsx"
import { createDialogs } from "../plugin/dialogs.tsx"
import { useRoute } from "../route.tsx"
import { useCompany } from "../store/context.tsx"
import { useTheme } from "../theme/context.tsx"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { Markdown } from "../ui/markdown.tsx"
import { Spinner } from "../ui/spinner.tsx"
import { Frame } from "./frame.tsx"
import { useTaskRefs } from "./task-refs.tsx"

export function InstructionsScreen(props: { agentId: string; version: string }) {
  const { theme } = useTheme()
  const company = useCompany()
  const route = useRoute()
  const dialogs = createDialogs(useDialog())
  const links = useTaskRefs()
  const profile = company.agents.profile(props.agentId)
  const [chosen, setChosen] = createSignal<string | null>(null)
  const path = () => chosen() ?? profile.data?.files[0] ?? null
  const file = () => (path() ? company.agents.instructionFile(props.agentId, path()!) : null)
  let scroll: ScrollBoxRenderable | undefined

  // Agents edit their own memory files; read the list and the file again on every visit.
  onMount(() => void profile.refresh().then(() => file()?.refresh()))

  const pick = () =>
    afterDispatch(async () => {
      const files = profile.data?.files ?? []
      if (files.length < 2) return
      const next = await dialogs.select("Instruction file", files.map((f) => ({ title: f, value: f, footer: f === path() ? "shown" : undefined })))
      if (!next || next === path()) return
      setChosen(next)
      void company.agents.instructionFile(props.agentId, next).refresh()
      scroll?.scrollTo(0)
    })
  useCommands(() => [{ name: "instructions.file", title: "Pick an instruction file", category: "Agent", keys: "f", run: pick }])
  useBindings(() => ({
    mode: "base",
    bindings: [
      { key: "escape,backspace", cmd: () => route.back() },
      { key: "down,j", cmd: () => scroll?.scrollBy(1) },
      { key: "up,k", cmd: () => scroll?.scrollBy(-1) },
      { key: "pagedown,space", cmd: () => scroll?.scrollBy(10) },
      { key: "pageup", cmd: () => scroll?.scrollBy(-10) },
      { key: "G,end", cmd: () => scroll?.scrollTo(scroll.scrollHeight) },
      { key: "r", cmd: () => void file()?.refresh() },
    ],
  }))

  const agent = () => company.agents.byId(props.agentId)
  const f = () => file()?.data ?? null
  const count = () => profile.data?.files.length ?? 0
  return (
    <Frame
      view={`Instructions · ${agent()?.name ?? ""}`}
      badge={company.attention.badge()}
      showSidebar={false}
      hints={[["esc", "back"], ["j/k", "scroll"], ...(count() > 1 ? [["f", "other file"] as [string, string]] : []), ["r", "refresh"], ["ctrl+p", "commands"], ["?", "help"]]}
      narrowHints={[["esc", "back"], ["f", "file"]]}
      version={props.version}
    >
      <Switch>
        <Match when={profile.status === "error" || file()?.status === "error"}>
          <text fg={theme().error} paddingLeft={2}>
            ✗ Could not load the instructions: {file()?.error ?? profile.error}
          </text>
        </Match>
        <Match when={profile.loadedAt && !count()}>
          <text fg={theme().muted} paddingLeft={2}>
            This agent has no instruction files.
          </text>
        </Match>
        <Match when={!f() || f()!.path !== path()}>
          <box flexDirection="row" paddingLeft={2}>
            <Spinner color={theme().accent} />
            <text fg={theme().muted}> loading</text>
          </box>
        </Match>
        <Match when={f()}>
          <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} paddingLeft={2} paddingRight={2} scrollbarOptions={{ visible: false }}>
            <text fg={theme().muted} wrapMode="none" marginBottom={1}>
              ‹ {agent()?.name ?? "Agent"} <span style={{ attributes: TextAttributes.DIM }}> / </span>
              {f()!.path}
              {count() > 1 ? `  (${(profile.data?.files.indexOf(f()!.path) ?? 0) + 1} of ${count()})` : ""}
            </text>
            <Markdown content={f()!.markdown ? f()!.content : `\`\`\`\n${f()!.content}\n\`\`\``} links={links} />
          </scrollbox>
        </Match>
      </Switch>
    </Frame>
  )
}
