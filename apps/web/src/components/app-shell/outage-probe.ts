import { Effect, Stream } from "effect";

export const outageProbes = <R>(
  events: Stream.Stream<"ready" | "changed" | "disconnected", never, R>,
) =>
  events.pipe(
    Stream.map((event) => event === "disconnected"),
    Stream.changes,
    Stream.switchMap((down) =>
      down ? Stream.fromEffect(Effect.sleep("10 seconds")) : Stream.empty,
    ),
  );
