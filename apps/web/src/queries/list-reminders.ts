import { TimeZone } from "@fridgedoor/calendar/model";
import { DisplayId } from "@fridgedoor/domain/displays";
import { ReminderInbox } from "@fridgedoor/domain/reminders";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { RemindersApi } from "../services/api.ts";
import { ReminderReadFailed, reminderRead } from "./get-reminder-settings.ts";

export class ListReminders extends Query.Service<ListReminders>()("reminders/List", {
  args: { id: DisplayId, timeZone: TimeZone },
  success: ReminderInbox,
  error: ReminderReadFailed,
  staleTime: 0,
  refetchInterval: "20 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RemindersApi,
      (api) =>
        ({ id, timeZone }) =>
          reminderRead(api.reminders.list({ params: { id }, query: { timeZone } }), "2 seconds"),
    ),
  );
}
