---
name: household-basics
description: Find household members, calendars and lists before using household tools.
---

- Call `members_list`, `calendars_list` and `lists_list` to resolve names to IDs.
- Use the household board's IANA time zone for date ranges and task completions. Calendars show their own time zones in `calendars_list`. The board zone lives in the browser. Reuse a zone the user or earlier context supplied. Ask the user for their household time zone if none is known. Do not infer it from server time.
- Use `calendar_occurrences_list` for expanded events. ICS, Google and CalDAV events are read-only. Choose a local calendar for event writes.
- Tool failures set `isError` and return an error code, available details and a recovery message. Code-mode clients may throw. Refetch after a conflict and review before resubmitting.
