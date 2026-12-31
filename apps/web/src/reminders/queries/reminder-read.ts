import { type Duration, Effect, Schema } from "effect";

export class ReminderReadFailed extends Schema.TaggedError<
  ReminderReadFailed,
  { readonly brand: unique symbol }
>()("ReminderReadFailed", {}) {}

export const reminderRead = <A, E>(
  read: Effect.Effect<A, E>,
  timeout: Duration.Input = "5 seconds",
) =>
  read.pipe(
    Effect.timeout(timeout),
    Effect.mapError(() => new ReminderReadFailed()),
  );
