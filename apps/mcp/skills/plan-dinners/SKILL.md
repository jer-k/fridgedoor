---
name: plan-dinners
description: Plan a week of dinners and add reviewed ingredients to a shared list.
---

1. Call `dinners_list` with the first household-local date and the date after the last day (both YYYY-MM-DD). Use `meals_list` to find reusable meals.
2. Call `dinners_set` with each date and its observed slot revision. Set a meal reference, free text or null to clear a slot.
3. Read the meal with `meals_get`. Use `lists_list` and `lists_get` to choose and review a destination. Offer each identical line once, skip exact matches on unchecked items, and let the user omit pantry ingredients. Preserve differences in case, spacing and quantity. Checked lines can be added again.
4. Confirm destination and selected lines. Refetch the meal and list before sending and review any changes. Call `lists_add_items` with `skipActiveDuplicates: true`, a stable `requestId` and stable IDs for each submitted line.
5. Read the added and skipped IDs in the receipt. If the outcome is unknown, replay the exact ordered batch to the same list with the original request ID.
