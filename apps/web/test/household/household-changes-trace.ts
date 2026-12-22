import type { Observation } from "everystate";

/** Facts recorded at the actual fake transport and shared subscription boundaries. */
export type Frame =
  | { readonly kind: "request" | "headers" | "aborted" | "silence" | "recovery" }
  | { readonly kind: "event"; readonly event: "ready" | "changed" | "disconnected" };

const actions = {
  request: "BeginAttempt",
  headers: "Headers",
  aborted: "SilenceDeadline",
  silence: "NetworkGoesSilent",
  recovery: "NetworkRecovers",
};

/** Project the header timeout run, whose fake server has no writes. */
export const householdChangesTrace = (frames: readonly Frame[]): Observation[] =>
  frames.map((frame) =>
    frame.kind === "event"
      ? { action: "Deliver", params: [frame.event], state: { db: 0 } }
      : { action: actions[frame.kind] },
  );
