import type { Observation } from "everystate";

/** An observed event at a scheduler checkpoint. */
export type SchedulerEvent =
  | { readonly event: "initial" | "alarm-written" | "alarm-delivered" }
  | { readonly event: "clock"; readonly retry?: { readonly id: string; readonly at: number } }
  | { readonly event: "committed" | "poll-started"; readonly id: string }
  | { readonly event: "poll-finished"; readonly id: string; readonly failed: boolean };

/** A checkpoint from the fake schedule table, in-flight fetches and Durable Object alarm. */
export type SchedulerFrame = SchedulerEvent & {
  readonly now: number;
  readonly attempts: ReadonlyMap<string, number>;
  readonly active: readonly string[];
  readonly alarm: number | null;
};

const modelIds = ["a", "b", "c"];

function relative(at: number | null, now: number): number {
  if (at === null) return 3;

  if (at <= now) return 0;

  return at - now <= 30_000 ? 1 : 2;
}

/**
 * Convert observed timestamps and active fetches to the idle Cloudflare model.
 * The run places its middle clock checkpoint half a retry window from the
 * deadline. Only the checkpoint with an independent nextDue read constrains retries.
 */
export function schedulerTrace(frames: readonly SchedulerFrame[]): Observation[] {
  return frames.map((frame) => {
    const attempts = Object.fromEntries(
      modelIds.map((id) => [id, relative(frame.attempts.get(id) ?? null, frame.now)]),
    );

    const state = {
      attempts,
      active: frame.active,
      alarm: relative(frame.alarm, frame.now),
    };

    switch (frame.event) {
      case "initial":
        return { state };
      case "alarm-written":
        return { action: "WriteAlarm", state };
      case "alarm-delivered":
        return { action: "Wake", state };
      case "clock": {
        const { retry } = frame;

        return {
          action: "Tick",
          state:
            retry === undefined
              ? state
              : {
                  ...state,
                  retries: Object.fromEntries(
                    modelIds.map((id) => [id, id === retry.id ? relative(retry.at, frame.now) : 0]),
                  ),
                },
        };
      }

      case "committed":
        return { action: "Edit", params: [frame.id, attempts[frame.id]], state };
      case "poll-started":
        return { action: "StartPoll", params: [frame.id], state };
      case "poll-finished":
        return { action: "FinishPoll", params: [frame.id, frame.failed], state };
    }
  });
}
