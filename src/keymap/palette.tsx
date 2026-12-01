// The command palette and the help dialog, both listing registered commands with their key bindings.
import { useKeymap } from "@opentui/keymap/solid"
import { useDialog } from "../ui/dialog.tsx"
import { DialogSelect } from "../ui/dialog-select.tsx"
import { useCommandEntries } from "./commands.tsx"

export function CommandPalette() {
  const keymap = useKeymap()
  const dialog = useDialog()
  const entries = useCommandEntries()
  return (
    <DialogSelect
      title="Commands"
      options={entries()
        .filter((e) => !e.hidden)
        .map((e) => ({ title: e.title, value: e.name, category: e.category, footer: e.keys }))}
      onSelect={(option) => {
        dialog.clear()
        // runCommand, not dispatchCommand: screen commands are switched off until the dialog has closed.
        keymap.runCommand(option.value)
      }}
    />
  )
}

// Bindings without a command, so the keymap cannot list them; keep in step with the screens and src/ui.
const BASICS: [string, string][] = [
  ["Move in a list or scroll", "j/k  up/down"],
  ["Open the selected row", "enter"],
  ["Reply to the selected document comment", "enter (in comments)"],
  ["Back, or close a dialog", "esc"],
  ["Page through a dialog list", "pageup/pagedown"],
  ["Move in a dialog list", "ctrl+p/ctrl+n"],
  ["New line in a text field", "shift+enter  ctrl+j"],
  ["Paste into a text field", "ctrl+v"],
]

/** The keyboard cheat sheet: every command live on this screen and app-wide, then the basics. */
export function HelpDialog() {
  const entries = useCommandEntries()
  return (
    <DialogSelect
      title="Keyboard shortcuts"
      placeholder="Type to filter key bindings"
      options={[
        ...entries().map((e) => ({ title: e.title, value: e.name, category: e.category, footer: e.keys ?? "" })),
        ...BASICS.map(([title, keys]) => ({ title, value: title, category: "Basics", footer: keys })),
      ]}
    />
  )
}
