// A run's transcript, watched over live events and polled every 2 seconds while the run is going.
import { onCleanup, onMount } from "solid-js"
import { useCompany } from "../store/context.tsx"

const POLL_MS = 2000

export function useLiveTranscript(runId: string) {
  const company = useCompany()
  const transcript = company.runs.transcript(runId)
  onCleanup(company.runs.watch(runId))
  onMount(() => void transcript.load())
  const poller = setInterval(() => transcript.live() && void transcript.poll(), POLL_MS)
  onCleanup(() => clearInterval(poller))
  return transcript
}
