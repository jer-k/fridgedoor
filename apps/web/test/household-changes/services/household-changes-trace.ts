import type { Observation } from "everystate";

export type ConnectionFrame =
  | { readonly kind: "request" | "headers" | "aborted" }
  | { readonly kind: "event"; readonly event: "ready" | "changed" | "disconnected" };

export type Frame = (
  | ConnectionFrame
  | {
      readonly kind:
        | "silence"
        | "recovery"
        | "write"
        | "committed"
        | "fetch"
        | "failedRead"
        | "retryRead";
    }
  | { readonly kind: "rendered" }
) & {
  readonly state?: {
    readonly db: number;
    readonly shown?: number | undefined;
    readonly offline?: boolean;
    readonly phase?: "body" | undefined;
  };
};

const observations = {
  request: { action: "BeginAttempt" },
  headers: { action: "Headers" },
  aborted: { action: "SilenceDeadline" },
  silence: { action: "NetworkGoesSilent" },
  recovery: { action: "NetworkRecovers" },
  write: { action: "BeginWrite", params: ["household"] },
  committed: { action: "Commit" },
  failedRead: { action: "FinishRead", params: [true] },
  retryRead: { action: "RetryRead" },
  fetch: { action: "StartRead" },
  rendered: { action: "FinishRead", params: [false] },
};

export const householdChangesTrace = (frames: readonly Frame[]): Observation[] =>
  frames.map((frame) => {
    if (frame.kind === "event") {
      return { action: "Deliver", params: [frame.event], state: frame.state ?? { db: 0 } };
    }

    const observation = observations[frame.kind];

    return frame.state === undefined ? observation : { ...observation, state: frame.state };
  });
