import { createCliRenderer } from "@opentui/core"
import { render } from "@opentui/solid"
import { homedir } from "node:os"
import { join } from "node:path"
import type { ParentProps } from "solid-js"
import { configDir, loadConfig, type Config } from "./config.ts"
import { KeysProvider } from "./keymap/provider.tsx"
import { RouteProvider, type HomePage, type Route } from "./route.tsx"
import { Shell } from "./screens/shell.tsx"
import { createStateWriter, loadState } from "./state.ts"
import { StoresProvider } from "./store/context.tsx"
import { createSession, type Session } from "./store/session.ts"
import { ThemeProvider } from "./theme/context.tsx"
import type { ThemeJson } from "./theme/format.ts"
import { discoverThemes, type Mode } from "./theme/registry.ts"
import { loadPlugins, type LoadedPlugin, type PluginError } from "./plugin/loader.ts"
import { DialogProvider } from "./ui/dialog.tsx"
import { Toast, ToastProvider } from "./ui/toast.tsx"
import { ClipboardProvider, type ReadClipboard } from "./ui/clipboard.tsx"

export type AppProps = {
  version: string
  session: Session
  config?: Config
  themes?: Record<string, ThemeJson>
  mode?: Mode
  themeName?: string
  onThemeChange?: (name: string | undefined) => void
  route?: Route
  home?: HomePage
  onHomeChange?: (page: HomePage) => void
  pins?: Record<string, string[]>
  onPins?: (companyId: string, ids: string[]) => void
  plugins?: LoadedPlugin[]
  pluginErrors?: PluginError[]
  /** Quits so the launcher can start the updated binary. */
  onRestart?: () => void
  /** For tests: a stand-in for the system clipboard. */
  readClipboard?: ReadClipboard
}

/** Every provider the screens need, in dependency order. */
export function Providers(props: ParentProps<Omit<AppProps, "version">>) {
  return (
    <ThemeProvider name={props.themeName ?? props.config?.theme} mode={props.config?.mode ?? props.mode} themes={props.themes} onChange={props.onThemeChange}>
      <KeysProvider leader={props.config?.leader} keybinds={props.config?.keybinds}>
        <StoresProvider session={props.session}>
          <RouteProvider initial={props.route} home={props.home} onHomeChange={props.onHomeChange}>
            <ToastProvider>
              <ClipboardProvider read={props.readClipboard}>
                <DialogProvider>
                  {props.children}
                  <Toast />
                </DialogProvider>
              </ClipboardProvider>
            </ToastProvider>
          </RouteProvider>
        </StoresProvider>
      </KeysProvider>
    </ThemeProvider>
  )
}

export function App(props: AppProps) {
  return (
    <Providers {...props}>
      <Shell
        version={props.version}
        config={props.config}
        pins={props.pins}
        onPins={props.onPins}
        plugins={props.plugins}
        pluginErrors={props.pluginErrors}
        onRestart={props.onRestart}
      />
    </Providers>
  )
}

/** Runs the app until it quits. Returns true when an in-app update asks for a restart. */
export async function run(version: string): Promise<boolean> {
  let restart = false
  const { config, error } = await loadConfig()
  const state = createStateWriter(await loadState())
  const { plugins, errors: pluginErrors } = await loadPlugins(config.plugins ?? [], configDir())
  const themes = await discoverThemes([join(configDir(), "themes"), join(homedir(), ".config", "opencode", "themes")])
  const session = createSession({
    // cli.json or PAPERCLIP_URL wins; otherwise the last instance signed in to, whose saved cookie restores the session.
    url: config.url ?? state.get().lastUrl,
    email: state.get().lastEmail,
    apiKey: config.apiKey,
    readOnly: config.readOnly,
    lastCompany: state.get().lastCompany,
    onCompany: (url, id) => void state.update({ lastCompany: { ...state.get().lastCompany, [url]: id } }),
    lastAssignee: state.get().lastAssignee,
    onAssignee: (companyId, agentId) => void state.update({ lastAssignee: { ...state.get().lastAssignee, [companyId]: agentId } }),
    onSignIn: (url, email) => void state.update({ lastUrl: url, lastEmail: email || undefined }),
  })
  const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse: config.mouse ?? true, targetFps: 60 })
  const mode = config.mode ?? (await renderer.waitForThemeMode(1000)) ?? "dark"
  const destroyed = new Promise<void>((resolve) => renderer.once("destroy", () => resolve()))
  await render(
    () => (
      <App
        version={version}
        session={session}
        config={config}
        themes={themes}
        mode={mode}
        themeName={state.get().theme ?? config.theme}
        onThemeChange={(theme) => void state.update({ theme })}
        home={state.get().home}
        onHomeChange={(home) => void state.update({ home })}
        pins={state.get().pins}
        onPins={(companyId, ids) => void state.update({ pins: { ...state.get().pins, [companyId]: ids }, tabs: undefined })}
        plugins={plugins}
        pluginErrors={pluginErrors}
        onRestart={() => {
          restart = true
          renderer.destroy()
        }}
      />
    ),
    renderer,
  )
  await destroyed
  await renderer.closed.catch(() => {})
  if (error) console.error(`clipode: ${error}`)
  return restart
}
