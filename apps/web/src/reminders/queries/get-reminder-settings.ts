import { DisplayId } from "@fridgedoor/domain/displays";
import { ReminderSettings } from "@fridgedoor/domain/reminders";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { RemindersApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ReminderReadFailed, reminderRead } from "./reminder-read.ts";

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
