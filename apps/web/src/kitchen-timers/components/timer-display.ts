import type { KitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import type { TimedKitchenTimerList } from "../queries/list-kitchen-timers.ts";

export function timerDeadlineMillis(
  timer: Extract<KitchenTimer, { state: "running" }>,
  snapshot: TimedKitchenTimerList,
) {
  return snapshot.sampledAtMs + (timer.deadlineMs - snapshot.serverNowMs);
}

export function remainingMillis(
  timer: KitchenTimer,
  snapshot: TimedKitchenTimerList,
  monotonicNowMs: number,
): number {
  if (timer.state !== "running") return timer.remainingMs;

  return Math.max(
    0,
    timerDeadlineMillis(timer, snapshot) - Math.max(monotonicNowMs, snapshot.receivedAtMs),
  );
}

export function timerDisplay(snapshot: TimedKitchenTimerList | null, monotonicNowMs: number) {
  return (
    snapshot?.timers.map((timer) => {
      const remaining = remainingMillis(timer, snapshot, monotonicNowMs);

      return { timer, remaining, state: remaining === 0 ? "expired" : timer.state } as const;
    }) ?? []
  );
}

export function timerTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secondText = String(seconds % 60).padStart(2, "0");

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${secondText}`
    : `${minutes}:${secondText}`;
}
