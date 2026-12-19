---
name: chores-check-in
description: Find today's chores for each household member and manage completion safely.
---

1. Call `household_time_zone_get` for the board's IANA time zone. If it returns null, use the chosen device's zone or ask the user for it. Resolve names with `members_list`. Call `tasks_occurrences` for the selected members from today's local midnight to tomorrow's local midnight in the board zone. Pass both instants with offsets and include the board's `timeZone`.
2. Use the returned `taskId`, `occurrenceKey`, member and part-of-day slot. Call `tasks_complete` with the board's `timeZone` and the desired done or skipped status. Pass null for an anytime slot.
3. To undo, call `tasks_undo` with the same occurrence, member and board `timeZone`. Omit the part of day for an anytime slot.
4. On `HouseholdTimeZoneMismatch`, read the setting and refresh the board in the current zone. After any undo conflict, refresh the board. Activity in a later after-completion cycle prevents undoing an earlier cycle.
