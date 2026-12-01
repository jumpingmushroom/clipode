// The company's agents, loaded once per session and looked up by id.
import { getOwner, onCleanup } from "solid-js"
import { clearAgentError, listAgents, listModels, pauseAgent, resetAgentSession, resumeAgent, setAgentBudget, terminateAgent, wakeAgent, type ModelOption } from "../api/endpoints/agents.ts"
import { getAgentProfile, getInstructionFile } from "../api/endpoints/agent-profile.ts"
import { listRuns } from "../api/endpoints/runs.ts"
import type { AgentProfile, AgentSummary, InstructionFile, RunDetail } from "../api/model.ts"
import { cached, createResource, type Resource } from "./resource.ts"
import type { Session } from "./session.ts"
export type { AgentProfile, AgentSummary } from "../api/model.ts"
export type { ModelOption } from "../api/endpoints/agents.ts"

export function createAgentsStore(session: Session, companyId: string) {
  const list = createResource<AgentSummary[]>(() => listAgents(session.client(), companyId), [], session.handleError)
  const runs = new Map<string, Resource<RunDetail[]>>()
  const models = new Map<string, Resource<ModelOption[]>>()
  const profiles = new Map<string, Resource<AgentProfile | null>>()
  const files = new Map<string, Resource<InstructionFile | null>>()
  const notSent = (err: unknown) => session.notSent(err)
  let resumeTimer: ReturnType<typeof setTimeout> | undefined
  // Stores are rebuilt on a company switch; the old one must not keep fetching.
  if (getOwner()) onCleanup(() => clearTimeout(resumeTimer))
  return {
    list,
    async pause(agentId: string) {
      await pauseAgent(session.client(), agentId).catch((err) => Promise.reject(notSent(err)))
      void list.refresh()
    },
    async resume(agentId: string) {
      await resumeAgent(session.client(), agentId).catch((err) => Promise.reject(notSent(err)))
      void list.refresh()
      // The server applies a resume a moment after answering.
      clearTimeout(resumeTimer)
      resumeTimer = setTimeout(() => void list.refresh(), 2000)
      resumeTimer.unref?.()
    },
    async clearError(agentId: string) {
      await clearAgentError(session.client(), agentId).catch((err) => Promise.reject(notSent(err)))
      void list.refresh()
    },
    async terminate(agentId: string) {
      await terminateAgent(session.client(), agentId).catch((err) => Promise.reject(notSent(err)))
      void list.refresh()
    },
    async resetSession(agentId: string) {
      await resetAgentSession(session.client(), agentId).catch((err) => Promise.reject(notSent(err)))
      void profiles.get(agentId)?.refresh()
    },
    async setBudget(agentId: string, cents: number) {
      await setAgentBudget(session.client(), agentId, cents).catch((err) => Promise.reject(notSent(err)))
      void list.refresh()
      void profiles.get(agentId)?.refresh()
    },
    /** Wakes an agent, retrying once after a network error with the same idempotency key. */
    async wake(agentId: string, reason?: string) {
      const key = crypto.randomUUID()
      const send = () => wakeAgent(session.client(), agentId, key, reason)
      await session.sendRetrying(send)
      void list.refresh()
    },
    /** Models an adapter type offers, loaded once per type. */
    models(adapterType: string): Resource<ModelOption[]> {
      return cached(models, adapterType, () => createResource<ModelOption[]>(() => listModels(session.client(), companyId, adapterType), [], session.handleError))
    },
    /** Recent runs of one agent, newest first. */
    runs(agentId: string): Resource<RunDetail[]> {
      return cached(runs, agentId, () => createResource<RunDetail[]>(() => listRuns(session.client(), companyId, agentId), [], session.handleError))
    },
    /** Settings, usage, skills and instruction files of one agent. */
    profile(agentId: string): Resource<AgentProfile | null> {
      return cached(profiles, agentId, () => createResource<AgentProfile | null>(() => getAgentProfile(session.client(), agentId), null, session.handleError))
    },
    /** One instruction file of an agent. */
    instructionFile(agentId: string, path: string): Resource<InstructionFile | null> {
      return cached(files, `${agentId}\n${path}`, () => createResource<InstructionFile | null>(() => getInstructionFile(session.client(), agentId, path), null, session.handleError))
    },
    byId: (id: string | null | undefined) => (id ? list.data.find((a) => a.id === id) : undefined),
    /** The team as screens count it: every agent except terminated ones. */
    active: () => list.data.filter((a) => a.status !== "terminated"),
    /**
     * The assignee a new task starts with, as in the web UI: the agent last given one, else the head of the company
     * (role "ceo", else the agent who reports to nobody). Agents that are gone or waiting for approval are passed over.
     */
    defaultAssignee(lastId: string | undefined): string | null {
      const targets = list.data.filter((a) => a.status !== "terminated" && a.status !== "pending_approval")
      return (targets.find((a) => a.id === lastId) ?? targets.find((a) => a.role === "ceo") ?? targets.find((a) => !a.reportsTo))?.id ?? null
    },
  }
}
