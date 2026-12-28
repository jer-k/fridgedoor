import { DisplayId } from "@fridgedoor/domain/displays";
import { ReminderSettings } from "@fridgedoor/domain/reminders";
import { type Duration, Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { RemindersApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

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

export class GetReminderSettings extends Query.Service<GetReminderSettings>()(
  "reminders/GetSettings",
  {
    args: { id: DisplayId },
    success: ReminderSettings,
    error: ReminderReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      RemindersApi,
      (api) =>
        ({ id }) =>
          reminderRead(api.reminders.getSettings({ params: { id } })),
    ),
  );
}
