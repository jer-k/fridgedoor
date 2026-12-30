---
name: chores-check-in
description: Find today's chores for each member, manage completion and review stars and rewards.
---

1. Call `household_time_zone_get` for the board's IANA time zone. If it returns null, use the chosen device's zone or ask the user for it. Resolve names with `members_list`. Call `tasks_occurrences` for the selected members from today's local midnight to tomorrow's local midnight in the board zone. Pass both instants with offsets and include the board's `timeZone`.
2. Use the returned `taskId`, `occurrenceKey`, member and part-of-day slot. Call `tasks_complete` with the board's `timeZone` and the desired done or skipped status. Pass null for an anytime slot.
3. To undo, call `tasks_undo` with the same occurrence, member and board `timeZone`. Omit the part of day for an anytime slot.
4. On `HouseholdTimeZoneMismatch`, read the setting and refresh the board in the current zone. After any undo conflict, refresh the board. Activity in a later after-completion cycle prevents undoing an earlier cycle.

For a calendar date, use `tasks_occurrences` with `projection: "calendar"` and local midnight bounds. Group by the returned due day. Show earlier days separately as carry-forward on Today. Count each slot once. Leave the projection out for the regular task board.

## Personal streaks

- Call `tasks_streaks` with the board's `timeZone` and the member ID, or omit the member ID for the household. Report current and best streaks with whether today qualified. One personal Done qualifies its recorded day even with zero stars. Skips and shared chores do not qualify.

## Stars and rewards

- Completing a chore does not give a star automatically. For explicit review of a done personal slot, call `task_recognition_list` and use that slot's completion and recognition versions with `task_recognition_set`.
- Use `rewards_list` and `rewards_get_member` to show the member's active rewards, current goal, available stars and any shortfall. Use `rewards_set_goal` only when asked to select or clear a goal. A goal never spends stars.
- Set a whole-number cost from 1 to 999 stars for `rewards_create` and `rewards_update`. Ask for a new price before editing a reward above 999 stars.
- Before calling `rewards_redeem`, show the member's name, chosen active reward, current star cost and available stars. Wait for the user to explicitly confirm this purchase. Generate a UUID and submit the reviewed reward version and balance version with `confirmed: true`.
- If the outcome is unknown, retry with the same UUID and every original argument. If the review changed, read the catalog and balance again and get fresh confirmation before using a new UUID. If the member has a shortfall, future earned stars cover it before they can spend. Use `rewards_history` for original receipt details.
- Undoing or skipping a starred completion or deleting its chore removes earned stars. Spending history stays and can leave a shortfall. Deleting a member ends their reward account. Recreating an ID starts a new account.

## Allowances

- Use `allowances_list` for settings, `allowances_review` for a member's closed weeks and personal chore bonuses, and `allowances_history` for posted entries. Use one household bookkeeping unit. Show 2.50 and send 250 integer hundredths. Review the next rate's start Monday and first payable date before saving.
- Show the member, selected earnings and amounts, including each chore’s board-zone completion date, time and slot, before `allowances_approve`. Ask separately before using `allowances_mark_paid` to record money already paid outside the app. Show the exact entry and reason before `allowances_correct`. Each confirmed action has its own UUID.
- If the outcome is unknown, retry that action with the same UUID and every original argument. If the review changed, refresh it before seeking confirmation again. Completing or starring a chore never posts a monetary earning.
- On `AllowanceReviewRequired`, call `allowances_review` for the identified member. Resolve pending earnings and settle the balance before removing a member. Approve or decline all pending bonuses for a chore before turning its bonus off or removing the task. Never record a payment that did not happen.
- If member removal returns `AdminRequired`, direct the administrator to `/admin` in a browser. On `AdminForbidden`, ask the operator to check the admin configuration. Stop on either error. Never request credentials or retry through MCP.
- Ask for separate explicit confirmation and a reason to use `allowances_decline` for specific unposted earnings or `allowances_clear_credit` for a full reviewed credit. A decline records two linked entries with a shared reason and no net change. Clearing credit does not record a payment.
- Follow correction links in `allowances_history`, even if timestamps match. Only the unreversed end of a chain for the current membership can be corrected. To restore a declined earning, confirm the reversal of its linked offset.
