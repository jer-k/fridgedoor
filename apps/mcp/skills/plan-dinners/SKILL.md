---
name: plan-dinners
description: Plan a week of dinners, save reusable recipes and add reviewed ingredients to a shared list.
---

1. If you need to derive household-local dates from the current instant, read `household_time_zone_get` and use the chosen device's zone only when it returns null. Call `dinners_list` with the first household-local date and the date after the last day (both YYYY-MM-DD). Use `meals_list` to find reusable meals.
2. Call `dinners_set` with each date and its observed slot revision. Set a meal reference, free text or null to clear a slot.
3. Use `lists_list` to choose a named destination. Call `dinners_review_week_groceries` with the start date, list ID and an empty `pantryExcludedIds` array.
4. Show planned dates, any text dinners or meals without ingredients, and each ingredient group's `count` and `activeMatchCount`. Keep the quantities and wording as returned. Show every source by date and line, including repeats. Ask which individual lines the user already has and run the review again with those source IDs in `pantryExcludedIds`.
5. Ask the user to confirm the destination and each selected line. Any source with `pantryExcluded: false` is selectable, including when the group has active exact matches. Call `dinners_commit_week_groceries` with the reviewed start date, destination, pantry IDs, `reviewVersion`, the confirmed source IDs as `selectedIds` in list order, and a new `requestId`.
6. If the response is unconfirmed, retry with exactly the same arguments and array order. After `WeekGroceriesChanged` or an invalid pantry ID, start a fresh review with empty `pantryExcludedIds` and confirm the current pantry omissions, selections and destination with the user. The receipt maps each selected source ID to its own list item ID.

For a single meal, `meals_get`, `lists_get` and `lists_add_items` still support reviewing and sending its exact-text ingredients. Confirm the selection and destination before using the list batch with `skipActiveDuplicates: true`. Keep the original ordered batch and IDs for retries.

Use `meals_create` with a stable ID for a new recipe. Supply the name, ordered
ingredient lines and any known cooking instructions, prep minutes or portions.
Keep quantities and spacing in the ingredient strings. To edit a recipe,
read it with `meals_get`, then call `meals_update` with the last-read revision,
name and all ingredient lines you want to keep. On update, omitted recipe
fields keep their saved values. Clear instructions with `[]`, or clear
`prepMinutes` or `portions` with `null`. If the result of a write is unknown,
retry the original arguments. On a conflict, refetch and review the recipe
before making another edit.
