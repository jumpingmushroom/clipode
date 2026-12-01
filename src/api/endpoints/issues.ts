// Tasks (Paperclip calls them issues): the list, one task with its thread, and its cost.
import type { Issue, IssueComment, Project } from "@paperclipai/shared"
import { basename } from "node:path"
import type { Client } from "../client.ts"
import type { AnnotationThread, Attachment, DocumentRevision, DocumentSummary, HeldComments, MineTask, Waiting, ProjectSummary, TaskCost, TaskDetail, TaskDocument, TaskSummary, ThreadEntry, TreeMode, TreePreview } from "../model.ts"

const id = encodeURIComponent

type IssueRow = Pick<Issue, "id" | "identifier" | "title" | "status" | "priority" | "assigneeAgentId" | "assigneeUserId" | "parentId" | "projectId"> & {
  updatedAt: string | Date
}

export function toTask(i: IssueRow): TaskSummary {
  return {
    id: i.id,
    identifier: i.identifier,
    title: i.title,
    status: i.status,
    priority: i.priority,
    assigneeAgentId: i.assigneeAgentId,
    assigneeUserId: i.assigneeUserId,
    parentId: i.parentId,
    projectId: i.projectId,
    updatedAt: String(i.updatedAt),
  }
}

/** Tasks without bodies, optionally filtered by status ("in_progress,in_review"). */
/** The most tasks the list route sends in one page. */
export const TASK_PAGE = 1000

/**
 * Every task, a page at a time: the server sends 500 by default and at most 1000, so a full page means there may be
 * more. Rows already seen (a task moved between pages) are skipped, and a page with nothing new ends the loop.
 */
export async function listTasks(client: Client, companyId: string, status?: string): Promise<TaskSummary[]> {
  const seen = new Map<string, IssueRow>()
  for (let offset = 0; ; offset += TASK_PAGE) {
    const page = await client.get<IssueRow[]>(`/api/companies/${id(companyId)}/issues`, { status, view: "index", limit: TASK_PAGE, offset })
    const before = seen.size
    for (const row of page) if (!seen.has(row.id)) seen.set(row.id, row)
    if (page.length < TASK_PAGE || seen.size === before) break
  }
  return [...seen.values()].map(toTask)
}

/** The tasks you have touched, newest activity first (the server sends at most 100), with whether each is unread. */
export async function listMine(client: Client, companyId: string): Promise<MineTask[]> {
  const body = await client.get<{ issues: (IssueRow & { isUnreadForMe?: boolean; lastActivityAt?: string | null })[] }>(`/api/companies/${id(companyId)}/inbox/mine`)
  return body.issues.map((i) => ({ ...toTask(i), unread: !!i.isUnreadForMe, lastActivityAt: i.lastActivityAt ?? String(i.updatedAt) }))
}

/** Marks a task read for the signed-in user, as opening it in the web UI does. */
export function markRead(client: Client, issueId: string) {
  return client.post(`/api/issues/${id(issueId)}/read`, {})
}

type IssueDetail = IssueRow & {
  description: string | null
  createdAt: string | Date
  project?: { name: string } | null
  goal?: { title: string } | null
  ancestors?: { identifier: string | null; title: string }[]
  blockedBy?: { identifier: string | null; title: string; status: string }[]
  documentSummaries?: WireDocument[]
  monitorNextCheckAt?: string | null
  monitorAttemptCount?: number
  monitorNotes?: string | null
  executionState?: { monitor?: { serviceName?: string | null; maxAttempts?: number | null; timeoutAt?: string | null } | null } | null
  scheduledRetry?: { status: string; scheduledRetryAt: string | null; scheduledRetryAttempt: number; scheduledRetryReason: string | null } | null
  workProducts?: { title: string; type: string; status: string; url: string | null }[]
}

type WireDocument = { key: string; title: string | null; latestRevisionNumber: number; updatedAt: string; updatedByAgentId: string | null }

const toDocument = (d: WireDocument): DocumentSummary => ({
  key: d.key,
  title: d.title || d.key,
  revision: d.latestRevisionNumber,
  updatedAt: d.updatedAt,
  agentId: d.updatedByAgentId,
})

export async function getTask(client: Client, issueId: string): Promise<TaskDetail> {
  const [i, tree] = await Promise.all([
    client.get<IssueDetail>(`/api/issues/${id(issueId)}`),
    // The pause state is a nicety: without it the task still shows.
    client.get<{ activePauseHold: { rootIssueId: string; reason?: string | null } | null }>(`/api/issues/${id(issueId)}/tree-control/state`).catch(() => null),
  ])
  const hold = tree?.activePauseHold
  const parent = i.ancestors?.[0]
  return {
    ...toTask(i),
    description: i.description,
    projectName: i.project?.name ?? null,
    goalTitle: i.goal?.title ?? null,
    parent: parent ? { identifier: parent.identifier, title: parent.title } : null,
    blockers: (i.blockedBy ?? []).map((b) => ({ identifier: b.identifier, title: b.title, status: b.status })),
    createdAt: String(i.createdAt),
    documents: (i.documentSummaries ?? []).map(toDocument),
    workProducts: (i.workProducts ?? []).map((w) => ({ title: w.title, type: w.type, status: w.status, url: w.url })),
    waiting: waitingOf(i),
    paused: hold ? { rootIssueId: hold.rootIssueId, reason: hold.reason ?? null } : null,
  }
}

type WirePreview = {
  totals: { affectedIssues: number; skippedIssues: number; activeRuns: number; queuedRuns: number; affectedAgents: number }
  warnings: { code: string; message: string }[]
}

/** What a subtree control would do to a task and everything under it. A board-only POST that changes nothing. */
export async function previewTree(client: Client, issueId: string, mode: TreeMode): Promise<TreePreview> {
  const p = await client.post<WirePreview>(`/api/issues/${id(issueId)}/tree-control/preview`, { mode })
  const t = p.totals
  return { affected: t.affectedIssues, skipped: t.skippedIssues, runningRuns: t.activeRuns, queuedRuns: t.queuedRuns, agents: t.affectedAgents, warnings: p.warnings.map((w) => w.message) }
}

/** Pauses, resumes, cancels or restores a task's subtree. Pause and cancel also stop the runs going in it. */
export function applyTree(client: Client, issueId: string, mode: TreeMode) {
  return client.post(`/api/issues/${id(issueId)}/tree-holds`, { mode })
}

function waitingOf(i: IssueDetail): Waiting | null {
  const m = i.executionState?.monitor
  if (i.monitorNextCheckAt) {
    return {
      kind: "monitor",
      at: i.monitorNextCheckAt,
      checksDone: i.monitorAttemptCount ?? 0,
      maxAttempts: m?.maxAttempts ?? null,
      service: m?.serviceName ?? null,
      notes: i.monitorNotes ?? null,
      until: m?.timeoutAt ?? null,
    }
  }
  const r = i.scheduledRetry
  if (r?.status === "scheduled_retry") return { kind: "retry", at: r.scheduledRetryAt, attempt: r.scheduledRetryAttempt, reason: r.scheduledRetryReason }
  return null
}

/** Runs the agent's scheduled monitor check now. Answers 409 with a reason when no check can start. */
export function checkMonitorNow(client: Client, issueId: string) {
  return client.post(`/api/issues/${id(issueId)}/monitor/check-now`, {})
}

/**
 * Starts a scheduled retry now. The server answers 200 either way; the outcome says whether it started ("promoted",
 * "already_promoted") or why not, in `message`.
 */
export async function retryNow(client: Client, issueId: string): Promise<void> {
  const r = await client.post<{ outcome: string; message: string }>(`/api/issues/${id(issueId)}/scheduled-retry/retry-now`, {})
  if (r.outcome !== "promoted" && r.outcome !== "already_promoted") throw new Error(`Not retried: ${r.message}`)
}

/** One document with its text, at its latest revision. */
export async function getDocument(client: Client, issueId: string, key: string): Promise<TaskDocument> {
  const d = await client.get<WireDocument & { body: string }>(`/api/issues/${id(issueId)}/documents/${id(key)}`)
  return { ...toDocument(d), body: d.body }
}

type WireRevision = { key: string; revisionNumber: number; title: string | null; body: string; changeSummary: string | null; createdByAgentId: string | null; createdAt: string }

/** Every revision of a document with its text, newest first. */
export async function getRevisions(client: Client, issueId: string, key: string): Promise<DocumentRevision[]> {
  const rows = await client.get<WireRevision[]>(`/api/issues/${id(issueId)}/documents/${id(key)}/revisions`)
  return rows
    .map((r) => ({ key: r.key, title: r.title || r.key, revision: r.revisionNumber, updatedAt: r.createdAt, agentId: r.createdByAgentId, body: r.body, summary: r.changeSummary || null }))
    .sort((a, b) => b.revision - a.revision)
}

type RunRow = { runId: string; agentId: string; status: string; createdAt: string; startedAt: string | null; finishedAt: string | null; usageJson?: { costUsd?: number } | null }

/** Comments and runs of one task, oldest first. */
export async function getThread(client: Client, issueId: string): Promise<ThreadEntry[]> {
  const [comments, runs] = await Promise.all([
    client.get<IssueComment[]>(`/api/issues/${id(issueId)}/comments`),
    client.get<RunRow[]>(`/api/issues/${id(issueId)}/runs`).catch(() => [] as RunRow[]),
  ])
  const entries: ThreadEntry[] = [
    ...comments.map((c): ThreadEntry => ({
      kind: "comment",
      id: c.id,
      at: String(c.createdAt),
      agentId: c.authorAgentId,
      userId: c.authorUserId,
      body: c.body,
    })),
    ...runs.map((r): ThreadEntry => ({
      kind: "run",
      id: r.runId,
      at: r.startedAt ?? r.createdAt,
      agentId: r.agentId,
      status: r.status,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      costUsd: typeof r.usageJson?.costUsd === "number" ? r.usageJson.costUsd : null,
    })),
  ]
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

export async function getTaskCost(client: Client, issueId: string): Promise<TaskCost> {
  const c = await client.get<{ costCents: number; runCount: number; inputTokens: number; outputTokens: number }>(`/api/issues/${id(issueId)}/cost-summary`)
  return { costUsd: c.costCents / 100, runCount: c.runCount, inputTokens: c.inputTokens, outputTokens: c.outputTokens }
}

export async function listProjects(client: Client, companyId: string): Promise<ProjectSummary[]> {
  const rows = await client.get<Project[]>(`/api/companies/${id(companyId)}/projects`)
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    description: p.description,
    leadAgentId: p.leadAgentId,
    targetDate: p.targetDate ? String(p.targetDate) : null,
    archived: !!p.archivedAt,
  }))
}

/** Posts a comment. The same clientRequestId makes a retry safe: the server creates no second comment. */
export function postComment(client: Client, issueId: string, body: string, clientRequestId: string, attachmentIds: string[] = []) {
  return client.post(`/api/issues/${id(issueId)}/comments`, { body, clientRequestId, ...(attachmentIds.length ? { attachmentIds } : {}) })
}

type WireQueue = {
  queueId: string | null
  revision: string
  targetRunId: string | null
  executionWait?: { reason: string; message: string } | null
  entries: { comment: { id: string; body: string; createdAt: string; authorAgentId: string | null; clientRequestId?: string | null } }[]
}

/** The task's held comments, or null when none are held. */
export async function getHeldComments(client: Client, issueId: string): Promise<HeldComments | null> {
  const q = await client.get<WireQueue>(`/api/issues/${id(issueId)}/queued-comments`)
  if (!q.queueId || !q.entries.length) return null
  return {
    queueId: q.queueId,
    revision: q.revision,
    targetRunId: q.targetRunId,
    reason: q.executionWait?.message ?? null,
    comments: q.entries.map(({ comment: c }) => ({ id: c.id, body: c.body, at: c.createdAt, agentId: c.authorAgentId, clientRequestId: c.clientRequestId ?? null })),
  }
}

/**
 * Sends held comments now, as the web UI's Send does: the server takes it as the user's word to start the agent,
 * also when it could not confirm the last run stopped, and stops a run still going first. A queue that changed since
 * it was read answers 409.
 */
export function sendHeldComments(client: Client, issueId: string, held: HeldComments) {
  return client.post(`/api/issues/${id(issueId)}/queued-comments/interrupt`, { queueId: held.queueId, targetRunId: held.targetRunId, revision: held.revision })
}

/**
 * Comments and reassigns in one request, as the web UI's composer does when it hands a task back: the server adds the
 * comment and wakes the new assignee. commentClientRequestId makes a retry safe, as with a plain comment.
 */
export function commentAndAssign(client: Client, issueId: string, body: string, clientRequestId: string, attachmentIds: string[], assigneeAgentId: string) {
  return client.request("PATCH", `/api/issues/${id(issueId)}`, {
    body: { comment: body, commentClientRequestId: clientRequestId, ...(attachmentIds.length ? { attachmentIds } : {}), assigneeAgentId, assigneeUserId: null },
  })
}

type AssignmentEvent = { actorType: string; actorId: string; action: string; createdAt: string; details: Record<string, unknown> | null }

/**
 * The agent a comment on a task assigned to you should hand it back to: the agent that last assigned it to you, else
 * the agent that commented last; null when the last other comment is a person's or there is none. Ported from Paperclip
 * ui/src/lib/assignees.ts (suggestedCommentAssigneeValue), agents only.
 */
export async function handBackAgent(client: Client, issueId: string, userId: string): Promise<string | null> {
  const [activity, comments] = await Promise.all([
    client.get<AssignmentEvent[]>(`/api/issues/${id(issueId)}/activity`),
    client.get<{ authorAgentId?: string | null; authorUserId?: string | null; createdAt: string }[]>(`/api/issues/${id(issueId)}/comments`),
  ])
  const handedOver = activity
    .filter((e) => {
      const d = e.details
      if (e.actorType !== "agent" || !e.actorId || !d || d.assigneeUserId !== userId) return false
      if (e.action === "issue.created" || e.action === "issue.child_created") return true
      if (e.action === "issue.reassigned") return d.changed === true && Object.hasOwn(d, "previousAssigneeUserId") && d.previousAssigneeUserId !== userId
      // Updates can resend unchanged fields; only a real assignment counts.
      const previous = d._previous as Record<string, unknown> | null | undefined
      return e.action === "issue.updated" && !!previous && typeof previous === "object" && Object.hasOwn(previous, "assigneeUserId") && previous.assigneeUserId !== userId
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
  if (handedOver) return handedOver.actorId
  // The comments route answers newest first.
  for (const c of [...comments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
    if (c.authorAgentId) return c.authorAgentId
    if (c.authorUserId && c.authorUserId !== userId) return null
  }
  return null
}

/** A new task. Without a title the server takes one from the description and generates a better one later. */
export type NewTask = {
  title?: string
  description?: string
  priority?: string
  assigneeAgentId?: string | null
  projectId?: string | null
  workMode?: "standard" | "planning" | "ask"
  private?: boolean
  /** A model for the assignee's run, instead of the agent's default. */
  model?: string | null
}
/** The task fields clipode changes; PATCH /api/issues/{id} accepts many more, and none of them are sent. */
export type TaskPatch = { title?: string; description?: string | null; status?: string; priority?: string; assigneeAgentId?: string | null; projectId?: string | null }
const PATCH_FIELDS = ["title", "description", "status", "priority", "assigneeAgentId", "projectId"]

/** Creates a task. The same idempotencyKey makes a retry return the first task instead of a second one. */
export async function createTask(client: Client, companyId: string, task: NewTask, idempotencyKey: string): Promise<TaskSummary> {
  const { model, private: isPrivate, workMode, ...fields } = task
  const body = {
    // Unset fields are left out, so the server applies its defaults (no project, unassigned).
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== "")),
    ...(workMode && workMode !== "standard" ? { workMode } : {}),
    ...(isPrivate ? { visibility: "private" } : {}),
    ...(model ? { assigneeAdapterOverrides: { adapterConfig: { model } } } : {}),
    idempotencyKey,
  }
  return toTask(await client.post<IssueRow>(`/api/companies/${id(companyId)}/issues`, body))
}

export async function updateTask(client: Client, issueId: string, patch: TaskPatch): Promise<TaskSummary> {
  const body = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && PATCH_FIELDS.includes(k)))
  return toTask(await client.request<IssueRow>("PATCH", `/api/issues/${id(issueId)}`, { body }))
}

/** Uploads one file to a task and returns the attachment's id, which a comment can then carry. */
export async function uploadAttachment(client: Client, companyId: string, issueId: string, path: string): Promise<string> {
  const form = new FormData()
  form.append("file", Bun.file(path), basename(path))
  const attachment = await client.post<{ id: string }>(`/api/companies/${id(companyId)}/issues/${id(issueId)}/attachments`, form)
  return attachment.id
}

type WireAttachment = { id: string; originalFilename: string | null; contentType: string; byteSize: number; createdAt: string; createdByAgentId: string | null }

/** The task's files, newest first as the server sends them. */
export async function listAttachments(client: Client, issueId: string): Promise<Attachment[]> {
  const rows = await client.get<WireAttachment[]>(`/api/issues/${id(issueId)}/attachments`)
  return rows.map((a) => ({ id: a.id, name: a.originalFilename || `attachment-${a.id.slice(0, 8)}`, contentType: a.contentType, size: a.byteSize, createdAt: String(a.createdAt), agentId: a.createdByAgentId }))
}

/** One attachment's bytes. */
export function downloadAttachment(client: Client, attachmentId: string) {
  return client.bytes(`/api/attachments/${id(attachmentId)}/content`)
}

type WireThread = {
  id: string
  status: "open" | "resolved"
  anchorState: string
  selectedText: string
  currentRevisionNumber: number
  createdAt: string
  comments?: { id: string; body: string; authorAgentId: string | null; authorUserId: string | null; createdAt: string }[]
}
const annotations = (issueId: string, key: string) => `/api/issues/${id(issueId)}/documents/${id(key)}/annotations`

/** Every comment thread on a document, open and resolved, with their comments, oldest first. */
export async function listAnnotations(client: Client, issueId: string, key: string): Promise<AnnotationThread[]> {
  const rows = await client.get<WireThread[]>(annotations(issueId, key), { status: "all", includeComments: true })
  return rows
    .map((t) => ({
      id: t.id,
      status: t.status,
      anchor: t.anchorState,
      quote: t.selectedText,
      revision: t.currentRevisionNumber,
      comments: (t.comments ?? []).map((c) => ({ id: c.id, body: c.body, agentId: c.authorAgentId, userId: c.authorUserId, at: String(c.createdAt) })),
      at: String(t.createdAt),
    }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map(({ at: _, ...t }) => t)
}

/** Replies in a document comment thread. It does not wake the agent. */
export function replyAnnotation(client: Client, issueId: string, key: string, threadId: string, body: string) {
  return client.post(`${annotations(issueId, key)}/${id(threadId)}/comments`, { body })
}

export function setAnnotationStatus(client: Client, issueId: string, key: string, threadId: string, status: "open" | "resolved") {
  return client.request("PATCH", `${annotations(issueId, key)}/${id(threadId)}`, { body: { status } })
}
