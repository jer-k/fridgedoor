import { ListReminders } from "#queries/list-reminders";
import type { Reminder } from "@fridgedoor/domain/reminders";
import { Effect, Layer, Stream } from "effect";
import { Case } from "effect/ui/testing";
import {
  ActOnReminder,
  ReminderInboxMessage,
  ReminderInboxNoDeps,
  RefreshReminderInbox,
} from "../../src/reminders/reminder-inbox.ts";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { settingsProps } from "./reminder-settings.cases.ts";

export const inboxProps = {
  id: settingsProps.id,
  timeZone: "America/Los_Angeles",
  wall: false,
  active: true,
};

export const reminderItems = [
  {
    reminderId: "1".repeat(64),
    kind: "departure",
    title: "Early swim practice and team photos at the community aquatics center",
    dueAt: "2026-12-21T15:30:00Z",
    expiresAt: "2026-12-21T16:00:00Z",
    version: null,
  },
  {
    reminderId: "2".repeat(64),
    kind: "chore",
    title: "Feed the cat",
    dueAt: "2026-12-21T15:45:00Z",
    expiresAt: null,
    version: null,
  },
] satisfies ReadonlyArray<typeof Reminder.Type>;

export const activeInbox = {
  items: reminderItems,
  timeZone: inboxProps.timeZone,
  quiet: false,
};

function preset(initial: ReadonlyArray<typeof Reminder.Type>) {
  return Layer.suspend(() => {
    let items = initial;

    return Layer.mergeAll(
      Layer.succeed(HouseholdChanges, Stream.empty),
      RefreshReminderInbox.layer,
      ListReminders.toLayer(() => Effect.sync(() => ({ ...activeInbox, items }))),
      ActOnReminder.toLayer(({ reminderId, action }) =>
        Effect.sync(() => {
          items = items.filter((item) => item.reminderId !== reminderId);

          return ReminderInboxMessage.FinishedAction({
            retry: null,
            notice: action === "snooze" ? "snoozed" : "dismissed",
          });
        }),
      ),
    );
  });
}

export const ReminderInboxCases = Case.make(ReminderInboxNoDeps, {
  active: { props: inboxProps, layer: preset(reminderItems) },
  empty: { props: inboxProps, layer: preset([]) },
});
