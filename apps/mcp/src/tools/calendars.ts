import { area } from "../endpoint-tool.ts";

const calendar = area("calendars");

const event = area("events");

const interval = {
  from: "Inclusive start instant with an explicit UTC offset.",
  to: "Exclusive end instant with an explicit UTC offset.",
  calendars: "Optional filter of up to 200 calendar IDs.",
  members: "Optional filter of up to 200 member IDs.",
};

export const calendarTools = [
  calendar("list", "calendars_list", {
    description:
      "List household calendars with their IANA time zones, owners, sources and revisions.",
    output: "calendars",
  }),
  calendar("get", "calendars_get", {
    description:
      "Read one calendar and its current revision. Only googleWrites=true permits explicit Google event commands. Other subscriptions are read-only.",
  }),
  calendar("create", "calendars_create", {
    description:
      "Create a local calendar or configure an external subscription. Specify the calendar's IANA time zone in value.",
    fields: {
      value: "Calendar metadata, including a new ID and its IANA time zone.",
      url: "Write-only ICS feed URL. Supply only for an ICS subscription.",
      pollIntervalSeconds: "External feed polling interval in seconds.",
    },
    openWorld: true,
  }),
  calendar("update", "calendars_update", {
    description:
      "Replace calendar metadata or subscription settings with the current revision. Omit the ICS URL to retain the existing source.",
    fields: {
      url: "Replacement ICS URL, which is write-only.",
      pollIntervalSeconds: "External feed polling interval in seconds.",
    },
    openWorld: true,
    destructive: true,
  }),
  calendar("remove", "calendars_delete", {
    description:
      "Delete a calendar and its household events and settings using its current revision.",
  }),
  calendar("refresh", "calendars_refresh", {
    description: "Refresh the external subscription now and read its latest sync status.",
    openWorld: true,
    destructive: true,
  }),
  calendar("createGoogleEvent", "google_event_create", {
    description:
      "Publish a guest-free appointment or repeating series to an explicitly approved secondary Google calendar. Check googleWrites and googleLinkId first.",
    fields: {
      linkId: "Exact googleLinkId from calendars_get.",
      requestId:
        "Fresh lowercase UUID v4. Reuse it with identical fields after any uncertain result.",
      event:
        "Title, start and exclusive end as dates or same-zone zoned times. Optional rrule with only freq (DAILY, WEEKLY, MONTHLY or YEARLY).",
    },
    idempotent: true,
    openWorld: true,
    destructive: true,
  }),
  calendar("updateGoogleEvent", "google_event_update", {
    conflictAdvice:
      "Call calendars_refresh, then read calendars_get and calendar_events_get. Review the destination, scope and latest event with the user before retrying.",
    description:
      "Edit an approved guest-free Google event. Confirm scope and destination with the user. Read the calendar and event first. Refresh and review before retrying an uncertain change.",
    fields: {
      linkId: "Exact googleLinkId from calendars_get.",
      version: "Current calendar_events_get revision.",
      scope:
        "Omit for one-offs. For recurring events specify this or series. Series changes require no exceptions.",
      recurrenceId:
        "Required only for this. Original all-day YYYY-MM-DD or timed UTC start YYYY-MM-DDTHH:mm:ssZ, even when moved.",
      event:
        "Replacement title, start, exclusive end, location and description. Only series edits may supply a new repeat preset, otherwise the rule is preserved.",
    },
    openWorld: true,
    destructive: true,
  }),
  calendar("deleteGoogleEvent", "google_event_delete", {
    conflictAdvice:
      "Call calendars_refresh, then read calendars_get and calendar_events_get. Review the destination, scope and latest event with the user before retrying.",
    description:
      "Delete an approved Google event. Confirm scope and destination with the user. Requires googleWrites and the current link and event revision. Refresh after an uncertain result.",
    fields: {
      linkId: "Exact googleLinkId from calendars_get.",
      version: "Current calendar_events_get revision.",
      scope:
        "Omit for one-offs. For recurring events specify this or series. Series changes require no exceptions.",
      recurrenceId:
        "Required only for this. Original all-day YYYY-MM-DD or timed UTC start YYYY-MM-DDTHH:mm:ssZ, even when moved.",
    },
    openWorld: true,
    destructive: true,
  }),
  event("list", "calendar_events_list", {
    description:
      "List stored event masters and recurrence overrides in one calendar. Use calendar_occurrences_list for expanded instances.",
    output: "events",
  }),
  event("get", "calendar_events_get", {
    description: "Read one event master, its recurrence overrides and its revision.",
  }),
  event("create", "calendar_events_create", {
    description:
      "Create an event series in a local calendar. Match event.calendarId to calendarId and supply a UID and date, zoned or UTC start.",
    fields: {
      event:
        "Master event. Use a date for all-day events, a local date-time with an IANA zone for zoned events, or a UTC instant.",
    },
  }),
  event("update", "calendar_events_update", {
    description:
      "Replace a local event master and its full set of overrides using its current revision. Keep the event calendar ID and UID unchanged. A replacement invalidates departure preparation links. Review them before writing.",
    fields: {
      reviewedPreparationVersion:
        "Supply version from departure_preparation_get, including null when no revision exists or preparation is unavailable. Omit only for an unchecked replacement.",
    },
    conflictAdvice:
      "Read calendar_events_get and departure_preparation_get again. Review the event and any lost links with the user before resubmitting.",
    destructive: true,
  }),
  event("remove", "calendar_events_delete", {
    description: "Delete a local event series and all its overrides using its current revision.",
  }),
  event("removeLocal", "calendar_events_remove_local", {
    description:
      "Remove a local one-off, cancel an occurrence, or remove an eligible whole repeating series.",
    payloadField: "removal",
    fields: {
      removal:
        "Select the scope and revision. For an occurrence use its original recurrence ID. For a series include the reviewed exception count.",
    },
    destructive: true,
  }),
  event("edit", "calendar_events_edit", {
    description:
      "Edit this occurrence, this and following, or all occurrences of an eligible local series. Return the updated series.",
    fields: {
      edit: "Scope-specific patch. For this or following, use the original recurrence ID. A null patch cancels a single occurrence.",
    },
    output: "events",
    destructive: true,
  }),
  event("getTravel", "calendar_travel_get", {
    description:
      "Read the household travel duration in minutes and its revisions for a calendar event.",
  }),
  event("setTravel", "calendar_travel_set", {
    description: "Set event travel time using both revisions. A null duration clears the setting.",
    fields: {
      travelMinutes:
        "Whole elapsed minutes before the event, from 1 through 1440, or null to clear.",
    },
    idempotent: true,
    destructive: true,
  }),
  event("getReminderException", "calendar_reminder_exception_get", {
    description:
      "Read the household quiet-hours exception and both revisions for an event series on any calendar.",
  }),
  event("setReminderException", "calendar_reminder_exception_set", {
    description:
      "Allow or stop quiet-hours reminders for the whole timed event series, including on read-only calendars. Read calendar_reminder_exception_get first. Applies to upcoming event and time-to-leave reminders.",
    fields: {
      allowed:
        "True allows reminders during quiet hours and can wake an idle wall display. False clears this event exception.",
      version:
        "Exception revision from calendar_reminder_exception_get, including null for a new setting.",
      eventVersion: "Event revision from the same read.",
    },
    conflictAdvice:
      "Read calendar_reminder_exception_get again and review the event and setting before saving with both current revisions.",
    idempotent: true,
    destructive: true,
  }),
  event("occurrences", "calendar_occurrences_list", {
    description:
      "Expand calendar events in a half-open instant range using the board time zone and optional calendar and member filters.",
    fields: interval,
    output: "occurrences",
  }),
  event("departures", "calendar_departures_list", {
    description:
      "List timed departures in a half-open instant range using the board time zone. Departure equals event start minus travel minutes.",
    fields: interval,
    output: "departures",
  }),
];
