import { area } from "../endpoint-tool.ts";

const reminders = area("reminders");

const id = "UUID v4 in Settings → Display on the target browser.";

const timeZone =
  "IANA time zone of the target display. Ask if unknown. Quiet hours use this clock. The household zone, when set, governs event and chore dates.";

export const reminderTools = [
  reminders("getSettings", "reminders_get_settings", {
    description: "Read reminder choices and their revision for the selected display.",
    fields: { id },
  }),
  reminders("updateSettings", "reminders_update_settings", {
    description:
      "Replace reminder choices for one display. Read reminders_get_settings first and preserve the user's other settings.",
    fields: {
      id,
      enabled: "Opt this display into in-app reminders.",
      eventLeadMinutes:
        "Whole minutes before timed events, from 1 through 1440. Null disables this category.",
      departures: "Show time-to-leave reminders for events that have travel time.",
      chores: "Show reminders for unfinished chores when they are due.",
      quietExceptions:
        "Allow enabled types through quiet hours and let them wake the wall display while a quiet-hours schedule is configured. Turning quiet hours off preserves these values. Fields event (upcoming events), departure (time to leave) and chore are booleans. Omit to preserve the saved choices.",
      quietHours:
        "Null disables quiet hours. Otherwise set distinct start and end times in HH:mm on the display clock. An end before the start crosses midnight.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Read reminders_get_settings again and review the display's current settings before saving with its latest revision.",
  }),
  reminders("list", "reminders_list", {
    description:
      "Read due and actionable in-app reminders for one display. Top-level dueAt is the reminder trigger. For chores, report the deadline only from chore.dueAt when present, together with any day and partOfDay. Quiet hours, snoozes and dismissals affect the result. The quiet flag indicates the display is in quiet hours even when exceptions appear. allowedDuringQuietHours identifies items that may wake a covered display.",
    fields: {
      id,
      timeZone,
      wakeOnly:
        'Optional string "true" to return only reminders allowed to wake an idle wall display.',
    },
  }),
  reminders("act", "reminders_act", {
    description:
      "Snooze an active display reminder for ten minutes or dismiss it. Use the ID and revision from reminders_list. Use the same operation UUID and arguments when retrying.",
    fields: {
      id,
      timeZone,
      reminderId: "Reminder ID from reminders_list on this display.",
      version: "The item's revision from reminders_list, null before the first action.",
      action: "Snooze for ten minutes, or dismiss the current occurrence reminder.",
      operationId:
        "New lowercase UUID v4 for this action. Reuse it with the same arguments on retry.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Read reminders_list for this display and zone. If the reminder is still active, review its new state and use its latest revision and a new operation UUID.",
  }),
];
