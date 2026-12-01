// The Agent screen's profile: reporting line, heartbeat, AI, budget, lifetime usage, skills and instruction files.
import { For, Show } from "solid-js"
import type { AgentProfile, AgentSummary } from "../store/agents.ts"
import { useTheme } from "../theme/context.tsx"
import { count, money } from "../ui/format.ts"

const every = (sec: number) => (sec % 3600 === 0 ? `${sec / 3600} h` : sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`)

/** The profile as label and value lines, in display order. Exported for tests. */
export function profileLines(p: AgentProfile, agent: AgentSummary, team: AgentSummary[]): [string, string][] {
  const reports = team.filter((a) => a.reportsTo === agent.id && a.status !== "terminated").map((a) => a.name)
  const hb = p.heartbeat
  const lines: [string, string][] = [
    ["Reports to", team.find((a) => a.id === agent.reportsTo)?.name ?? "nobody"],
    ["Direct reports", reports.length ? reports.join(", ") : "none"],
    ["Heartbeat", !hb ? "—" : [hb.enabled ? (hb.intervalSec ? `every ${every(hb.intervalSec)}` : "on") : "off", hb.wakeOnDemand && "wakes on demand", hb.maxRuns && hb.maxRuns > 1 && `${hb.maxRuns} runs at once`].filter(Boolean).join(", ")],
    ["AI", p.ai ?? "—"],
    ["Budget", p.budgetCents ? `${money(p.spentCents)} of ${money(p.budgetCents)} this month` : "none"],
  ]
  if (p.usage) lines.push(["Lifetime", `${count(p.usage.input)} in · ${count(p.usage.output)} out · ${count(p.usage.cached)} cached · ${money(p.usage.costCents)}`])
  lines.push(["Skills", p.skills.length ? p.skills.join(", ") : "none"])
  lines.push(["Instructions", p.files.length ? `${p.files[0]}${p.files.length > 1 ? ` and ${p.files.length - 1} more` : ""} · i to read` : "none"])
  return lines
}

export function ProfileBlock(props: { profile: AgentProfile; agent: AgentSummary; team: AgentSummary[] }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="column">
      <Show when={props.profile.capabilities}>
        <text fg={theme().muted}>{props.profile.capabilities}</text>
      </Show>
      <For each={profileLines(props.profile, props.agent, props.team)}>
        {([label, value]) => (
          <box flexDirection="row">
            <text fg={theme().muted} width={16} flexShrink={0}>
              {label}
            </text>
            <text fg={theme().text}>{value}</text>
          </box>
        )}
      </For>
      <Show when={props.profile.lastError}>
        <box flexDirection="row">
          <text fg={theme().muted} width={16} flexShrink={0}>
            Last error
          </text>
          <text fg={theme().error}>{props.profile.lastError}</text>
        </box>
      </Show>
    </box>
  )
}
