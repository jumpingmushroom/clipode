// One document of a task (a plan, a spec), as Markdown at its latest revision; `[` and `]` step through older ones,
// and `c` switches to the comments on its passages.
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createSignal, Match, onMount, Show, Switch } from "solid-js"
import { useRoute } from "../route.tsx"
import { useCompany, useStores } from "../store/context.tsx"
import { useTheme } from "../theme/context.tsx"
import { dateTime } from "../ui/format.ts"
import { Markdown } from "../ui/markdown.tsx"
import { Spinner } from "../ui/spinner.tsx"
import { Frame } from "./frame.tsx"
import { useTaskRefs } from "./task-refs.tsx"
import { DocComments } from "./doc-comments.tsx"
import { useCommands } from "../keymap/commands.tsx"
import { createDialogs } from "../plugin/dialogs.tsx"
import { afterDispatch, useDialog } from "../ui/dialog.tsx"
import { useToast } from "../ui/toast.tsx"
import { useListCursor } from "../ui/list-cursor.ts"

export function DocumentScreen(props: { issueId: string; docKey: string; version: string }) {
  const { theme } = useTheme()
  const company = useCompany()
  const route = useRoute()
  const doc = company.issues.document(props.issueId, props.docKey)
  const revisions = company.issues.revisions(props.issueId, props.docKey)
  const threads = company.issues.annotations(props.issueId, props.docKey)
  const { session } = useStores()
  const toast = useToast()
  const dialogs = createDialogs(useDialog())
  // The document, or its comment threads with one selected.
  const [comments, setComments] = createSignal(false)
  const cursor = useListCursor(() => threads.data.length, (i) => `comment-thread-${i}`, () => scroll)
  const thread = () => threads.data[cursor.index()]
  const open = () => threads.data.filter((t) => t.status === "open").length
  const links = useTaskRefs()
  // How many revisions back from the latest; 0 shows the latest, read with the document.
  const [back, setBack] = createSignal(0)
  let scroll: ScrollBoxRenderable | undefined

  // Agents revise documents; read it again on every visit.
  onMount(() => void (doc.refresh(), threads.refresh()))
  const toggle = () => {
    setComments((c) => !c)
    scroll?.scrollTo(0)
  }
  // A reply goes into the thread only; the agent sees it on its next run, as in the web UI.
  const reply = () =>
    afterDispatch(async () => {
      const t = thread()
      if (!comments() || !t || !session.client().writes) return
      const body = await dialogs.prompt("Reply", "Your reply; it does not wake the agent")
      if (!body?.trim()) return
      company.issues.replyAnnotation(props.issueId, props.docKey, t.id, body.trim()).then(
        () => toast.show("Reply added", "success"),
        (err) => toast.error(err),
      )
    })
  const resolve = () => {
    const t = thread()
    if (!comments() || !t) return
    const next = t.status === "open" ? "resolved" : "open"
    company.issues.setAnnotationStatus(props.issueId, props.docKey, t.id, next).then(
      () => toast.show(next === "resolved" ? "Comment resolved" : "Comment reopened", "success"),
      (err) => toast.error(err),
    )
  }
  useCommands(() => [
    { name: "document.comments", title: "Document comments", category: "Document", keys: "c", run: toggle },
    ...(session.client().writes ? [{ name: "document.resolve", title: "Resolve or reopen the comment", category: "Document", keys: "x", run: resolve }] : []),
  ])

  useBindings(() => ({
    mode: "base",
    bindings: [
      { key: "escape,backspace", cmd: () => (comments() ? toggle() : route.back()) },
      { key: "down,j", cmd: () => (comments() ? cursor.move(1) : scroll?.scrollBy(1)) },
      { key: "up,k", cmd: () => (comments() ? cursor.move(-1) : scroll?.scrollBy(-1)) },
      { key: "return", cmd: reply },
      { key: "pagedown,space", cmd: () => scroll?.scrollBy(10) },
      { key: "pageup", cmd: () => scroll?.scrollBy(-10) },
      { key: "G,end", cmd: () => scroll?.scrollTo(scroll.scrollHeight) },
      { key: "r", cmd: () => void (doc.refresh(), threads.refresh(), revisions.status !== "idle" && revisions.refresh()) },
      { key: "[", cmd: () => void older() },
      { key: "]", cmd: () => step(back() - 1) },
    ],
  }))

  const task = () => company.issues.byId(props.issueId)
  const d = () => (back() > 0 ? revisions.data[back()] : undefined) ?? doc.data
  const latest = () => doc.data?.revision ?? revisions.data[0]?.revision ?? 0
  const step = (to: number) => {
    const next = Math.max(0, Math.min(to, revisions.data.length - 1))
    if (next === back()) return
    setBack(next)
    scroll?.scrollTo(0)
  }
  // The revisions carry every body, so they are read only once you ask for an older one.
  const older = async () => {
    await revisions.load()
    step(back() + 1)
  }
  return (
    <Frame
      view={`Document · ${task()?.identifier ?? ""}`}
      badge={company.attention.badge()}
      showSidebar={false}
      hints={
        comments()
          ? [["esc", "back"], ["c", "document"], ["j/k", "move"], ...(session.client().writes ? ([["enter", "reply"], ["x", "resolve/reopen"]] as [string, string][]) : []), ["r", "refresh"], ["?", "help"]]
          : [["esc", "back"], ["j/k", "scroll"], ["[/]", "older, newer"], ["c", threads.data.length ? `comments (${open()} open)` : "comments"], ["r", "refresh"], ["g", "go to"], ["ctrl+p", "commands"], ["?", "help"]]
      }
      narrowHints={[["esc", "back"], ["j/k", "scroll"]]}
      version={props.version}
    >
      <Switch>
        <Match when={doc.status === "error" && !d()}>
          <text fg={theme().error} paddingLeft={2}>
            ✗ Could not load the document: {doc.error}
          </text>
        </Match>
        <Match when={!d()}>
          <box flexDirection="row" paddingLeft={2}>
            <Spinner color={theme().accent} />
            <text fg={theme().muted}> loading</text>
          </box>
        </Match>
        <Match when={d()}>
          <scrollbox ref={(r: ScrollBoxRenderable) => (scroll = r)} flexGrow={1} paddingLeft={2} paddingRight={2} scrollbarOptions={{ visible: false }}>
            <text fg={theme().muted} wrapMode="none">
              ‹ {task()?.identifier ?? "Task"} <span style={{ attributes: TextAttributes.DIM }}> / </span>
              {d()!.title}
            </text>
            <Show when={back() > 0 && revisions.data[back()]?.summary}>
              <text fg={theme().muted}>{revisions.data[back()]!.summary}</text>
            </Show>
            <text fg={theme().muted} marginBottom={1}>
              {[d()!.revision < latest() ? `revision ${d()!.revision} of ${latest()}` : `revision ${d()!.revision}`, company.agents.byId(d()!.agentId)?.name ?? (d()!.agentId ? "agent" : "you"), dateTime(d()!.updatedAt)].join(" · ")}
            </text>
            <Show
              when={comments()}
              fallback={<Markdown content={d()!.body} links={links} />}
            >
              <text fg={theme().accent} attributes={TextAttributes.BOLD} marginBottom={1}>
                {`Comments · ${open()} open of ${threads.data.length}`}
              </text>
              <Show when={threads.data.length} fallback={<text fg={theme().muted}>{threads.status === "error" ? `✗ ${threads.error}` : "No comments on this document. They are added in the web UI, on a selected passage."}</text>}>
                <DocComments
                  threads={threads.data}
                  selected={cursor.index()}
                  onSelect={cursor.setSelected}
                  author={(c) => company.agents.byId(c.agentId)?.name ?? (c.agentId ? "agent" : c.userId === session.state.userId ? "You" : "Board")}
                  links={links}
                />
              </Show>
            </Show>
          </scrollbox>
        </Match>
      </Switch>
    </Frame>
  )
}
