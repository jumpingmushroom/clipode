// Run a write, then toast its result: the success message, or the error.
import type { ToastContext } from "./toast.tsx"

export const toastRun = (toast: ToastContext, done: string, action: () => Promise<void>) =>
  action().then(() => toast.show(done, "success"), (err) => toast.error(err))
