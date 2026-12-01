// One routine opened from Routines: its details and runs, loaded on first use; running, pausing or resuming it; and
// creating and editing routines and their schedules.
import { addSchedule, createRoutine, deleteTrigger, getRoutine, listRoutineRuns, runRoutine, setRoutineStatus, updateRoutine, updateTrigger } from "../api/endpoints/routines.ts"
import type { RoutineDetail, RoutineFields, RoutineRun, RoutineSummary, Schedule } from "../api/model.ts"
import { cached, createResource, type Resource } from "./resource.ts"
import type { Session } from "./session.ts"

export function createRoutineStore(session: Session, companyId: string, list: Resource<RoutineSummary[]>) {
  const details = new Map<string, Resource<RoutineDetail | null>>()
  const runs = new Map<string, Resource<RoutineRun[]>>()
  const notSent = (err: unknown) => Promise.reject(session.notSent(err))
  const refresh = (routineId: string) => {
    void list.refresh()
    void details.get(routineId)?.refresh()
    void runs.get(routineId)?.refresh()
  }
  return {
    detail(routineId: string) {
      return cached(details, routineId, () => createResource<RoutineDetail | null>(() => getRoutine(session.client(), routineId), null, session.handleError))
    },
    runs(routineId: string) {
      return cached(runs, routineId, () => createResource<RoutineRun[]>(() => listRoutineRuns(session.client(), routineId), [], session.handleError))
    },
    /** Runs the routine now; answers the run's status. */
    async runNow(routineId: string): Promise<string> {
      const run = await runRoutine(session.client(), routineId, crypto.randomUUID()).catch(notSent)
      refresh(routineId)
      return run.status
    },
    async setStatus(routineId: string, status: "active" | "paused") {
      await setRoutineStatus(session.client(), routineId, status).catch(notSent)
      refresh(routineId)
    },
    /** Creates a routine; answers its id. */
    async create(fields: RoutineFields): Promise<string> {
      const created = await createRoutine(session.client(), companyId, fields).catch(notSent)
      void list.refresh()
      return created.id
    },
    async update(routineId: string, fields: RoutineFields, baseRevisionId: string | null) {
      await updateRoutine(session.client(), routineId, fields, baseRevisionId).catch(notSent)
      refresh(routineId)
    },
    async addSchedule(routineId: string, schedule: Schedule) {
      await addSchedule(session.client(), routineId, schedule).catch(notSent)
      refresh(routineId)
    },
    async updateTrigger(routineId: string, triggerId: string, patch: Partial<Schedule> & { enabled?: boolean }) {
      await updateTrigger(session.client(), triggerId, patch).catch(notSent)
      refresh(routineId)
    },
    async deleteTrigger(routineId: string, triggerId: string) {
      await deleteTrigger(session.client(), triggerId).catch(notSent)
      refresh(routineId)
    },
  }
}
