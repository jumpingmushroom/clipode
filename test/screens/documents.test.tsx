import { afterEach, expect, test } from "bun:test"
import { COMPANY_ID, THREAD_ID } from "../fake-server.ts"
import issues from "../fixtures/company/issues.json"
import doc from "../fixtures/documents/document.json"
import withDocument from "../fixtures/documents/issue-with-document.json"
import withWorkProduct from "../fixtures/documents/issue-with-work-product.json"
import { startApp, type Running } from "../helpers.tsx"

let app: Running | undefined
afterEach(() => {
  if (app && !app.renderer.isDestroyed) app.renderer.destroy()
})

const summary = { ...withDocument.documentSummaries[0]!, key: "plan", title: "Launch plan" }
const task = { ...withDocument, id: THREAD_ID, documentSummaries: [summary], workProducts: [] }

test("a task lists its documents, and d opens the only one", async () => {
  app = await startApp({
    route: { name: "thread", id: THREAD_ID },
    before: (s) => {
      s.set(`/api/issues/${THREAD_ID}`, task)
      s.set(`/api/issues/${THREAD_ID}/documents/plan`, { ...doc, key: "plan", title: "Launch plan", body: "# Launch\n\nShip on **Friday**." })
    },
  })
  let text = await app.frame()
  expect(text).toContain("Documents  d opens")
  expect(text).toMatch(/▤ Launch plan {2}rev 2/)
  expect(text).toContain("d documents")
  app.mockInput.pressKey("d")
  await Bun.sleep(100)
  text = await app.frame()
  expect(text).toContain("Document ·")
  expect(text).toContain("revision 2")
  expect(text).toContain("Ship on Friday.")
  app.mockInput.pressEscape()
  await Bun.sleep(40)
  expect(await app.frame()).toContain("Task ·")
})

test("with several documents, d asks which one", async () => {
  app = await startApp({
    route: { name: "thread", id: THREAD_ID },
    before: (s) => {
      s.set(`/api/issues/${THREAD_ID}`, { ...task, documentSummaries: [summary, { ...summary, key: "spec", title: "Spec" }] })
      s.set(`/api/issues/${THREAD_ID}/documents/spec`, { ...doc, key: "spec", title: "Spec", body: "The spec text." })
    },
  })
  await app.frame()
  app.mockInput.pressKey("d")
  expect(await app.frame()).toContain("Documents")
  app.mockInput.pressArrow("down")
  app.mockInput.pressEnter()
  await Bun.sleep(100)
  expect(await app.frame()).toContain("The spec text.")
})

test("work products show as links with their type", async () => {
  const product = { ...withWorkProduct.workProducts[0]!, title: "Fix the importer", type: "pull_request", status: "open", url: "https://example.com/pr/7" }
  app = await startApp({ route: { name: "thread", id: THREAD_ID }, before: (s) => s.set(`/api/issues/${THREAD_ID}`, { ...task, documentSummaries: [], workProducts: [product] }) })
  const text = await app.frame()
  expect(text).toContain("Work products")
  expect(text).toContain("Fix the importer (https://example.com/pr/7) · pull request · open")
  expect(text).not.toContain("d opens")
})

test("t moves to the parent or a sub-task", async () => {
  const [parent, kid] = issues
  app = await startApp({
    route: { name: "thread", id: THREAD_ID },
    before: (s) => {
      s.set(`/api/issues/${THREAD_ID}`, { ...task, parentId: parent!.id })
      s.set(`/api/companies/${COMPANY_ID}/issues`, issues.map((i) => (i.id === kid!.id ? { ...i, parentId: THREAD_ID } : i)))
    },
  })
  expect(await app.frame()).toContain("t sub-tasks")
  app.mockInput.pressKey("t")
  const text = await app.frame()
  expect(text).toContain("Parent and sub-tasks")
  expect(text).toContain(`${parent!.identifier}  `)
  expect(text).toContain(`${kid!.identifier}  `)
  app.mockInput.pressArrow("down")
  app.mockInput.pressEnter()
  await Bun.sleep(100)
  expect(await app.frame()).toContain(`Task · ${kid!.identifier}`)
})

test("[ and ] step through older revisions with their change notes, read once", async () => {
  const rev = (n: number, body: string, changeSummary: string | null) => ({ key: "plan", revisionNumber: n, title: "Launch plan", body, changeSummary, createdByAgentId: null, createdAt: `2026-11-2${n}T10:00:00.000Z` })
  app = await startApp({
    route: { name: "document", issueId: THREAD_ID, key: "plan" },
    before: (s) => {
      s.set(`/api/issues/${THREAD_ID}/documents/plan`, { ...doc, key: "plan", title: "Launch plan", latestRevisionNumber: 3, body: "Ship on Friday." })
      s.set(`/api/issues/${THREAD_ID}/documents/plan/revisions`, [rev(3, "Ship on Friday.", "Moved to Friday"), rev(2, "Ship on Thursday.", "Moved to Thursday"), rev(1, "Ship on Monday.", null)])
    },
  })
  let text = await app.frame()
  expect(text).toContain("Ship on Friday.")
  expect(app.server.requests).not.toContain(`GET /api/issues/${THREAD_ID}/documents/plan/revisions`)
  app.mockInput.pressKey("[")
  text = await app.frame()
  expect(text).toContain("revision 2 of 3")
  expect(text).toContain("Moved to Thursday")
  expect(text).toContain("Ship on Thursday.")
  app.mockInput.pressKey("[")
  app.mockInput.pressKey("[")
  text = await app.frame()
  expect(text).toContain("revision 1 of 3")
  expect(text).toContain("Ship on Monday.")
  app.mockInput.pressKey("]")
  app.mockInput.pressKey("]")
  text = await app.frame()
  expect(text).toContain("Ship on Friday.")
  expect(text).not.toContain(" of 3")
  expect(app.server.requests.filter((r) => r.endsWith("/revisions"))).toHaveLength(1)
})

test("c shows a document's comments; enter replies, x resolves, and esc returns to the document", async () => {
  const base = `/api/issues/${THREAD_ID}/documents/plan`
  const thread = (id: string, status: string, quote: string, body: string) => ({
    id, status, anchorState: id === "t2" ? "stale" : "active", selectedText: quote, currentRevisionNumber: 2, createdAt: `2026-11-2${id === "t1" ? 1 : 2}T10:00:00.000Z`,
    comments: [{ id: `${id}-c`, body, authorAgentId: null, authorUserId: "u", createdAt: "2026-11-22T10:00:00.000Z" }],
  })
  app = await startApp({
    route: { name: "document", issueId: THREAD_ID, key: "plan" },
    before: (s) => {
      s.set(base, { ...doc, key: "plan", title: "Launch plan", body: "Ship on **Friday**." })
      s.set(`${base}/annotations`, [thread("t2", "resolved", "the old date", "Fixed"), thread("t1", "open", "Ship on Friday", "Is Friday firm?")])
    },
  })
  let text = await app.frame()
  expect(text).toContain("c comments (1 open)")
  app.mockInput.pressKey("c")
  text = await app.frame()
  expect(text).toContain("Comments · 1 open of 2")
  // Oldest first: the open thread from the 21st, then the resolved one.
  expect(text).toMatch(/● “Ship on Friday”[\s\S]*Is Friday firm\?[\s\S]*✓ “the old date”/)
  expect(text).toContain("resolved · revision 2 · the passage has changed since")
  expect(text).toContain("You · ")
  app.mockInput.pressEnter()
  expect(await app.frame()).toContain("Reply")
  await app.mockInput.typeText("Yes, firm")
  app.mockInput.pressEnter()
  await Bun.sleep(60)
  expect(app.server.writes[0]).toEqual({ method: "POST", path: `${base}/annotations/t1/comments`, body: { body: "Yes, firm" } })
  app.mockInput.pressKey("j")
  app.mockInput.pressKey("x")
  await Bun.sleep(60)
  expect(app.server.writes[1]).toEqual({ method: "PATCH", path: `${base}/annotations/t2`, body: { status: "open" } })
  app.mockInput.pressEscape()
  await Bun.sleep(40)
  text = await app.frame()
  expect(text).toContain("Friday")
  expect(text).not.toContain("Comments · ")
})
