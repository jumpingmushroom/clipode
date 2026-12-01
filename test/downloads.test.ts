import { afterAll, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { downloadsDir, safeName, saveFile } from "../src/downloads.ts"

const dirs: string[] = []
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true })
})
const temp = async () => {
  const d = await mkdtemp(join(tmpdir(), "clipode-dl-"))
  dirs.push(d)
  return d
}

test("a server's file name cannot leave the folder, hide, or carry control characters", () => {
  expect(safeName("../../.bashrc")).toBe("bashrc")
  expect(safeName("a\\b\\evil.sh")).toBe("evil.sh")
  expect(safeName("re\x1b[31mport.pdf")).toBe("re[31mport.pdf")
  expect(safeName("...")).toBe("download")
  expect(safeName("logo.png")).toBe("logo.png")
})

test("saving never overwrites: a taken name gets a number before the extension", async () => {
  const dir = await temp()
  const bytes = new TextEncoder().encode("hi")
  expect(await saveFile(dir, "logo.png", bytes)).toBe(join(dir, "logo.png"))
  expect(await saveFile(dir, "logo.png", bytes)).toBe(join(dir, "logo (1).png"))
  expect(await saveFile(dir, "../logo.png", bytes)).toBe(join(dir, "logo (2).png"))
  expect((await readdir(dir)).sort()).toEqual(["logo (1).png", "logo (2).png", "logo.png"])
  expect(await readFile(join(dir, "logo.png"), "utf8")).toBe("hi")
})

test("files go to ~/Downloads when it exists, else to the home directory", async () => {
  const home = await temp()
  expect(downloadsDir(home)).toBe(home)
  await mkdir(join(home, "Downloads"))
  expect(downloadsDir(home)).toBe(join(home, "Downloads"))
})
