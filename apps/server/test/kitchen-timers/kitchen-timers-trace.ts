import type { KitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import { Result, type Effect } from "effect";
import type { Observation } from "everystate";
import { epoch, timer, type timerFixture } from "./kitchen-timers-fixture.ts";

type Fixture = Effect.Success<typeof timerFixture>;

type Snapshot = Effect.Success<Fixture["snapshot"]>;

type Reply = Result.Result<void | { readonly timer: KitchenTimer }, { readonly _tag: string }>;

export interface TimerTraceEntry {
  readonly step?: Omit<Observation, "state">;
  readonly snapshot: Snapshot;
  readonly reply?: Reply;
}

const relativeDeadline = (deadline: string | number | null) =>
  deadline === null ? 0 : Number(deadline) - epoch;

/** Intern SQL UUIDs in observed order and project the actual rows, reply and publications. */
export function kitchenTimerTrace(entries: readonly TimerTraceEntry[]): Observation[] {
  const revisions: string[] = [];

  const version = (uuid: string | null) => {
    if (uuid === null) return 0;

    const previous = revisions.indexOf(uuid);

    return previous < 0 ? revisions.push(uuid) : previous + 1;
  };

  const empty = { state: "absent", version: 0, remaining: 0, deadline: 0 };

  return entries.map(({ step, snapshot, reply }) => {
    const [row] = snapshot.rows;

    const raw =
      row === undefined
        ? { state: "absent", name: 0, duration: 0, version: 0, previous: 0, deadline: 0, frozen: 0 }
        : {
            state: row.state,
            name: row.name === null ? 0 : row.name === timer.name ? 1 : 2,
            duration: row.duration_ms ?? 0,
            version: version(row.version),
            previous: version(row.previous_version),
            deadline: relativeDeadline(row.deadline_ms),
            frozen: Number(row.remaining_ms ?? 0),
          };

    const returned =
      reply === undefined
        ? {}
        : Result.match(reply, {
            onFailure: ({ _tag }) => ({
              outcome: _tag === "NotFound" ? "missing" : _tag.toLowerCase(),
              returned: empty,
            }),
            onSuccess: (value) => ({
              outcome: "ok",
              returned:
                value === undefined
                  ? empty
                  : {
                      state: value.timer.state,
                      version: version(value.timer.version),
                      remaining: value.timer.remainingMs,
                      deadline: relativeDeadline(value.timer.deadlineMs),
                    },
            }),
          });

    return {
      ...step,
      state: {
        now: snapshot.list.serverNowMs - epoch,
        changes: snapshot.changes,
        row: { ...raw, "...": 0 },
        ...returned,
      },
    };
  });
}
