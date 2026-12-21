import { DisplayId } from "@fridgedoor/domain/displays";
import { ReminderSettings } from "@fridgedoor/domain/reminders";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";
import { RemindersApi } from "../services/api.ts";

export class ReminderReadFailed extends Schema.TaggedError<
  ReminderReadFailed,
  { readonly brand: unique symbol }
>()("ReminderReadFailed", {}) {}

export const reminderRead = <A, E>(read: Effect.Effect<A, E>) =>
  read.pipe(
    Effect.timeout("5 seconds"),
    Effect.mapError(() => new ReminderReadFailed()),
  );

export class GetReminderSettings extends Query.Service<GetReminderSettings>()(
  "reminders/GetSettings",
  {
    args: { id: DisplayId },
    success: ReminderSettings,
    error: ReminderReadFailed,
    staleTime: 0,
    refetchInterval: (result) => (AsyncResult.isFailure(result) ? "5 seconds" : undefined),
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
