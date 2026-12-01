// A document's comment threads: the passage each is about, its comments, and whether it is resolved.
import { RGBA, TextAttributes } from "@opentui/core"
import { For } from "solid-js"
import type { AnnotationThread } from "../store/issues.ts"
import { useTheme } from "../theme/context.tsx"
import { dateTime } from "../ui/format.ts"
import { Markdown } from "../ui/markdown.tsx"
import type { useTaskRefs } from "./task-refs.tsx"

const ANCHOR: Record<string, string> = { stale: "the passage has changed since", orphaned: "the passage is no longer in the document" }

export function DocComments(props: {
  threads: AnnotationThread[]
  selected: number
  onSelect: (i: number) => void
  author: (c: AnnotationThread["comments"][number]) => string
  links: ReturnType<typeof useTaskRefs>
}) {
  const { theme } = useTheme()
  return (
    <For each={props.threads}>
      {(t, i) => (
        <box
          id={`comment-thread-${i()}`}
          flexDirection="column"
          marginBottom={1}
          paddingLeft={1}
          backgroundColor={props.selected === i() ? theme().selection : RGBA.fromInts(0, 0, 0, 0)}
          onMouseDown={() => props.onSelect(i())}
        >
          <text fg={t.status === "resolved" ? theme().muted : theme().text} wrapMode="none">
            <span style={{ fg: t.status === "resolved" ? theme().success : theme().warning }}>{t.status === "resolved" ? "✓" : "●"}</span>
            {` “${t.quote.replace(/\s+/g, " ").slice(0, 100)}${t.quote.length > 100 ? "…" : ""}”`}
          </text>
          <text fg={theme().muted}>
            {[t.status === "resolved" ? "resolved" : "open", `revision ${t.revision}`, ANCHOR[t.anchor]].filter(Boolean).join(" · ")}
          </text>
          <For each={t.comments}>
            {(c) => (
              <box flexDirection="column" paddingLeft={2}>
                <text fg={theme().muted} attributes={TextAttributes.BOLD}>{`${props.author(c)} · ${dateTime(c.at)}`}</text>
                <Markdown content={c.body} links={props.links} />
              </box>
            )}
          </For>
        </box>
      )}
    </For>
  )
}
