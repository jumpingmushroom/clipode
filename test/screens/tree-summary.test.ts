import { expect, test } from "bun:test"
import { treeSummary } from "../../src/screens/task-actions.tsx"

test("a subtree preview in words: tasks, agents, runs it stops, and the server's warnings", () => {
  expect(treeSummary({ affected: 1, skipped: 0, runningRuns: 0, queuedRuns: 0, agents: 0, warnings: [] })).toBe("1 task.")
  expect(treeSummary({ affected: 4, skipped: 2, runningRuns: 1, queuedRuns: 1, agents: 1, warnings: ["Careful."] })).toBe(
    "4 tasks (2 left as they are), 1 agent. Stops 2 runs going now. Careful.",
  )
})
