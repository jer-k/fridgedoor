import { area } from "../endpoint-tool.ts";

const timer = area("kitchenTimers");

export const timerTools = [
  timer("list", "kitchen_timers_list", {
    description:
      "List current kitchen timers, including expired timers awaiting dismissal. Times and durations are in milliseconds.",
  }),
  timer("get", "kitchen_timers_get", {
    description:
      "Read one timer and its current revision. The snapshot includes server time in milliseconds since the Unix epoch.",
  }),
  timer("start", "kitchen_timers_start", {
    description: "Start a timer immediately using a client-generated ID and an elapsed duration.",
    fields: {
      durationMs: "Elapsed duration in milliseconds.",
      id: "New timer ID. Reuse the same ID and start arguments on retry.",
    },
    idempotent: true,
  }),
  timer("pause", "kitchen_timers_pause", {
    description:
      "Pause a running timer with its current revision. Remaining duration is preserved in milliseconds.",
    idempotent: true,
  }),
  timer("resume", "kitchen_timers_resume", {
    description: "Resume a paused timer with its current revision.",
    idempotent: true,
  }),
  timer("cancel", "kitchen_timers_cancel", {
    description: "Cancel a running or paused timer using its current revision.",
    destructive: true,
    idempotent: true,
  }),
  timer("dismiss", "kitchen_timers_dismiss", {
    description: "Dismiss an expired timer using its current revision.",
    destructive: true,
    idempotent: true,
  }),
];
