// The Paperclip server's version, from /api/health, against the versions clipode is tested with (see the README).
import type { Client } from "./client.ts"

export const TESTED_VERSION = "2026.1117.0"
export const OLDEST_VERSION = "2026.1106.0"

/** The server's version, or null when it cannot be read; a missing version never stops sign-in. */
export async function getServerVersion(client: Client): Promise<string | null> {
  const health = await client.get<{ version?: unknown }>("/api/health").catch(() => null)
  return typeof health?.version === "string" ? health.version : null
}

/** Compares dotted versions (2026.1117.0) number by number; a missing part counts as 0. */
function compare(a: string, b: string): number {
  const x = a.split(".").map(Number)
  const y = b.split(".").map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d) return Math.sign(d)
  }
  return 0
}

/** A warning when the server is outside what clipode supports, else null. */
export function versionNote(version: string | null): string | null {
  if (!version || !/^\d+(\.\d+)*$/.test(version)) return null
  if (compare(version, OLDEST_VERSION) < 0) return `Paperclip ${version} is older than ${OLDEST_VERSION}, the oldest clipode supports. Some screens may fail.`
  if (compare(version, TESTED_VERSION) > 0) return `Paperclip ${version} is newer than ${TESTED_VERSION}, which clipode is tested with. Some screens may not work.`
  return null
}
