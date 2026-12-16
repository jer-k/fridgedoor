---
name: chores-check-in
description: Find today's chores for each household member and manage completion safely.
---

1. Reuse a household time zone supplied by the user or earlier context. Ask the user if the zone is unknown. Do not infer it from server time. Resolve names with `members_list`. Call `tasks_occurrences` for the selected members from today's local midnight to tomorrow's local midnight in the board's IANA time zone. Pass both instants with offsets and include the board's `timeZone`.
2. Use the returned `taskId`, `occurrenceKey`, member and part-of-day slot. Call `tasks_complete` with the board's `timeZone` and the desired done or skipped status. Pass null for an anytime slot.
3. To undo, call `tasks_undo` with the same occurrence, member and board `timeZone`. Omit the part of day for an anytime slot.
4. If undo conflicts, refresh the board. Activity in a later after-completion cycle prevents undoing an earlier cycle.
