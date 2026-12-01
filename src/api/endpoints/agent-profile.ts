// One agent's profile for its screen: settings, lifetime usage, skills and instruction files, read together.
import type { Client } from "../client.ts"
import type { AgentProfile, InstructionFile } from "../model.ts"

const path = (agentId: string, rest = "") => `/api/agents/${encodeURIComponent(agentId)}${rest}`

type WireAgent = {
  capabilities?: string | null
  budgetMonthlyCents?: number
  spentMonthlyCents?: number
  runtimeConfig?: {
    heartbeat?: { enabled?: boolean; intervalSec?: number; wakeOnDemand?: boolean; maxConcurrentRuns?: number }
    aiConnection?: { provider?: string; method?: string }
  } | null
}
type WireRuntime = { totalInputTokens?: number; totalOutputTokens?: number; totalCachedInputTokens?: number; totalCostCents?: number; lastError?: string | null }
type WireSkills = { entries?: { runtimeName?: string; key: string; desired?: boolean }[] }
type WireBundle = { entryFile?: string; files?: { path: string; isEntryFile?: boolean; binary?: boolean }[] }

/**
 * The agent itself is required; runtime state, skills and instructions are each optional, since an adapter may not
 * support them and the profile still shows without them.
 */
export async function getAgentProfile(client: Client, agentId: string): Promise<AgentProfile> {
  const optional = <T>(rest: string) => client.get<T>(path(agentId, rest)).catch(() => null)
  const [agent, runtime, skills, bundle] = await Promise.all([
    client.get<WireAgent>(path(agentId)),
    optional<WireRuntime>("/runtime-state"),
    optional<WireSkills>("/skills"),
    optional<WireBundle>("/instructions-bundle"),
  ])
  const hb = agent.runtimeConfig?.heartbeat
  const ai = agent.runtimeConfig?.aiConnection
  const files = (bundle?.files ?? []).filter((f) => !f.binary)
  return {
    capabilities: agent.capabilities || null,
    heartbeat: hb ? { enabled: hb.enabled === true, intervalSec: hb.intervalSec ?? null, wakeOnDemand: hb.wakeOnDemand !== false, maxRuns: hb.maxConcurrentRuns ?? null } : null,
    ai: [ai?.provider, ai?.method].filter(Boolean).join(" ") || null,
    budgetCents: agent.budgetMonthlyCents ?? 0,
    spentCents: agent.spentMonthlyCents ?? 0,
    usage: runtime
      ? { input: runtime.totalInputTokens ?? 0, output: runtime.totalOutputTokens ?? 0, cached: runtime.totalCachedInputTokens ?? 0, costCents: runtime.totalCostCents ?? 0 }
      : null,
    lastError: runtime?.lastError ?? null,
    skills: (skills?.entries ?? []).filter((e) => e.desired).map((e) => e.runtimeName ?? e.key),
    // The entry file first, then the rest in the server's order.
    files: [...files.filter((f) => f.isEntryFile), ...files.filter((f) => !f.isEntryFile)].map((f) => f.path),
  }
}

export async function getInstructionFile(client: Client, agentId: string, file: string): Promise<InstructionFile> {
  const f = await client.get<{ path: string; content: string; markdown?: boolean }>(path(agentId, "/instructions-bundle/file"), { path: file })
  return { path: f.path, content: f.content, markdown: f.markdown !== false }
}
