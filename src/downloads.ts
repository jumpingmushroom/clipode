// Saving downloaded files: into ~/Downloads (or the home directory), never over an existing file.
import { existsSync } from "node:fs"
import { open } from "node:fs/promises"
import { homedir } from "node:os"
import { extname, join } from "node:path"

/** ~/Downloads when it exists, else the home directory. HOME is read on each call (Bun's homedir() keeps the first). */
export function downloadsDir(home = process.env.HOME || homedir()): string {
  const dir = join(home, "Downloads")
  return existsSync(dir) ? dir : home
}

/**
 * A file name from the server made safe to write: no directories, control characters or leading dots, so a name
 * like "../../.bashrc" cannot leave the folder or hide. Exported for tests.
 */
export function safeName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? ""
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\x00-\x1f\x7f]/g, "").replace(/^\.+/, "").trim()
  return clean.slice(0, 200) || "download"
}

/** Writes the bytes as a new file, adding " (1)", " (2)" before the extension when the name is taken. Returns its path. */
export async function saveFile(dir: string, name: string, bytes: Uint8Array): Promise<string> {
  const safe = safeName(name)
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  for (let n = 0; n < 1000; n++) {
    const path = join(dir, n ? `${stem} (${n})${ext}` : safe)
    // "wx" fails when the file exists, so two saves never write over each other.
    const file = await open(path, "wx", 0o644).catch((err: NodeJS.ErrnoException) => (err.code === "EEXIST" ? null : Promise.reject(err)))
    if (!file) continue
    try {
      await file.writeFile(bytes)
    } finally {
      await file.close()
    }
    return path
  }
  throw new Error(`Too many files named ${safe} in ${dir}`)
}
