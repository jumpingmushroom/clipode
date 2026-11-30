// ~/.local/state/clipode/kv.json: runtime choices such as the last company, pinned tasks and the picked theme.
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { HomePage } from "./route.tsx"

export type State = {
  /** The instance and email of the last successful sign-in, so the next start can restore its session. */
  lastUrl?: string
  lastEmail?: string
  lastCompany?: Record<string, string>
  theme?: string
  /** The main page, picked in Settings. */
  home?: HomePage
  /** Pinned tasks per company. */
  pins?: Record<string, string[]>
  /** Open tabs before pins replaced them; dropped on the next pin change. */
  tabs?: Record<string, string[]>
  /** The agent the last new task was assigned to, per company. */
  lastAssignee?: Record<string, string>
}

/** ~/.local/state/clipode, or under XDG_STATE_HOME when it is set. */
export function stateDir(): string {
  return join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "clipode")
}

export function statePath(): string {
  return join(stateDir(), "kv.json")
}

export async function loadState(path = statePath()): Promise<State> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as State
  } catch {
    return {}
  }
}

/** Merges a change into the state file. Writes are serialised so concurrent updates do not lose each other. */
export function createStateWriter(initial: State, path = statePath()) {
  let state = initial
  let chain = Promise.resolve()
  return {
    get: () => state,
    update(patch: Partial<State>) {
      state = { ...state, ...patch }
      const snapshot = state
      chain = chain
        .then(() => mkdir(dirname(path), { recursive: true }))
        // 0600 like auth.json: the file names the instance and the last email.
        .then(() => writeFile(path, JSON.stringify(snapshot, null, 2) + "\n", { mode: 0o600 }))
        .then(() => chmod(path, 0o600))
        .catch(() => {})
      return chain
    },
  }
}
