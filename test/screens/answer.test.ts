import { expect, test } from "bun:test"
import type { Question } from "../../src/api/model.ts"
import { choicesFor, missing, toAnswers, toggle, toVerdicts, writeOther } from "../../src/screens/answer.ts"

const single: Question = { id: "colour", prompt: "Which colour?", options: [{ id: "red", label: "Red" }, { id: "blue", label: "Blue" }], multiple: false, allowOther: true, required: true }
const multi: Question = { id: "days", prompt: "Which days?", options: [{ id: "mon", label: "Mon" }, { id: "tue", label: "Tue" }], multiple: true, allowOther: false, required: false }

test("choices cover every option, the written answer, and the decision verbs", () => {
  expect(choicesFor({ kind: "question", questions: [single, multi], context: null }).map((c) => c.label)).toEqual(["Red", "Blue", "Something else, with a written reply", "Mon", "Tue", "Withdraw: close it unanswered, and the agent carries on"])
  expect(choicesFor({ kind: "confirmation", prompt: "", detailsMarkdown: null, acceptLabel: "Confirm Blue", rejectLabel: "Choose again" }).map((c) => c.kind)).toEqual(["accept", "reject", "withdraw"])
  const checks = { ...multi, id: "checks" }
  expect(choicesFor({ kind: "confirmation", prompt: "", detailsMarkdown: null, acceptLabel: "Save", rejectLabel: "Skip", checks }).map((c) => c.label)).toEqual(["Mon", "Tue", "Save", "Skip", "Withdraw: close it unanswered, and the agent carries on"])
  expect(choicesFor({ kind: "budget", observed: 1, limit: 2, hard: true }).map((c) => c.kind)).toEqual(["budget-raise", "budget-keep"])
  expect(choicesFor({ kind: "join", summary: "" }).map((c) => c.kind === "join" && c.decision)).toEqual(["approve", "reject"])
  expect(choicesFor({ kind: "connection", summary: "", service: "GitHub" }).map((c) => c.kind)).toEqual(["connection-decline"])
  expect(choicesFor({ kind: "approval", summary: "", identifier: null, comments: [] }).map((c) => (c.kind === "approval" ? c.decision : c.kind))).toEqual(["approve", "reject", "request-revision", "approval-comment"])
  expect(choicesFor({ kind: "review", stalled: true, whyNow: "" }).map((c) => c.kind === "review" && c.action)).toEqual(["approve", "request_changes", "send_back"])
  expect(choicesFor({ kind: "review", stalled: false, whyNow: "" })).toEqual([])
})

test("single choice replaces, multiple choice toggles, a written answer replaces a single choice", () => {
  let s = toggle({}, single, "red")
  s = toggle(s, single, "blue")
  expect(s.colour).toEqual({ optionIds: ["blue"], otherText: undefined })
  s = writeOther(s, single, "Teal")
  expect(s.colour).toEqual({ optionIds: [], otherText: "Teal" })
  s = toggle(toggle(toggle(s, multi, "mon"), multi, "tue"), multi, "mon")
  expect(s.days!.optionIds).toEqual(["tue"])
})

test("required questions must be answered; answers carry ids and written text", () => {
  expect(missing([single, multi], {}).map((q) => q.id)).toEqual(["colour"])
  const s = writeOther(toggle({}, multi, "mon"), single, "Teal")
  expect(missing([single, multi], s)).toEqual([])
  expect(toAnswers([single, multi], s)).toEqual([
    { questionId: "colour", optionIds: [], otherText: "Teal" },
    { questionId: "days", optionIds: ["mon"] },
  ])
})

test("verdicts carry the chosen verdict and its reason, only for items that have one", () => {
  const item = (id: string): Question => ({ id, prompt: "", options: [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }], multiple: false, allowOther: false, required: false })
  const s = { x: { optionIds: ["reject"], otherText: "too big" }, y: { optionIds: ["approve"] } }
  expect(toVerdicts([item("x"), item("y"), item("z")], s)).toEqual([{ id: "x", verdict: "reject", reason: "too big" }, { id: "y", verdict: "approve" }])
})
