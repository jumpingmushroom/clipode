// Who is signed in to which instance, the companies they can see, and the selected company.
import { createStore } from "solid-js/store"
import { clearCookie, getSession, loadCookie, saveCookie, signIn as apiSignIn, signOut as apiSignOut, SignInError } from "../api/auth.ts"
import { ApiError, Client } from "../api/client.ts"
import { listCompanies } from "../api/endpoints/companies.ts"
import { getServerVersion, versionNote } from "../api/version.ts"
import type { CompanySummary } from "../api/model.ts"
export type { CompanySummary } from "../api/model.ts"

export type SessionStatus = "starting" | "signed-out" | "signing-in" | "ready"
export type ConnectionState = "connecting" | "live" | "polling" | "offline"

export type SessionOptions = {
  url?: string
  email?: string
  /** A board API key from PAPERCLIP_API_KEY; replaces the email and password sign-in. */
  apiKey?: string
  /** From cli.json `readOnly`: refuse every write, as in phase 1. */
  readOnly?: boolean
  /** Last company per instance URL, from kv.json. */
  lastCompany?: Record<string, string>
  onCompany?: (url: string, companyId: string) => void
  /** The agent the last new task was assigned to, per company, from kv.json. */
  lastAssignee?: Record<string, string>
  onAssignee?: (companyId: string, agentId: string) => void
  /** After a successful sign-in, so the URL and email can be remembered for the next start. */
  onSignIn?: (url: string, email: string) => void
  authPath?: string
}

export function createSession(opts: SessionOptions = {}) {
  const writes = !opts.readOnly
  const [state, set] = createStore({
    status: "starting" as SessionStatus,
    url: opts.url ?? "",
    email: opts.email ?? "",
    error: null as string | null,
    userName: null as string | null,
    /** The signed-in user's id, to tell your own activity from others'. */
    userId: null as string | null,
    companies: [] as CompanySummary[],
    companyId: null as string | null,
    connection: "connecting" as ConnectionState,
    /** While offline or polling: when the next WebSocket attempt is due, and how many have failed. */
    retryAt: null as number | null,
    attempt: 0,
  })
  let client = new Client(opts.url || "http://localhost")
  const lastAssignee = { ...opts.lastAssignee }
  // Shown once per sign-in, not on every company switch.
  let versionWarning: string | null = null

  async function enter() {
    const session = await getSession(client)
    if (!session) return false
    const [companies, version] = await Promise.all([listCompanies(client), getServerVersion(client)])
    versionWarning = versionNote(version)
    const remembered = opts.lastCompany?.[client.baseUrl]
    const companyId = companies.find((c) => c.id === remembered)?.id ?? (companies.length === 1 ? companies[0]!.id : null)
    set({ status: "ready", userName: session.user.name ?? session.user.email, userId: session.user.id, email: session.user.email ?? state.email, companies, companyId, error: null })
    return true
  }

  const api = {
    state,
    client: () => client,
    host: () => (state.url ? new URL(client.baseUrl).host : ""),
    /** Restores a saved session; without one, shows sign-in. */
    async start() {
      if (!state.url) return void set("status", "signed-out")
      try {
        if (opts.apiKey) {
          client = new Client(state.url, "", opts.apiKey, writes)
          if (!(await enter())) set({ status: "signed-out", error: "PAPERCLIP_API_KEY was not accepted." })
          return
        }
        // Without a saved cookie this still succeeds on a local_trusted instance, which needs no sign-in.
        client = new Client(state.url, (await loadCookie(new Client(state.url).baseUrl, opts.authPath)) ?? "", undefined, writes)
        if (!(await enter())) set("status", "signed-out")
      } catch (err) {
        set({ status: "signed-out", error: err instanceof Error ? err.message : String(err) })
      }
    },
    async signIn(url: string, email: string, password: string) {
      set({ status: "signing-in", url, email, error: null })
      try {
        client = new Client(url, "", undefined, writes)
        // No email and password: a local_trusted instance accepts the request without a session.
        if (!email && !password) {
          if (!(await enter())) throw new Error("This instance needs an email and password.")
          opts.onSignIn?.(url, "")
          return
        }
        await apiSignIn(client, email, password)
        await saveCookie(client.baseUrl, client.cookieHeader(), opts.authPath)
        if (!(await enter())) throw new Error("Signed in, but the server did not accept the session")
        opts.onSignIn?.(url, email)
      } catch (err) {
        set({ status: "signed-out", error: signInMessage(err) })
      }
    },
    async signOut() {
      await apiSignOut(client).catch(() => {})
      await clearCookie(client.baseUrl, opts.authPath)
      set({ status: "signed-out", companyId: null, companies: [], userName: null, userId: null, error: null })
    },
    /** A 401 anywhere ends the session and returns to sign-in with the URL and email kept. */
    expire() {
      void clearCookie(client.baseUrl, opts.authPath)
      set({ status: "signed-out", companyId: null, error: "Your session expired. Sign in again." })
    },
    /** The server-version warning from sign-in, once; null after that or when the version is supported. */
    takeVersionWarning() {
      const note = versionWarning
      versionWarning = null
      return note
    },
    lastAssignee: (companyId: string): string | undefined => lastAssignee[companyId],
    rememberAssignee(companyId: string, agentId: string) {
      lastAssignee[companyId] = agentId
      opts.onAssignee?.(companyId, agentId)
    },
    selectCompany(id: string) {
      set("companyId", id)
      opts.onCompany?.(client.baseUrl, id)
    },
    setConnection(connection: ConnectionState, retryAt: number | null = null, attempt = 0) {
      set({ connection, retryAt, attempt })
    },
    /** For the live connection after a failed connect: is the session still good, and is the server reachable? */
    async check(): Promise<"ok" | "unauthorized" | "unreachable"> {
      try {
        return (await getSession(client)) ? "ok" : "unauthorized"
      } catch {
        return "unreachable"
      }
    },
    /** Error handler for stores: a 401 expires the session. */
    handleError(err: unknown) {
      if (err instanceof ApiError && err.kind === "unauthorized") api.expire()
    },
    /** For a refused write: handles a 401, and words the error with the server's own reason ("Not sent: …"). */
    notSent(err: unknown): Error {
      api.handleError(err)
      const reason = (err as { body?: { error?: unknown } }).body?.error
      return new Error(`Not sent: ${typeof reason === "string" ? reason : (err as Error).message}`)
    },
    /** Sends a write, once more after a network error (send reuses its idempotency key), wording a refusal with notSent. */
    sendRetrying<T>(send: () => Promise<T>): Promise<T> {
      return send()
        .catch((err) => (err instanceof ApiError && err.kind === "network" ? send() : Promise.reject(err)))
        .catch((err) => Promise.reject(api.notSent(err)))
    },
  }
  return api
}

export type Session = ReturnType<typeof createSession>

function signInMessage(err: unknown): string {
  if (err instanceof SignInError) return err.message
  if (err instanceof ApiError && err.kind === "network") return `Cannot reach the instance. Check the address and try again.`
  if (err instanceof ApiError && err.kind === "not-json") return "The address answered with a web page, not the Paperclip API. Is a proxy sign-in in the way?"
  if (err instanceof TypeError) return "That is not a valid URL."
  return err instanceof Error ? err.message : String(err)
}
