---
name: household-basics
description: Find household members, calendars and lists before using household tools.
---

- Call `members_list`, `calendars_list` and `lists_list` to resolve names to IDs.
- Use the household board's IANA time zone for date ranges and task completions. Calendars show their own time zones in `calendars_list`. When the board zone is unknown, confirm it before converting local dates to instants.
- Use `calendar_occurrences_list` for expanded events. ICS, Google and CalDAV events are read-only. Choose a local calendar for event writes.
- Tool failures set `isError` and return a short error code and recovery message. Code-mode clients may throw. Refetch after a conflict and review before resubmitting.
