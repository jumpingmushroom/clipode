import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID, THREAD_ID } from "../fake-server.ts"
import doc from "../fixtures/documents/document.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const issue = { id: THREAD_ID, identifier: "DEMO-1", title: "Launch" }
const artifacts = [
  { id: "d1", source: "document", mediaKind: "document", title: "Launch plan", previewText: "Ship on Friday", contentType: "text/markdown", contentPath: null, openPath: null, downloadPath: null, issue, project: null, createdByAgent: null, updatedAt: "2026-11-25T10:00:00.000Z", href: "/DEMO/issues/DEMO-1#document-plan" },
  { id: "w1", source: "work_product", mediaKind: "image", title: "screenshot.png", previewText: null, contentType: "image/png", contentPath: "/api/attachments/x/content", openPath: "/x", downloadPath: "/x", issue, project: null, createdByAgent: null, updatedAt: "2026-11-24T10:00:00.000Z", href: "/DEMO/issues/DEMO-1" },
]

test("g f lists artifacts; enter opens a document on the document screen, a file's task otherwise", async () => {
  app = await startApp({
    before: (s) => {
      s.set(`/api/companies/${COMPANY_ID}/artifacts`, { artifacts, nextCursor: null })
      s.set(`/api/issues/${THREAD_ID}/documents/plan`, { ...doc, key: "plan", title: "Launch plan", body: "Ship on **Friday**." })
    },
  })
  await app.frame()
  app.mockInput.pressKey("g")
  app.mockInput.pressKey("f")
  let text = await app.frame()
  expect(text.split("\n")[0]).toContain("Artifacts")
  expect(text).toMatch(/▤ Launch plan\s+DEMO-1/)
  expect(text).toMatch(/▣ screenshot\.png\s+DEMO-1/)
  expect(text).toContain("Ship on Friday")
  expect(text).toMatch(/Updated\s+\S/)
  app.mockInput.pressEnter()
  text = await app.frame()
  expect(text).toContain("Document ·")
  expect(text).toContain("Ship on Friday.")
  app.mockInput.pressEscape()
  await Bun.sleep(40)
  app.mockInput.pressKey("j")
  app.mockInput.pressEnter()
  text = await app.frame()
  expect(text).toContain("Task ·")
})

test("D downloads a task's file into ~/Downloads, from the thread and from Artifacts", async () => {
  const { mkdtemp, mkdir, readdir, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const home = await mkdtemp(join(tmpdir(), "clipode-home-"))
  await mkdir(join(home, "Downloads"))
  const before = process.env.HOME
  process.env.HOME = home
  try {
    const { THREAD_ID } = await import("../fake-server.ts")
    app = await startApp({
      route: { name: "thread", id: THREAD_ID },
      before: (s) => {
        s.set(`/api/issues/${THREAD_ID}/attachments`, [{ id: "att-1", originalFilename: "report.txt", contentType: "text/plain", byteSize: 2048, createdAt: "2026-11-20T10:00:00.000Z", createdByAgentId: null }])
        s.set("/api/attachments/att-1/content", { hello: "file" })
      },
    })
    let text = await app.frame()
    expect(text).toContain("Attachments")
    expect(text).toMatch(/report\.txt\s+2\.0 KB · text\/plain · you/)
    app.mockInput.pressKey("D")
    await Bun.sleep(80)
    text = await app.frame()
    expect(text).toContain("Saved to ~/Downloads/report.txt")
    expect(await readdir(join(home, "Downloads"))).toEqual(["report.txt"])
    app.renderer.destroy()

    // On Artifacts, a file's content path names its attachment; a document has nothing to download.
    app = await startApp({
      route: { name: "artifacts" },
      before: (s) => {
        s.set(`/api/companies/${COMPANY_ID}/artifacts`, { artifacts, nextCursor: null })
        s.set("/api/attachments/x/content", { png: true })
      },
    })
    text = await app.frame()
    expect(text).not.toContain("D download")
    app.mockInput.pressKey("j")
    text = await app.frame()
    expect(text).toContain("D download")
    app.mockInput.pressKey("D")
    await Bun.sleep(80)
    expect(await app.frame()).toContain("Saved to ~/Downloads/screenshot.png")
    expect((await readdir(join(home, "Downloads"))).sort()).toEqual(["report.txt", "screenshot.png"])
  } finally {
    process.env.HOME = before
    await rm(home, { recursive: true, force: true })
  }
})
