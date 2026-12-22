---
name: household-basics
description: Find household members, calendars and lists, and manage shared announcements.
---

- Call `members_list`, `calendars_list` and `lists_list` to resolve names to IDs.
- For Today layout changes, use the Display ID shown in the target browser’s Display settings. Read `displays_get_today_layout` before calling `displays_set_today_layout`. Pass back the revision and all widget IDs in the desired order, including hidden widgets. Set `rewards-progress` visible to opt in on a display with the rewards progress renderer. Older typed clients must reload or upgrade to read the expanded layout. Pass `widgets: null` to restore the default.
- Call `household_time_zone_get` first for board dates, queries and actions. If it returns null, use the chosen device's zone or ask the user for it. Calendars show their own time zones in `calendars_list`.
- `members_create`, `members_update`, `members_delete` and `household_time_zone_update` work through MCP only when both admin credentials are unset, including in open demos. Member and zone reads remain available.
- On `AdminRequired`, ask the administrator to make the change in a browser at `/admin`. On `AdminForbidden`, ask the operator to check the admin configuration. Stop on either error. Never collect or forward credentials or try to bypass the restriction.
- If asked to change the shared zone, pass the observed version and an IANA name to `household_time_zone_update`. Pass null to restore device-local behavior. If the outcome is unknown, retry with the original arguments. Refetch and review after a conflict.
- Use `calendar_occurrences_list` for expanded events. ICS, Google and CalDAV events are read-only. Choose a local calendar for event writes.
- Before `calendar_events_update`, read `departure_preparation_get` and pass its version as `reviewedPreparationVersion` (null if unavailable or unversioned). Confirm any loss of checklist links first. A later event update cannot restore those links. On conflict, review both reads again.
- Call `announcements_list` for pinned and unpinned household notes. Create a note with a fresh ID and reuse the ID and original text on retry. Use the observed version for text edits, pin changes and deletion. Reuse the original arguments when retrying a write.
- For display appearance, get the Display ID from Settings on the target browser. Call `displays_get_appearance` first, then pass its appearance revision and both the color scheme and palette to `displays_set_appearance`. Reuse the original arguments when retrying the same write.
- For a display's demo photo screensaver, call `displays_get_screensaver` with that Display ID, then pass the screensaver revision, `enabled`, `idleSeconds` and `slideSeconds` to `displays_set_screensaver`. Enable it only when requested. These tools only store settings for compatible displays. A successful save does not confirm that a slideshow is running. Reuse the original arguments on retry.
- Use `displays_get_screensaver_capability` to check operator permission for device-local photos by Display ID. Treat `privatePhotosAllowed` as operator permission alone. Local consent, selection and playback stay on the device.
- For reminders, use the target browser’s Display ID with `reminders_get_settings` and `reminders_update_settings`. Ask for the display’s IANA time zone if unknown. The household zone can differ. Pass its device zone to `reminders_list` and `reminders_act` so quiet hours match that display. Reuse the action UUID and original arguments after a failed connection.
- Tool failures set `isError` and return an error code, available details and a recovery message. Code-mode clients may throw. Refetch after a conflict and review before resubmitting.
