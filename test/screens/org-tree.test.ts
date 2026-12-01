import { expect, test } from "bun:test"
import { orgTree } from "../../src/screens/org-tree.ts"

const a = (id: string, reportsTo: string | null = null) => ({ id, reportsTo })

test("agents sit under their managers with branches, in list order", () => {
  const tree = orgTree([a("dev", "cto"), a("ceo"), a("cto", "ceo"), a("ops", "ceo"), a("qa", "cto")])
  expect(tree.map((r) => `${r.prefix}${r.agent.id}`)).toEqual(["ceo", "├ cto", "│ ├ dev", "│ └ qa", "└ ops"])
})

test("a manager missing from the list makes a root, and a loop still shows every agent once", () => {
  expect(orgTree([a("x", "gone"), a("y", "x")]).map((r) => `${r.prefix}${r.agent.id}`)).toEqual(["x", "└ y"])
  const loop = orgTree([a("p", "q"), a("q", "p")])
  expect(loop.map((r) => r.agent.id).sort()).toEqual(["p", "q"])
})
