// Settings: where clipode is connected and how it looks, with shortcuts to change the company, theme, main page and sidebar, and the key cheat sheet.
import { join } from "node:path"
import { configDir } from "../config.ts"
import { HOME_PAGES, useRoute } from "../route.tsx"
import { useStores } from "../store/context.tsx"
import { useTheme } from "../theme/context.tsx"
import { defaultThemeName } from "../theme/registry.ts"
import { useDialog } from "../ui/dialog.tsx"
import { DialogSelect } from "../ui/dialog-select.tsx"
import { openThemeDialog } from "../ui/dialog-theme.tsx"
import { usePluginHost } from "../plugin/host.tsx"
import { HelpDialog } from "../keymap/palette.tsx"

type Action = "company" | "theme" | "home" | "sidebar" | "keys" | "signout" | "none"

export function SettingsDialog(props: { sidebar: boolean; toggleSidebar: () => void; openCompanies: () => void; version: string }) {
  const { session, company } = useStores()
  const theme = useTheme()
  const dialog = useDialog()
  const host = usePluginHost()
  const route = useRoute()
  const companyName = () => session.state.companies.find((c) => c.id === company()?.companyId)?.name ?? "—"
  const options: { title: string; value: Action; category: string; footer: string }[] = [
    { title: "Instance", value: "none", category: "Session", footer: session.host() },
    { title: "Signed in as", value: "none", category: "Session", footer: session.state.userName ?? "—" },
    { title: "Company", value: "company", category: "Session", footer: companyName() },
    { title: "Sign out", value: "signout", category: "Session", footer: "" },
    { title: "Theme", value: "theme", category: "View", footer: (theme.name() ?? defaultThemeName(theme.mode())).replace(/^clipode-/, "clipode ") },
    { title: "Main page", value: "home", category: "View", footer: pageTitle(route.home()) },
    { title: "Sidebar", value: "sidebar", category: "View", footer: props.sidebar ? "shown" : "hidden" },
    { title: "Keyboard shortcuts", value: "keys", category: "View", footer: "?" },
    { title: "Config file", value: "none", category: "About", footer: join(configDir(), "cli.json") },
    { title: "Version", value: "none", category: "About", footer: props.version },
    ...(host?.plugins() ?? []).map((id) => ({ title: id, value: "none" as Action, category: "Plugins", footer: "loaded" })),
    ...(host?.errors() ?? []).map((e) => ({ title: e.source, value: "none" as Action, category: "Plugins", footer: `failed: ${e.message}` })),
  ]
  return (
    <DialogSelect
      title="Settings"
      options={options}
      onSelect={(o) => {
        if (o.value === "none") return
        dialog.clear()
        if (o.value === "company") props.openCompanies()
        else if (o.value === "theme") openThemeDialog(dialog, theme)
        else if (o.value === "home") dialog.replace(() => <HomeDialog />)
        else if (o.value === "sidebar") props.toggleSidebar()
        else if (o.value === "keys") dialog.replace(() => <HelpDialog />, undefined, "large")
        else if (o.value === "signout") void session.signOut()
      }}
    />
  )
}

const pageTitle = (page: string) => page[0]!.toUpperCase() + page.slice(1)

/** Picks the page clipode starts on and lands on after a company switch. */
function HomeDialog() {
  const route = useRoute()
  const dialog = useDialog()
  return (
    <DialogSelect
      title="Main page"
      current={route.home()}
      options={HOME_PAGES.map((page) => ({ title: pageTitle(page), value: page, footer: page === route.home() ? "current" : undefined }))}
      onSelect={(o) => {
        route.setHome(o.value)
        dialog.clear()
      }}
    />
  )
}
