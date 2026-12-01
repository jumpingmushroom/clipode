// The attention feed (the inbox) and the extra request each kind of item needs when it is opened.
import type { Approval, AttentionFeed, AttentionItem, Issue } from "@paperclipai/shared"
import type { Client } from "../client.ts"
import type { ApprovalComment, DecisionInput, DecisionOption, InboxItem, ItemDetail, ItemKind, Question } from "../model.ts"

const id = encodeURIComponent

export type InboxFeed = { items: InboxItem[]; totalCount: number }

/** Loads the whole feed at once, dismissed and snoozed items included (the server drops them otherwise). */
export async function getInbox(client: Client, companyId: string, sort: "activity" | "decide"): Promise<InboxFeed> {
  const feed = await client.get<AttentionFeed>(`/api/companies/${id(companyId)}/attention`, { all: true, includeDismissed: true, sort })
  return { items: feed.items.map(toInboxItem), totalCount: feed.totalCount }
}

const SOURCE_KINDS: Record<string, ItemKind> = {
  review: "review",
  decision: "decision",
  agent_error_alert: "agent_error",
  recovery_action: "recovery",
  budget_alert: "budget",
  join_request: "join",
}

function kindOf(item: AttentionItem): ItemKind {
  if (SOURCE_KINDS[item.sourceKind]) return SOURCE_KINDS[item.sourceKind]!
  switch (item.detail?.kind) {
    case "questions":
    case "item_verdicts":
      return "question"
    case "confirmation":
    case "checkbox_confirmation":
    case "plan_approval":
    case "suggested_tasks":
      return "confirmation"
    case "approval":
      return "approval"
    case "failed_run":
      return "failed_run"
    case "blocker":
      return "blocked"
  }
  return "other"
}

export function toInboxItem(item: AttentionItem): InboxItem {
  const kind = kindOf(item)
  const meta = (item.subject.metadata ?? {}) as Record<string, unknown>
  const detail = item.detail as Record<string, unknown> | null
  const str = (v: unknown) => (typeof v === "string" ? v : null)
  const num = (v: unknown) => (typeof v === "number" ? v : 0)
  // A blocked-task item's subject is the stalled blocker; the task it holds up is relatedIssue.
  const blocked = kind === "blocked" && item.relatedIssue ? { identifier: item.relatedIssue.identifier, title: item.relatedIssue.title ?? "" } : null
  return {
    id: item.id,
    kind,
    title: item.subject.title ?? item.whyNow,
    identifier: item.subject.identifier ?? item.relatedIssue?.identifier ?? null,
    // An issue subject is the task itself (reviews, generic rows); a blocked item's task is the one it holds up.
    issueId:
      kind === "blocked"
        ? (item.relatedIssue?.id ?? null)
        : (str(meta.issueId) ?? (item.subject.kind === "issue" ? item.subject.id : (item.relatedIssue?.id ?? null))),
    agentName: item.originAgentName ?? str(detail?.agentName),
    agentId:
      kind === "agent_error"
        ? item.subject.id
        : (str(meta.createdByAgentId) ?? str(meta.assigneeAgentId) ?? str(meta.requestedByAgentId) ?? str(meta.originAgentId) ?? str(meta.agentId)),
    whyNow: item.whyNow,
    severity: item.severity,
    createdAt: item.createdAt,
    activityAt: item.activityAt,
    decideBy: item.decideBy,
    expiresAt: item.expiresAt,
    snoozed: item.dismissal?.isActive === true,
    snoozedUntil: item.dismissal?.snoozedUntil ?? item.snoozedUntil,
    summary:
      kind === "failed_run" || kind === "agent_error"
        ? (str(meta.error) ?? str(meta.errorReason) ?? str(detail?.failureReasonExcerpt))
        : kind === "join"
          ? [meta.requestType === "agent" ? "An agent asks to join the company" : "A person asks to join the company", str(meta.adapterType) && `(adapter ${meta.adapterType})`].filter(Boolean).join(" ")
          : (str(detail?.summaryExcerpt) ?? str(detail?.promptExcerpt) ?? str(detail?.firstQuestionText)),
    blocked,
    blockedTaskCount: typeof detail?.blockedTaskCount === "number" ? detail.blockedTaskCount : null,
    subjectId: item.subject.id,
    dismissalKey: item.dismissalKey,
    reviewStalled: meta.reviewAttentionState === "stalled",
    sourceKind: item.sourceKind,
    cause: str(meta.cause),
    budget: kind === "budget" ? { observed: num(meta.amountObserved), limit: num(meta.amountLimit), hard: meta.thresholdType === "hard" } : null,
  }
}

type Interaction = { id: string; kind: string; payload: Record<string, unknown>; originCommentIds?: string[]; sourceRunId?: string | null }
type VerdictItemPayload = { id: string; label: string; description?: string | null; previewMarkdown?: string | null; href?: string | null; attachmentId?: string | null; target?: Target & { attachmentId?: string } | null }
type VerdictResult = { id: string; verdict: string; reason?: string }
type QuestionPayload = { id?: string; prompt?: string; helpText?: string | null; selectionMode?: string; allowOther?: boolean; required?: boolean; options?: { id?: string; label?: string; description?: string | null; freeText?: boolean }[] }

/** Every interaction on a task. One request serves all inbox items on that task, so the store caches it. */
export function getInteractions(client: Client, issueId: string): Promise<Interaction[]> {
  return client.get<Interaction[]>(`/api/issues/${id(issueId)}/interactions`)
}

/**
 * What the agent wrote alongside a question, as one Markdown text, or null. Agents do not always link it: the comments
 * named in originCommentIds come first; without any, the comments written by the same run that asked the question.
 */
export async function questionContext(client: Client, issueId: string, interaction: Interaction | undefined): Promise<string | null> {
  if (!interaction) return null
  const linked = interaction.originCommentIds ?? []
  if (!linked.length && !interaction.sourceRunId) return null
  const comments = await client.get<{ id: string; body: string; createdByRunId?: string | null }[]>(`/api/issues/${id(issueId)}/comments`)
  const chosen = linked.length
    ? linked.map((cid) => comments.find((c) => c.id === cid)).filter((c) => !!c)
    : comments.filter((c) => c.createdByRunId === interaction.sourceRunId)
  const bodies = chosen.map((c) => c!.body).filter(Boolean)
  return bodies.length ? bodies.join("\n\n") : null
}

export function questionDetail(interaction: Interaction | undefined, context: string | null = null): ItemDetail {
  const questions = (interaction?.payload.questions ?? []) as QuestionPayload[]
  // The question set names the written answer ("Describe it instead") where the questions do not.
  const set = ((interaction?.payload.questionSet as { questions?: { id: string; customAnswer?: { label?: string } }[] } | undefined)?.questions ?? [])
  return {
    kind: "question",
    context,
    questions: questions.map(
      (q, i): Question => {
        // A free-text option is the written answer, not a choice: picking it alone would send no text (SKO-383).
        const text = (q.options ?? []).find((o) => o.freeText)
        const otherLabel = text?.label ?? set.find((x) => x.id === q.id)?.customAnswer?.label
        return {
          id: q.id ?? String(i),
          prompt: [q.prompt ?? "", q.helpText].filter(Boolean).join("\n\n"),
          options: (q.options ?? []).filter((o) => o.label && !o.freeText).map((o, j) => ({ id: o.id ?? String(j), label: o.description ? `${o.label}: ${o.description}` : o.label! })),
          multiple: q.selectionMode === "multi",
          allowOther: q.allowOther === true || !!text,
          ...(otherLabel ? { otherLabel } : {}),
          required: q.required !== false,
        }
      },
    ),
  }
}

type Target = { type?: string; key?: string; issueId?: string | null; label?: string | null; href?: string | null }

/** The document a confirmation asks about (a plan, or any other document of a task), or null. */
export function docTarget(interaction: Interaction | undefined): { key: string; issueId: string | null } | null {
  const t = interaction?.payload.target as Target | null | undefined
  return t?.type === "issue_document" && t.key ? { key: t.key, issueId: t.issueId ?? null } : null
}

/** What a request points at besides its text: a link, or a file on the task. Markdown lines, or none. */
function pointers(t: { href?: string | null; label?: string | null; attachmentId?: string | null; type?: string } | null | undefined): string[] {
  if (!t) return []
  const label = t.label || "Link"
  return [
    // A root-relative href is a web UI page, which a terminal cannot open; only full links are shown as links.
    t.href && /^https?:\/\//i.test(t.href) ? `[${label}](${t.href})` : null,
    t.attachmentId || t.type === "issue_attachment" ? `A file on the task${t.label ? `, ${t.label}` : ""}: open the task with \`o\` and download it with \`D\`.` : null,
  ].filter((x): x is string => !!x)
}

const VERDICT_LABELS: Record<string, string> = { approve: "Approve", reject: "Reject", defer: "Defer" }

export function verdictsDetail(interaction: Interaction): ItemDetail {
  const p = interaction.payload as { prompt?: string; detailsMarkdown?: string | null; items?: VerdictItemPayload[]; verdicts?: string[]; requireReasonOn?: string[] }
  const verdicts = p.verdicts ?? ["approve", "reject"]
  const reasonOn = p.requireReasonOn ?? ["reject"]
  const done = ((interaction as { result?: { items?: VerdictResult[] } | null }).result?.items ?? []) as VerdictResult[]
  const items = p.items ?? []
  return {
    kind: "verdicts",
    prompt: p.prompt ?? "",
    detailsMarkdown: p.detailsMarkdown ?? null,
    reasonOn,
    items: items
      .filter((it) => !done.some((d) => d.id === it.id))
      .map((it) => ({
        id: it.id,
        prompt: [`**${it.label}**`, it.description, it.previewMarkdown, ...pointers({ ...(it.target ?? {}), href: it.href ?? it.target?.href, attachmentId: it.attachmentId })].filter(Boolean).join("\n\n"),
        options: verdicts.map((v) => ({ id: v, label: `${VERDICT_LABELS[v] ?? v}${reasonOn.includes(v) ? ", with a reason" : ""}` })),
        multiple: false,
        allowOther: false,
        required: false,
      })),
    done: done.map((d) => ({ label: items.find((it) => it.id === d.id)?.label ?? d.id, verdict: VERDICT_LABELS[d.verdict] ?? d.verdict, reason: d.reason ?? null })),
  }
}

type SuggestedTask = { clientKey: string; title: string; description?: string | null }

/** Suggested tasks as a checkbox confirmation: one box per task, all ticked, and accepting creates the ticked ones. */
function suggestedTasksDetail(interaction: Interaction): ItemDetail {
  const tasks = (interaction.payload.tasks ?? []) as SuggestedTask[]
  const described = tasks.filter((t) => t.description)
  return {
    kind: "confirmation",
    prompt: `The agent suggests ${tasks.length === 1 ? "a task" : `${tasks.length} tasks`}. Tick the ones to create.`,
    detailsMarkdown: described.length ? described.map((t) => `**${t.title}**\n\n${t.description}`).join("\n\n") : null,
    acceptLabel: "Create the ticked tasks",
    rejectLabel: "Reject the suggestions",
    checks: { id: "checks", prompt: "", options: tasks.map((t) => ({ id: t.clientKey, label: t.title })), multiple: true, allowOther: false, required: false },
    ticked: tasks.map((t) => t.clientKey),
    checksField: "selectedClientKeys",
  }
}

export function confirmationDetail(interaction: Interaction | undefined, fallbackPrompt: string | null, plan: string | null = null, planTitle: string | null = null): ItemDetail {
  if (interaction?.kind === "suggest_tasks") return suggestedTasksDetail(interaction)
  const p = (interaction?.payload ?? {}) as Record<string, unknown>
  const s = (v: unknown, d: string) => (typeof v === "string" && v ? v : d)
  const options = Array.isArray(p.options) ? (p.options as { id?: string; label?: string; description?: string }[]).filter((o) => o.id && o.label) : null
  // Governed actions: a secret binding carries the agent's reason, a tool action its risk.
  const secret = p.secretProposal as { justification?: string } | undefined
  const tool = p.toolAction as { risk?: string } | undefined
  const details = [
    tool?.risk === "destructive" && "**This tool action is destructive.**",
    typeof p.detailsMarkdown === "string" && p.detailsMarkdown,
    secret?.justification && `**Why the agent asks:** ${secret.justification}`,
    ...pointers(p.target as Target | null),
  ].filter(Boolean)
  return {
    kind: "confirmation",
    prompt: s(p.prompt, fallbackPrompt ?? ""),
    detailsMarkdown: details.length ? details.join("\n\n") : null,
    plan,
    planTitle,
    acceptLabel: s(p.acceptLabel, "Accept"),
    rejectLabel: s(p.rejectLabel, "Reject"),
    // The server refuses a rejection without a reason when the request says so.
    rejectReason: p.rejectRequiresReason === true ? s(p.rejectReasonLabel, "Why?") : null,
    ...(options && {
      checks: {
        id: "checks",
        prompt: "",
        options: options.map((o) => ({ id: o.id!, label: o.description ? `${o.label}: ${o.description}` : o.label! })),
        multiple: true,
        allowOther: false,
        required: false,
      },
      ticked: Array.isArray(p.defaultSelectedOptionIds) ? (p.defaultSelectedOptionIds as string[]) : [],
      checksField: "selectedOptionIds" as const,
    }),
  }
}

/** An agent's request to connect an outside service, from its interaction's payload. */
export function connectionDetail(interaction: Interaction): ItemDetail {
  const p = interaction.payload as { serviceName?: string; requestingAgentName?: string; accessRequest?: { connectionName?: string; tools?: { toolName: string }[] } }
  const service = p.serviceName ?? "an outside service"
  const tools = p.accessRequest?.tools?.map((t) => t.toolName) ?? []
  const summary = p.accessRequest
    ? `${p.requestingAgentName ?? "An agent"} asks for access to ${p.accessRequest.connectionName ?? service}${tools.length ? ` (${tools.join(", ")})` : ""}.`
    : `${p.requestingAgentName ?? "An agent"} needs ${service} connected to continue.`
  return { kind: "connection", summary, service }
}

type WireApprovalComment = { id: string; authorAgentId: string | null; body: string; createdAt: string }

export async function approvalDetail(client: Client, approvalId: string): Promise<ItemDetail> {
  const [approval, issues, comments] = await Promise.all([
    client.get<Approval>(`/api/approvals/${id(approvalId)}`),
    client.get<Pick<Issue, "identifier">[]>(`/api/approvals/${id(approvalId)}/issues`).catch(() => []),
    // The discussion is a nicety: without it the approval still shows.
    client.get<WireApprovalComment[]>(`/api/approvals/${id(approvalId)}/comments`).catch(() => []),
  ])
  return {
    kind: "approval",
    summary: approvalText(approval.payload ?? {}) || approval.type,
    identifier: issues[0]?.identifier ?? null,
    comments: comments.map((c): ApprovalComment => ({ id: c.id, agentId: c.authorAgentId, body: c.body, at: c.createdAt })),
  }
}

/** Payload fields shown first, in this order, as the web UI does; every other field follows as the agent wrote it. */
const LEAD: [string, string | null][] = [
  ["title", null],
  ["summary", null],
  ["description", null],
  ["body", null],
  ["recommendedAction", "Recommended action"],
  ["nextActionOnApproval", "On approval"],
  ["risks", "Risks"],
  ["proposedComment", "Proposed comment"],
]
// Fields that hold scripts, commands, diffs and files show as code, so nothing in them is reflowed.
const CODE = /script|command|diff|yaml|json|sql|code|call|file|content|template|wrapper|text$/i

const words = (key: string) => {
  const w = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase()
  return w.charAt(0).toUpperCase() + w.slice(1)
}
const fence = (text: string) => {
  const ticks = text.includes("```") ? "````" : "```"
  return `${ticks}\n${text}\n${ticks}`
}

/** One payload value as Markdown, or null when there is nothing to show. */
function payloadValue(key: string, v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null
  if (typeof v === "string") return v.includes("\n") && CODE.test(key) ? fence(v) : CODE.test(key) && !v.includes(" ") ? `\`${v}\`` : v
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v.length ? v.map((x) => `- ${x}`).join("\n") : null
  return fence(JSON.stringify(v, null, 2))
}

/**
 * Everything an approval's payload holds, as Markdown. Agents put the substance in fields of their own (a script, its
 * rollback, the exact commands, a diff), and approving without seeing them would be approving blind, so every field is
 * shown: the web UI's known fields first, then the rest in the agent's order. Exported for tests.
 */
export function approvalText(payload: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [key, title] of LEAD) {
    const value = payloadValue(key, payload[key])
    if (value) parts.push(title ? `**${title}**\n\n${value}` : value)
  }
  for (const [key, v] of Object.entries(payload)) {
    if (LEAD.some(([k]) => k === key)) continue
    const value = payloadValue(key, v)
    if (!value) continue
    const short = !value.includes("\n") && value.length < 80
    parts.push(short ? `**${words(key)}:** ${value}` : `**${words(key)}**\n\n${value}`)
  }
  return parts.join("\n\n")
}

type WireDecision = {
  body: string
  options: { id: string; label: string; description?: string | null; style?: string; effects?: { type: string }[] }[]
  inputs: { id: string; label: string; placeholder?: string | null; required?: boolean; maxLength?: number | null }[] | null
}

const EFFECTS: Record<string, string> = {
  comment_on_issue: "comments on a task",
  create_issue: "creates a task",
  update_issue_status: "changes a task's status",
  assign_issue: "assigns a task",
  cancel_issue_tree: "cancels a task and its subtasks",
  resolve_blocker: "resolves a blocker",
}

export async function decisionDetail(client: Client, decisionId: string): Promise<ItemDetail> {
  const d = await client.get<WireDecision>(`/api/decisions/${id(decisionId)}`)
  return {
    kind: "decision",
    body: d.body,
    options: d.options.map((o): DecisionOption => {
      const types = (o.effects ?? []).map((e) => e.type)
      return {
        id: o.id,
        label: o.label,
        description: o.description ?? null,
        destructive: o.style === "destructive",
        effects: types.map((t) => EFFECTS[t] ?? t.replace(/_/g, " ")),
        cancelsTree: types.includes("cancel_issue_tree"),
      }
    }),
    inputs: (d.inputs ?? []).map((i): DecisionInput => ({ id: i.id, label: i.label, placeholder: i.placeholder ?? null, required: i.required === true, maxLength: i.maxLength ?? null })),
  }
}

export async function blockedDetail(client: Client, issueId: string): Promise<ItemDetail> {
  const issue = await client.get<Issue & { blockedBy?: { identifier: string | null; title: string; status: string }[] }>(
    `/api/issues/${id(issueId)}`,
  )
  return {
    kind: "blocked",
    description: issue.description,
    blockers: (issue.blockedBy ?? []).map((b) => ({ identifier: b.identifier, title: b.title, status: b.status })),
  }
}

// Dismiss, snooze and restore: phase 2 writes, as probed in the scratch company.
const dismissals = (companyId: string) => `/api/companies/${id(companyId)}/inbox-dismissals`

export function dismissItem(client: Client, companyId: string, itemKey: string) {
  return client.post(dismissals(companyId), { itemKey, kind: "dismiss" })
}

export function snoozeItem(client: Client, companyId: string, itemKey: string, until: Date) {
  return client.post(dismissals(companyId), { itemKey, kind: "snooze", snoozedUntil: until.toISOString() })
}

/** Undoes a dismissal or snooze. The server answers 204 with no body. */
export function restoreItem(client: Client, companyId: string, itemKey: string) {
  return client.delete(`${dismissals(companyId)}/${id(itemKey)}`)
}
