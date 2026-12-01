// Downloading a task's file from a screen: saved into the downloads folder, with a toast saying where.
import { homedir } from "node:os"
import { useCompany } from "../store/context.tsx"
import { useToast } from "../ui/toast.tsx"

/** A path with the home directory written as "~". Exported for tests. */
export const tilde = (path: string, home = process.env.HOME || homedir()) => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)

/** Kilobytes and megabytes for a file size. */
export const fileSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export function useDownload() {
  const company = useCompany()
  const toast = useToast()
  return (attachmentId: string, name: string) => {
    toast.show(`Downloading ${name}…`, "info", 2000)
    company.issues.saveAttachment(attachmentId, name).then(
      (path) => toast.show(`Saved to ${tilde(path)}`, "success"),
      (err) => toast.error(err),
    )
  }
}
