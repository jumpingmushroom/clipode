import { expect, test } from "bun:test"
import { confirmationDetail, connectionDetail, docTarget, toInboxItem, verdictsDetail } from "../../src/api/endpoints/attention.ts"

const interaction = (payload: Record<string, unknown>) => ({ id: "i", kind: "request_checkbox_confirmation", payload })

test("a checkbox confirmation carries its boxes, with descriptions, and the ticked defaults", () => {
  const d = confirmationDetail(
    interaction({
      prompt: "Tick what is done.",
      acceptLabel: "Save",
      options: [{ id: "a", label: "Alarm tested" }, { id: "b", label: "Label read", description: "Put the year in a comment" }, { label: "no id" }],
      defaultSelectedOptionIds: ["a"],
    }),
    null,
  )
  if (d.kind !== "confirmation") throw new Error(d.kind)
  expect(d.checks?.options).toEqual([{ id: "a", label: "Alarm tested" }, { id: "b", label: "Label read: Put the year in a comment" }])
  expect(d.checks?.multiple).toBe(true)
  expect(d.ticked).toEqual(["a"])
  expect(d.acceptLabel).toBe("Save")
})

test("a plain confirmation has no boxes", () => {
  const d = confirmationDetail(interaction({ prompt: "Sure?" }), null)
  expect(d.kind === "confirmation" && d.checks).toBeUndefined()
})

test("a confirmation targeting the plan document is a plan approval", () => {
  const target = (t: unknown) => ({ id: "i", kind: "request_confirmation", payload: { prompt: "Approve?", target: t } })
  expect(docTarget(target({ type: "issue_document", key: "plan", revisionId: "r" }))).toEqual({ key: "plan", issueId: null })
  // Any document of a task, not only the plan (seen on checkbox confirmations, 2026-12-01).
  expect(docTarget(target({ type: "issue_document", key: "notes", issueId: "t2", revisionId: "r" }))).toEqual({ key: "notes", issueId: "t2" })
  expect(docTarget(target({ type: "custom", key: "x" }))).toBeNull()
  expect(docTarget(target(null))).toBeNull()
  const d = confirmationDetail(target({ type: "issue_document", key: "plan" }), null, "# Plan")
  expect(d.kind === "confirmation" && d.plan).toBe("# Plan")
})

test("suggested tasks are a checkbox confirmation over the tasks, all ticked, sent as client keys", () => {
  const d = confirmationDetail(
    { id: "i", kind: "suggest_tasks", payload: { version: 1, tasks: [{ clientKey: "a", title: "Fix the door" }, { clientKey: "b", title: "Paint", description: "Two coats" }] } },
    null,
  )
  if (d.kind !== "confirmation") throw new Error(d.kind)
  expect(d.checks?.options.map((o) => o.id)).toEqual(["a", "b"])
  expect(d.ticked).toEqual(["a", "b"])
  expect(d.checksField).toBe("selectedClientKeys")
  expect(d.detailsMarkdown).toBe("**Paint**\n\nTwo coats")
})

test("item verdicts: one single-choice question per open item, decided ones kept apart", () => {
  const d = verdictsDetail({
    id: "i",
    kind: "request_item_verdicts",
    payload: { prompt: "Review these", items: [{ id: "x", label: "First", description: "d" }, { id: "y", label: "Second" }], verdicts: ["approve", "reject", "defer"], requireReasonOn: ["reject"] },
    result: { items: [{ id: "y", verdict: "approve" }] },
  } as Parameters<typeof verdictsDetail>[0])
  if (d.kind !== "verdicts") throw new Error(d.kind)
  expect(d.items.map((q) => q.id)).toEqual(["x"])
  expect(d.items[0]!.options.map((o) => o.label)).toEqual(["Approve", "Reject, with a reason", "Defer"])
  expect(d.items[0]!.multiple).toBe(false)
  expect(d.done).toEqual([{ label: "Second", verdict: "Approve", reason: null }])
})

test("budget alerts and join requests get their own kinds", () => {
  const base = { id: "a", dismissalKey: "k", whyNow: "w", severity: "high", createdAt: "", activityAt: "", decideBy: null, expiresAt: null, detail: null, relatedIssue: null }
  const budget = toInboxItem({ ...base, sourceKind: "budget_alert", subject: { kind: "budget_incident", id: "b", title: "Co budget hard stop", identifier: null, metadata: { amountObserved: 1200, amountLimit: 1000, thresholdType: "hard" } } } as never)
  expect(budget.kind).toBe("budget")
  expect(budget.budget).toEqual({ observed: 1200, limit: 1000, hard: true })
  const join = toInboxItem({ ...base, sourceKind: "join_request", subject: { kind: "join_request", id: "j", title: "x", identifier: null, metadata: { requestType: "agent", adapterType: "claude_local" } } } as never)
  expect(join.kind).toBe("join")
  expect(join.summary).toBe("An agent asks to join the company (adapter claude_local)")
})

test("a secret binding needs a reason to reject, and shows why the agent asks", () => {
  const d = confirmationDetail(
    { id: "i", kind: "request_confirmation", payload: { prompt: "Bind secret?", rejectRequiresReason: true, rejectReasonLabel: "Why not?", secretProposal: { justification: "Needs the API key" } } },
    null,
  )
  if (d.kind !== "confirmation") throw new Error(d.kind)
  expect(d.rejectReason).toBe("Why not?")
  expect(d.detailsMarkdown).toBe("**Why the agent asks:** Needs the API key")
  expect(confirmationDetail(interaction({ prompt: "Sure?" }), null)).toMatchObject({ rejectReason: null })
})

test("a destructive tool action says so above its details", () => {
  const d = confirmationDetail({ id: "i", kind: "request_confirmation", payload: { prompt: "Approve?", detailsMarkdown: "Deletes a repo", toolAction: { risk: "destructive" } } }, null)
  expect(d.kind === "confirmation" && d.detailsMarkdown).toBe("**This tool action is destructive.**\n\nDeletes a repo")
})

test("a connection request names the service, and the access asked for", () => {
  const ask = (extra: Record<string, unknown>) => ({ id: "i", kind: "connection_intent", payload: { serviceName: "GitHub", requestingAgentName: "Ada", ...extra } })
  expect(connectionDetail(ask({}))).toEqual({ kind: "connection", summary: "Ada needs GitHub connected to continue.", service: "GitHub" })
  expect(connectionDetail(ask({ accessRequest: { connectionName: "Work GitHub", tools: [{ toolName: "create_issue" }] } }))).toMatchObject({
    summary: "Ada asks for access to Work GitHub (create_issue).",
  })
})

test("a free-text option is the written answer: no option is sent, only the text (SKO-383)", async () => {
  const { questionDetail } = await import("../../src/api/endpoints/attention.ts")
  const { choicesFor, toAnswers, writeOther, missing } = await import("../../src/screens/answer.ts")
  const d = questionDetail({
    id: "i",
    kind: "ask_user_questions",
    payload: { questions: [{ id: "heartbeat", prompt: "Did it ping?", selectionMode: "single", required: true, allowOther: true, options: [{ id: "paperclip_text_answer", label: "Type an answer", freeText: true }] }] },
  })
  if (d.kind !== "question") throw new Error(d.kind)
  const q = d.questions[0]!
  expect(q.options).toEqual([])
  expect(choicesFor(d).map((c) => [c.kind, c.label])).toEqual([["other", "Type an answer"], ["withdraw", "Withdraw: close it unanswered, and the agent carries on"]])
  expect(missing(d.questions, {})).toHaveLength(1)
  const sel = writeOther({}, q, "Yes, at 12:07 and 12:10")
  expect(toAnswers(d.questions, sel)).toEqual([{ questionId: "heartbeat", optionIds: [], otherText: "Yes, at 12:07 and 12:10" }])
})

test("an approval shows every field the agent wrote: known ones first, scripts as code, lists as lists", async () => {
  const { approvalText } = await import("../../src/api/endpoints/attention.ts")
  const text = approvalText({
    title: "Rotate the backup key",
    summary: "Swap the key on the NAS.",
    risks: ["Backups pause for a minute"],
    rollbackScript: "#!/bin/sh\nmv key.old key",
    exactCommand: "systemctl restart backup",
    downtime: "about a minute, while the job restarts and picks up the new key from the vault",
    dryRun: true,
    changes: { files: ["key"] },
    empty: "",
  })
  expect(text.startsWith("Rotate the backup key\n\nSwap the key on the NAS.\n\n**Risks**\n\n- Backups pause for a minute")).toBe(true)
  expect(text).toContain("**Rollback script**\n\n```\n#!/bin/sh\nmv key.old key\n```")
  expect(text).toContain("**Exact command:** systemctl restart backup")
  expect(text).toContain("**Downtime:** about a minute")
  expect(text).toContain("**Dry run:** true")
  expect(text).toContain('**Changes**\n\n```\n{\n  "files": [\n    "key"\n  ]\n}\n```')
  expect(text).not.toContain("Empty")
})

test("questions keep the agent's option descriptions, help text and name for the written answer", async () => {
  const { questionDetail } = await import("../../src/api/endpoints/attention.ts")
  const d = questionDetail({
    id: "i",
    kind: "ask_user_questions",
    payload: {
      questions: [{ id: "q", prompt: "Which host?", helpText: "Pick the one that ran the job.", selectionMode: "single", allowOther: true, options: [{ id: "a", label: "nas", description: "the Unraid box" }, { id: "b", label: "pi" }] }],
      questionSet: { questions: [{ id: "q", customAnswer: { enabled: true, label: "Another host" } }] },
    },
  })
  if (d.kind !== "question") throw new Error(d.kind)
  expect(d.questions[0]).toMatchObject({ prompt: "Which host?\n\nPick the one that ran the job.", options: [{ id: "a", label: "nas: the Unraid box" }, { id: "b", label: "pi" }], otherLabel: "Another host" })
})

test("a verdict item or confirmation that points at a link or a file says so", () => {
  const v = verdictsDetail({ id: "i", kind: "request_item_verdicts", payload: { prompt: "Judge", items: [{ id: "x", label: "Logo", href: "https://example.com/logo" }, { id: "y", label: "Shot", attachmentId: "11111111-1111-4111-8111-111111111111" }, { id: "z", label: "Page", href: "/SKO/issues/SKO-1" }] } })
  if (v.kind !== "verdicts") throw new Error(v.kind)
  expect(v.items[0]!.prompt).toContain("[Link](https://example.com/logo)")
  expect(v.items[1]!.prompt).toContain("download it with `D`")
  expect(v.items[2]!.prompt).toBe("**Page**")
  const c = confirmationDetail({ id: "i", kind: "request_confirmation", payload: { prompt: "OK?", target: { type: "custom", key: "k", label: "Preview", href: "https://example.com/p" } } }, null)
  expect(c.kind === "confirmation" && c.detailsMarkdown).toBe("[Preview](https://example.com/p)")
})
