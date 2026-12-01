// Phase 2 writes: answering questions, deciding confirmations and approvals. Bodies as probed in the scratch company.
import type { Client } from "../client.ts"
import type { Answer } from "../model.ts"

const id = encodeURIComponent
const interaction = (issueId: string, interactionId: string, verb: string) => `/api/issues/${id(issueId)}/interactions/${id(interactionId)}/${verb}`

export function answerQuestions(client: Client, issueId: string, interactionId: string, answers: Answer[]) {
  return client.post(interaction(issueId, interactionId, "respond"), { answers })
}

/**
 * A checkbox confirmation sends the ticked option ids as `selectedOptionIds`, suggested tasks the ticked tasks as
 * `selectedClientKeys`; without them the server takes its defaults (its default boxes, or every task).
 */
export function acceptConfirmation(client: Client, issueId: string, interactionId: string, selected: Record<string, string[]> = {}) {
  return client.post(interaction(issueId, interactionId, "accept"), selected)
}

export type Verdict = { id: string; verdict: string; reason?: string }

/** Verdicts on some or all items of a verdict request; the server keeps earlier ones and ignores repeats. */
export function submitVerdicts(client: Client, issueId: string, interactionId: string, verdicts: Verdict[]) {
  return client.post(interaction(issueId, interactionId, "verdicts"), { verdicts })
}

/** Raising takes the new limit in cents, which must exceed what was spent; keeping paused leaves work stopped. */
export function resolveBudget(client: Client, companyId: string, incidentId: string, action: "raise_budget_and_resume" | "keep_paused", amount?: number, note?: string) {
  return client.post(`/api/companies/${id(companyId)}/budget-incidents/${id(incidentId)}/resolve`, {
    action,
    ...(amount !== undefined ? { amount } : {}),
    ...(note ? { decisionNote: note } : {}),
  })
}

export function decideJoin(client: Client, companyId: string, requestId: string, decision: "approve" | "reject") {
  return client.post(`/api/companies/${id(companyId)}/join-requests/${id(requestId)}/${decision}`, {})
}

/** Closes a question or confirmation unanswered; the agent is woken to carry on without it. */
export function withdrawInteraction(client: Client, issueId: string, interactionId: string, reason?: string) {
  return client.post(interaction(issueId, interactionId, "withdraw"), reason ? { reason } : {})
}

export function rejectConfirmation(client: Client, issueId: string, interactionId: string, reason?: string) {
  return client.post(interaction(issueId, interactionId, "reject"), reason ? { reason } : {})
}

/** Declines an agent's request to connect an outside service; connecting it is left to the web UI. */
export function declineConnection(client: Client, interactionId: string, reason?: string) {
  return client.post(`/api/connection-intents/${id(interactionId)}/decline`, reason ? { reason } : {})
}

export type ApprovalDecision = "approve" | "reject" | "request-revision"

export function decideApproval(client: Client, approvalId: string, decision: ApprovalDecision, note?: string) {
  return client.post(`/api/approvals/${id(approvalId)}/${decision}`, note ? { decisionNote: note } : {})
}

export type ReviewDecision = "approve" | "request_changes" | "send_back"

/** Decides a stalled review: approve marks the task done; the others return it to the assignee with the note. */
export function decideStalledReview(client: Client, issueId: string, action: ReviewDecision, note?: string) {
  return client.post(`/api/issues/${id(issueId)}/stalled-review-decision`, note ? { action, note } : { action })
}

// The inbox's other decisions (phase 3), as probed in the scratch company on 2026-11-25.

/** Decides an agent's decision. The same idempotency key replays the stored outcome; a decided one answers 409. */
export function decideDecision(client: Client, decisionId: string, optionId: string, inputValues: Record<string, string>, idempotencyKey: string) {
  const values = Object.keys(inputValues).length ? { inputValues } : {}
  return client.post(`/api/decisions/${id(decisionId)}/decide`, { optionId, ...values, idempotencyKey })
}

/** Closes a decision without running any option's effects. */
export function dismissDecision(client: Client, decisionId: string, reason?: string) {
  return client.post(`/api/decisions/${id(decisionId)}/dismiss`, reason ? { reason } : {})
}

export function commentOnApproval(client: Client, approvalId: string, body: string) {
  return client.post(`/api/approvals/${id(approvalId)}/comments`, { body })
}

export type RetryResult = { accepted: boolean; stale: boolean }

/**
 * Retries a task's failed run. The server answers 202 when it queues the retry, and 200 with accepted false when the
 * run is no longer the task's latest, or the task is closed or unassigned.
 */
export function retryTask(client: Client, issueId: string, observedRunId: string, idempotencyKey: string) {
  return client.post<RetryResult>(`/api/issues/${id(issueId)}/retry`, { idempotencyKey, observedRunId })
}

/** The web UI's ways to resolve a recovery action: the outcome and the status the task moves to. */
export const RECOVERY_OUTCOMES = [
  { outcome: "restored", status: "todo", label: "Try again: the task goes back to todo" },
  { outcome: "restored", status: "done", label: "Mark the task done" },
  { outcome: "restored", status: "in_review", label: "Send the task for review" },
  { outcome: "false_positive", status: "done", label: "False positive: the task is done" },
  { outcome: "false_positive", status: "in_review", label: "False positive: send it for review" },
] as const

export type RecoveryOutcome = (typeof RECOVERY_OUTCOMES)[number]

export function resolveRecovery(client: Client, issueId: string, actionId: string, choice: RecoveryOutcome, note?: string) {
  return client.post(`/api/issues/${id(issueId)}/recovery-actions/resolve`, {
    actionId,
    outcome: choice.outcome,
    sourceIssueStatus: choice.status,
    ...(note ? { resolutionNote: note } : {}),
  })
}
