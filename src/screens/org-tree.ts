// The team as a reporting tree: each agent under its manager, with the branch drawn before its name.

type Node = { id: string; reportsTo: string | null }

/**
 * The agents in tree order, each with its branch prefix ("├ ", "│ └ "). An agent whose manager is not in the list
 * (filtered out, terminated) is a root, and a reporting loop is broken where it is found, so every agent shows once.
 */
export function orgTree<T extends Node>(agents: T[]): { agent: T; prefix: string }[] {
  const ids = new Set(agents.map((a) => a.id))
  const children = (id: string | null) => agents.filter((a) => (id === null ? !a.reportsTo || !ids.has(a.reportsTo) : a.reportsTo === id))
  const out: { agent: T; prefix: string }[] = []
  const seen = new Set<string>()
  const walk = (list: T[], indent: string, root: boolean) =>
    list.forEach((a, i) => {
      if (seen.has(a.id)) return
      seen.add(a.id)
      const last = i === list.length - 1
      out.push({ agent: a, prefix: root ? "" : `${indent}${last ? "└ " : "├ "}` })
      walk(children(a.id), root ? "" : `${indent}${last ? "  " : "│ "}`, false)
    })
  walk(children(null), "", true)
  // Agents caught in a loop have no root above them; show them at the end rather than not at all.
  walk(agents.filter((a) => !seen.has(a.id)), "", true)
  return out
}
