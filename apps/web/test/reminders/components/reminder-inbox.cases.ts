import { ListReminders } from "#reminders/queries/list-reminders";
import type { Reminder } from "@fridgedoor/domain/reminders";
import { Effect, Layer, Stream } from "effect";
import { Case } from "effect/ui/testing";
import {
  ActOnReminder,
  ReminderInboxMessage,
  ReminderInboxNoDeps,
  RefreshReminderInbox,
} from "#reminders/components/reminder-inbox";
import { HouseholdChanges } from "#household-changes/services/household-changes";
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
    dueAt: "2026-12-22T07:45:00Z",
    appearedAt: null,
    allowedDuringQuietHours: false,
    expiresAt: "2026-12-22T08:15:00Z",
    chore: null,
    version: null,
  },
  {
    reminderId: "2".repeat(64),
    kind: "chore",
    title: "Feed the cat",
    dueAt: "2026-12-21T15:45:00Z",
    appearedAt: "2026-12-21T15:45:00Z",
    allowedDuringQuietHours: false,
    expiresAt: null,
    chore: { day: null, partOfDay: null, dueAt: null },
    version: null,
  },
] satisfies ReadonlyArray<typeof Reminder.Type>;

export const sameTitle = [
  {
    reminderId: "3".repeat(64),
    kind: "event",
    title: "Swim practice",
    dueAt: "2026-12-22T16:15:00Z",
    appearedAt: null,
    allowedDuringQuietHours: false,
    expiresAt: "2026-12-22T16:30:00Z",
    chore: null,
    version: null,
  },
  {
    reminderId: "4".repeat(64),
    kind: "event",
    title: "Swim practice",
    dueAt: "2026-12-22T17:30:00Z",
    appearedAt: null,
    allowedDuringQuietHours: false,
    expiresAt: "2026-12-22T17:45:00Z",
    chore: null,
    version: null,
  },
] as const satisfies ReadonlyArray<typeof Reminder.Type>;

const busy = [
  ...reminderItems,
  ...sameTitle,
  ...Array.from({ length: 8 }, (_, index) => ({
    reminderId: (index + 5).toString(16).repeat(64),
    kind: "chore" as const,
    title: `Water the seedlings on shelf ${index + 1}`,
    dueAt: "2026-12-20T17:00:00Z",
    appearedAt: "2026-12-20T17:00:00Z",
    allowedDuringQuietHours: false,
    expiresAt: null,
    chore: { day: "2026-12-20", partOfDay: "morning" as const, dueAt: null },
    version: null,
  })),
];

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
  sameTitle: { props: inboxProps, layer: preset(sameTitle) },
  busy: { props: { ...inboxProps, wall: true }, layer: preset(busy) },
  empty: { props: inboxProps, layer: preset([]) },
});
