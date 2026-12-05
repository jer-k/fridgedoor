import { Effect, Schedule } from "effect";
import { SyncScheduler } from "../sync-scheduler.ts";

export const NodeSyncScheduler = SyncScheduler.layer({
  start: (dispatch) =>
    dispatch.pipe(Effect.repeat(Schedule.spaced("1 second")), Effect.forkScoped, Effect.asVoid),
  reschedule: () => Effect.void,
});
