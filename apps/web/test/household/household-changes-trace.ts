import type { Observation } from "everystate";

/** Events observed at the fake transport and the real subscriber. */
export type ConnectionFrame =
  | { readonly kind: "request" | "headers" | "aborted" }
  | { readonly kind: "event"; readonly event: "ready" | "changed" | "disconnected" };

/** Recorded input, transport and screen events, with the state available at each boundary. */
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

/** Match the recorded observations while leaving internal scheduler and bus state unconstrained. */
export const householdChangesTrace = (frames: readonly Frame[]): Observation[] =>
  frames.map((frame) => {
    if (frame.kind === "event") {
      return { action: "Deliver", params: [frame.event], state: frame.state ?? { db: 0 } };
    }

    const observation = observations[frame.kind];

    return frame.state === undefined ? observation : { ...observation, state: frame.state };
  });
