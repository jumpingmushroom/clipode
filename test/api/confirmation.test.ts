import { expect, test } from "bun:test"
import { confirmationDetail, planKey } from "../../src/api/endpoints/attention.ts"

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
  expect(planKey(target({ type: "issue_document", key: "plan", revisionId: "r" }))).toBe("plan")
  expect(planKey(target({ type: "issue_document", key: "notes", revisionId: "r" }))).toBeNull()
  expect(planKey(target(null))).toBeNull()
  const d = confirmationDetail(target({ type: "issue_document", key: "plan" }), null, "# Plan")
  expect(d.kind === "confirmation" && d.plan).toBe("# Plan")
})
