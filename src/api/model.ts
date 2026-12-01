// Client-side shapes for the stores and screens. They hold no wire fields; src/api maps responses onto them.

export type ItemKind =
  | "question"
  | "confirmation"
  | "approval"
  | "review"
  | "decision"
  | "failed_run"
  | "agent_error"
  | "recovery"
  | "blocked"
  | "budget"
  | "join"
  | "other"

export type InboxItem = {
  id: string
  kind: ItemKind
  title: string
  /** Task identifier such as SKO-12; for a blocked task, the blocker. */
  identifier: string | null
  issueId: string | null
  agentName: string | null
  agentId: string | null
  whyNow: string
  severity: "low" | "medium" | "high" | string
  createdAt: string
  activityAt: string
  decideBy: string | null
  expiresAt: string | null
  /** An active dismissal or snooze. */
  snoozed: boolean
  snoozedUntil: string | null
  /** For kinds without a card: the summary the server wrote. */
  summary: string | null
  /** The blocked task, for blocked-task items. */
  blocked: { identifier: string | null; title: string } | null
  blockedTaskCount: number | null
  /** The subject's own id: interaction, approval or run id. */
  subjectId: string
  /** The key for dismissing or snoozing this item. */
  dismissalKey: string
  /** For a review item: no reviewer, approval or monitor is left, so it is decided in the inbox. */
  reviewStalled: boolean
  /** Server-side source kind, for kinds shown as a generic row. */
  sourceKind: string
  /** Why a recovery action exists, as the server names it ("stranded_assigned_issue", …). */
  cause: string | null
  /** For a budget alert: spend and limit in cents, and whether work is stopped (a hard stop) or only warned. */
  budget: { observed: number; limit: number; hard: boolean } | null
}

export type Question = {
  id: string
  prompt: string
  options: { id: string; label: string }[]
  multiple: boolean
  allowOther: boolean
  /** The written answer's label, when the agent named it ("Type an answer"). */
  otherLabel?: string
  required: boolean
}

/** One answer per question: the chosen option ids, and free text for "Something else". */
export type Answer = { questionId: string; optionIds: string[]; otherText?: string }

export type ItemDetail =
  /** `context`: what the agent wrote alongside the question, from the comments named in originCommentIds. */
  | { kind: "question"; questions: Question[]; context: string | null }
  /** `plan` is the plan document's text when the confirmation approves a plan. `checks` are the boxes of a checkbox confirmation, ticked from `ticked`; accepting sends the ticked ones. */
  | { kind: "confirmation"; prompt: string; detailsMarkdown: string | null; plan?: string | null; planTitle?: string | null; acceptLabel: string; rejectLabel: string; checks?: Question; ticked?: string[]; checksField?: "selectedOptionIds" | "selectedClientKeys"; rejectReason?: string | null }
  /**
   * A verdict per item (approve, reject, defer). Each item is a single-choice question whose options are the verdicts;
   * `done` holds items already decided, which the server keeps, so verdicts can be sent a few at a time.
   */
  | { kind: "verdicts"; prompt: string; detailsMarkdown: string | null; items: Question[]; reasonOn: string[]; done: { label: string; verdict: string; reason: string | null }[] }
  | { kind: "budget"; observed: number; limit: number; hard: boolean }
  | { kind: "join"; summary: string }
  /** An agent asks for an outside service (a sign-in or access grant). Only declining is done here. */
  | { kind: "connection"; summary: string; service: string }
  | { kind: "approval"; summary: string; identifier: string | null; comments: ApprovalComment[] }
  /** An agent's decision: choosing an option runs its effects (comment, create, reassign, cancel tasks). */
  | { kind: "decision"; body: string; options: DecisionOption[]; inputs: DecisionInput[] }
  | { kind: "failed_run"; error: string; runId: string }
  | { kind: "agent_error"; error: string }
  /** A stalled task a person must settle; `summary` is the next step the server suggests. */
  | { kind: "recovery"; summary: string; cause: string | null }
  | { kind: "blocked"; description: string | null; blockers: { identifier: string | null; title: string; status: string }[] }
  /** A task in review. Only a stalled review is decided here; otherwise its decision lives elsewhere (approval, reviewer). */
  | { kind: "review"; stalled: boolean; whyNow: string }
  | { kind: "other"; summary: string | null }

export type ApprovalComment = { id: string; agentId: string | null; body: string; at: string }

export type DecisionOption = {
  id: string
  label: string
  description: string | null
  /** The server's destructive style; cancelling a task tree always has it. */
  destructive: boolean
  /** What choosing it does, in words: "comment on the task", "cancel the task tree", … */
  effects: string[]
  cancelsTree: boolean
}

export type DecisionInput = { id: string; label: string; placeholder: string | null; required: boolean; maxLength: number | null }

export type AgentSummary = {
  id: string
  name: string
  role: string
  title: string | null
  status: string
  adapterType: string
  /** The configured model, when the adapter config names one. */
  model: string | null
  reportsTo: string | null
  /** The monthly budget in cents; 0 is none. */
  budgetCents: number
}

/** One agent's settings, lifetime usage, skills and instruction files, for its screen. */
export type AgentProfile = {
  capabilities: string | null
  heartbeat: { enabled: boolean; intervalSec: number | null; wakeOnDemand: boolean; maxRuns: number | null } | null
  /** Provider and billing method, as "anthropic subscription". */
  ai: string | null
  budgetCents: number
  spentCents: number
  /** Tokens and cost over the agent's life, from its runtime state. */
  usage: { input: number; output: number; cached: number; costCents: number } | null
  lastError: string | null
  /** The skills the agent is set to use. */
  skills: string[]
  /** Instruction file paths, the entry file (AGENTS.md) first. */
  files: string[]
}

export type InstructionFile = { path: string; content: string; markdown: boolean }

export type LiveRunSummary = {
  id: string
  agentId: string
  agentName: string
  issueId: string | null
  status: string
  startedAt: string | null
  createdAt: string
}

export type TaskSummary = {
  id: string
  identifier: string | null
  title: string
  status: string
  priority: string
  assigneeAgentId: string | null
  assigneeUserId: string | null
  parentId: string | null
  projectId: string | null
  updatedAt: string
}

/** A task you have touched, from the web UI's Mine inbox: unread when someone else wrote since you last read it. */
export type MineTask = TaskSummary & { unread: boolean; lastActivityAt: string }

export type TaskDetail = TaskSummary & {
  description: string | null
  projectName: string | null
  goalTitle: string | null
  parent: { identifier: string | null; title: string } | null
  blockers: { identifier: string | null; title: string; status: string }[]
  createdAt: string
  /** Documents on the task (a plan, a spec, a price list), without their text. */
  documents: DocumentSummary[]
  /** What the work produced: pull requests, branches, previews, files. */
  workProducts: { title: string; type: string; status: string; url: string | null }[]
  /** A scheduled wake-up: the agent's monitor of something outside Paperclip, or a retry after a failed run. */
  waiting: Waiting | null
  /** A subtree pause holding this task, set on it or on an ancestor (`rootIssueId`). */
  paused: { rootIssueId: string; reason: string | null } | null
}

export type TreeMode = "pause" | "resume" | "cancel" | "restore"

/** What a subtree pause, resume, cancel or restore would do, from the server's preview. */
export type TreePreview = { affected: number; skipped: number; runningRuns: number; queuedRuns: number; agents: number; warnings: string[] }

export type Waiting =
  | { kind: "monitor"; at: string; checksDone: number; maxAttempts: number | null; service: string | null; notes: string | null; until: string | null }
  | { kind: "retry"; at: string | null; attempt: number; reason: string | null }

/**
 * Comments the server keeps from the agent for now: until the current run ends, or, with a `reason`, until Paperclip
 * can start new work on the task (it could not confirm the last run stopped, for example).
 */
export type HeldComments = {
  queueId: string
  revision: string
  /** The run still going that the comments wait for; null when nothing is running. */
  targetRunId: string | null
  reason: string | null
  comments: { id: string; body: string; at: string; agentId: string | null; clientRequestId: string | null }[]
}

export type DocumentSummary = { key: string; title: string; revision: number; updatedAt: string; agentId: string | null }

export type TaskDocument = DocumentSummary & { body: string }

/** One revision of a document, with the agent's note on what changed. */
export type DocumentRevision = TaskDocument & { summary: string | null }

export type ThreadEntry =
  | { kind: "comment"; id: string; at: string; agentId: string | null; userId: string | null; body: string }
  | { kind: "run"; id: string; at: string; agentId: string; status: string; startedAt: string | null; finishedAt: string | null; costUsd: number | null }

export type TaskCost = { costUsd: number; runCount: number; inputTokens: number; outputTokens: number }

export type ProjectSummary = {
  id: string
  name: string
  /** "backlog", "planned", "in_progress", "completed" or "cancelled". */
  status: string
  description: string | null
  leadAgentId: string | null
  targetDate: string | null
  archived: boolean
}

/** One company search hit. A task hit also stands for a match in its comments, documents or files. */
export type SearchResult = {
  type: "task" | "agent" | "project"
  /** The task, agent or project to open. */
  id: string
  title: string
  identifier: string | null
  /** Where the match is: "Title", "Comment", a document's title, and so on. */
  where: string | null
  /** Text around the first match, for matches outside the title. */
  excerpt: string | null
}

export type RoutineSummary = {
  id: string
  title: string
  /** "active" or "paused". */
  status: string
  assigneeAgentId: string | null
  projectId: string | null
  /** The first trigger's label or cron expression, and how many more triggers there are. */
  schedule: string | null
  moreTriggers: number
  timezone: string | null
  /** The soonest next run of an enabled trigger. */
  nextRunAt: string | null
  lastRun: { at: string; status: string; taskId: string | null; identifier: string | null } | null
  /** The open task of a run still in progress. */
  activeTask: { id: string; identifier: string | null } | null
  concurrency: string
}

export type RoutineTrigger = {
  id: string
  /** "schedule", "webhook" or "api"; clipode edits schedules and only names, switches and deletes the others. */
  kind: string
  label: string
  enabled: boolean
  nextRunAt: string | null
  timezone: string | null
  cronExpression: string | null
}

export type RoutineDetail = RoutineSummary & {
  description: string | null
  triggers: RoutineTrigger[]
  /** The revision an edit is based on; the server refuses an edit when someone else changed the routine since. */
  revisionId: string | null
  /** What happens to runs missed while the server was down: "skip_missed", "enqueue_missed_with_cap", … */
  catchUp: string
}

/** The fields clipode edits on a routine, as the task dialog collects them. */
export type RoutineFields = { title: string; description: string | null; projectId: string | null; assigneeAgentId: string | null }

/** A schedule as the server takes it: a five-field cron line in a time zone, with a label people read. */
export type Schedule = { cronExpression: string; timezone: string; label: string }

/** One run of a routine: the task it created, or why it made none ("coalesced" into a run still going, "skipped", "failed"). */
export type RoutineRun = { id: string; status: string; source: string; at: string; taskId: string | null; identifier: string | null; failure: string | null }

/** One line of company activity, already worded; names of agents are looked up by the screen. */
export type ActivityEntry = {
  id: string
  at: string
  actor: { type: "agent" | "user" | "system" | "plugin"; id: string }
  /** "commented on", "changed status from todo to done on", … */
  verb: string
  /** What the entry is about, as the details name it: a task identifier and title, or a name. */
  subject: string | null
  /** What enter opens. */
  target: { kind: "task" | "agent" | "run"; id: string; agentId?: string } | null
  /** Bookkeeping (leases, costs, read marks) the web UI hides by default. */
  minor: boolean
  action: string
  /** The run that did it, when an agent did it during a run. */
  runId: string | null
}

/** What the audit feed is narrowed to: an agent's actions, one run's, or a kind of action (an action prefix). */
export type AuditFilter = { agentId?: string; runId?: string; action?: string }

/** Tokens and spend for one row of the cost report; runs are the server's cost events, one per run. */
export type Usage = { runs: number | null; input: number; cached: number; output: number; cents: number }

export type CostReport = {
  total: Usage & { budgetCents: number; budgetUsedPercent: number; pendingRuns: number; pricingComplete: boolean; subscriptionOnly: boolean }
  byAgent: (Usage & { agentId: string | null; name: string })[]
  byModel: (Usage & { provider: string; model: string; billing: string })[]
  byProject: (Usage & { projectId: string | null; name: string | null })[]
  /** Rolling windows, such as 5h, 24h and 7d. */
  windows: (Usage & { provider: string; window: string })[]
  quotas: { provider: string; account: string | null; error: string | null; windows: { label: string; usedPercent: number | null; resetsAt: string | null; value: string | null }[] }[]
  budgets: { policies: number; incidents: number; pausedAgents: number; pausedProjects: number }
}

export type CompanySummary = { id: string; name: string; prefix: string | null }

export type RunDetail = {
  id: string
  status: string
  agentId: string
  issueId: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  error: string | null
  costUsd: number | null
  inputTokens: number | null
  outputTokens: number | null
}

/** A resolved question, confirmation, decision or approval, for the Decided screen. */
export type DecidedEntry = {
  id: string
  kind: "approval" | "interaction" | "decision" | "other"
  /** What was decided: the interaction's or decision's title, or the approval's. */
  title: string
  /** The result in words ("Approved", the chosen option, "Answers recorded"). */
  result: string
  outcome: string
  at: string
  by: { type: "user" | "agent"; id: string } | null
  issueId: string | null
  identifier: string | null
  note: string | null
}

/** A file an agent produced: a task's document, or an image, text or other file recorded as a work product. */
/** A comment thread on a passage of a task document, as the web UI's document comments. */
export type AnnotationThread = {
  id: string
  status: "open" | "resolved"
  /** Whether the passage is still in the document: "active", "stale" (moved or changed) or "orphaned" (gone). */
  anchor: string
  quote: string
  revision: number
  comments: { id: string; body: string; agentId: string | null; userId: string | null; at: string }[]
}

/** A file on a task: uploaded by you or produced by an agent. */
export type Attachment = { id: string; name: string; contentType: string; size: number; createdAt: string; agentId: string | null }

export type Artifact = {
  id: string
  kind: "document" | "image" | "text" | "video" | "file"
  title: string
  preview: string | null
  contentType: string | null
  /** The document's key, for a document; it opens on the document screen. */
  documentKey: string | null
  /** The task attachment holding a file artifact, for downloading it. */
  attachmentId: string | null
  issue: { id: string; identifier: string | null; title: string } | null
  agentId: string | null
  updatedAt: string
}

/** An agent's complaint or suggestion about its work, filed from a run. */
export type CommentaryEntry = {
  id: string
  kind: string
  /** The start of the text; the whole of it is read when the entry is opened. */
  preview: string
  at: string
  agentId: string
  agentName: string
  runId: string
  task: { id: string; identifier: string | null; title: string } | null
}

/** The web UI's dashboard cards: agents, tasks, this month's spend and approvals waiting. */
export type DashboardSummary = {
  agents: { active: number; running: number; paused: number; error: number }
  tasks: { open: number; inProgress: number; blocked: number }
  monthSpendCents: number
  monthBudgetCents: number
  pendingApprovals: number
}

/** A run for the dashboard's agent rows: going now, or finished recently. */
export type RecentRun = LiveRunSummary & { finishedAt: string | null }
